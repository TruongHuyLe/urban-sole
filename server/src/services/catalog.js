const mongoose = require('mongoose');
const Product = require('../models/ModelProducts');
const Color = require('../models/ModelColor');
const Chart = require('../models/ModelSizeChart');
const Media = require('../models/ModelMediaAsset');
const { pipeline } = require('./search');
const { parseQuery, SearchError } = require('../utils/search');

function imageUrl(key) {
    if (typeof key !== 'string' || !key.trim()) return null;
    const parts = key.split(/[\\/]/);
    if (parts.some((part) => !part || part === '.' || part === '..')) return null;
    return `${(process.env.SEARCH_MEDIA_BASE_URL || '/uploads').replace(/\/$/, '')}/${parts.map(encodeURIComponent).join('/')}`;
}
const plainDescription = (value) => (typeof value === 'string' ? value : '').replace(/<\/(p|li|h[1-6]|div)>|<br\s*\/?\s*>/gi, '\n')
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<[^>]*>/g, '').replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').trim();

async function productDetails(productId) {
    if (typeof productId !== 'string' || !/^[a-f0-9]{24}$/i.test(productId)) throw new SearchError('INVALID_PRODUCT_ID');
    const product = await Product.findOne({ _id: productId, $or: [
        { schemaVersion: 2, publicationState: 'published' },
        { $and: [{ $or: [{ schemaVersion: 1 }, { schemaVersion: { $exists: false } }] },
            { publicationState: { $in: [null, 'published'] } }] },
    ] }).select('name slug brand description price img schemaVersion publicationState colorways gallery sizeChartId')
        .maxTimeMS(2000).lean();
    if (!product) throw new SearchError('PRODUCT_NOT_FOUND', 404);
    const result = {
        id: String(product._id), name: product.name, slug: product.slug, brand: product.brand || 'Urban Sole',
        descriptionText: plainDescription(product.description), gallery: [], colorways: [],
        price: null, availability: 'unknown', source: product.schemaVersion === 2 ? 'variant_catalog' : 'legacy_catalog',
        // Unverified records remain discovery-only; actual in-stock offers may use the verified cart path.
        purchaseEnabled: false, purchaseMessage: 'Đặt mua trực tuyến hiện chưa khả dụng cho sản phẩm này.',
        observedAt: new Date().toISOString(),
    };
    if (product.schemaVersion !== 2) {
        result.gallery = (product.img || []).slice(0, 30).flatMap((key, index) => {
            const url = imageUrl(key);
            return url ? [{ id: `legacy-${index}`, url, alt: `${product.name} — ảnh ${index + 1}`, width: null, height: null }] : [];
        });
        if (Number.isSafeInteger(product.price) && product.price >= 0) result.price = { min: product.price, max: product.price, currency: 'VND' };
        return result;
    }
    const query = parseQuery({ availability: 'any', includeTotal: 'false' });
    const stages = pipeline(query, { exactVariant: null, strictSku: false, categoryIds: [] });
    stages[0].$match._id = new mongoose.Types.ObjectId(productId);
    // PDP eligibility depends on source offers, not whether unrelated keyword fields were rebuilt.
    delete stages[0].$match.searchNormalizationVersion;
    const rows = await Product.aggregate(stages).option({ maxTimeMS: 3000, allowDiskUse: false });
    const row = rows[0];
    const [assets, colors, chart] = await Promise.all([
        Media.find({ _id: { $in: (product.gallery || []).map((placement) => placement.assetId) }, status: 'ready' })
            .select('storageKey width height').maxTimeMS(2000).lean(),
        Color.find({ _id: { $in: (product.colorways || []).flatMap((colorway) => colorway.colorIds) } })
            .select('label swatch').maxTimeMS(2000).lean(),
        Chart.findOne({ _id: product.sizeChartId, status: 'published' }).select('entries').maxTimeMS(2000).lean(),
    ]);
    function gallery(colorwayId) {
        const placements = (product.gallery || []).filter((placement) => !placement.colorwayId
            || String(placement.colorwayId) === colorwayId);
        placements.sort((a, b) => Number(!!b.colorwayId) - Number(!!a.colorwayId)
            || Number(b.role === 'hero') - Number(a.role === 'hero') || a.order - b.order || String(a._id).localeCompare(String(b._id)));
        return placements.flatMap((placement) => {
            const asset = assets.find((item) => String(item._id) === String(placement.assetId));
            const url = asset && imageUrl(asset.storageKey);
            return url ? [{ id: String(placement._id), url, alt: placement.alt, width: asset.width, height: asset.height }] : [];
        });
    }
    result.gallery = gallery();
    const entries = new Map((chart?.entries || []).map((entry) => [String(entry._id), entry]));
    result.colorways = (product.colorways || []).flatMap((colorway) => {
        const offers = (row?._offers || []).filter((offer) => String(offer.colorwayId) === String(colorway._id));
        if (!offers.length) return [];
        const sizes = offers.filter((offer) => entries.has(String(offer.sizeOptionId))).map((offer) => ({
            sizeOptionId: String(offer.sizeOptionId), label: entries.get(String(offer.sizeOptionId)).label,
            variantId: String(offer._id), sku: offer.sku, unitPrice: offer.unitPrice, currency: offer.currency,
            availability: offer.availability, sortOrder: entries.get(String(offer.sizeOptionId)).sortOrder,
        })).sort((a, b) => a.sortOrder - b.sortOrder || a.variantId.localeCompare(b.variantId));
        return [{ id: String(colorway._id), label: colorway.name,
            colors: colors.filter((color) => colorway.colorIds.some((colorId) => String(colorId) === String(color._id)))
                .map((color) => ({ label: color.label, swatch: color.swatch })),
            gallery: gallery(String(colorway._id)), sizes }];
    });
    if (row) {
        result.price = { min: row.priceMin, max: row.priceMax, currency: 'VND' };
        result.availability = row._offers.some((offer) => offer.availability === 'in_stock') ? 'in_stock'
            : row._offers.some((offer) => offer.availability === 'unknown') ? 'unknown' : 'unavailable';
        result.purchaseEnabled = result.availability === 'in_stock';
        if (result.purchaseEnabled) result.purchaseMessage = 'Chọn kích cỡ còn hàng để thêm vào giỏ. Tồn kho sẽ được kiểm tra lại.';
    }
    return result;
}
module.exports = { productDetails, imageUrl };
