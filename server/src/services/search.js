const mongoose = require('mongoose');
const { randomUUID } = require('node:crypto');
const Product = require('../models/ModelProducts');
const Variant = require('../models/ModelProductVariant');
const Brand = require('../models/ModelBrand');
const Category = require('../models/ModelCategory');
const Color = require('../models/ModelColor');
const Chart = require('../models/ModelSizeChart');
const Balance = require('../models/ModelInventoryBalance');
const Media = require('../models/ModelMediaAsset');
const { SearchError, normalize, tokens, sku, parseQuery, tokenGroups, NORMALIZATION_VERSION,
    RANKING_VERSION, signCursor, readCursor } = require('../utils/search');

const LOCATION = process.env.SEARCH_LOCATION_ID || 'main';
const id = (value) => new mongoose.Types.ObjectId(value);
const publicMatch = { schemaVersion: 2, publicationState: 'published',
    searchNormalizationVersion: NORMALIZATION_VERSION, publishedAt: { $type: 'date' } };
const deadline = () => Date.now() + 8000;
function budget(end) {
    const remaining = end - Date.now();
    if (remaining <= 0) throw new SearchError('SEARCH_TIMEOUT', 503);
    return Math.min(remaining, 2000);
}
const aggregate = (model, pipeline, end) => model.aggregate(pipeline).option({ maxTimeMS: budget(end), allowDiskUse: false });
const lookupIds = (ids) => ids.map(id);

async function ensureReady(end) {
    const dirty = await Product.exists({ schemaVersion: 2, publicationState: 'published', $or: [
        { searchNormalizationVersion: { $ne: NORMALIZATION_VERSION } },
        { publishedAt: { $not: { $type: 'date' } } },
    ] }).maxTimeMS(budget(end));
    // ponytail: pause discovery during a dirty published refresh; use synchronous guarded refresh if write volume warrants it.
    if (dirty) throw new SearchError('SEARCH_INDEX_NOT_READY', 503);
}

async function resolve(query, end) {
    for (const [field, model] of [['brandId', Brand], ['brandLineId', Brand], ['categoryId', Category], ['colorId', Color]]) {
        if (!query[field].length) continue;
        const rows = await model.find({ _id: { $in: lookupIds(query[field]) },
            ...(model === Color ? {} : { status: 'active' }) }).maxTimeMS(budget(end)).lean();
        if (rows.length !== query[field].length) throw new SearchError(`UNKNOWN_${field}`);
        if (field === 'brandId' && rows.some((row) => row.parentId)) throw new SearchError('ROOT_BRAND_REQUIRED');
        if (field === 'brandLineId') {
            if (rows.some((row) => !row.parentId || (query.brandId.length && !query.brandId.includes(String(row.parentId))))) {
                throw new SearchError('INCOMPATIBLE_BRAND_LINE');
            }
        }
    }
    let categoryIds = [];
    let sizeSelectionIds = query.sizeOptionId;
    if (query.categoryId.length) {
        const descendants = await Category.find({ status: 'active', $or: [
            { _id: { $in: lookupIds(query.categoryId) } }, { ancestorIds: { $in: lookupIds(query.categoryId) } },
        ] }).select('_id').limit(501).maxTimeMS(budget(end)).lean();
        if (descendants.length > 500) throw new SearchError('CATEGORY_SCOPE_TOO_BROAD');
        categoryIds = descendants.map((row) => row._id);
    }
    if (query.sizeOptionId.length) {
        const entries = await aggregate(Chart, [{ $match: { status: 'published', 'entries._id': { $in: lookupIds(query.sizeOptionId) } } },
            { $unwind: '$entries' }, { $match: { 'entries._id': { $in: lookupIds(query.sizeOptionId) } } },
            { $group: { _id: '$entries._id', occurrences: { $sum: 1 } } }], end);
        if (entries.length !== query.sizeOptionId.length || entries.some((row) => row.occurrences !== 1)) {
            throw new SearchError('UNKNOWN_OR_AMBIGUOUS_SIZE');
        }
    }
    if (query.sizeSystem) {
        const entries = await aggregate(Chart, [{ $match: { status: 'published',
            [`entries.labels.${query.sizeSystem}`]: { $in: query.sizeLabel } } }, { $unwind: '$entries' },
        { $match: { [`entries.labels.${query.sizeSystem}`]: { $in: query.sizeLabel } } },
        { $project: { entryId: '$entries._id', label: `$entries.labels.${query.sizeSystem}` } }, { $limit: 501 }], end);
        if (entries.length > 500) throw new SearchError('SIZE_SCOPE_TOO_BROAD');
        if (query.sizeLabel.some((label) => !entries.some((entry) => entry.label === label))) throw new SearchError('UNKNOWN_SIZE_LABEL');
        sizeSelectionIds = entries.map((entry) => String(entry.entryId));
    }
    if (query.activity.length) {
        const activities = await aggregate(Product, [{ $match: { ...publicMatch, activities: { $in: query.activity } } },
            { $unwind: '$activities' }, { $match: { activities: { $in: query.activity } } },
            { $group: { _id: '$activities' } }], end);
        if (activities.length !== query.activity.length) throw new SearchError('UNKNOWN_ACTIVITY');
    }
    let exactVariant = null;
    const candidateSku = query.sku || sku(query.q);
    if (candidateSku) {
        const variant = await Variant.findOne({ skuNormalized: candidateSku, status: 'active' })
            .select('_id productId').maxTimeMS(budget(end)).lean();
        if (variant && await Product.exists({ ...publicMatch, _id: variant.productId }).maxTimeMS(budget(end))) exactVariant = variant;
    }
    return { categoryIds, sizeSelectionIds, exactVariant, strictSku: !!query.sku };
}

