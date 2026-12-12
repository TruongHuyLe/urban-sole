const express = require('express');
const { randomUUID } = require('node:crypto');
const { productDetails } = require('../services/catalog');
const { SearchError } = require('../utils/search');
const router = express.Router();

router.get('/products/:productId', async (req, res) => {
    const requestId = randomUUID();
    res.set('Cache-Control', 'no-store');
    try {
        if (Object.keys(req.query).length) throw new SearchError('UNKNOWN_PARAMETER');
        const product = await productDetails(req.params.productId);
        const payload = JSON.stringify({ product, meta: { requestId } });
        if (Buffer.byteLength(payload) > 2 * 1024 * 1024) throw new SearchError('CATALOG_RESPONSE_TOO_LARGE', 503);
        res.type('application/json').send(payload);
    } catch (error) {
        res.status(error instanceof SearchError ? error.status : 503).json({
            error: { code: error instanceof SearchError ? error.code : 'CATALOG_UNAVAILABLE', requestId },
        });
    }
});
module.exports = router;
