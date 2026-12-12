const { randomUUID } = require('node:crypto');
const recommendations = require('../services/recommendations');
const { SearchError } = require('../utils/search');

async function products(req, res, next) {
    try {
        const result = await recommendations.products(req.query);
        result.meta.requestId = req.recommendationRequestId;
        const payload = JSON.stringify(result);
        if (Buffer.byteLength(payload) > 2 * 1024 * 1024) throw new SearchError('RECOMMENDATION_RESPONSE_TOO_LARGE', 503);
        res.set('Cache-Control', 'no-store').type('application/json').send(payload);
    } catch (error) { next(error); }
}
function identify(req, res, next) {
    req.recommendationRequestId = randomUUID();
    if (req.originalUrl.length > 4096) return next(new SearchError('QUERY_TOO_LARGE'));
    next();
}
function errors(error, req, res, next) {
    if (res.headersSent) return next(error);
    res.set('Cache-Control', 'no-store').status(error instanceof SearchError ? error.status : 503)
        .json({ error: { code: error instanceof SearchError ? error.code
            : error.code === 50 ? 'RECOMMENDATION_TIMEOUT' : 'RECOMMENDATION_UNAVAILABLE',
        requestId: req.recommendationRequestId } });
}
module.exports = { products, identify, errors };
