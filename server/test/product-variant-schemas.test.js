const { test } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const Product = require('../src/models/ModelProducts');
const Variant = require('../src/models/ModelProductVariant');
const SizeChart = require('../src/models/ModelSizeChart');
const Color = require('../src/models/ModelColor');
const MediaAsset = require('../src/models/ModelMediaAsset');
const Balance = require('../src/models/ModelInventoryBalance');

// Offline validation only: no connection, index creation, migration or fixture writes.
const id = () => new mongoose.Types.ObjectId();
const variantData = () => ({
    productId: id(), colorwayId: id(), sizeChartId: id(), sizeOptionId: id(),
    sku: ' US-RUN-41 ', unitPrice: 1500000, currency: 'VND',
});
const chartData = () => ({
    key: 'brand-road-adult', revision: 1, source: 'Verified supplier chart',
    entries: [{ label: 'EU 41', labels: { eu: '41', uk: '7' }, sortOrder: 0 }],
});
const productData = () => ({
    name: 'Running shoe', schemaVersion: 2, sizeChartId: id(), publicationState: 'draft',
    colorways: [{ _id: id(), name: 'Red', colorIds: [id()] }],
});
const invalid = (document, path) => {
    const error = document.validateSync();
    assert.ok(error, `Expected invalid ${path}`);
    assert.ok(error.errors[path], `Expected ${path}: ${error.message}`);
};

test('legacy product fields and collection remain compatible', () => {
    const legacy = new Product({ name: 'Legacy', price: 999000, img: ['old.jpg'], sku: 'model-code' });
    assert.equal(legacy.validateSync(), undefined);
    assert.equal(legacy.schemaVersion, 1);
    assert.equal(legacy.colorways, undefined);
    assert.equal(legacy.gallery, undefined);
    assert.equal(legacy.price, 999000);
    assert.equal(legacy.sku, 'model-code');
    assert.equal(Product.collection.name, 'products');
    assert.equal(Product.schema.options.versionKey, '__v');
    assert.equal(Product.schema.options.optimisticConcurrency, true);
});

test('v2 requires explicit sizing, publication and actual colorways', () => {
    const product = new Product(productData());
    assert.equal(product.validateSync(), undefined);
    for (const field of ['sizeChartId', 'publicationState', 'colorways']) {
        const data = productData(); delete data[field];
        invalid(new Product(data), field);
    }
    invalid(new Product({ ...productData(), colorways: [] }), 'colorways');
    invalid(new Product({ ...productData(), colorways: [{ _id: null, name: 'Red', colorIds: [id()] }] }), 'colorways.0._id');
    const colorway = productData().colorways[0];
    invalid(new Product({ ...productData(), colorways: [colorway, colorway] }), 'colorways');
    invalid(new Product({ ...productData(), colorways: Array.from({ length: 21 }, () => ({ name: 'Red', colorIds: [id()] })) }), 'colorways');
    invalid(new Product({ ...productData(), colorways: [{ name: 'Red', colorIds: [] }] }), 'colorways.0.colorIds');
    const color = id();
    invalid(new Product({ ...productData(), colorways: [{ name: 'Red', colorIds: [color, color] }] }), 'colorways.0.colorIds');
});

test('gallery scopes use owned colorways and unique hero assignments', () => {
    const data = productData();
    const placement = { assetId: id(), colorwayId: data.colorways[0]._id, role: 'hero', alt: 'Red running shoe' };
    assert.equal(new Product({ ...data, gallery: [placement] }).validateSync(), undefined);
    invalid(new Product({ ...data, gallery: [{ ...placement, colorwayId: id() }] }), 'gallery');
    invalid(new Product({ ...data, gallery: [placement, { ...placement, assetId: id() }] }), 'gallery');
    invalid(new Product({ ...data, gallery: Array.from({ length: 31 }, () => ({ ...placement, role: 'detail' })) }), 'gallery');
    invalid(new Product({ ...data, gallery: [{ ...placement, order: 0.5 }] }), 'gallery.0.order');
    invalid(new Product({ ...data, gallery: [{ ...placement, alt: '' }] }), 'gallery.0.alt');
});

