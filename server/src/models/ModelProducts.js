const mongoose = require('mongoose');

const Schema = mongoose.Schema;
const { deriveFields } = require('../utils/search');

const colorwaySchema = new Schema({
    _id: { type: Schema.Types.ObjectId, auto: true, required: true, immutable: true },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    colorIds: {
        type: [{ type: Schema.Types.ObjectId, ref: 'Color', required: true }],
        validate: {
            validator: (ids) => ids.length > 0 && new Set(ids.map(String)).size === ids.length,
            message: 'A colorway requires distinct canonical colors.',
        },
    },
});

const gallerySchema = new Schema({
    _id: { type: Schema.Types.ObjectId, auto: true, required: true, immutable: true },
    assetId: { type: Schema.Types.ObjectId, ref: 'MediaAsset', required: true },
    colorwayId: { type: Schema.Types.ObjectId },
    role: { type: String, enum: ['hero', 'detail'], required: true },
    order: { type: Number, default: 0, min: 0, validate: Number.isSafeInteger },
    alt: { type: String, required: true, trim: true, maxlength: 500 },
});

const modelProduct = new Schema({
    img: [{ type: String, default: '' }],
    brand: { type: String, default: '', trim: true },
    sourceUrl: { type: String, default: '' },
    sku: { type: String, default: '' },
    name: { type: String, default: '' },
    price: { type: Number, default: 0 },
    slug: { type: String, default: '' },
    description: { type: String, default: '' },
    type: { type: Number, default: 0 },
    brandId: { type: Schema.Types.ObjectId, ref: 'Brand' },
    brandLineId: { type: Schema.Types.ObjectId, ref: 'Brand' },
    categoryIds: { type: [{ type: Schema.Types.ObjectId, ref: 'Category' }], default: undefined,
        validate: { validator: (items) => !items || items.length <= 20, message: 'At most 20 categories.' } },
    audiences: { type: [{ type: String, enum: ['men', 'women', 'unisex', 'kids'] }], default: undefined },
    activities: { type: [{ type: String, match: /^[a-z0-9][a-z0-9_-]{0,63}$/ }], default: undefined,
        validate: { validator: (items) => !items || items.length <= 20, message: 'At most 20 activities.' } },
    tags: { type: [{ type: String, maxlength: 80 }], default: undefined,
        validate: { validator: (items) => !items || items.length <= 30, message: 'At most 30 tags.' } },
    modelNames: { type: [{ type: String, maxlength: 120 }], default: undefined,
        validate: { validator: (items) => !items || items.length <= 10, message: 'At most 10 approved aliases.' } },
    publishedAt: Date,
    nameNormalized: String,
    nameSortKey: String,
    modelNamesNormalized: { type: [String], default: undefined },
    nameTokens: { type: [String], default: undefined },
    modelTokens: { type: [String], default: undefined },
    brandTokens: { type: [String], default: undefined },
    activityTokens: { type: [String], default: undefined },
    tagTokens: { type: [String], default: undefined },
    searchTokens: { type: [String], default: undefined },
    searchNormalizationVersion: { type: Number, default: 0 },
    // Legacy records stay readable; opting into v2 requires explicit catalog data.
    schemaVersion: { type: Number, enum: [1, 2], default: 1 },
    sizeChartId: {
        type: Schema.Types.ObjectId,
        ref: 'SizeChart',
        required: function () {
            return this.schemaVersion === 2;
        },
    },
    publicationState: {
        type: String,
        enum: ['draft', 'published', 'archived'],
        required: function () {
            return this.schemaVersion === 2;
        },
    },
    colorways: {
        type: [colorwaySchema],
        default: undefined,
        required: function () {
            return this.schemaVersion === 2;
        },
        validate: {
            validator: function (items) {
                if (!items) return this.schemaVersion !== 2;
                return (
                    items.length <= 20 && (this.schemaVersion !== 2 || items.length > 0)
                    && new Set(items.map((item) => String(item._id))).size === items.length
                );
            },
            message: 'Provide at most 20 distinct colorways; v2 requires at least one.',
        },
    },
    gallery: {
        type: [gallerySchema],
        default: undefined,
        validate: {
            validator: function (items) {
                if (!items) return true;
                if (items.length > 30 || new Set(items.map((item) => String(item._id))).size !== items.length) {
                    return false;
                }
                const colors = new Set((this.colorways || []).map((item) => String(item._id)));
                const heroes = new Set();
                return items.every((item) => {
                    if (item.colorwayId && !colors.has(String(item.colorwayId))) return false;
                    if (item.role !== 'hero') return true;
                    const scope = item.colorwayId ? String(item.colorwayId) : 'product';
                    if (heroes.has(scope)) return false;
                    heroes.add(scope);
                    return true;
                });
            },
            message: 'Gallery requires at most 30 distinct placements, owned colorways and one hero per scope.',
        },
    },
}, { timestamps: true, optimisticConcurrency: true });

modelProduct.pre('validate', function () {
    if (this.schemaVersion !== 2) return;
    try {
        this.set(deriveFields(this));
        if (this.isNew && this.publicationState === 'published' && !this.publishedAt) this.publishedAt = new Date();
    } catch (error) {
        this.invalidate('searchTokens', error.message);
    }
});
// Query writes cannot recompute full source content safely. Exclude dirty records until bounded refresh.
const searchSources = new Set(['name', 'brand', 'brandId', 'brandLineId', 'modelNames', 'activities', 'tags',
    'schemaVersion', 'nameNormalized', 'nameSortKey', 'modelNamesNormalized', 'nameTokens', 'modelTokens',
    'brandTokens', 'activityTokens', 'tagTokens', 'searchTokens', 'searchNormalizationVersion']);
modelProduct.pre(['updateOne', 'updateMany', 'findOneAndUpdate', 'replaceOne', 'findOneAndReplace'], function () {
    const update = this.getUpdate();
    if (!update) return;
    if (Array.isArray(update)) throw new Error('Product pipeline updates require an explicit search refresh path.');
    if (['replaceOne', 'findOneAndReplace'].includes(this.op)) {
        update.searchNormalizationVersion = 0;
        return;
    }
    const paths = Object.entries(update).flatMap(([operator, values]) => operator.startsWith('$')
        && values && typeof values === 'object'
        ? [...Object.keys(values), ...(operator === '$rename' ? Object.values(values) : [])] : [operator]);
    if (paths.some((path) => searchSources.has(path.split('.')[0]))) {
        update.$set = { ...update.$set, searchNormalizationVersion: 0 };
        if (update.$unset) delete update.$unset.searchNormalizationVersion;
    }
});
modelProduct.index({ publicationState: 1, publishedAt: -1, _id: -1 }, { name: 'product_public_newest' });
modelProduct.index({ publicationState: 1, brandId: 1, publishedAt: -1, _id: -1 }, { name: 'product_brand_newest' });
modelProduct.index({ publicationState: 1, categoryIds: 1, publishedAt: -1, _id: -1 }, { name: 'product_category_newest' });
modelProduct.index({ publicationState: 1, searchTokens: 1 }, { name: 'product_keyword_tokens' });
modelProduct.index({ publicationState: 1, nameSortKey: 1, _id: 1 }, { name: 'product_public_name' });
// Compatibility discovery uses stored brand/type, without inventing canonical mappings or stock.
modelProduct.index({ brand: 1, _id: 1 }, {
    name: 'product_legacy_brand', collation: { locale: 'en', strength: 2 },
});
modelProduct.index({ type: 1, _id: 1 }, { name: 'product_legacy_type' });

module.exports = mongoose.model('products', modelProduct);
