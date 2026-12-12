const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const mongoose = require('mongoose');
const express = require('express');
const cookieParser = require('cookie-parser');
const jwt = require('jsonwebtoken');
const { addItem } = require('../src/services/cart');
const Cart = require('../src/models/ModelCart');
const Payment = require('../src/models/ModelPayment');
const User = require('../src/models/ModelUser');
const Product = require('../src/models/ModelProducts');
const Variant = require('../src/models/ModelProductVariant');
const Balance = require('../src/models/ModelInventoryBalance');
const Brand = require('../src/models/ModelBrand');
const Category = require('../src/models/ModelCategory');
const Chart = require('../src/models/ModelSizeChart');
const Media = require('../src/models/ModelMediaAsset');
const Color = require('../src/models/ModelColor');
const id = () => new mongoose.Types.ObjectId();
const rejectsCode = (promise, code) => assert.rejects(promise, (error) => error.code === code);

test('cart identity, quantity and authoritative-field boundaries fail before writes', async () => {
    const input = { productId: String(id()), variantId: String(id()), quantity: 1 };
    await rejectsCode(addItem(null, input), 'UNAUTHENTICATED');
    const actor = { email: 'buyer@example.test' };
    for (const quantity of [0, -1, 1.5, '1', 51]) await rejectsCode(addItem(actor, { ...input, quantity }), 'INVALID_QUANTITY');
    await rejectsCode(addItem(actor, { ...input, price: 1 }), 'INVALID_CART_INPUT');
    await rejectsCode(addItem(actor, { ...input, userId: String(id()) }), 'INVALID_CART_INPUT');
});

