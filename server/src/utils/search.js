const { createHash, createHmac, randomBytes, timingSafeEqual } = require('node:crypto');

const NORMALIZATION_VERSION = 1;
const RANKING_VERSION = 1;
// No merchandising synonyms have been approved yet. Add reviewed single-token entries with a version change.
const SYNONYMS = Object.freeze({});
const cursorSecret = process.env.SEARCH_CURSOR_SECRET || randomBytes(32).toString('hex');
const dimensions = ['brandId', 'brandLineId', 'categoryId', 'audience', 'activity', 'colorId', 'sizeOptionId', 'sizeLabel'];
const facetNames = ['brand', 'category', 'color', 'size', 'price', 'audience', 'activity'];

class SearchError extends Error {
    constructor(code, status = 400) {
        super(code);
        this.code = code;
        this.status = status;
    }
}
const invalid = (code) => { throw new SearchError(code); };
function normalize(value) {
    return String(value || '').normalize('NFKD').toLowerCase().replace(/đ/g, 'd')
        .replace(/\p{M}/gu, '').replace(/[^a-z0-9]+/g, ' ').trim().replace(/\s+/g, ' ');
}
const tokens = (value) => [...new Set(normalize(value).split(' ').filter(Boolean))];
function sku(value) {
    if (typeof value !== 'string' || !/^[a-z0-9][a-z0-9_-]{2,63}$/i.test(value.trim())) return null;
    return value.trim().toUpperCase();
}
function deriveFields(product) {
    const nameNormalized = normalize(product.name);
    const modelNamesNormalized = [...new Set((product.modelNames || []).map(normalize).filter(Boolean))];
    const fields = {
        nameNormalized, nameSortKey: nameNormalized, modelNamesNormalized,
        nameTokens: tokens(product.name), modelTokens: tokens(modelNamesNormalized.join(' ')),
        brandTokens: tokens(product.brand), activityTokens: tokens((product.activities || []).join(' ')),
        tagTokens: tokens((product.tags || []).join(' ')),
    };
    fields.searchTokens = [...new Set(['nameTokens', 'modelTokens', 'brandTokens', 'activityTokens', 'tagTokens']
        .flatMap((field) => fields[field]))];
    if (!nameNormalized || fields.searchTokens.length > 128) invalid('INVALID_SEARCH_CONTENT');
    return { ...fields, searchNormalizationVersion: NORMALIZATION_VERSION };
}
function scalar(query, key, max = 100) {
    const value = query[key];
    if (value == null) return undefined;
    if (typeof value !== 'string' || value.length > max) invalid(`INVALID_${key}`);
    return value.trim();
}
function values(query, key) {
    if (query[key] == null) return [];
    const result = Array.isArray(query[key]) ? query[key] : [query[key]];
    if (result.length > 10 || result.some((value) => typeof value !== 'string' || !value.trim() || value.length > 100)) {
        invalid(`INVALID_${key}`);
    }
    return [...new Set(result.map((value) => value.trim()))].sort();
}
function parseQuery(query) {
    const allowed = new Set(['q', 'sku', ...dimensions, 'sizeSystem', 'minPrice', 'maxPrice', 'availability',
        'sort', 'limit', 'cursor', 'facets', 'includeTotal']);
    if (!query || Object.keys(query).some((key) => !allowed.has(key))) invalid('UNKNOWN_PARAMETER');
    const q = scalar(query, 'q') || '';
    const exactSku = scalar(query, 'sku', 64);
    if (q && exactSku) invalid('AMBIGUOUS_QUERY');
    if (q && (q.length < 2 || !normalize(q) || tokens(q).length > 10)) invalid('INVALID_QUERY');
    if (exactSku && !sku(exactSku)) invalid('INVALID_SKU');
    const parsed = { q, sku: exactSku ? sku(exactSku) : '', ...Object.fromEntries(dimensions.map((key) => [key, values(query, key)])) };
    if (dimensions.reduce((sum, key) => sum + parsed[key].length, 0) > 40) invalid('TOO_MANY_SELECTIONS');
    for (const key of ['brandId', 'brandLineId', 'categoryId', 'colorId', 'sizeOptionId']) {
        if (parsed[key].some((value) => !/^[a-f0-9]{24}$/i.test(value))) invalid(`INVALID_${key}`);
        parsed[key] = [...new Set(parsed[key].map((value) => value.toLowerCase()))].sort();
    }
    if (parsed.audience.some((value) => !['men', 'women', 'unisex', 'kids'].includes(value))) invalid('INVALID_AUDIENCE');
    if (parsed.activity.some((value) => !/^[a-z0-9][a-z0-9_-]{0,63}$/.test(value))) invalid('INVALID_ACTIVITY');
    parsed.sizeSystem = scalar(query, 'sizeSystem', 2);
    if (parsed.sizeSystem && !['eu', 'uk', 'us'].includes(parsed.sizeSystem)) invalid('INVALID_SIZE_SYSTEM');
    if (!!parsed.sizeSystem !== !!parsed.sizeLabel.length || (parsed.sizeOptionId.length && parsed.sizeSystem)) invalid('INVALID_SIZE_MODE');
    for (const key of ['minPrice', 'maxPrice', 'limit']) {
        const value = scalar(query, key, 16);
        if (value != null && (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)))) invalid(`INVALID_${key}`);
        parsed[key] = value == null ? undefined : Number(value);
    }
    if (parsed.minPrice != null && parsed.maxPrice != null && parsed.minPrice > parsed.maxPrice) invalid('INVALID_PRICE_RANGE');
    parsed.limit ??= 12;
    if (parsed.limit < 1 || parsed.limit > 48) invalid('INVALID_LIMIT');
    parsed.availability = scalar(query, 'availability', 10) || 'any';
    if (!['any', 'in_stock'].includes(parsed.availability)) invalid('INVALID_AVAILABILITY');
    parsed.sort = scalar(query, 'sort', 16) || (q || exactSku ? 'relevance' : 'newest');
    if (!['relevance', 'name_asc', 'price_asc', 'price_desc', 'newest'].includes(parsed.sort)
        || (parsed.sort === 'relevance' && !q && !exactSku)) invalid('INVALID_SORT');
    parsed.facets = values(query, 'facets');
    if (parsed.facets.length > 4 || parsed.facets.some((value) => !facetNames.includes(value))) invalid('INVALID_FACETS');
    const includeTotal = scalar(query, 'includeTotal', 5) || 'true';
    if (!['true', 'false'].includes(includeTotal)) invalid('INVALID_TOTAL');
    parsed.includeTotal = includeTotal === 'true';
    parsed.cursor = scalar(query, 'cursor', 4096);
    return parsed;
}
function queryHash(query) {
    return createHash('sha256').update(JSON.stringify({ ...query, cursor: undefined,
        normalization: NORMALIZATION_VERSION, ranking: RANKING_VERSION })).digest('hex');
}
function signCursor(query, tuple) {
    const payload = Buffer.from(JSON.stringify({ hash: queryHash(query), tuple, expires: Date.now() + 15 * 60000,
        normalization: NORMALIZATION_VERSION, ranking: RANKING_VERSION })).toString('base64url');
    return `${payload}.${createHmac('sha256', cursorSecret).update(payload).digest('base64url')}`;
}
function readCursor(query) {
    if (!query.cursor) return null;
    try {
        const [payload, signature, extra] = query.cursor.split('.');
        if (!payload || !signature || extra) invalid('INVALID_CURSOR');
        const actual = Buffer.from(signature, 'base64url');
        const expected = createHmac('sha256', cursorSecret).update(payload).digest();
        if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) invalid('INVALID_CURSOR');
        const data = JSON.parse(Buffer.from(payload, 'base64url').toString());
        if (data.normalization !== NORMALIZATION_VERSION || data.ranking !== RANKING_VERSION) throw new SearchError('OBSOLETE_CURSOR', 409);
        if (data.expires < Date.now()) invalid('EXPIRED_CURSOR');
        if (data.hash !== queryHash(query) || !Array.isArray(data.tuple)) invalid('MISMATCHED_CURSOR');
        return data.tuple;
    } catch (error) {
        if (error instanceof SearchError) throw error;
        invalid('INVALID_CURSOR');
    }
}
function tokenGroups(queryTokens, synonyms = SYNONYMS) {
    return queryTokens.map((token) => [token, ...(synonyms[token] || []).slice(0, 3)]);
}

module.exports = { SearchError, NORMALIZATION_VERSION, RANKING_VERSION, normalize, tokens, sku,
    deriveFields, parseQuery, signCursor, readCursor, tokenGroups };
