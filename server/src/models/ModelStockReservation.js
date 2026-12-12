const mongoose = require('mongoose');
const { Schema } = mongoose;

const lineSchema = new Schema({
    variantId: { type: Schema.Types.ObjectId, ref: 'ProductVariant', required: true, immutable: true },
    locationId: { type: String, required: true, immutable: true },
    quantity: { type: Number, required: true, min: 1, validate: Number.isSafeInteger, immutable: true },
    returned: { type: Number, default: 0, min: 0, validate: Number.isSafeInteger },
}, { _id: false });

const reservationSchema = new Schema({
    checkoutId: { type: String, required: true, maxlength: 128, immutable: true },
    ownerId: { type: Schema.Types.ObjectId, ref: 'user', required: true, immutable: true },
    operationId: { type: Schema.Types.ObjectId, ref: 'InventoryOperation', required: true, immutable: true },
    lines: {
        type: [lineSchema], required: true,
        validate: {
            validator: (lines) => lines.length > 0 && lines.length <= 50
                && new Set(lines.map((line) => `${line.variantId}:${line.locationId}`)).size === lines.length
                && lines.every((line) => line.returned <= line.quantity),
            message: 'Reservation lines must be distinct, bounded and have valid returned quantities.',
        },
    },
    status: { type: String, enum: ['held', 'allocated', 'consumed', 'released', 'expired'], required: true },
    expiresAt: { type: Date, required: true, immutable: true },
    allocatedAt: Date,
    consumedAt: Date,
    releasedAt: Date,
    acceptanceReference: { type: String, maxlength: 200 },
}, { collection: 'stockReservations', timestamps: true, optimisticConcurrency: true });

reservationSchema.index({ checkoutId: 1 }, { unique: true });
reservationSchema.index({ operationId: 1 }, { unique: true });
reservationSchema.index({ status: 1, expiresAt: 1, _id: 1 });
// No TTL: expiry must release stock transactionally and preserve its evidence.
module.exports = mongoose.model('StockReservation', reservationSchema);