test('isolated MongoDB PDP cart regressions', {
    skip: !process.env.INVENTORY_TEST_RUNNER && 'Set INVENTORY_TEST_RUNNER to run disposable database checks.', timeout: 180000,
}, async (t) => {
    const { MongoMemoryReplSet } = require(process.env.INVENTORY_TEST_RUNNER);
    const repl = await MongoMemoryReplSet.create({ binary: { version: '7.0.16' }, replSet: { count: 1, storageEngine: 'wiredTiger' } });
    t.after(async () => { await mongoose.disconnect(); await repl.stop(); });
    await mongoose.connect(repl.getUri(), { dbName: `cart_pdp_${randomUUID().replaceAll('-', '')}` });
    await Promise.all([Cart, User, Product, Variant, Balance, Brand, Category, Chart, Media, Color].map((model) => model.init()));
    const brand = await Brand.create({ key: 'brand', label: 'Brand' });
    const chart = await Chart.create({ key: 'chart', revision: 1, source: 'Verified', status: 'published', entries: [{ label: 'EU 40', sortOrder: 0 }] });
    const asset = await Media.create({ storageKey: 'shoe.jpg', mimeType: 'image/jpeg', width: 800, height: 800, status: 'ready' });
    const colorwayId = id();
    const product = await Product.create({ name: 'Purchasable shoe', brandId: brand._id, schemaVersion: 2,
        publicationState: 'published', sizeChartId: chart._id, colorways: [{ _id: colorwayId, name: 'White', colorIds: [id()] }],
        gallery: [{ assetId: asset._id, role: 'hero', alt: 'White shoe' }] });
    const variant = await Variant.create({ productId: product._id, colorwayId, sizeChartId: chart._id,
        sizeOptionId: chart.entries[0]._id, sku: 'WHITE-40', unitPrice: 1200000, currency: 'VND', status: 'active' });
    await Balance.create({ variantId: variant._id, locationId: 'main', onHand: 5, reserved: 1 });
    const input = { productId: String(product._id), variantId: String(variant._id), quantity: 1 };
    const newBuyer = () => User.create({ email: `${randomUUID()}@example.test`, phone: 123456789 });

    await t.test('signed owner gets server-priced exact variant and inventory is unchanged', async () => {
        const buyer = await newBuyer();
        const before = await Balance.findOne({ variantId: variant._id }).lean();
        const cart = await addItem({ email: buyer.email }, input);
        assert.equal(cart.user, buyer.email);
        assert.equal(cart.sumprice, 1200000);
        assert.equal(cart.products[0].price, 1200000);
        assert.equal(String(cart.products[0].variantId), String(variant._id));
        assert.equal(cart.products[0].sizeLabel, 'EU 40');
        assert.equal(cart.products[0].colorLabel, 'White');
        assert.deepEqual(await Balance.findOne({ variantId: variant._id }).lean(), before);
        const snapshot = new Payment({ products: cart.products });
        assert.equal(snapshot.validateSync(), undefined);
        assert.equal(snapshot.products[0].sizeLabel, 'EU 40');
        assert.equal(String(snapshot.products[0].variantId), String(variant._id));
    });

    await t.test('concurrent first additions make one cart and preserve both quantities', async () => {
        const buyer = await newBuyer();
        await Promise.all([addItem({ email: buyer.email }, input), addItem({ email: buyer.email }, input)]);
        const carts = await Cart.find({ user: buyer.email }).lean();
        assert.equal(carts.length, 1); assert.equal(carts[0].products.length, 1);
        assert.equal(carts[0].products[0].quantity, 2); assert.equal(carts[0].sumprice, 2400000);
    });

    await t.test('existing legacy lines remain and mixed total is recomputed', async () => {
        const buyer = await newBuyer();
        const old = await Cart.create({ user: buyer.email, products: [{ nameProduct: 'Other legacy shoe', price: 200000,
            quantity: 2, size: 41, img: 'old.jpg', type: 1 }], sumprice: 400000 });
        const updated = await addItem({ email: buyer.email }, input);
        assert.equal(String(updated._id), String(old._id));
        assert.equal(updated.products.length, 2); assert.equal(updated.products[0].size, 41);
        assert.equal(updated.sumprice, 1600000);
    });

    await t.test('legacy unknown offers, wrong parents, shortage and sales holds cannot be added', async () => {
        const buyer = await newBuyer(); const actor = { email: buyer.email };
        const legacy = await Product.create({ name: 'Legacy', price: 1000, img: ['old.jpg'] });
        await rejectsCode(addItem(actor, { ...input, productId: String(legacy._id) }), 'PRODUCT_NOT_PURCHASABLE');
        await rejectsCode(addItem(actor, { ...input, variantId: String(id()) }), 'VARIANT_UNAVAILABLE');
        await rejectsCode(addItem(actor, { ...input, quantity: 5 }), 'INSUFFICIENT_STOCK');
        await Balance.updateOne({ variantId: variant._id }, { $set: { salesHold: true } });
        await rejectsCode(addItem(actor, input), 'PRODUCT_NOT_PURCHASABLE');
        await Balance.updateOne({ variantId: variant._id }, { $set: { salesHold: false } });
        assert.equal(await Cart.countDocuments({ user: buyer.email }), 0);
    });

    await t.test('add HTTP route verifies JWT, rejects price/owner injection, and never targets another cart', async (httpTest) => {
        const secretBefore = process.env.JWT_SECRET;
        process.env.JWT_SECRET = 'isolated-cart-regression-secret';
        httpTest.after(() => { if (secretBefore == null) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = secretBefore; });
        const app = express(); app.use(cookieParser()); app.use(express.json()); app.use(require('../src/routes/RoutesCart'));
        const server = await new Promise((resolve) => { const instance = app.listen(0, '127.0.0.1', () => resolve(instance)); });
        httpTest.after(() => new Promise((resolve) => { server.closeAllConnections(); server.close(resolve); }));
        const buyer = await newBuyer(); const other = await newBuyer();
        const cookie = `Token=${jwt.sign({ email: buyer.email }, process.env.JWT_SECRET)}`;
        const post = (body, token = cookie) => fetch(`http://127.0.0.1:${server.address().port}/api/cart/items`, {
            method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Cookie: token } : {}) }, body: JSON.stringify(body),
        });
        assert.equal((await post(input, '')).status, 401);
        assert.equal((await post(input, `Token=${jwt.sign({ email: other.email }, 'wrong-secret')}`)).status, 403);
        assert.equal((await post({ ...input, price: 1 })).status, 400);
        assert.equal((await post({ ...input, ownerId: String(other._id) })).status, 400);
        const response = await post(input);
        assert.equal(response.status, 200); assert.equal((await response.json()).cart.user, buyer.email);
        assert.equal(await Cart.countDocuments({ user: other.email }), 0);
    });
});
