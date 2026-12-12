const mongoose = require('mongoose');
const { createHash } = require('node:crypto');
const Balance = require('../models/ModelInventoryBalance');
const Reservation = require('../models/ModelStockReservation');
const Movement = require('../models/ModelStockMovement');
const Operation = require('../models/ModelInventoryOperation');
const Variant = require('../models/ModelProductVariant');
const Product = require('../models/ModelProducts');
const SizeChart = require('../models/ModelSizeChart');
const User = require('../models/ModelUser');

class InventoryError extends Error {
    constructor(code, status = 409) {
        super(code);
        this.name = 'InventoryError';
        this.code = code;
        this.status = status;
    }
}
const fail = (code, status) => { throw new InventoryError(code, status); };
function text(value, field, max = 128) {
    if (typeof value !== 'string' || !value.trim() || value.trim().length > max) fail(`INVALID_${field}`, 400);
    return value.trim();
}
function objectId(value, field) {
    if (!mongoose.isObjectIdOrHexString(value)) fail(`INVALID_${field}`, 400);
    return String(value).toLowerCase();
}
function integer(value, field, min = 0) {
    if (!Number.isSafeInteger(value) || value < min) fail(`INVALID_${field}`, 400);
    return value;
}
function stockInput(input) {
    return {
        variantId: objectId(input.variantId, 'VARIANT'),
        locationId: text(input.locationId, 'LOCATION', 64),
    };
}
function evidence(input) {
    return { reason: text(input.reason, 'REASON', 500), reference: text(input.reference, 'REFERENCE', 200) };
}
function linesInput(lines) {
    if (!Array.isArray(lines) || !lines.length || lines.length > 100) fail('INVALID_LINES', 400);
    const merged = new Map();
    for (const line of lines) {
        if (!line || typeof line !== 'object') fail('INVALID_LINE', 400);
        const item = { ...stockInput(line), quantity: integer(line.quantity, 'QUANTITY', 1) };
        const key = `${item.variantId}:${item.locationId}`;
        item.quantity += merged.get(key)?.quantity || 0;
        integer(item.quantity, 'QUANTITY', 1);
        merged.set(key, item);
    }
    if (merged.size > 50) fail('TOO_MANY_LINES', 400);
    const result = [...merged.values()].sort((a, b) =>
        `${a.variantId}:${a.locationId}`.localeCompare(`${b.variantId}:${b.locationId}`));
    // Initial implementation supports exactly one location per reservation.
    if (new Set(result.map((line) => line.locationId)).size !== 1) fail('MULTI_LOCATION_UNSUPPORTED', 400);
    return result;
}
function canonical(value) {
    if (Array.isArray(value)) return value.map(canonical);
    if (value && typeof value === 'object') {
        return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonical(value[key])]));
    }
    return value;
}
const snapshot = (balance) => ({
    variantId: String(balance.variantId), locationId: balance.locationId,
    onHand: balance.onHand, reserved: balance.reserved,
    available: balance.onHand - balance.reserved, version: balance.__v,
    salesHold: balance.salesHold === true,
    discrepancy: balance.discrepancy?.observed == null ? null : balance.discrepancy,
});

async function authorize(context, session, admin) {
    const userId = objectId(context.userId, 'ACTOR');
    const user = await User.findById(userId).select('_id isAdmin').session(session).lean();
    if (!user) fail('UNAUTHENTICATED', 401);
    if (admin && user.isAdmin !== true) fail('FORBIDDEN', 403);
    return user;
}

async function command(action, input, context, work, { admin = false, system = false, businessKey } = {}) {
    const key = text(context.key, 'OPERATION_KEY');
    const actorId = system ? 'system:inventory-expiry' : objectId(context.userId, 'ACTOR');
    const scope = `inventory:${actorId}`;
    const fingerprint = createHash('sha256').update(JSON.stringify(canonical({ action, input }))).digest('hex');
    const replay = (prior) => {
        if (prior.fingerprint !== fingerprint) fail('IDEMPOTENCY_CONFLICT');
        return prior.result;
    };
    const run = async (session) => {
        if (!system) await authorize(context, session, admin);
        const prior = await Operation.findOne({ scope, key }).session(session).lean();
        if (prior) return replay(prior);
        const operationId = new mongoose.Types.ObjectId();
        const tx = { session, operationId, actorId, now: new Date() };
        const result = JSON.parse(JSON.stringify(await work(tx)));
        await Operation.create([{
            _id: operationId, scope, key, action, fingerprint, actorId, result, businessKey,
        }], { session });
        return result;
    };
    // A future checkout can compose inventory and order writes in its existing transaction.
    if (context.session) {
        if (!context.session.inTransaction()) fail('TRANSACTION_REQUIRED', 503);
        return run(context.session);
    }
    try {
        return await mongoose.connection.transaction(run, {
            readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' }, readPreference: 'primary',
        });
    } catch (error) {
        if (error.code === 11000) {
            if (!system) await authorize(context, null, admin);
            const prior = await Operation.findOne({ scope, key }).lean();
            if (prior) return replay(prior);
            fail('DUPLICATE_INVENTORY_IDENTITY');
        }
        if (error.code === 20 || error.codeName === 'IllegalOperation') fail('TRANSACTION_REQUIRED', 503);
        throw error;
    }
}