function rankStages(query, resolved) {
    if (resolved.exactVariant) return [{ $set: { _tier: 0, _score: 0 } }];
    const words = tokens(query.q);
    if (!words.length) return [{ $set: { _tier: 0, _score: 0 } }];
    const groups = tokenGroups(words);
    const normalizedQuery = words.join(' ');
    const literalName = { $setIsSubset: [words, { $setUnion: ['$nameTokens', '$modelTokens'] }] };
    const literalAll = { $setIsSubset: [words, '$searchTokens'] };
    const fields = [['nameTokens', 8], ['modelTokens', 6], ['brandTokens', 4], ['activityTokens', 3], ['tagTokens', 1]];
    return [{ $set: {
        _tier: { $switch: { branches: [
            { case: { $or: [{ $eq: ['$nameNormalized', normalizedQuery] },
                { $in: [normalizedQuery, '$modelNamesNormalized'] }] }, then: 1 },
            { case: literalName, then: 2 }, { case: literalAll, then: 3 },
        ], default: 4 } },
        _score: { $add: groups.map((group) => ({ $switch: {
            branches: fields.map(([field, score]) => ({ case: {
                $gt: [{ $size: { $setIntersection: [group, `$${field}`] } }, 0],
            }, then: score })), default: 0,
        } })) },
    } }];
}

