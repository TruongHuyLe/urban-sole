const mongoose = require('mongoose');

const { Schema } = mongoose;

const productVariantSchema = new Schema({
    productId: { type: Schema.Types.ObjectId, ref: 'products', required: true, immutable: true },
    colorwayId: { type: Schema.Types.ObjectId, required: true, immutable: true },
    sizeChartId: { type: Schema.Types.ObjectId, ref: 'SizeChart', required: true, immutable: true },
    sizeOptionId: { type: Schema.Types.ObjectId, required: true, immutable: true },
    sku: {
        type: String,
        required: true,
        set: function (value) {
            if (value == null) return value;
            // Validate ASCII before uppercasing so Unicode expansions cannot alias another SKU.
            if (typeof value !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_-]{2,63}$/.test(value.trim())) {
                throw new Error('SKU requires 3–64 ASCII letters, digits, underscores or hyphens.');
            }
            return value.trim().toUpperCase();
        },
        match: /^[A-Z0-9][A-Z0-9_-]{2,63}$/,
        immutable: true,
    },
    skuNormalized: {
        type: String,
        required: true,
        immutable: true,
        default: function () {
            return this.sku;
        },
        validate: {
            validator: function (value) {
                return value === this.sku;
            },
            message: 'Normalized SKU must equal the canonical internal SKU.',
        },
    },
    supplierSource: { type: String, trim: true, maxlength: 120 },
    supplierSku: { type: String, trim: true, maxlength: 128 },
    unitPrice: { type: Number, required: true, min: 0, validate: Number.isSafeInteger },
    currency: { type: String, required: true, enum: ['VND'] },
    status: { type: String, enum: ['draft', 'active', 'discontinued'], default: 'draft', required: true },
}, { collection: 'productVariants', timestamps: true, optimisticConcurrency: true });

productVariantSchema.index({ skuNormalized: 1 }, { unique: true });
productVariantSchema.index({ productId: 1, colorwayId: 1, sizeOptionId: 1 }, { unique: true });
productVariantSchema.index({ productId: 1, status: 1, colorwayId: 1, _id: 1 });
productVariantSchema.index({ productId: 1, status: 1, colorwayId: 1, sizeOptionId: 1 }, { name: 'variant_parent_options' });

// References/ownership and publication are checked by the future catalog service, not by ref declarations.
module.exports = mongoose.model('ProductVariant', productVariantSchema);
