const mongoose = require('mongoose');
const { normalize } = require('../utils/search');
const { Schema } = mongoose;
const brandSchema = new Schema({
    key: { type: String, required: true, trim: true, lowercase: true, match: /^[a-z0-9][a-z0-9_-]{0,63}$/ },
    label: { type: String, required: true, trim: true, maxlength: 120 },
    labelNormalized: { type: String },
    parentId: { type: Schema.Types.ObjectId, ref: 'Brand', default: null },
    status: { type: String, enum: ['active', 'retired'], default: 'active', required: true },
}, { collection: 'brands', timestamps: true, optimisticConcurrency: true });
brandSchema.pre('validate', function () { this.labelNormalized = normalize(this.label); });
brandSchema.index({ key: 1 }, { unique: true });
brandSchema.index({ status: 1, labelNormalized: 1, _id: 1 }, { name: 'brand_prefix' });
module.exports = mongoose.model('Brand', brandSchema);