test('variant canonical SKU, identity and explicit whole-VND money', () => {
    const variant = new Variant(variantData());
    assert.equal(variant.validateSync(), undefined);
    assert.equal(variant.sku, 'US-RUN-41');
    assert.equal(variant.skuNormalized, 'US-RUN-41');
    assert.equal(variant.status, 'draft');
    for (const sku of ['AB', 'BAD SKU', 'BAD/SKU', 'A'.repeat(65), 'ab\u00df', 123]) {
        invalid(new Variant({ ...variantData(), sku }), 'sku');
    }
    invalid(new Variant({ ...variantData(), skuNormalized: 'OTHER' }), 'skuNormalized');
    for (const unitPrice of [-1, 1.5, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
        invalid(new Variant({ ...variantData(), unitPrice }), 'unitPrice');
    }
    for (const field of ['productId', 'colorwayId', 'sizeChartId', 'sizeOptionId', 'currency', 'unitPrice']) {
        const data = variantData(); delete data[field];
        invalid(new Variant(data), field);
    }
    invalid(new Variant({ ...variantData(), currency: 'USD' }), 'currency');
    invalid(new Variant({ ...variantData(), status: 'unknown' }), 'status');
    const stored = Variant.hydrate(variant.toObject());
    for (const field of ['productId', 'colorwayId', 'sizeChartId', 'sizeOptionId']) {
        const original = String(stored[field]); stored[field] = id();
        assert.equal(String(stored[field]), original);
    }
    stored.sku = 'NEW-SKU'; stored.skuNormalized = 'NEW-SKU';
    assert.equal(stored.sku, 'US-RUN-41');
    assert.equal(stored.skuNormalized, 'US-RUN-41');
    stored.unitPrice = 1600000;
    assert.equal(stored.validateSync(), undefined);
    assert.equal(Variant.schema.path('stock'), undefined);
    assert.equal(Variant.schema.path('onHand'), undefined);
});

test('size charts have bounded, immutable revision entries', () => {
    const chart = new SizeChart(chartData());
    assert.equal(chart.validateSync(), undefined);
    const entry = chart.entries[0].toObject();
    invalid(new SizeChart({ ...chartData(), entries: [] }), 'entries');
    invalid(new SizeChart({ ...chartData(), entries: [{ _id: null, label: '41', sortOrder: 0 }] }), 'entries.0._id');
    invalid(new SizeChart({ ...chartData(), entries: [entry, { ...entry, sortOrder: 1 }] }), 'entries');
    invalid(new SizeChart({ ...chartData(), entries: [{ label: '41', sortOrder: 0 }, { label: '42', sortOrder: 0 }] }), 'entries');
    invalid(new SizeChart({ ...chartData(), entries: Array.from({ length: 81 }, (_, sortOrder) => ({ label: String(sortOrder), sortOrder })) }), 'entries');
    invalid(new SizeChart({ ...chartData(), revision: 1.5 }), 'revision');
    const stored = SizeChart.hydrate(chart.toObject());
    stored.entries[0].label = 'Changed meaning';
    invalid(stored, 'entries');
    const appended = SizeChart.hydrate(chart.toObject());
    appended.entries.push({ label: '42', sortOrder: 1 });
    invalid(appended, 'entries');
    const statusOnly = SizeChart.hydrate(chart.toObject());
    statusOnly.status = 'published';
    assert.equal(statusOnly.validateSync(), undefined);
});

test('canonical colors and media constrain public display metadata', () => {
    const color = new Color({ key: ' RED ', label: 'Red', swatch: '#ff0000' });
    assert.equal(color.validateSync(), undefined);
    assert.equal(color.key, 'red');
    invalid(new Color({ key: 'red', label: 'Red', swatch: 'javascript:alert(1)' }), 'swatch');
    const asset = { storageKey: 'products/red.jpg', mimeType: 'image/jpeg', width: 1000, height: 1000 };
    assert.equal(new MediaAsset(asset).validateSync(), undefined);
    invalid(new MediaAsset({ ...asset, width: 0 }), 'width');
    invalid(new MediaAsset({ ...asset, mimeType: 'image/svg+xml' }), 'mimeType');
    invalid(new MediaAsset({ ...asset, renditions: [{ storageKey: 'small.jpg', width: 100, height: 100 }, { storageKey: 'small.jpg', width: 200, height: 200 }] }), 'renditions');
});

test('inventory has one quantity authority with nonnegative integer invariants', () => {
    const data = { variantId: id(), locationId: 'main' };
    const empty = new Balance(data);
    assert.equal(empty.validateSync(), undefined);
    assert.equal(empty.available, 0);
    const balance = new Balance({ ...data, onHand: 5, reserved: 2 });
    assert.equal(balance.validateSync(), undefined);
    assert.equal(balance.available, 3);
    for (const value of [-1, 0.5, Number.MAX_SAFE_INTEGER + 1, Infinity]) {
        invalid(new Balance({ ...data, onHand: value }), 'onHand');
        invalid(new Balance({ ...data, onHand: 5, reserved: value }), 'reserved');
    }
    invalid(new Balance({ ...data, onHand: 1, reserved: 2 }), 'reserved');
    const reduced = Balance.hydrate(balance.toObject());
    reduced.onHand = 1;
    invalid(reduced, 'reserved');
    assert.equal(Balance.schema.path('available'), undefined);
});

test('new collections declare the uniqueness needed for future database enforcement', () => {
    const unique = (model, keys) => assert.ok(model.schema.indexes().some(([index, options]) =>
        JSON.stringify(index) === JSON.stringify(keys) && options.unique === true));
    unique(Variant, { skuNormalized: 1 });
    unique(Variant, { productId: 1, colorwayId: 1, sizeOptionId: 1 });
    unique(Balance, { variantId: 1, locationId: 1 });
    unique(SizeChart, { key: 1, revision: 1 });
    unique(Color, { key: 1 });
    unique(MediaAsset, { storageKey: 1 });
    assert.equal(Variant.collection.name, 'productVariants');
    assert.equal(Balance.collection.name, 'inventoryBalances');
    assert.equal(SizeChart.collection.name, 'sizeCharts');
    assert.equal(MediaAsset.collection.name, 'mediaAssets');
    // This checks declarations only. Concurrent duplicate writes require a real indexed MongoDB test.
    assert.equal(mongoose.connection.readyState, 0);
});
