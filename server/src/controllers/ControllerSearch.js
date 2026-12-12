const { randomUUID } = require('node:crypto');
const search = require('../services/search');

const handle = (method) => async (req, res, next) => {
    try {
        const result = await search[method](req.query);
        result.meta.requestId = req.searchRequestId;
        const payload = JSON.stringify(result);
        if (Buffer.byteLength(payload) > 2 * 1024 * 1024) {
            const { SearchError } = require('../utils/search');
            throw new SearchError('SEARCH_RESPONSE_TOO_LARGE', 503);
        }
        res.set('Cache-Control', 'no-store').type('application/json').send(payload);
    } catch (error) {
        next(error);
    }
};

function requestIdentity(req, res, next) {
    req.searchRequestId = randomUUID();
    if (req.originalUrl.length > 8192) {
        return res.status(400).json({ error: { code: 'QUERY_TOO_LARGE', requestId: req.searchRequestId } });
    }
    next();
}
function errors(error, req, res, next) {
    if (res.headersSent) return next(error);
    const { SearchError } = require('../utils/search');
    const status = error instanceof SearchError ? error.status : 503;
    const code = error instanceof SearchError ? error.code
        : error.code === 50 ? 'SEARCH_TIMEOUT' : 'SEARCH_UNAVAILABLE';
    res.set('Cache-Control', 'no-store').status(status).json({ error: { code, requestId: req.searchRequestId } });
}

module.exports = { search: handle('search'), suggestions: handle('suggestions'),
    filterOptions: handle('filterOptions'), requestIdentity, errors };