async function loadBalance(line, tx, expectedVersion) {
    const balance = await Balance.findOne(stockInput(line)).session(tx.session).lean();
    if (!balance) fail('UNKNOWN_INVENTORY', 404);
    if (expectedVersion != null && balance.__v !== expectedVersion) fail('STALE_BALANCE');
    return balance;
}

async function recordMovement(balance, deltaOnHand, deltaReserved, details, tx) {
    await Movement.create([{
        operationId: tx.operationId, variantId: balance.variantId, locationId: balance.locationId,
        deltaOnHand, deltaReserved, onHand: balance.onHand, reserved: balance.reserved,
        balanceVersion: balance.__v, actorId: tx.actorId,
        reason: details.reason, reference: details.reference, reservationId: details.reservationId,
    }], { session: tx.session });
}

async function move(balance, deltaOnHand, deltaReserved, details, tx, fields = {}) {
    const onHand = balance.onHand + deltaOnHand;
    const reserved = balance.reserved + deltaReserved;
    if (!Number.isSafeInteger(onHand) || !Number.isSafeInteger(reserved)
        || reserved < 0 || onHand < reserved) fail('INSUFFICIENT_STOCK');
    const updated = await Balance.findOneAndUpdate({
        _id: balance._id, __v: balance.__v, onHand: balance.onHand, reserved: balance.reserved,
        ...(deltaReserved > 0 ? { salesHold: { $ne: true } } : {}),
    }, { $set: { onHand, reserved, ...fields }, $inc: { __v: 1 } }, {
        session: tx.session, new: true,
    }).lean();
    if (!updated) fail('STOCK_CONFLICT');
    await recordMovement(updated, deltaOnHand, deltaReserved, details, tx);
    return snapshot(updated);
}

async function initialize(input, context = {}) {
    const data = { ...stockInput(input), ...evidence(input) };
    return command('initialize', data, context, async (tx) => {
        if (!await Variant.exists({ _id: data.variantId }).session(tx.session)) fail('UNKNOWN_VARIANT', 404);
        const [balance] = await Balance.create([{ ...stockInput(data) }], { session: tx.session });
        await recordMovement(balance, 0, 0, data, tx);
        return { operationId: tx.operationId, balance: snapshot(balance) };
    }, { admin: true });
}

async function updateStock(action, input, context = {}) {
    const data = {
        ...stockInput(input), ...evidence(input),
        expectedVersion: integer(input.expectedVersion, 'VERSION'),
    };
    if (action === 'receive') data.quantity = integer(input.quantity, 'QUANTITY', 1);
    if (action === 'adjust') {
        data.delta = integer(input.delta, 'DELTA', -Number.MAX_SAFE_INTEGER);
        if (!data.delta) fail('INVALID_DELTA', 400);
    }
    if (action === 'count') data.observed = integer(input.observed, 'OBSERVED');
    if (action === 'salesHold') {
        if (typeof input.enabled !== 'boolean') fail('INVALID_HOLD', 400);
        data.enabled = input.enabled;
    }
    return command(action, data, context, async (tx) => {
        const balance = await loadBalance(data, tx, data.expectedVersion);
        let delta = action === 'receive' ? data.quantity : action === 'adjust' ? data.delta : 0;
        let fields = {};
        if (action === 'count') {
            if (data.observed < balance.reserved) {
                fields = { salesHold: true, holdReason: data.reason, discrepancy: {
                    observed: data.observed, reason: data.reason, reference: data.reference,
                    recordedAt: tx.now, actorId: tx.actorId,
                } };
            } else {
                delta = data.observed - balance.onHand;
                fields = { discrepancy: null };
            }
        }
        if (action === 'salesHold') {
            if (!data.enabled && balance.discrepancy?.observed != null) fail('UNRESOLVED_DISCREPANCY');
            fields = { salesHold: data.enabled, holdReason: data.reason };
        }
        return { operationId: tx.operationId, balance: await move(balance, delta, 0, data, tx, fields) };
    }, { admin: true });
}