function pipeline(query, resolved, omit = '') {
    const match = { ...publicMatch };
    if (resolved.exactVariant) match._id = resolved.exactVariant.productId;
    else if (resolved.strictSku) match._id = null;
    else if (query.q) match.$and = tokenGroups(tokens(query.q)).map((group) => ({ searchTokens: { $in: group } }));
    if (query.brandId.length && omit !== 'brand') match.brandId = { $in: lookupIds(query.brandId) };
    if (query.brandLineId.length) match.brandLineId = { $in: lookupIds(query.brandLineId) };
    if (query.categoryId.length && omit !== 'category') match.categoryIds = { $in: resolved.categoryIds };
    if (query.activity.length && omit !== 'activity') match.activities = { $in: query.activity };
    if (query.audience.length && omit !== 'audience') {
        const audiences = [...query.audience];
        if (audiences.includes('men') || audiences.includes('women')) audiences.push('unisex');
        match.audiences = { $in: audiences };
    }
    const offersMatch = { status: 'active', currency: 'VND', unitPrice: { $gte: 0, $lte: Number.MAX_SAFE_INTEGER } };
    if (resolved.exactVariant) offersMatch._id = resolved.exactVariant._id;
    if (omit !== 'price') {
        if (query.minPrice != null) offersMatch.unitPrice.$gte = query.minPrice;
        if (query.maxPrice != null) offersMatch.unitPrice.$lte = query.maxPrice;
    }
    if (query.sizeOptionId.length && omit !== 'size') offersMatch.sizeOptionId = { $in: lookupIds(query.sizeOptionId) };
    const imageCandidates = {
        $map: {
            input: { $filter: { input: '$$gallery', as: 'image', cond: { $or: [
                { $eq: ['$$image.colorwayId', '$colorwayId'] },
                { $eq: [{ $ifNull: ['$$image.colorwayId', null] }, null] },
            ] } } }, as: 'image', in: { $mergeObjects: ['$$image', {
                _scope: { $cond: [{ $eq: ['$$image.colorwayId', '$colorwayId'] }, 0, 1] },
                _role: { $cond: [{ $eq: ['$$image.role', 'hero'] }, 0, 1] },
            }] },
        },
    };
    const offerStages = [
        { $match: { ...offersMatch, $expr: { $and: [
            { $eq: ['$productId', '$$productId'] }, { $eq: ['$sizeChartId', '$$chartId'] },
            { $eq: ['$unitPrice', { $trunc: '$unitPrice' }] },
        ] } } },
        { $set: { _colorway: { $first: { $filter: { input: '$$colorways', as: 'colorway', cond: { $eq: ['$$colorway._id', '$colorwayId'] } } } } } },
        { $match: { '_colorway._id': { $exists: true }, ...(query.colorId.length && omit !== 'color'
            ? { '_colorway.colorIds': { $in: lookupIds(query.colorId) } } : {}) } },
        { $lookup: { from: Chart.collection.name, let: { chartId: '$sizeChartId', optionId: '$sizeOptionId' }, pipeline: [
            { $match: { status: 'published', $expr: { $eq: ['$_id', '$$chartId'] } } },
            { $unwind: '$entries' }, { $match: { $expr: { $eq: ['$entries._id', '$$optionId'] },
                ...(query.sizeSystem && omit !== 'size' ? { [`entries.labels.${query.sizeSystem}`]: { $in: query.sizeLabel } } : {}) } },
            { $project: { _id: 1 } },
        ], as: '_chart' } },
        { $match: { '_chart.0': { $exists: true } } },
        { $lookup: { from: Balance.collection.name, localField: '_id', foreignField: 'variantId',
            pipeline: [{ $match: { locationId: LOCATION } }, { $project: { onHand: 1, reserved: 1, salesHold: 1 } }], as: '_balances' } },
        { $set: { _balance: { $first: '$_balances' } } },
        { $set: { _known: { $and: [{ $eq: [{ $size: '$_balances' }, 1] },
            { $isNumber: '$_balance.onHand' }, { $isNumber: '$_balance.reserved' },
            { $lte: ['$_balance.onHand', Number.MAX_SAFE_INTEGER] },
            ...['onHand', 'reserved'].map((field) => ({ $eq: [`$_balance.${field}`,
                { $trunc: { $cond: [{ $isNumber: `$_balance.${field}` }, `$_balance.${field}`, -1] } }] })),
            { $gte: ['$_balance.reserved', 0] }, { $lte: ['$_balance.reserved', '$_balance.onHand'] }] },
        _image: { $first: { $sortArray: { input: imageCandidates, sortBy: { _scope: 1, _role: 1, order: 1, _id: 1 } } } } } },
        { $set: { _inStock: { $and: ['$_known', { $ne: ['$_balance.salesHold', true] },
            { $gt: ['$_balance.onHand', '$_balance.reserved'] }] } } },
        { $match: { '_image.assetId': { $exists: true }, ...(query.availability === 'in_stock' ? { _inStock: true } : {}) } },
        { $project: { _id: 1, colorwayId: 1, sizeOptionId: 1, sizeChartId: 1, unitPrice: 1, currency: 1, sku: 1,
            _inStock: 1, _image: 1, _colorIds: '$_colorway.colorIds',
            availability: { $cond: ['$_inStock', 'in_stock', { $cond: ['$_known', 'unavailable', 'unknown'] }] } } },
    ];
    return [
        { $match: match }, ...rankStages(query, resolved),
        { $lookup: { from: Brand.collection.name, localField: 'brandId', foreignField: '_id',
            pipeline: [{ $match: { status: 'active', parentId: null } }, { $project: { label: 1, key: 1 } }], as: '_brand' } },
        { $match: { '_brand.0': { $exists: true } } },
        { $lookup: { from: Category.collection.name, localField: 'categoryIds', foreignField: '_id',
            pipeline: [{ $match: { status: 'active' } }, { $project: { ancestorIds: 1 } }], as: '_categories' } },
        { $lookup: { from: Media.collection.name, localField: 'gallery.assetId', foreignField: '_id',
            pipeline: [{ $match: { status: 'ready', width: { $gt: 0 }, height: { $gt: 0 } } },
                { $project: { storageKey: 1, width: 1, height: 1 } }], as: '_assets' } },
        { $set: { _readyGallery: { $filter: { input: { $ifNull: ['$gallery', []] }, as: 'image', cond: {
            $in: ['$$image.assetId', '$_assets._id'],
        } } } } },
        { $lookup: { from: Variant.collection.name,
            let: { productId: '$_id', chartId: '$sizeChartId', colorways: { $ifNull: ['$colorways', []] }, gallery: '$_readyGallery' },
            pipeline: offerStages, as: '_offers' } },
        { $match: { '_offers.0': { $exists: true } } },
        { $set: { priceMin: { $min: '$_offers.unitPrice' }, priceMax: { $max: '$_offers.unitPrice' },
            _offer: { $first: { $sortArray: { input: '$_offers', sortBy: { _inStock: -1, unitPrice: 1, _id: 1 } } } },
            _categoryScopes: { $reduce: { input: '$_categories', initialValue: [],
                in: { $setUnion: ['$$value', ['$$this._id'], '$$this.ancestorIds'] } } } } },
    ];
}

