const mongoose = require('mongoose');
const { Schema } = mongoose;

const operationSchema = new Schema({
    scope: { type: String, required: true, maxlength: 100, immutable: true },
    key: { type: String, required: true, maxlength: 128, immutable: true },
    action: { type: String, required: true, immutable: true },
    fingerprint: { type: String, required: true, immutable: true },
    actorId: { type: String, required: true, immutable: true },
    businessKey: { type: String, maxlength: 200, immutable: true },
    // Only the service writes this bounded committed outcome, never an arbitrary request body.
    result: { type: Schema.Types.Mixed, required: true, immutable: true },
    eventStatus: { type: String, enum: ['pending', 'processed'], default: 'pending', required: true },
}, { collection: 'inventoryOperations', timestamps: true });

operationSchema.index({ scope: 1, key: 1 }, { unique: true });
operationSchema.index({ businessKey: 1 }, { unique: true, partialFilterExpression: { businessKey: { $type: 'string' } } });
operationSchema.index({ eventStatus: 1, createdAt: 1, _id: 1 });
// Durable receipt plus pending domain event; no expiry that could enable replaying an old stock command.
module.exports = mongoose.model('InventoryOperation', operationSchema);
