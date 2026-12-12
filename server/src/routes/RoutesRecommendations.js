const express = require('express');
const controller = require('../controllers/ControllerRecommendations');
const router = express.Router();
let windowStart = Date.now();
const requests = new Map();
router.use(controller.identify);
router.use((req, res, next) => {
    const now = Date.now();
    if (now - windowStart >= 60000) { requests.clear(); windowStart = now; }
    const count = requests.get(req.ip) || 0;
    // ponytail: bounded per-process quota; use the deployment gateway for a shared multi-replica limit.
    if (count >= 120 || (!requests.has(req.ip) && requests.size >= 10000)) {
        return res.set('Retry-After', String(Math.max(1, Math.ceil((windowStart + 60000 - now) / 1000))))
            .status(429).json({ error: { code: 'RECOMMENDATION_RATE_LIMITED', requestId: req.recommendationRequestId } });
    }
    requests.set(req.ip, count + 1);
    next();
});
router.get('/products', controller.products);
router.use(controller.errors);
module.exports = router;
