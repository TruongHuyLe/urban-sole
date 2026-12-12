const { test } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { randomUUID } = require('node:crypto');
const express = require('express');
const { productDetails, imageUrl } = require('../src/services/catalog');
const Product = require('../src/models/ModelProducts');
const Variant = require('../src/models/ModelProductVariant');
const Balance = require('../src/models/ModelInventoryBalance');
const Brand = require('../src/models/ModelBrand');
const Category = require('../src/models/ModelCategory');
const Color = require('../src/models/ModelColor');
const Chart = require('../src/models/ModelSizeChart');
const Media = require('../src/models/ModelMediaAsset');
const id = () => new mongoose.Types.ObjectId();

test('PDP image keys and product identifiers reject unsafe input', async () => {
    assert.equal(imageUrl('../secret'), null);
    assert.equal(imageUrl('images/../../secret'), null);
    assert.equal(imageUrl('images/shoe.jpg'), '/uploads/images/shoe.jpg');
    await assert.rejects(productDetails({ $ne: null }), /INVALID_PRODUCT_ID/);
});

test('real MongoDB public product detail contract', {
    skip: !process.env.INVENTORY_TEST_RUNNER && 'Set INVENTORY_TEST_RUNNER to enable isolated MongoDB tests.', timeout: 180000,
}, async (t) => {
    const { MongoMemoryReplSet } = require(process.env.INVENTORY_TEST_RUNNER);
    const repl = await MongoMemoryReplSet.create({ binary: { version: '7.0.16' }, replSet: { count: 1, storageEngine: 'wiredTiger' } });
    t.after(async () => { await mongoose.disconnect(); await repl.stop(); });
    await mongoose.connect(repl.getUri(), { dbName: `pdp_test_${randomUUID().replaceAll('-', '')}` });
    await Promise.all([Product, Variant, Balance, Brand, Category, Color, Chart, Media].map((model) => model.init()));
    const legacy = await Product.create({ name: 'Legacy shoe', price: 1200000, brand: 'Legacy', img: ['front.jpg', 'side.jpg'],
        description: '<p>Real description</p><script>alert(1)</script>' });
    await t.test('legacy preserves gallery while leaving size/color/stock unknown', async () => {
        const result = await productDetails(String(legacy._id));
        assert.equal(result.gallery.length, 2);
        assert.deepEqual(result.colorways, []);
        assert.equal(result.availability, 'unknown');
        assert.equal(result.purchaseEnabled, false);
        assert.equal(result.descriptionText, 'Real description');
        assert.equal(result.price.min, 1200000);
        await Product.updateOne({ _id: legacy._id }, { $set: { description: null } });
        assert.equal((await productDetails(String(legacy._id))).descriptionText, '');
    });
    const brand = await Brand.create({ key: 'brand', label: 'Verified Brand' });
    const red = await Color.create({ key: 'red', label: 'Red', swatch: '#ff0000' });
    const blue = await Color.create({ key: 'blue', label: 'Blue', swatch: '#0000ff' });
    const chart = await Chart.create({ key: 'chart', revision: 1, source: 'Verified chart', status: 'published',
        entries: [{ label: 'EU 40', sortOrder: 0 }, { label: 'EU 42', sortOrder: 1 }] });
    const asset = await Media.create({ storageKey: 'default.jpg', width: 800, height: 800, mimeType: 'image/jpeg', status: 'ready' });
    const blueAsset = await Media.create({ storageKey: 'blue.jpg', width: 800, height: 800, mimeType: 'image/jpeg', status: 'ready' });
    const colorways = [{ _id: id(), name: 'Red', colorIds: [red._id] }, { _id: id(), name: 'Blue', colorIds: [blue._id] }];
    const product = await Product.create({ name: 'Variant shoe', schemaVersion: 2, publicationState: 'published',
        brandId: brand._id, brand: brand.label, sizeChartId: chart._id, colorways,
        gallery: [{ assetId: asset._id, role: 'hero', alt: 'Default shoe' },
            { assetId: blueAsset._id, colorwayId: colorways[1]._id, role: 'hero', alt: 'Blue shoe' }] });
    const offers = [];
    for (const [colorIndex, sizeIndex, price, stock] of [[0, 0, 100, 0], [0, 1, 200, 5], [1, 1, 300, 3]]) {
        const variant = await Variant.create({ productId: product._id, colorwayId: colorways[colorIndex]._id,
            sizeChartId: chart._id, sizeOptionId: chart.entries[sizeIndex]._id, sku: randomUUID(),
            unitPrice: price, currency: 'VND', status: 'active' });
        await Balance.create({ variantId: variant._id, locationId: 'main', onHand: stock });
        offers.push(variant);
    }
    await t.test('color galleries and ordered size choices map to exact offers, with no stock leakage', async () => {
        const result = await productDetails(String(product._id));
        assert.equal(result.colorways.length, 2);
        assert.equal(result.colorways[0].sizes[0].label, 'EU 40');
        assert.equal(result.colorways[0].sizes[0].availability, 'unavailable');
        assert.equal(result.colorways[0].sizes[1].unitPrice, 200);
        assert.equal(result.colorways[1].sizes.length, 1);
        assert.equal(result.colorways[1].sizes[0].variantId, String(offers[2]._id));
        assert.equal(result.colorways[1].gallery[0].url, '/uploads/blue.jpg');
        assert.equal(result.colorways[0].gallery[0].url, '/uploads/default.jpg');
        assert.equal(result.availability, 'in_stock');
        assert.equal(result.purchaseEnabled, true);
        assert.ok(!JSON.stringify(result).includes('onHand'));
        assert.ok(!JSON.stringify(result).includes('reserved'));
    });
    await t.test('sales hold and missing inventory do not become purchasable size choices', async () => {
        await Balance.updateOne({ variantId: offers[1]._id }, { $set: { salesHold: true } });
        await Balance.deleteOne({ variantId: offers[2]._id });
        const result = await productDetails(String(product._id));
        assert.equal(result.colorways[0].sizes[1].availability, 'unavailable');
        assert.equal(result.colorways[1].sizes[0].availability, 'unknown');
        assert.equal(result.purchaseEnabled, false);
    });
    await t.test('HTTP rejects private/unknown products with the same error and returns no-store data', async (httpTest) => {
        const privateProduct = await Product.create({ name: 'Private', publicationState: 'draft' });
        const app = express(); app.use('/api/catalog', require('../src/routes/RoutesCatalog'));
        const server = await new Promise((resolve) => { const instance = app.listen(0, '127.0.0.1', () => resolve(instance)); });
        httpTest.after(() => new Promise((resolve) => { server.closeAllConnections(); server.close(resolve); }));
        const base = `http://127.0.0.1:${server.address().port}/api/catalog/products`;
        const response = await fetch(`${base}/${legacy._id}`);
        assert.equal(response.status, 200); assert.equal(response.headers.get('cache-control'), 'no-store');
        assert.equal((await response.json()).product.id, String(legacy._id));
        const hidden = await fetch(`${base}/${privateProduct._id}`);
        const absent = await fetch(`${base}/${id()}`);
        assert.equal(hidden.status, 404); assert.equal(absent.status, 404);
        assert.equal((await hidden.json()).error.code, (await absent.json()).error.code);
        assert.equal((await fetch(`${base}/${legacy._id}?stock=true`)).status, 400);
    });
});
