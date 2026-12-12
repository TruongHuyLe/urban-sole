const mongoose = require('mongoose');
const Cart = require('../models/ModelCart');
const User = require('../models/ModelUser');
const Product = require('../models/ModelProducts');
const Balance = require('../models/ModelInventoryBalance');
const Media = require('../models/ModelMediaAsset');
const { productDetails, imageUrl } = require('./catalog');
const { SearchError } = require('../utils/search');

// Cart intent only. This path never reserves or deducts inventory.
async function addItem(actor, input) {
    if (typeof actor?.email !== 'string' || !actor.email) throw new SearchError('UNAUTHENTICATED', 401);
    if (!input || Object.keys(input).some((key) => !['productId', 'variantId', 'quantity'].includes(key))) {
        throw new SearchError('INVALID_CART_INPUT');
    }
    for (const field of ['productId', 'variantId']) {
        if (typeof input[field] !== 'string' || !/^[a-f0-9]{24}$/i.test(input[field])) throw new SearchError('INVALID_CART_INPUT');
    }
    if (!Number.isSafeInteger(input.quantity) || input.quantity < 1 || input.quantity > 50) throw new SearchError('INVALID_QUANTITY');
    const user = await User.findOne({ email: actor.email }).select('_id email phone').maxTimeMS(2000).lean();
    if (!user) throw new SearchError('UNAUTHENTICATED', 401);
    const product = await productDetails(input.productId);
    if (!product.purchaseEnabled) throw new SearchError('PRODUCT_NOT_PURCHASABLE', 409);
    const color = product.colorways.find((item) => item.sizes.some((size) => size.variantId === input.variantId.toLowerCase()));
    const offer = color?.sizes.find((size) => size.variantId === input.variantId.toLowerCase());
    if (!offer || offer.availability !== 'in_stock') throw new SearchError('VARIANT_UNAVAILABLE', 409);
    const source = await Product.findOne({ _id: product.id, schemaVersion: 2, publicationState: 'published' })
        .select('type gallery').maxTimeMS(2000).lean();
    if (!source) throw new SearchError('PRODUCT_NOT_FOUND', 404);
    const assets = await Media.find({ _id: { $in: (source.gallery || []).map((item) => item.assetId) }, status: 'ready' })
        .select('storageKey').maxTimeMS(2000).lean();
    const asset = assets.find((item) => imageUrl(item.storageKey) === color.gallery[0]?.url);
    if (!asset) throw new SearchError('VARIANT_UNAVAILABLE', 409);
    for (let attempt = 0; attempt < 5; attempt++) {
        const carts = await Cart.find({ user: user.email }).sort({ _id: 1 }).limit(2).maxTimeMS(2000).lean();
        if (carts.length > 1) throw new SearchError('CART_REVIEW_REQUIRED', 409);
        const cart = carts[0];
        const lines = cart?.products || [];
        if (lines.some((line) => !line.variantId && (String(line.productId) === product.id || line.nameProduct === product.name))) {
            throw new SearchError('CART_RESELECTION_REQUIRED', 409);
        }
        if (lines.some((line) => !Number.isSafeInteger(line.quantity) || line.quantity < 1
            || !Number.isSafeInteger(line.price) || line.price < 0)) throw new SearchError('CART_REVIEW_REQUIRED', 409);
        const matching = lines.filter((line) => String(line.variantId) === offer.variantId);
        const quantity = matching.reduce((sum, line) => sum + line.quantity, input.quantity);
        if (!Number.isSafeInteger(quantity) || quantity > 50) throw new SearchError('INVALID_QUANTITY');
        const balance = await Balance.findOne({ variantId: offer.variantId, locationId: process.env.SEARCH_LOCATION_ID || 'main' })
            .maxTimeMS(2000).lean();
        if (!balance || balance.salesHold || !Number.isSafeInteger(balance.onHand) || !Number.isSafeInteger(balance.reserved)
            || balance.reserved < 0 || balance.onHand - balance.reserved < quantity) throw new SearchError('INSUFFICIENT_STOCK', 409);
        const updatedLines = lines.filter((line) => String(line.variantId) !== offer.variantId);
        updatedLines.push({
            _id: matching[0]?._id || new mongoose.Types.ObjectId(), productId: product.id, variantId: offer.variantId,
            nameProduct: product.name, quantity, price: offer.unitPrice, img: asset.storageKey, type: source.type,
            sku: offer.sku, sizeLabel: offer.label, colorLabel: color.label,
            // Kept only for old numeric consumers; the exact supplied label and variant are authoritative.
            size: /^\d+(?:\.\d+)?$/.test(offer.label) ? Number(offer.label) : 0,
        });
        if (updatedLines.length > 50) throw new SearchError('CART_LINE_LIMIT', 409);
        const sumprice = updatedLines.reduce((sum, line) => sum + line.price * line.quantity, 0);
        if (!Number.isSafeInteger(sumprice)) throw new SearchError('INVALID_CART_TOTAL', 409);
        if (!cart) {
            try {
                // Stable identity prevents this path creating two carts under concurrent first additions.
                return (await Cart.create({ _id: user._id, user: user.email, phone: user.phone, products: updatedLines, sumprice })).toObject();
            } catch (error) {
                if (error.code === 11000) continue;
                throw error;
            }
        }
        const updated = await Cart.findOneAndUpdate({ _id: cart._id, user: user.email,
            __v: cart.__v == null ? { $exists: false } : cart.__v,
            // Old cart writers do not increment __v; observe those fields as well to avoid losing their changes.
            products: cart.products, sumprice: cart.sumprice,
        }, { $set: { products: updatedLines, sumprice }, $inc: { __v: 1 } }, { new: true, runValidators: true }).lean();
        if (updated) return updated;
    }
    throw new SearchError('CART_CHANGED', 409);
}
module.exports = { addItem };
