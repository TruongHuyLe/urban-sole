const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const mongoose = require('mongoose');
const inventory = require('../src/services/inventory');
const Balance = require('../src/models/ModelInventoryBalance');
const Reservation = require('../src/models/ModelStockReservation');
const Movement = require('../src/models/ModelStockMovement');
const Operation = require('../src/models/ModelInventoryOperation');
const User = require('../src/models/ModelUser');
const Product = require('../src/models/ModelProducts');
const Variant = require('../src/models/ModelProductVariant');
const SizeChart = require('../src/models/ModelSizeChart');
const id = () => new mongoose.Types.ObjectId();
const rejectsCode = (promise, code) => assert.rejects(promise, (error) => error.code === code);

test('inventory rejects malformed inputs before starting a database transaction', async () => {
    const base = { variantId: String(id()), locationId: 'main', expectedVersion: 0, reason: 'Count', reference: 'receipt-1' };
    for (const quantity of [-1, 0, 0.5, '1', Number.MAX_SAFE_INTEGER + 1]) {
        await rejectsCode(inventory.receive({ ...base, quantity }), 'INVALID_QUANTITY');
    }
    await rejectsCode(inventory.initialize({ ...base, variantId: { $ne: null } }), 'INVALID_VARIANT');
    await rejectsCode(inventory.adjust({ ...base, delta: 0 }), 'INVALID_DELTA');
    await rejectsCode(inventory.count({ ...base, observed: -1 }), 'INVALID_OBSERVED');
    await rejectsCode(inventory.setSalesHold({ ...base, enabled: 'false' }), 'INVALID_HOLD');
    await rejectsCode(inventory.reserve({ expiresAt: 'not-a-date' }), 'INVALID_EXPIRY');
    await rejectsCode(inventory.expireDue({ limit: 101 }), 'INVALID_LIMIT');
    assert.equal(mongoose.connection.readyState, 0);
});

test('reservation and ledger schemas retain evidence and validate quantity bounds', () => {
    const line = { variantId: id(), locationId: 'main', quantity: 2 };
    const data = { checkoutId: 'checkout-1', ownerId: id(), operationId: id(), status: 'held',
        expiresAt: new Date(), lines: [line] };
    assert.equal(new Reservation(data).validateSync(), undefined);
    assert.ok(new Reservation({ ...data, lines: [line, line] }).validateSync());
    assert.ok(new Reservation({ ...data, lines: [{ ...line, returned: 3 }] }).validateSync());
    assert.ok(new Reservation({ ...data, lines: [{ ...line, quantity: 1.5 }] }).validateSync());
    assert.ok(Reservation.schema.indexes().some(([keys, options]) => keys.checkoutId === 1 && options.unique));
    assert.ok(Operation.schema.indexes().some(([keys, options]) => keys.scope === 1 && keys.key === 1 && options.unique));
    for (const model of [Reservation, Movement, Operation]) {
        assert.ok(model.schema.indexes().every(([, options]) => options.expireAfterSeconds == null));
    }
});

