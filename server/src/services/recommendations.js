const mongoose = require('mongoose');
const { randomUUID } = require('node:crypto');
const Product = require('../models/ModelProducts');
const Variant = require('../models/ModelProductVariant');
const Category = require('../models/ModelCategory');
const Brand = require('../models/ModelBrand');
const Chart = require('../models/ModelSizeChart');
const catalog = require('./search');
const { normalize, tokens, parseQuery, SearchError } = require('../utils/search');

const MAX_CANDIDATES = 100;
const projection = '_id name slug brand brandId brandLineId type categoryIds activities audiences modelNames tags '
    + 'price img schemaVersion publicationState sizeChartId';
const publicLegacy = { $and: [
    { $or: [{ schemaVersion: 1 }, { schemaVersion: { $exists: false } }] },
    { $or: [{ publicationState: { $exists: false } }, { publicationState: null }, { publicationState: 'published' }] },
] };
const publicV2 = { schemaVersion: 2, publicationState: 'published' };
const genericTerms = new Set(['giay', 'shoe', 'shoes', 'sneaker', 'sneakers', 'nam', 'nu', 'tre', 'em', 'the', 'thao', 'men', 'women']);
const stringId = (value) => String(value);
const oid = (value) => new mongoose.Types.ObjectId(value);
const nonempty = (items) => Array.isArray(items) && items.length > 0;
const overlap = (a = [], b = []) => a.some((value) => b.map(String).includes(String(value)));
function error(code, status = 400) { throw new SearchError(code, status); }
function scalar(query, key, max = 100) {
    if (query[key] == null) return undefined;
    if (typeof query[key] !== 'string' || !query[key].trim() || query[key].length > max) error(`INVALID_${key}`);
    return query[key].trim();
}
function identifier(query, key) {
    const value = scalar(query, key, 24);
    if (value != null && !/^[a-f0-9]{24}$/i.test(value)) error(`INVALID_${key}`);
    return value?.toLowerCase();
}
function parse(raw) {
    const allowed = new Set(['productId', 'mode', 'variantId', 'limit', 'placement', 'excludeProductId',
        'sizeOptionId', 'colorId', 'minPrice', 'maxPrice', 'activity', 'audience']);
    if (!raw || Object.keys(raw).some((key) => !allowed.has(key))) error('UNKNOWN_PARAMETER');
    const productId = identifier(raw, 'productId');
    if (!productId) error('PRODUCT_REQUIRED');
    const mode = scalar(raw, 'mode', 20) || 'related';
    if (!['same_brand', 'same_category', 'related', 'similar'].includes(mode)) error('UNSUPPORTED_MODE');
    const limit = scalar(raw, 'limit', 2) || '6';
    if (!/^\d+$/.test(limit) || Number(limit) < 1 || Number(limit) > 12) error('INVALID_LIMIT');
    const excluded = raw.excludeProductId == null ? []
        : Array.isArray(raw.excludeProductId) ? raw.excludeProductId : [raw.excludeProductId];
    if (excluded.length > 20 || excluded.some((value) => typeof value !== 'string' || !/^[a-f0-9]{24}$/i.test(value))) error('INVALID_EXCLUSIONS');
    const filters = Object.fromEntries(['sizeOptionId', 'colorId', 'minPrice', 'maxPrice', 'activity', 'audience']
        .filter((key) => raw[key] != null).map((key) => [key, raw[key]]));
    return { productId, mode, limit: Number(limit), variantId: identifier(raw, 'variantId'),
        placement: scalar(raw, 'placement', 50) || 'pdp',
        excluded: [...new Set([productId, ...excluded.map((value) => value.toLowerCase())])],
        filters: parseQuery({ ...filters, availability: 'in_stock', includeTotal: 'false' }) };
}
function remaining(end) {
    const ms = end - Date.now();
    if (ms <= 0) error('RECOMMENDATION_TIMEOUT', 503);
    return Math.min(ms, 2000);
}
function audiences(values = []) {
    return values.includes('unisex') ? [...new Set([...values, 'men', 'women'])] : values;
}
function compatible(anchor, candidate) {
    return (!nonempty(anchor.activities) || !nonempty(candidate.activities) || overlap(anchor.activities, candidate.activities))
        && (!nonempty(anchor.audiences) || !nonempty(candidate.audiences)
            || overlap(audiences(anchor.audiences), audiences(candidate.audiences)));
}
function terms(product) {
    const brand = new Set(tokens(product.brand));
    return tokens(product.name).filter((token) => !brand.has(token) && !genericTerms.has(token));
}
function similarStyle(a, b) {
    return overlap((a.modelNames || []).map(normalize), (b.modelNames || []).map(normalize))
        || overlap(a.tags, b.tags);
}
function relevance(anchor, item, mode, legacy, anchorPrice, candidatePrice) {
    const activity = nonempty(anchor.activities) && nonempty(item.activities);
    const category = legacy ? Number.isSafeInteger(anchor.type) && anchor.type > 0 && Number.isSafeInteger(item.type)
        : nonempty(anchor.categoryIds) && nonempty(item.categoryIds);
    const categoryMatch = category && (legacy ? anchor.type === item.type : overlap(anchor.categoryIds, item.categoryIds));
    const brand = legacy ? !!anchor.brand?.trim() && !!item.brand?.trim() : !!anchor.brandId && !!item.brandId;
    const brandMatch = brand && (legacy ? normalize(anchor.brand) === normalize(item.brand) : String(anchor.brandId) === String(item.brandId));
    const style = legacy ? terms(anchor).length > 0 && terms(item).length > 0
        : (nonempty(anchor.modelNames) && nonempty(item.modelNames)) || (nonempty(anchor.tags) && nonempty(item.tags));
    const styleMatch = style && (legacy ? overlap(terms(anchor), terms(item)) : similarStyle(anchor, item));
    const components = [
        [activity, overlap(anchor.activities, item.activities), 40, 'shared_activity'],
        [category, categoryMatch, 25, legacy ? 'same_catalog_type' : 'same_category'],
        [style, styleMatch, 15, legacy ? 'shared_name_terms' : 'shared_model_or_tags'],
        [brand, brandMatch, 10, 'same_brand'],
        [Number.isSafeInteger(anchorPrice) && anchorPrice > 0 && Number.isSafeInteger(candidatePrice),
            anchorPrice > 0 ? Math.max(0, 1 - Math.abs(candidatePrice - anchorPrice) / anchorPrice) : 0, 10, 'comparable_price'],
    ];
    const supported = components.filter(([known]) => known);
    const weight = supported.reduce((sum, [, , amount]) => sum + amount, 0);
    const reasons = supported.filter(([, match]) => match > 0).map(([, , , reason]) => reason);
    const score = weight ? supported.reduce((sum, [, match, amount]) => sum + Number(match) * amount, 0) / weight : 0;
    const substitute = legacy ? styleMatch && (categoryMatch || brandMatch)
        : compatible(anchor, item) && (categoryMatch || (activity && overlap(anchor.activities, item.activities)) || styleMatch);
    return { score, coverage: weight, reasons, substitute, categoryMatch, brandMatch,
        // Same-brand/category membership stays a hard semantic boundary, never just a score boost.
        eligible: mode === 'same_brand' ? brandMatch : mode === 'same_category' ? categoryMatch && (legacy || compatible(anchor, item)) : substitute };
}

