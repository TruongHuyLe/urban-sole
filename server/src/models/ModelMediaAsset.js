const mongoose = require('mongoose');

const { Schema } = mongoose;

const renditionSchema = new Schema({
    storageKey: { type: String, required: true, trim: true, maxlength: 1024 },
    width: { type: Number, required: true, min: 1, validate: Number.isSafeInteger },
    height: { type: Number, required: true, min: 1, validate: Number.isSafeInteger },
}, { _id: false });

const mediaAssetSchema = new Schema({
    storageKey: { type: String, required: true, trim: true, maxlength: 1024, immutable: true },
    mimeType: { type: String, required: true, enum: ['image/jpeg', 'image/png', 'image/webp', 'image/avif'] },
    width: { type: Number, required: true, min: 1, validate: Number.isSafeInteger },
    height: { type: Number, required: true, min: 1, validate: Number.isSafeInteger },
    status: { type: String, required: true, enum: ['processing', 'ready', 'failed'], default: 'processing' },
    renditions: {
        type: [renditionSchema],
        validate: {
            validator: (items) => items.length <= 10
                && new Set(items.map((item) => item.storageKey)).size === items.length,
            message: 'Provide at most 10 distinct renditions.',
        },
    },
}, { collection: 'mediaAssets', timestamps: true, optimisticConcurrency: true });

mediaAssetSchema.index({ storageKey: 1 }, { unique: true });

module.exports = mongoose.model('MediaAsset', mediaAssetSchema);
