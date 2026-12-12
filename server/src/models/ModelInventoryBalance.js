const mongoose = require('mongoose');

const { Schema } = mongoose;

const inventoryBalanceSchema = new Schema({
    variantId: { type: Schema.Types.ObjectId, ref: 'ProductVariant', required: true, immutable: true },
    locationId: { type: String, required: true, trim: true, maxlength: 64, immutable: true },
    onHand: { type: Number, required: true, default: 0, min: 0, validate: Number.isSafeInteger },
    salesHold: { type: Boolean, default: false, required: true },
    holdReason: { type: String, trim: true, maxlength: 500 },
    discrepancy: {
        observed: { type: Number, min: 0, validate: Number.isSafeInteger },
        reason: { type: String, maxlength: 500 },
        reference: { type: String, maxlength: 200 },
        recordedAt: Date,
        actorId: { type: Schema.Types.ObjectId, ref: 'user' },
    },
    reserved: {
        type: Number,
        required: true,
        default: 0,
        min: 0,
        validate: [
            { validator: Number.isSafeInteger, message: 'Reserved stock must be a safe integer.' },
            {
                validator: function (value) {
                    return value <= this.onHand;
                },
                message: 'Reserved stock exceeds on-hand stock.',
            },
        ],
    },
}, { collection: 'inventoryBalances', timestamps: true, optimisticConcurrency: true });

inventoryBalanceSchema.index({ variantId: 1, locationId: 1 }, { unique: true });
inventoryBalanceSchema.virtual('available').get(function () {
    return this.onHand - this.reserved;
});

// Document validation is not a concurrency guard; stock commands still need atomic guards and an audit trail.
module.exports = mongoose.model('InventoryBalance', inventoryBalanceSchema);