const sorts = {
    relevance: { _tier: 1, _score: -1, nameSortKey: 1, _id: 1 },
    name_asc: { nameSortKey: 1, _id: 1 }, price_asc: { priceMin: 1, _id: 1 },
    price_desc: { priceMax: -1, _id: 1 }, newest: { publishedAt: -1, _id: -1 },
};
function cursorMatch(sort, tuple) {
    const keys = Object.keys(sort);
    if (!tuple) return {};
    if (tuple.length !== keys.length) throw new SearchError('INVALID_CURSOR');
    const decoded = tuple.map((value, index) => keys[index] === '_id' ? id(value)
        : keys[index] === 'publishedAt' ? new Date(value) : value);
    return { $or: keys.map((key, index) => Object.fromEntries([
        ...keys.slice(0, index).map((prior, position) => [prior, decoded[position]]),
        [key, { [sort[key] === 1 ? '$gt' : '$lt']: decoded[index] }],
    ])) };
}
function publicCard(row) {
    const offer = row._offer;
    const asset = row._assets.find((item) => String(item._id) === String(offer._image.assetId));
    if (asset.storageKey.split('/').some((part) => !part || part === '.' || part === '..')) {
        throw new SearchError('INVALID_PUBLIC_MEDIA', 503);
    }
    const mediaBase = (process.env.SEARCH_MEDIA_BASE_URL || '/uploads').replace(/\/$/, '');
    return { id: String(row._id), name: row.name, slug: row.slug,
        href: `/product/${row._id}/${encodeURIComponent(row.slug || '')}`,
        brand: { id: String(row.brandId), label: row._brand[0].label },
        image: { url: `${mediaBase}/${asset.storageKey.split('/').map(encodeURIComponent).join('/')}`,
            width: asset.width, height: asset.height, alt: offer._image.alt },
        price: { min: row.priceMin, max: row.priceMax, currency: 'VND' },
        offer: { variantId: String(offer._id), colorwayId: String(offer.colorwayId), sizeOptionId: String(offer.sizeOptionId),
            sizeChartId: String(offer.sizeChartId), unitPrice: offer.unitPrice, currency: offer.currency, availability: offer.availability },
    };
}

