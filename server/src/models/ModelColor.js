const mongoose = require('mongoose');

const { Schema } = mongoose;

const colorSchema = new Schema({
    key: {
        type: String, required: true, trim: true, lowercase: true,
        match: /^[a-z0-9][a-z0-9_-]{0,63}$/, immutable: true,
    },
    label: { type: String, required: true, trim: true, maxlength: 80 },
    swatch: { type: String, match: /^#[0-9A-Fa-f]{6}$/ },
}, { collection: 'colors', timestamps: true, optimisticConcurrency: true });

colorSchema.index({ key: 1 }, { unique: true });

module.exports = mongoose.model('Color', colorSchema);
