const mongoose = require('mongoose');
const { Schema } = mongoose;

const stockMovementSchema = new Schema({
    operationId: { type: Schema.Types.ObjectId, ref: 'InventoryOperation', required: true, immutable: true },
    variantId: { type: Schema.Types.ObjectId, ref: 'ProductVariant', required: true, immutable: true },
    locationId: { type: String, required: true, immutable: true },
    reservationId: { type: Schema.Types.ObjectId, ref: 'StockReservation', immutable: true },
    deltaOnHand: { type: Number, required: true, validate: Number.isSafeInteger, immutable: true },
    deltaReserved: { type: Number, required: true, validate: Number.isSafeInteger, immutable: true },
    onHand: { type: Number, required: true, min: 0, validate: Number.isSafeInteger, immutable: true },
    reserved: { type: Number, required: true, min: 0, validate: Number.isSafeInteger, immutable: true },
    balanceVersion: { type: Number, required: true, min: 0, validate: Number.isSafeInteger, immutable: true },
    actorId: { type: String, required: true, immutable: true },
    reason: { type: String, required: true, maxlength: 500, immutable: true },
    reference: { type: String, required: true, maxlength: 200, immutable: true },
}, { collection: 'stockMovements', timestamps: { createdAt: true, updatedAt: false } });

stockMovementSchema.index({ operationId: 1, variantId: 1, locationId: 1 }, { unique: true });
stockMovementSchema.index({ variantId: 1, locationId: 1, createdAt: -1, _id: -1 });
// No service update/delete path; corrections append a new movement.
module.exports = mongoose.model('StockMovement', stockMovementSchema);