test('real replica-set inventory transactions', {
    skip: !process.env.INVENTORY_TEST_RUNNER && 'Set INVENTORY_TEST_RUNNER to a temporary mongodb-memory-server installation.',
    timeout: 180000,
}, async (t) => {
    // The test creates its own disposable localhost server. Never accepts a project/production MongoDB URI.
    const { MongoMemoryReplSet } = require(process.env.INVENTORY_TEST_RUNNER);
    const repl = await MongoMemoryReplSet.create({
        binary: { version: '7.0.16' }, replSet: { count: 1, storageEngine: 'wiredTiger' },
    });
    t.after(async () => { await mongoose.disconnect(); await repl.stop(); });
    await mongoose.connect(repl.getUri(), { dbName: `inventory_test_${randomUUID().replaceAll('-', '')}` });
    await Promise.all([Balance, Reservation, Movement, Operation, Variant, Product, SizeChart, User].map((model) => model.init()));

    async function fixture(stocks = [5]) {
        const admin = await User.create({ email: `${randomUUID()}@example.test`, isAdmin: true });
        const customer = await User.create({ email: `${randomUUID()}@example.test` });
        const outsider = await User.create({ email: `${randomUUID()}@example.test` });
        const context = (user = admin, key = randomUUID()) => ({ userId: String(user._id), key });
        const chart = await SizeChart.create({ key: randomUUID(), revision: 1, source: 'test supplier',
            status: 'published', entries: [{ label: '41', sortOrder: 0 }] });
        const items = [];
        for (const stock of stocks) {
            const product = await Product.create({ name: 'Test shoe', schemaVersion: 2,
                publicationState: 'published', sizeChartId: chart._id,
                colorways: [{ name: 'Red', colorIds: [id()] }] });
            const variant = await Variant.create({ productId: product._id, sizeChartId: chart._id,
                colorwayId: product.colorways[0]._id, sizeOptionId: chart.entries[0]._id,
                sku: randomUUID(), unitPrice: 1000000, currency: 'VND', status: 'active' });
            const item = { variantId: String(variant._id), locationId: 'main' };
            await inventory.initialize({ ...item, reason: 'Provision', reference: 'fixture' }, context());
            if (stock) await inventory.receive({ ...item, expectedVersion: 0, quantity: stock,
                reason: 'Opening receipt', reference: 'fixture' }, context());
            items.push(item);
        }
        const hold = (lines = [{ ...items[0], quantity: 1 }], expiresAt = new Date(Date.now() + 60000).toISOString()) => ({
            checkoutId: randomUUID(), expiresAt, lines,
        });
        const state = async (item = items[0]) => (await inventory.getBalance(item, context()));
        const transition = (reservation, extra = {}) => ({ reservationId: String(reservation.reservationId),
            expectedVersion: reservation.version, reason: 'Verified operational handoff', reference: randomUUID(), ...extra });
        return { admin, customer, outsider, context, items, hold, state, transition };
    }

    await t.test('duplicate receipts replay the durable outcome and changed fingerprints conflict', async () => {
        const f = await fixture([0]);
        const ctx = f.context();
        const input = { ...f.items[0], expectedVersion: 0, quantity: 10, reason: 'Received', reference: 'physical-receipt' };
        const results = await Promise.all([inventory.receive(input, ctx), inventory.receive(input, ctx)]);
        assert.deepEqual(results[0], results[1]);
        await inventory.adjust({ ...f.items[0], expectedVersion: 1, delta: 1, reason: 'Correction', reference: 'count' }, f.context());
        assert.deepEqual(await inventory.receive(input, ctx), results[0]);
        await rejectsCode(inventory.receive({ ...input, quantity: 9 }, ctx), 'IDEMPOTENCY_CONFLICT');
        assert.equal((await f.state()).onHand, 11);
        assert.equal(await Movement.countDocuments({ operationId: results[0].operationId }), 1);
    });

    await t.test('authorization and missing balance reject without stock changes', async () => {
        const f = await fixture();
        const input = { ...f.items[0], expectedVersion: 1, quantity: 1, reason: 'Receipt', reference: 'test' };
        await rejectsCode(inventory.receive(input, f.context(f.customer)), 'FORBIDDEN');
        await rejectsCode(inventory.getBalance(f.items[0], f.context(f.customer)), 'FORBIDDEN');
        await rejectsCode(inventory.getBalance({ variantId: String(id()), locationId: 'main' }, f.context()), 'UNKNOWN_INVENTORY');
        await rejectsCode(inventory.initialize({ ...input, variantId: String(id()) }, f.context()), 'UNKNOWN_VARIANT');
        assert.equal((await f.state()).onHand, 5);
    });

    await t.test('concurrent final-unit holds cannot oversell', async () => {
        const f = await fixture([1]);
        const results = await Promise.allSettled([
            inventory.reserve(f.hold(), f.context(f.customer)), inventory.reserve(f.hold(), f.context(f.outsider)),
        ]);
        assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1);
        const balance = await f.state();
        assert.equal(balance.reserved, 1);
        assert.equal(balance.available, 0);
        assert.equal((await inventory.reconcile(f.items[0], f.context())).consistent, true);
    });

    await t.test('multi-line shortage rolls back balances, movements and receipt', async () => {
        const f = await fixture([4, 0]);
        const ctx = f.context(f.customer);
        const input = f.hold(f.items.map((item) => ({ ...item, quantity: 1 })));
        await rejectsCode(inventory.reserve(input, ctx), 'INSUFFICIENT_STOCK');
        for (const item of f.items) assert.equal((await f.state(item)).reserved, 0);
        assert.equal(await Operation.countDocuments({ key: ctx.key }), 0);
        assert.equal(await Reservation.countDocuments({ checkoutId: input.checkoutId }), 0);
    });

    await t.test('one checkout cannot acquire a second reservation under another command key', async () => {
        const f = await fixture(); const input = f.hold();
        await inventory.reserve(input, f.context(f.customer));
        await rejectsCode(inventory.reserve(input, f.context(f.customer)), 'DUPLICATE_INVENTORY_IDENTITY');
        assert.equal((await f.state()).reserved, 1);
    });

    await t.test('duplicates coalesce and initial single-location bound is enforced', async () => {
        const f = await fixture();
        const held = await inventory.reserve(f.hold([{ ...f.items[0], quantity: 1 }, { ...f.items[0], quantity: 2 }]), f.context(f.customer));
        assert.equal((await f.state()).reserved, 3);
        assert.equal((await Reservation.findById(held.reservationId)).lines.length, 1);
        await rejectsCode(inventory.reserve(f.hold([{ ...f.items[0], quantity: 1 },
            { ...f.items[0], locationId: 'other', quantity: 1 }]), f.context(f.customer)), 'MULTI_LOCATION_UNSUPPORTED');
    });

    await t.test('COD allocation does not deduct on-hand; shipment and inspected return do', async () => {
        const f = await fixture([10]);
        const held = await inventory.reserve(f.hold([{ ...f.items[0], quantity: 3 }]), f.context(f.customer));
        await rejectsCode(inventory.allocateCod(f.transition(held), f.context(f.customer)), 'FORBIDDEN');
        const allocated = await inventory.allocateCod(f.transition(held), f.context());
        assert.equal((await f.state()).onHand, 10);
        const shipment = f.transition(allocated); const shipCtx = f.context();
        const shipped = await inventory.ship(shipment, shipCtx);
        assert.deepEqual(await inventory.ship(shipment, shipCtx), shipped);
        assert.equal((await f.state()).onHand, 7);
        assert.equal((await f.state()).reserved, 0);
        await rejectsCode(inventory.ship(f.transition(shipped), f.context()), 'INVALID_RESERVATION_STATE');
        await rejectsCode(inventory.release(f.transition(shipped), f.context()), 'INVALID_RESERVATION_STATE');
        const input = { ...f.transition(shipped), inspectionOutcome: 'sellable', lines: [{ ...f.items[0], quantity: 1 }] };
        const ctx = f.context();
        const received = await inventory.receiveReturn(input, ctx);
        assert.deepEqual(await inventory.receiveReturn(input, ctx), received);
        assert.equal((await f.state()).onHand, 8);
        await rejectsCode(inventory.receiveReturn({ ...input, expectedVersion: received.version }, f.context()), 'DUPLICATE_INVENTORY_IDENTITY');
        assert.equal((await f.state()).onHand, 8);
        await rejectsCode(inventory.receiveReturn({ ...f.transition(received), inspectionOutcome: 'sellable',
            lines: [{ ...f.items[0], quantity: 3 }] }, f.context()), 'EXCESS_RETURN');
        assert.equal((await inventory.reconcile(f.items[0], f.context())).consistent, true);
    });

    await t.test('owner cancellation releases once and other owners cannot cancel it', async () => {
        const f = await fixture();
        const held = await inventory.reserve(f.hold(), f.context(f.customer));
        await rejectsCode(inventory.release(f.transition(held), f.context(f.outsider)), 'FORBIDDEN');
        const input = f.transition(held); const ctx = f.context(f.customer);
        const released = await inventory.release(input, ctx);
        assert.deepEqual(await inventory.release(input, ctx), released);
        assert.equal((await f.state()).reserved, 0);
        assert.equal((await f.state()).onHand, 5);
    });

    await t.test('expiry releases overdue holds while delayed allocation fails', async () => {
        const f = await fixture();
        const held = await inventory.reserve(f.hold(undefined, new Date(Date.now() + 700).toISOString()), f.context(f.customer));
        await new Promise((resolve) => setTimeout(resolve, 750));
        await rejectsCode(inventory.allocateCod(f.transition(held), f.context()), 'HOLD_EXPIRED');
        await Promise.all([inventory.expireDue(), inventory.expireDue()]);
        assert.equal((await Reservation.findById(held.reservationId)).status, 'expired');
        assert.equal((await f.state()).reserved, 0);
        assert.equal((await f.state()).onHand, 5);
    });

    await t.test('sales hold blocks new reservations but preserves accepted allocations', async () => {
        const f = await fixture();
        const held = await inventory.reserve(f.hold(), f.context(f.customer));
        const allocated = await inventory.allocateCod(f.transition(held), f.context());
        await inventory.setSalesHold({ ...f.items[0], expectedVersion: 2, enabled: true,
            reason: 'Inspection', reference: 'inspection-1' }, f.context());
        await rejectsCode(inventory.reserve(f.hold(), f.context(f.customer)), 'SALES_HOLD');
        await inventory.ship(f.transition(allocated), f.context());
        assert.equal((await f.state()).onHand, 4);
    });

    await t.test('stale counts conflict; shortage below commitments records an operational discrepancy', async () => {
        const f = await fixture();
        await inventory.reserve(f.hold([{ ...f.items[0], quantity: 3 }]), f.context(f.customer));
        await rejectsCode(inventory.count({ ...f.items[0], expectedVersion: 1, observed: 5,
            reason: 'Physical count', reference: 'count' }, f.context()), 'STALE_BALANCE');
        const counted = await inventory.count({ ...f.items[0], expectedVersion: 2, observed: 1,
            reason: 'Shortage', reference: 'count' }, f.context());
        assert.equal(counted.balance.onHand, 5);
        assert.equal(counted.balance.reserved, 3);
        assert.equal(counted.balance.salesHold, true);
        assert.equal(counted.balance.discrepancy.observed, 1);
        await rejectsCode(inventory.setSalesHold({ ...f.items[0], expectedVersion: 3, enabled: false,
            reason: 'Clear', reference: 'count' }, f.context()), 'UNRESOLVED_DISCREPANCY');
        assert.ok((await inventory.reconcile(f.items[0], f.context())).issues.includes('PHYSICAL_DISCREPANCY'));
    });

    await t.test('cancel versus ship has exactly one committed stock effect', async () => {
        const f = await fixture();
        const held = await inventory.reserve(f.hold(), f.context(f.customer));
        const allocated = await inventory.allocateCod(f.transition(held), f.context());
        const results = await Promise.allSettled([
            inventory.ship(f.transition(allocated), f.context()), inventory.release(f.transition(allocated), f.context()),
        ]);
        assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1);
        const balance = await f.state();
        assert.equal(balance.reserved, 0);
        assert.ok([4, 5].includes(balance.onHand));
        assert.equal((await inventory.reconcile(f.items[0], f.context())).consistent, true);
    });

    await t.test('caller transaction rollback also removes inventory writes and outcomes', async () => {
        const f = await fixture(); const ctx = f.context(f.customer);
        await assert.rejects(mongoose.connection.transaction(async (session) => {
            await inventory.reserve(f.hold(), { ...ctx, session });
            throw new Error('Simulated order snapshot failure');
        }), /Simulated order snapshot failure/);
        assert.equal((await f.state()).reserved, 0);
        assert.equal(await Operation.countDocuments({ key: ctx.key }), 0);
    });

    await t.test('retired variants block new holds but allow existing allocation fulfillment', async () => {
        const f = await fixture();
        const held = await inventory.reserve(f.hold(), f.context(f.customer));
        const allocated = await inventory.allocateCod(f.transition(held), f.context());
        await Variant.updateOne({ _id: f.items[0].variantId }, { $set: { status: 'discontinued' } });
        await rejectsCode(inventory.reserve(f.hold(), f.context(f.customer)), 'UNAVAILABLE_VARIANT');
        await inventory.ship(f.transition(allocated), f.context());
        assert.equal((await f.state()).onHand, 4);
    });

    await t.test('movement history paginates and reconciliation detects unsupported direct writes', async () => {
        const f = await fixture();
        const first = await inventory.movementHistory({ ...f.items[0], limit: 1 }, f.context());
        const second = await inventory.movementHistory({ ...f.items[0], limit: 1, beforeId: first[0]._id }, f.context());
        assert.equal(first.length, 1); assert.equal(second.length, 1);
        assert.notEqual(String(first[0]._id), String(second[0]._id));
        await Balance.updateOne(f.items[0], { $inc: { onHand: 1 } });
        assert.ok((await inventory.reconcile(f.items[0], f.context())).issues.includes('LEDGER_MISMATCH'));
    });
});