async function facet(query, resolved, name, end) {
    const stages = pipeline(query, resolved, name);
    if (name === 'price') {
        const [range] = await aggregate(Product, [...stages, { $group: { _id: null,
            min: { $min: '$priceMin' }, max: { $max: '$priceMax' }, productCount: { $sum: 1 } } }], end);
        return { range: range ? { min: range.min, max: range.max } : null,
            selected: { min: query.minPrice ?? null, max: query.maxPrice ?? null },
            productCount: range?.productCount || 0, selfExcluding: true, relation: 'exact_observed' };
    }
    const expressions = {
        brand: ['$brandId'], category: '$_categoryScopes', audience: { $setUnion: [
            { $ifNull: ['$audiences', []] }, { $cond: [{ $in: ['unisex', { $ifNull: ['$audiences', []] }] }, ['men', 'women'], []] },
        ] },
        activity: { $ifNull: ['$activities', []] }, size: { $setUnion: ['$_offers.sizeOptionId', []] },
        color: { $reduce: { input: '$_offers', initialValue: [], in: { $setUnion: ['$$value', '$$this._colorIds'] } } },
    };
    const rows = await aggregate(Product, [...stages,
        { $project: { values: { $setUnion: [expressions[name], []] } } }, { $unwind: '$values' },
        { $group: { _id: '$values', count: { $sum: 1 } } }, { $sort: { _id: 1 } }, { $limit: 501 }], end);
    if (rows.length > 500) throw new SearchError('FACET_VOCABULARY_TOO_LARGE', 503);
    const selections = { brand: query.brandId, category: query.categoryId, color: query.colorId,
        size: resolved.sizeSelectionIds, audience: query.audience, activity: query.activity }[name];
    const buckets = new Map(rows.map((row) => [String(row._id), { value: String(row._id), count: row.count }]));
    for (const value of selections) if (!buckets.has(value)) buckets.set(value, { value, count: 0 });
    let labels;
    if (['brand', 'category', 'color'].includes(name)) {
        const model = { brand: Brand, category: Category, color: Color }[name];
        labels = await model.find({ _id: { $in: [...buckets.keys()].map(id) },
            ...(name === 'color' ? {} : { status: 'active' }) }).select('_id label').maxTimeMS(budget(end)).lean();
    } else if (name === 'size') {
        labels = await aggregate(Chart, [{ $match: { status: 'published', 'entries._id': { $in: [...buckets.keys()].map(id) } } },
            { $unwind: '$entries' }, { $match: { 'entries._id': { $in: [...buckets.keys()].map(id) } } },
            { $project: { _id: '$entries._id', label: '$entries.label', chartId: '$_id' } }], end);
    } else labels = [...buckets.keys()].map((value) => ({ _id: value, label: value }));
    const labelMap = new Map(labels.map((entry) => [String(entry._id), entry]));
    return { buckets: [...buckets.values()].filter((bucket) => labelMap.has(bucket.value)).map((bucket) => ({
        ...bucket, label: labelMap.get(bucket.value).label, chartId: labelMap.get(bucket.value).chartId,
        selected: selections.includes(bucket.value),
    })),
        selfExcluding: true, relation: 'exact_observed', countBasis: 'distinct_products' };
}

async function search(rawQuery) {
    const query = parseQuery(rawQuery);
    const tuple = readCursor(query);
    const end = deadline();
    await ensureReady(end);
    const resolved = await resolve(query, end);
    const sort = sorts[query.sort];
    const branches = { items: [{ $match: cursorMatch(sort, tuple) }, { $sort: sort }, { $limit: query.limit + 1 },
        { $project: { name: 1, slug: 1, brandId: 1, _brand: 1, _assets: 1, _offer: 1,
            priceMin: 1, priceMax: 1, publishedAt: 1, nameSortKey: 1, _tier: 1, _score: 1 } }] };
    if (query.includeTotal) branches.total = [{ $count: 'value' }];
    const [result] = await aggregate(Product, [...pipeline(query, resolved), { $facet: branches }], end);
    const hasNext = result.items.length > query.limit;
    const page = result.items.slice(0, query.limit);
    const last = page.at(-1);
    const facets = {};
    for (let index = 0; index < query.facets.length; index += 2) {
        await Promise.all(query.facets.slice(index, index + 2).map(async (name) => { facets[name] = await facet(query, resolved, name, end); }));
    }
    return { items: page.map(publicCard), appliedQuery: { ...query, cursor: undefined,
        mode: resolved.exactVariant || query.sku ? 'exact_sku' : query.q ? 'keyword' : 'browse' },
    pagination: { returned: page.length, hasNext,
        nextCursor: hasNext ? signCursor(query, Object.keys(sort).map((key) => last[key])) : null },
    total: query.includeTotal ? { value: result.total[0]?.value || 0, relation: 'exact_observed', readBasis: 'source_query' } : null,
    facets, meta: { requestId: randomUUID(), generatedAt: new Date().toISOString(),
        normalizationVersion: NORMALIZATION_VERSION, rankingVersion: RANKING_VERSION, taxonomyRevision: 'source_live',
        availabilityObservation: 'source_live', snapshot: false,
        capabilities: { sale: false, minRating: false, typoCorrection: false, synonyms: false },
        facetReadBasis: 'independent_source_queries' } };
}