async function reserve(input, context = {}) {
    const expiresAt = new Date(input.expiresAt);
    if (typeof input.expiresAt !== 'string' || !Number.isFinite(expiresAt.getTime())) fail('INVALID_EXPIRY', 400);
    const data = {
        checkoutId: text(input.checkoutId, 'CHECKOUT'), ownerId: objectId(context.userId, 'ACTOR'),
        lines: linesInput(input.lines), expiresAt: expiresAt.toISOString(),
    };
    return command('reserve', data, context, async (tx) => {
        if (expiresAt <= tx.now) fail('HOLD_ALREADY_EXPIRED');
        const reservationId = new mongoose.Types.ObjectId();
        const balances = [];
        for (const line of data.lines) {
            // Touch catalog revisions so retirement/publication writes contend with checkout eligibility.
            const variant = await Variant.findOneAndUpdate({ _id: line.variantId, status: 'active' }, {
                $inc: { __v: 1 },
            }, { session: tx.session, new: true }).lean();
            if (!variant) fail('UNAVAILABLE_VARIANT');
            const product = await Product.findOneAndUpdate({
                _id: variant.productId, schemaVersion: 2, publicationState: 'published',
                sizeChartId: variant.sizeChartId, 'colorways._id': variant.colorwayId,
            }, { $inc: { __v: 1 } }, { session: tx.session, new: true }).lean();
            if (!product) fail('UNAVAILABLE_PRODUCT');
            const chart = await SizeChart.exists({
                _id: variant.sizeChartId, status: 'published', 'entries._id': variant.sizeOptionId,
            }).session(tx.session);
            if (!chart) fail('INVALID_SIZE_REFERENCE');
            const balance = await loadBalance(line, tx);
            if (balance.salesHold) fail('SALES_HOLD');
            balances.push(await move(balance, 0, line.quantity, {
                reservationId, reason: 'Checkout hold', reference: data.checkoutId,
            }, tx));
        }
        const [reservation] = await Reservation.create([{
            _id: reservationId, ...data, status: 'held', operationId: tx.operationId,
        }], { session: tx.session });
        return { operationId: tx.operationId, reservationId, status: reservation.status, version: 0, balances };
    });
}

async function transition(action, input, context = {}, system = false) {
    const data = {
        reservationId: objectId(input.reservationId, 'RESERVATION'),
        expectedVersion: integer(input.expectedVersion, 'VERSION'), ...evidence(input),
    };
    return command(action, data, context, async (tx) => {
        const reservation = await Reservation.findById(data.reservationId).session(tx.session);
        if (!reservation) fail('UNKNOWN_RESERVATION', 404);
        if (reservation.__v !== data.expectedVersion) fail('STALE_RESERVATION');
        if (action === 'release' && String(reservation.ownerId) !== tx.actorId) {
            await authorize(context, tx.session, true);
        }
        if (action === 'allocate' && reservation.expiresAt <= tx.now) fail('HOLD_EXPIRED');
        if (action === 'expire' && reservation.expiresAt > tx.now) fail('HOLD_NOT_DUE');
        const allowed = action === 'ship' ? ['allocated']
            : action === 'release' ? ['held', 'allocated'] : ['held'];
        if (!allowed.includes(reservation.status)) fail('INVALID_RESERVATION_STATE');
        // Accepted COD cancellation is an operational decision, even for its owner.
        if (action === 'release' && reservation.status === 'allocated') await authorize(context, tx.session, true);
        const balances = [];
        if (action !== 'allocate') {
            for (const line of reservation.lines) {
                const balance = await loadBalance(line, tx);
                balances.push(await move(balance, action === 'ship' ? -line.quantity : 0, -line.quantity, data, tx));
            }
        }
        reservation.status = { allocate: 'allocated', ship: 'consumed', release: 'released', expire: 'expired' }[action];
        reservation[action === 'allocate' ? 'allocatedAt' : action === 'ship' ? 'consumedAt' : 'releasedAt'] = tx.now;
        if (action === 'allocate') reservation.acceptanceReference = data.reference;
        await reservation.save({ session: tx.session });
        return { operationId: tx.operationId, reservationId: reservation._id,
            status: reservation.status, version: reservation.__v, balances };
    }, { system, admin: ['allocate', 'ship'].includes(action) });
}

async function receiveReturn(input, context = {}) {
    if (input.inspectionOutcome !== 'sellable') fail('SELLABLE_INSPECTION_REQUIRED', 400);
    const data = {
        reservationId: objectId(input.reservationId, 'RESERVATION'),
        expectedVersion: integer(input.expectedVersion, 'VERSION'), lines: linesInput(input.lines),
        inspectionOutcome: 'sellable', ...evidence(input),
    };
    return command('return', data, context, async (tx) => {
        const reservation = await Reservation.findById(data.reservationId).session(tx.session);
        if (!reservation) fail('UNKNOWN_RESERVATION', 404);
        if (reservation.__v !== data.expectedVersion) fail('STALE_RESERVATION');
        if (reservation.status !== 'consumed') fail('RETURN_REQUIRES_SHIPMENT');
        const balances = [];
        for (const line of data.lines) {
            const shipped = reservation.lines.find((item) => String(item.variantId) === line.variantId
                && item.locationId === line.locationId);
            if (!shipped || shipped.returned + line.quantity > shipped.quantity) fail('EXCESS_RETURN');
            shipped.returned += line.quantity;
            balances.push(await move(await loadBalance(line, tx), line.quantity, 0, data, tx));
        }
        await reservation.save({ session: tx.session });
        return { operationId: tx.operationId, reservationId: reservation._id,
            status: reservation.status, version: reservation.__v, balances };
    }, { admin: true, businessKey: `return:${data.reservationId}:${createHash('sha256').update(data.reference).digest('hex')}` });
}

