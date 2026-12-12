const mongoose = require('mongoose');
const { normalize } = require('../utils/search');
const { Schema } = mongoose;
const categorySchema = new Schema({
    key: { type: String, required: true, trim: true, lowercase: true, match: /^[a-z0-9][a-z0-9_-]{0,63}$/ },
    label: { type: String, required: true, trim: true, maxlength: 120 },
    labelNormalized: String,
    parentId: { type: Schema.Types.ObjectId, ref: 'Category', default: null },
    ancestorIds: { type: [{ type: Schema.Types.ObjectId, ref: 'Category' }],
        validate: { validator: (ids) => ids.length <= 10 && new Set(ids.map(String)).size === ids.length,
            message: 'Category ancestry must be bounded and distinct.' } },
    sortOrder: { type: Number, default: 0, min: 0, validate: Number.isSafeInteger },
    status: { type: String, enum: ['active', 'retired'], default: 'active', required: true },
}, { collection: 'categories', timestamps: true, optimisticConcurrency: true });
categorySchema.pre('validate', function () { this.labelNormalized = normalize(this.label); });
categorySchema.index({ key: 1 }, { unique: true });
categorySchema.index({ parentId: 1, sortOrder: 1, _id: 1 }, { name: 'category_tree' });
categorySchema.index({ ancestorIds: 1 });
categorySchema.index({ status: 1, labelNormalized: 1, _id: 1 }, { name: 'category_prefix' });
module.exports = mongoose.model('Category', categorySchema);