async function suggestions(rawQuery) {
    if (Object.keys(rawQuery).some((key) => !['q', 'limit'].includes(key))) throw new SearchError('UNKNOWN_PARAMETER');
    if (typeof rawQuery.q !== 'string' || rawQuery.q.length > 100) throw new SearchError('INVALID_QUERY');
    const prefix = normalize(rawQuery.q);
    if (prefix.length < 2) throw new SearchError('INVALID_QUERY');
    const limit = rawQuery.limit == null ? 8 : Number(rawQuery.limit);
    if (typeof rawQuery.limit === 'object' || !Number.isInteger(limit) || limit < 1 || limit > 8) throw new SearchError('INVALID_LIMIT');
    const regex = new RegExp(`^${prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`);
    const end = deadline();
    await ensureReady(end);
    const rows = await Promise.all([
        Product.find({ ...publicMatch, nameSortKey: regex }).select('_id name nameSortKey slug')
            .sort({ nameSortKey: 1, _id: 1 }).limit(8).maxTimeMS(budget(end)).lean(),
        Brand.find({ status: 'active', labelNormalized: regex }).select('_id label labelNormalized parentId')
            .sort({ labelNormalized: 1, _id: 1 }).limit(8).maxTimeMS(budget(end)).lean(),
        Category.find({ status: 'active', labelNormalized: regex }).select('_id label labelNormalized')
            .sort({ labelNormalized: 1, _id: 1 }).limit(8).maxTimeMS(budget(end)).lean(),
    ]);
    const items = rows.flatMap((group, index) => group.map((row) => ({
        type: ['product', 'brand', 'category'][index], id: String(row._id), label: row.name || row.label,
        href: index === 0 ? `/product/${row._id}/${encodeURIComponent(row.slug || '')}`
            : `/category?${index === 1 && row.parentId ? 'brandLineId' : index === 1 ? 'brandId' : 'categoryId'}=${row._id}`,
        sortKey: row.nameSortKey || row.labelNormalized,
    })));
    items.sort((a, b) => a.type.localeCompare(b.type) || a.sortKey.localeCompare(b.sortKey) || a.id.localeCompare(b.id));
    return { items: items.slice(0, limit).map(({ sortKey, ...item }) => item), meta: {
        requestId: randomUUID(), generatedAt: new Date().toISOString(), exhaustive: false,
    } };
}

async function filterOptions(rawQuery) {
    if (Object.keys(rawQuery).length) throw new SearchError('UNKNOWN_PARAMETER');
    const end = deadline();
    await ensureReady(end);
    const [brands, categories, colors, charts, activities] = await Promise.all([
        Brand.find({ status: 'active' }).select('_id label parentId').sort({ labelNormalized: 1, _id: 1 }).limit(501).maxTimeMS(budget(end)).lean(),
        Category.find({ status: 'active' }).select('_id label parentId').sort({ sortOrder: 1, _id: 1 }).limit(501).maxTimeMS(budget(end)).lean(),
        Color.find().select('_id label swatch').sort({ key: 1 }).limit(501).maxTimeMS(budget(end)).lean(),
        Chart.find({ status: 'published' }).select('_id key revision entries').sort({ _id: 1 }).limit(101).maxTimeMS(budget(end)).lean(),
        aggregate(Product, [{ $match: publicMatch }, { $unwind: '$activities' },
            { $group: { _id: '$activities' } }, { $sort: { _id: 1 } }, { $limit: 501 }], end),
    ]);
    if (brands.length > 500 || categories.length > 500 || colors.length > 500 || charts.length > 100 || activities.length > 500) {
        throw new SearchError('FILTER_VOCABULARY_TOO_LARGE', 503);
    }
    return { brands, categories, colors, sizeCharts: charts, activities: activities.map((row) => row._id),
        audiences: ['men', 'women', 'unisex', 'kids'], sizeSystems: ['eu', 'uk', 'us'],
        meta: { requestId: randomUUID(), generatedAt: new Date().toISOString(), normalizationVersion: NORMALIZATION_VERSION,
            taxonomyRevision: 'source_live', sale: false, minRating: false, audienceRule: 'men_or_women_include_unisex; kids_do_not' } };
}

module.exports = { search, suggestions, filterOptions, pipeline, publicCard, resolve };