async function expireDue({ limit = 25 } = {}) {
    integer(limit, 'LIMIT', 1);
    if (limit > 100) fail('INVALID_LIMIT', 400);
    const due = await Reservation.find({ status: 'held', expiresAt: { $lte: new Date() } })
        .sort({ expiresAt: 1, _id: 1 }).limit(limit).select('_id __v').lean();
    const outcomes = [];
    for (const item of due) {
        try {
            outcomes.push(await transition('expire', {
                reservationId: item._id, expectedVersion: item.__v,
                reason: 'Checkout hold expired', reference: String(item._id),
            }, { key: `expire:${item._id}` }, true));
        } catch (error) {
            if (!['STALE_RESERVATION', 'INVALID_RESERVATION_STATE'].includes(error.code)) throw error;
        }
    }
    return outcomes;
}

async function getBalance(input, context = {}) {
    await authorize(context, null, true);
    return snapshot(await loadBalance(stockInput(input), { session: null }));
}

async function movementHistory(input, context = {}) {
    await authorize(context, null, true);
    const limit = input.limit == null ? 25 : integer(input.limit, 'LIMIT', 1);
    if (limit > 100) fail('INVALID_LIMIT', 400);
    const filter = stockInput(input);
    if (input.beforeId) {
        const cursor = await Movement.findOne({ ...filter, _id: objectId(input.beforeId, 'CURSOR') })
            .select('_id createdAt').lean();
        if (!cursor) fail('INVALID_CURSOR', 400);
        filter.$or = [{ createdAt: { $lt: cursor.createdAt } },
            { createdAt: cursor.createdAt, _id: { $lt: cursor._id } }];
    }
    return Movement.find(filter).sort({ createdAt: -1, _id: -1 }).limit(limit).lean();
}

async function reconcile(input, context = {}) {
    const data = stockInput(input);
    return mongoose.connection.transaction(async (session) => {
        await authorize(context, session, true);
        const balance = await loadBalance(data, { session });
        const match = { variantId: new mongoose.Types.ObjectId(data.variantId), locationId: data.locationId };
        const [ledger] = await Movement.aggregate([
            { $match: match },
            { $group: { _id: null, onHand: { $sum: '$deltaOnHand' }, reserved: { $sum: '$deltaReserved' },
                count: { $sum: 1 }, latestVersion: { $max: '$balanceVersion' } } },
        ]).session(session);
        const [commitments] = await Reservation.aggregate([
            { $match: { status: { $in: ['held', 'allocated'] },
                lines: { $elemMatch: match } } },
            { $unwind: '$lines' },
            { $match: { 'lines.variantId': match.variantId, 'lines.locationId': match.locationId } },
            { $group: { _id: null, reserved: { $sum: '$lines.quantity' } } },
        ]).session(session);
        const issues = [];
        if (!ledger || ledger.onHand !== balance.onHand || ledger.reserved !== balance.reserved
            || ledger.latestVersion !== balance.__v || ledger.count !== balance.__v + 1) issues.push('LEDGER_MISMATCH');
        if ((commitments?.reserved || 0) !== balance.reserved) issues.push('RESERVATION_MISMATCH');
        if (balance.discrepancy?.observed != null) issues.push('PHYSICAL_DISCREPANCY');
        return { balance: snapshot(balance), issues, consistent: issues.length === 0, observedAt: new Date() };
    }, { readConcern: { level: 'snapshot' }, readPreference: 'primary' });
}

module.exports = {
    InventoryError, initialize, getBalance, movementHistory, reconcile, reserve, receiveReturn, expireDue,
    receive: (input, context) => updateStock('receive', input, context),
    adjust: (input, context) => updateStock('adjust', input, context),
    count: (input, context) => updateStock('count', input, context),
    setSalesHold: (input, context) => updateStock('salesHold', input, context),
    // COD acceptance only. Verified online-payment integration remains with the future order workflow.
    allocateCod: (input, context) => transition('allocate', input, context),
    ship: (input, context) => transition('ship', input, context),
    release: (input, context) => transition('release', input, context),
};
