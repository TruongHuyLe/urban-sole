const mongoose = require('mongoose');

const { Schema } = mongoose;

const sizeEntrySchema = new Schema({
    _id: { type: Schema.Types.ObjectId, auto: true, required: true, immutable: true },
    label: { type: String, required: true, trim: true, maxlength: 40 },
    // Display mappings belong to this revision; they are not global fit conversions.
    labels: {
        eu: { type: String, trim: true, maxlength: 40 },
        uk: { type: String, trim: true, maxlength: 40 },
        us: { type: String, trim: true, maxlength: 40 },
    },
    sortOrder: { type: Number, required: true, min: 0, validate: Number.isSafeInteger },
});

const sizeChartSchema = new Schema({
    key: {
        type: String, required: true, trim: true, lowercase: true,
        match: /^[a-z0-9][a-z0-9_-]{0,63}$/, immutable: true,
    },
    revision: { type: Number, required: true, min: 1, validate: Number.isSafeInteger, immutable: true },
    brandId: { type: Schema.Types.ObjectId, ref: 'Brand', immutable: true },
    modelFamily: { type: String, trim: true, maxlength: 120, immutable: true },
    audience: { type: String, trim: true, maxlength: 80, immutable: true },
    source: { type: String, required: true, trim: true, maxlength: 2048, immutable: true },
    status: { type: String, required: true, enum: ['draft', 'published', 'retired'], default: 'draft' },
    // Revision contents are immutable even while draft; corrections create a new revision.
    entries: {
        type: [sizeEntrySchema],
        required: true,
        immutable: true,
        validate: {
            validator: function (items) {
                // Array immutability alone does not guard edits/pushes inside a hydrated document.
                return (
                    (this.isNew || !this.isModified('entries')) && items.length > 0 && items.length <= 80
                    && new Set(items.map((item) => String(item._id))).size === items.length
                    && new Set(items.map((item) => item.sortOrder)).size === items.length
                );
            },
            message: 'Chart entries are immutable and require 1–80 distinct IDs and sort positions.',
        },
    },
}, { collection: 'sizeCharts', timestamps: true, optimisticConcurrency: true });

sizeChartSchema.index({ key: 1, revision: 1 }, { unique: true });

module.exports = mongoose.model('SizeChart', sizeChartSchema);