async function products(raw) {
    const query = parse(raw);
    const end = Date.now() + 8000;
    let anchor = await Product.findOne({ _id: oid(query.productId), $or: [publicV2, publicLegacy] })
        .select(projection).maxTimeMS(remaining(end)).lean();
    if (!anchor) error('PRODUCT_NOT_FOUND', 404);
    const legacy = anchor.schemaVersion !== 2;
    const requestedMode = query.mode;
    let mode = query.mode === 'similar' ? 'related' : query.mode;
    let anchorPrice = legacy && Number.isSafeInteger(anchor.price) ? anchor.price : null;
    if (legacy && (query.variantId || nonempty(query.filters.sizeOptionId) || nonempty(query.filters.colorId)
        || nonempty(query.filters.activity) || nonempty(query.filters.audience))) error('LEGACY_OFFER_CONTEXT_UNSUPPORTED');
    if (!legacy && query.variantId) {
        const selected = await Variant.findOne({ _id: oid(query.variantId), productId: anchor._id,
            sizeChartId: anchor.sizeChartId, status: 'active', currency: 'VND' })
            .select('sizeOptionId unitPrice').maxTimeMS(remaining(end)).lean();
        if (!selected || !Number.isSafeInteger(selected.unitPrice) || selected.unitPrice < 0
            || !await Chart.exists({ _id: anchor.sizeChartId, status: 'published', 'entries._id': selected.sizeOptionId })
                .maxTimeMS(remaining(end))) error('INVALID_ANCHOR_VARIANT');
        if (query.filters.sizeOptionId.length && !query.filters.sizeOptionId.includes(String(selected.sizeOptionId))) error('CONFLICTING_ANCHOR_SIZE');
        query.filters.sizeOptionId = [String(selected.sizeOptionId)];
        anchorPrice = selected.unitPrice;
    }
    let activeCategories = [];
    if (!legacy) {
        activeCategories = await Category.find({ _id: { $in: anchor.categoryIds || [] }, status: 'active' })
            .select('_id').maxTimeMS(remaining(end)).lean();
        anchor.categoryIds = activeCategories.map((item) => item._id);
        if (anchor.brandId && !await Brand.exists({ _id: anchor.brandId, status: 'active', parentId: null }).maxTimeMS(remaining(end))) {
            error('PRODUCT_NOT_FOUND', 404);
        }
    }
    const resolved = legacy ? null : await catalog.resolve(query.filters, end);
    const excluded = new Set(query.excluded);
    const candidates = new Map();
    let retrievalQueries = 0;
    async function retrieve(predicate, quota, useCollation = false) {
        if (!predicate || retrievalQueries >= 3 || candidates.size >= MAX_CANDIDATES) return;
        retrievalQueries++;
        const constraints = legacy ? { price: { $gte: query.filters.minPrice ?? 0,
            $lte: query.filters.maxPrice ?? Number.MAX_SAFE_INTEGER } } : {
            ...(query.filters.activity.length ? { activities: { $in: query.filters.activity } } : {}),
            ...(query.filters.audience.length ? { audiences: { $in: query.filters.audience.some((value) => ['men', 'women'].includes(value))
                ? [...query.filters.audience, 'unisex'] : query.filters.audience } } : {}),
        };
        const request = Product.find({ $and: [legacy ? publicLegacy : publicV2, predicate, constraints],
            _id: { $nin: [...excluded, ...candidates.keys()].map(oid) } }).select(projection)
            .sort(legacy ? { _id: 1 } : { publishedAt: -1, _id: -1 })
            .limit(Math.min(quota, MAX_CANDIDATES - candidates.size)).maxTimeMS(remaining(end));
        if (useCollation) request.collation({ locale: 'en', strength: 2 });
        for (const item of await request.lean()) candidates.set(String(item._id), item);
    }
    const brandPredicate = legacy ? (anchor.brand?.trim() ? { brand: anchor.brand.trim() } : null)
        : anchor.brandId ? { brandId: anchor.brandId } : null;
    const categoryPredicate = legacy ? (Number.isSafeInteger(anchor.type) && anchor.type > 0 ? { type: anchor.type } : null)
        : anchor.categoryIds.length ? { categoryIds: { $in: anchor.categoryIds } } : null;
    if (mode === 'same_brand') await retrieve(brandPredicate, 100, legacy);
    else if (mode === 'same_category') await retrieve(categoryPredicate, 100);
    else {
        await retrieve(categoryPredicate, legacy ? 60 : 50);
        if (!legacy && nonempty(anchor.activities)) await retrieve({ activities: { $in: anchor.activities } }, 30);
        await retrieve(brandPredicate, 100 - candidates.size, legacy);
    }
    let cards = new Map();
    if (legacy) {
        const current = await Product.find({ ...publicLegacy, _id: { $in: [...candidates.keys(), query.productId].map(oid) } })
            .select(projection).limit(MAX_CANDIDATES + 1).maxTimeMS(remaining(end)).lean();
        anchor = current.find((item) => String(item._id) === query.productId);
        if (!anchor) error('PRODUCT_NOT_FOUND', 404);
        anchorPrice = Number.isSafeInteger(anchor.price) ? anchor.price : null;
        const visible = new Map(current.filter((item) => String(item._id) !== query.productId).map((item) => [String(item._id), item]));
        for (const key of candidates.keys()) {
            const item = visible.get(key);
            if (!item) { candidates.delete(key); continue; }
            candidates.set(key, item);
            if (!Number.isSafeInteger(item.price) || item.price < 0 || !item.name?.trim() || !item.img?.length) continue;
            if (query.filters.minPrice != null && item.price < query.filters.minPrice) continue;
            if (query.filters.maxPrice != null && item.price > query.filters.maxPrice) continue;
            const filename = item.img.find((value) => typeof value === 'string' && value.trim()
                && value.split(/[\\/]/).every((part) => part && part !== '.' && part !== '..'));
            if (!filename) continue;
            cards.set(String(item._id), { id: String(item._id), name: item.name, slug: item.slug,
                href: `/product/${item._id}/${encodeURIComponent(item.slug || '')}`,
                brand: { id: null, label: item.brand || '' }, image: {
                    url: `${(process.env.SEARCH_MEDIA_BASE_URL || '/uploads').replace(/\/$/, '')}/${filename.split(/[\\/]/).map(encodeURIComponent).join('/')}`,
                    alt: item.name, width: null, height: null,
                }, price: { min: item.price, max: item.price, currency: 'VND', basis: 'legacy_display' },
                offer: null, availability: 'unknown', purchaseReady: false });
        }
    } else if (candidates.size) {
        // Reuse the actual search offer/media/stock predicates, without HTTP or an unrelated global rebuild gate.
        const stages = catalog.pipeline(query.filters, resolved);
        stages[0].$match._id = { $in: [...candidates.keys()].map(oid) };
        const rows = await Product.aggregate(stages).option({ maxTimeMS: remaining(end), allowDiskUse: false });
        cards = new Map(rows.map((row) => [String(row._id), catalog.publicCard(row)]));
    }
    const ranked = [];
    for (const [key, card] of cards) {
        const candidate = candidates.get(key);
        const rank = relevance(anchor, candidate, mode, legacy, anchorPrice, card.offer?.unitPrice ?? card.price.min);
        if (rank.eligible) ranked.push({ card, candidate, rank });
    }
    let fallbackReason = null;
    if (!ranked.length && mode === 'related' && categoryPredicate) {
        mode = 'same_category';
        fallbackReason = 'NO_VERIFIED_RELATED_MATCH';
        for (const [key, card] of cards) {
            const candidate = candidates.get(key);
            const rank = relevance(anchor, candidate, mode, legacy, anchorPrice, card.offer?.unitPrice ?? card.price.min);
            if (rank.eligible) ranked.push({ card, candidate, rank });
        }
    }
    ranked.sort((a, b) => b.rank.coverage - a.rank.coverage || b.rank.score - a.rank.score || a.card.id.localeCompare(b.card.id));
    const selected = [];
    const deferred = [];
    const families = new Map();
    for (const row of ranked) {
        const family = row.candidate.modelNames?.[0] ? normalize(row.candidate.modelNames[0]) : null;
        if (family && (families.get(family) || 0) >= 2) { deferred.push(row); continue; }
        if (family) families.set(family, (families.get(family) || 0) + 1);
        selected.push(row);
    }
    const items = [...selected, ...deferred].slice(0, query.limit).map(({ card, rank }) => ({ ...card,
        reasonCodes: rank.reasons,
    }));
    if (!legacy && !await Product.exists({ ...publicV2, _id: anchor._id }).maxTimeMS(remaining(end))) error('PRODUCT_NOT_FOUND', 404);
    return { items, productId: query.productId, requestedMode, returnedMode: mode, placement: query.placement,
        heading: { same_brand: 'More from this brand', same_category: legacy ? 'More in this catalog group' : 'More in this category',
            related: 'Related products' }[mode], fallbackReason,
        meta: { requestId: randomUUID(), generatedAt: new Date().toISOString(), algorithmVersion: 'attributes-v1',
            source: legacy ? 'legacy_catalog' : 'variant_catalog', categoryBasis: legacy ? 'legacy_type' : 'canonical_category',
            availabilityVerified: !legacy, candidateCount: candidates.size, candidateLimit: MAX_CANDIDATES,
            retrievalQueries, globalRanking: false, action: items.length ? 'show' : 'hide',
            legacyNotice: legacy ? 'Catalog discovery only; size, color and inventory are not verified.' : null } };
}

module.exports = { products, parse, relevance };
