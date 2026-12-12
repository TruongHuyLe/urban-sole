const express = require('express');
const controller = require('../controllers/ControllerSearch');
const router = express.Router();
let windowStart = Date.now();
const requests = new Map();

router.use(controller.requestIdentity);
router.use((req, res, next) => {
    const now = Date.now();
    if (now - windowStart >= 60000) { requests.clear(); windowStart = now; }
    const count = requests.get(req.ip) || 0;
    // ponytail: per-process fixed window; use the deployment gateway when multiple replicas need one shared quota.
    if (count >= 120 || (!requests.has(req.ip) && requests.size >= 10000)) {
        return res.set('Retry-After', String(Math.max(1, Math.ceil((windowStart + 60000 - now) / 1000))))
            .status(429).json({ error: { code: 'SEARCH_RATE_LIMITED', requestId: req.searchRequestId } });
    }
    requests.set(req.ip, count + 1);
    next();
});
router.get('/search', controller.search);
router.get('/suggestions', controller.suggestions);
router.get('/filter-options', controller.filterOptions);
router.use(controller.errors);

module.exports = router;
