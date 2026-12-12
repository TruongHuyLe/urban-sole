const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const mongoose = require('mongoose');
const express = require('express');
const util = require('../src/utils/search');
const service = require('../src/services/search');
const Product = require('../src/models/ModelProducts');
const Variant = require('../src/models/ModelProductVariant');
const Balance = require('../src/models/ModelInventoryBalance');
const Brand = require('../src/models/ModelBrand');
const Category = require('../src/models/ModelCategory');
const Chart = require('../src/models/ModelSizeChart');
const Color = require('../src/models/ModelColor');
const Media = require('../src/models/ModelMediaAsset');
const { rebuild } = require('../scripts/rebuild-search');
const id = () => new mongoose.Types.ObjectId();
const rejectsCode = (promise, code) => assert.rejects(promise, (error) => error.code === code);

test('Vietnamese normalization, bounded token groups and strict query validation', () => {
    assert.equal(util.normalize('  ĐÔI giày—THỂ THAO! '), 'doi giay the thao');
    assert.deepEqual(util.tokens('giày GIÀY chạy'), ['giay', 'chay']);
    assert.deepEqual(util.tokenGroups(['runner'], { runner: ['run', 'running', 'jog', 'bad'] }), [['runner', 'run', 'running', 'jog']]);
    for (const query of [
        { q: { $regex: '.*' } }, { q: 'x' }, { q: '..' }, { sale: 'true' }, { minRating: '4' },
        { minPrice: '1.5' }, { minPrice: '900', maxPrice: '100' }, { limit: '49' }, { sort: 'rating' },
        { brandId: '$ne' }, { brandId: Array(11).fill(String(id())) },
        { q: 'shoe', sku: 'SKU-1' }, { sizeLabel: '41' }, { sizeSystem: 'eu', sizeLabel: '41', sizeOptionId: String(id()) },
        { facets: ['brand', 'color', 'size', 'price', 'category'] }, { availability: 'unknown' },
        { q: Array(2).fill('shoe') }, { q: 'a b c d e f g h i j k' },
    ]) assert.throws(() => util.parseQuery(query), util.SearchError);
    assert.equal(util.parseQuery({}).sort, 'newest');
    assert.equal(util.parseQuery({ q: 'shoe' }).sort, 'relevance');
    assert.equal(util.parseQuery({}).availability, 'any');
});

test('signed cursor binds the complete accepted query and rejects tampering', () => {
    const query = util.parseQuery({ q: 'running shoe', limit: '2' });
    const tuple = [2, 16, 'running shoe', String(id())];
    const cursor = util.signCursor(query, tuple);
    assert.deepEqual(util.readCursor({ ...query, cursor }), tuple);
    assert.throws(() => util.readCursor({ ...query, limit: 3, cursor }), /MISMATCHED_CURSOR/);
    assert.throws(() => util.readCursor({ ...query, cursor: `${cursor}x` }), /INVALID_CURSOR/);
});

test('real MongoDB search, facets and HTTP APIs', {
    skip: !process.env.INVENTORY_TEST_RUNNER && 'Set INVENTORY_TEST_RUNNER to a temporary mongodb-memory-server installation.',
    timeout: 180000,
}, async (t) => {
    const { MongoMemoryReplSet } = require(process.env.INVENTORY_TEST_RUNNER);
    const repl = await MongoMemoryReplSet.create({ binary: { version: '7.0.16' }, replSet: { count: 1, storageEngine: 'wiredTiger' } });
    t.after(async () => { await mongoose.disconnect(); await repl.stop(); });
    await mongoose.connect(repl.getUri(), { dbName: `search_test_${randomUUID().replaceAll('-', '')}` });
    await Promise.all([Product, Variant, Balance, Brand, Category, Chart, Color, Media].map((model) => model.init()));
    const brand = await Brand.create({ key: 'test-brand', label: 'Urban Test' });
    const otherBrand = await Brand.create({ key: 'other-brand', label: 'Other Test' });
    const root = await Category.create({ key: 'shoes', label: 'Shoes' });
    const category = await Category.create({ key: 'running', label: 'Running', parentId: root._id, ancestorIds: [root._id] });
    const red = await Color.create({ key: 'red', label: 'Red', swatch: '#ff0000' });
    const blue = await Color.create({ key: 'blue', label: 'Blue', swatch: '#0000ff' });
    const chart = await Chart.create({ key: 'adult', revision: 1, source: 'Verified test chart', status: 'published',
        entries: [{ label: 'EU 40', labels: { eu: '40', uk: '6' }, sortOrder: 0 },
            { label: 'EU 42', labels: { eu: '42', uk: '8' }, sortOrder: 1 }] });
    async function product(name, options = {}, offers = [{ color: red, size: 0, price: 1000, stock: 4 }]) {
        const asset = await Media.create({ storageKey: `${randomUUID()}.jpg`, mimeType: 'image/jpeg',
            width: 1000, height: 1000, status: 'ready' });
        const colors = [...new Set(offers.map((offer) => String(offer.color._id)))];
        const colorways = colors.map((colorId) => ({ _id: id(), name: colorId === String(red._id) ? 'Red' : 'Blue', colorIds: [colorId] }));
        const doc = await Product.create({ name, slug: util.normalize(name).replaceAll(' ', '-'), brand: brand.label,
            brandId: brand._id, categoryIds: [category._id], audiences: ['unisex'], activities: ['running'],
            schemaVersion: 2, publicationState: 'published', sizeChartId: chart._id,
            colorways, gallery: [{ assetId: asset._id, role: 'hero', alt: name }], ...options });
        const variants = [];
        for (const offer of offers) {
            const variant = await Variant.create({ productId: doc._id, sizeChartId: chart._id,
                sizeOptionId: chart.entries[offer.size]._id,
                colorwayId: colorways.find((colorway) => String(colorway.colorIds[0]) === String(offer.color._id))._id,
                sku: `TEST-${randomUUID()}`, unitPrice: offer.price, currency: 'VND', status: 'active' });
            if (offer.stock !== null) await Balance.create({ variantId: variant._id, locationId: 'main',
                onHand: offer.stock, reserved: offer.reserved || 0, salesHold: !!offer.hold });
            variants.push(variant);
        }
        return { doc, variants, asset };
    }
    const cross = await product('Đôi giày chạy bộ', {}, [
        { color: red, size: 0, price: 100, stock: 0 }, { color: blue, size: 1, price: 300, stock: 5 },
    ]);
    const red42 = await product('Giày chạy bộ cao cấp', {}, [{ color: red, size: 1, price: 500, stock: 2 }]);
    const hidden = await product('Private secret runner', { publicationState: 'draft' });
    await Product.create({ name: 'Legacy shoe', price: 0, brand: brand.label });

    await t.test('complete token coverage, accent normalization and public projection', async () => {
        const result = await service.search({ q: 'ĐÔI giày chạy bộ' });
        assert.equal(result.items.length, 1);
        assert.equal(result.items[0].id, String(cross.doc._id));
        assert.equal(result.appliedQuery.mode, 'keyword');
        assert.equal(result.total.value, 1);
        assert.ok(!JSON.stringify(result).includes('onHand'));
        assert.ok(!JSON.stringify(result).includes('supplierSku'));
        assert.equal((await service.search({ q: 'giay impossible' })).total.value, 0);
        assert.equal((await service.search({ q: 'private' })).total.value, 0);
        assert.equal((await service.search({ q: 'legacy' })).total.value, 0);
    });

    await t.test('size, color, price and stock use one actual offer', async () => {
        const result = await service.search({ colorId: String(red._id), sizeOptionId: String(chart.entries[1]._id), availability: 'in_stock' });
        assert.deepEqual(result.items.map((item) => item.id), [String(red42.doc._id)]);
        assert.equal(result.items[0].price.min, 500);
        assert.equal((await service.search({ colorId: String(red._id), sizeSystem: 'eu', sizeLabel: '42', maxPrice: '400' })).total.value, 0);
        assert.equal((await service.search({ q: 'doi', colorId: String(red._id), availability: 'in_stock' })).total.value, 0);
        const blueOnly = await service.search({ q: 'doi', colorId: String(blue._id) });
        assert.equal(blueOnly.items[0].price.min, 300);
        assert.equal(blueOnly.items[0].offer.unitPrice, 300);
        assert.equal(blueOnly.items[0].offer.availability, 'in_stock');
    });

    await t.test('exact SKU never falls back to a conflicting sibling', async () => {
        const exact = await service.search({ sku: cross.variants[0].sku.toLowerCase() });
        assert.equal(exact.items[0].offer.variantId, String(cross.variants[0]._id));
        assert.equal(exact.items[0].price.max, 100);
        assert.equal((await service.search({ q: cross.variants[0].sku, availability: 'in_stock' })).total.value, 0);
        assert.equal((await service.search({ sku: cross.variants[0].sku, colorId: String(blue._id) })).total.value, 0);
        assert.equal((await service.search({ sku: hidden.variants[0].sku })).total.value, 0);
        assert.equal((await service.search({ sku: 'MISSING-SKU' })).total.value, 0);
    });

    await t.test('self-excluding facets count distinct products before pagination', async () => {
        const input = { q: 'giay', colorId: String(red._id), availability: 'in_stock', limit: '1', facets: ['color', 'size', 'price', 'category'] };
        const result = await service.search(input);
        assert.equal(result.total.value, 1);
        assert.equal(result.facets.color.buckets.find((bucket) => bucket.value === String(blue._id)).count, 1);
        assert.equal(result.facets.color.buckets.find((bucket) => bucket.value === String(red._id)).count, 1);
        assert.equal(result.facets.size.buckets.find((bucket) => bucket.value === String(chart.entries[1]._id)).count, 1);
        assert.equal(result.facets.category.buckets.find((bucket) => bucket.value === String(root._id)).count, 1);
        const zero = await service.search({ q: 'doi', colorId: String(red._id), availability: 'in_stock', facets: 'color' });
        const bucket = zero.facets.color.buckets.find((item) => item.value === String(red._id));
        assert.equal(bucket.count, 0); assert.equal(bucket.selected, true);
        const sizes = await service.search({ q: 'doi', colorId: String(blue._id), sizeSystem: 'eu', sizeLabel: '40', facets: 'size' });
        assert.equal(sizes.total.value, 0);
        assert.equal(sizes.facets.size.buckets.find((item) => item.value === String(chart.entries[0]._id)).selected, true);
    });

    await t.test('hierarchy, unisex semantics and controlled unknown filters', async () => {
        assert.equal((await service.search({ categoryId: String(root._id), audience: 'men' })).total.value, 2);
        assert.equal((await service.search({ audience: 'kids' })).total.value, 0);
        assert.equal((await service.search({ brandId: String(otherBrand._id) })).total.value, 0);
        await rejectsCode(service.search({ brandId: String(id()) }), 'UNKNOWN_brandId');
        await rejectsCode(service.search({ sizeSystem: 'eu', sizeLabel: '99' }), 'UNKNOWN_SIZE_LABEL');
        await rejectsCode(service.search({ activity: 'guessed' }), 'UNKNOWN_ACTIVITY');
        const result = await service.search({ audience: 'men', facets: 'audience' });
        assert.equal(result.facets.audience.buckets.find((bucket) => bucket.value === 'men').count, result.total.value);
        assert.equal(result.facets.audience.buckets.find((bucket) => bucket.value === 'women').count, result.total.value);
    });

    await t.test('ranking is deterministic, deduplicated and evaluates the full matching set', async () => {
        const exact = await product('Rank Runner');
        const partial = await product('Rank Runner Extra');
        const alias = await product('Alias shoe', { modelNames: ['Rank Runner'] });
        const brandMatch = await product('Unrelated shape', { brand: 'Rank Runner' });
        const ranked = await service.search({ q: 'rank runner' });
        const ids = ranked.items.map((item) => item.id);
        assert.ok(ids.indexOf(String(exact.doc._id)) < ids.indexOf(String(partial.doc._id)));
        assert.ok(ids.indexOf(String(alias.doc._id)) < ids.indexOf(String(partial.doc._id)));
        assert.ok(ids.indexOf(String(partial.doc._id)) < ids.indexOf(String(brandMatch.doc._id)));
        assert.deepEqual((await service.search({ q: 'rank rank runner' })).items.map((item) => item.id), ids);
    });

    await t.test('all sort cursors bind the query; total/facets ignore the cursor slice', async () => {
        for (const sort of ['relevance', 'name_asc', 'price_asc', 'price_desc', 'newest']) {
            const query = { q: 'rank runner', limit: '1', sort, facets: 'brand' };
            const first = await service.search(query);
            const second = await service.search({ ...query, cursor: first.pagination.nextCursor });
            assert.notEqual(first.items[0].id, second.items[0].id);
            assert.equal(first.total.value, second.total.value);
            assert.deepEqual(first.facets, second.facets);
            await rejectsCode(service.search({ ...query, q: 'shoe', cursor: first.pagination.nextCursor }), 'MISMATCHED_CURSOR');
        }
    });

    await t.test('unknown inventory, sales holds, unready media and retired variants stay truthful', async () => {
        const unknown = await product('Unknown inventory', {}, [{ color: red, size: 0, price: 50, stock: null }]);
        assert.equal((await service.search({ q: 'unknown inventory' })).items[0].offer.availability, 'unknown');
        assert.equal((await service.search({ q: 'unknown inventory', availability: 'in_stock' })).total.value, 0);
        await Balance.create({ variantId: unknown.variants[0]._id, locationId: 'main', onHand: 10, reserved: 0, salesHold: true });
        assert.equal((await service.search({ q: 'unknown inventory', availability: 'in_stock' })).total.value, 0);
        await Balance.collection.updateOne({ variantId: unknown.variants[0]._id }, { $set: { onHand: 1.5, salesHold: false } });
        assert.equal((await service.search({ q: 'unknown inventory', availability: 'in_stock' })).total.value, 0);
        assert.equal((await service.search({ q: 'unknown inventory' })).items[0].offer.availability, 'unknown');
        await Media.updateOne({ _id: unknown.asset._id }, { $set: { status: 'failed' } });
        assert.equal((await service.search({ q: 'unknown inventory' })).total.value, 0);
        await Variant.updateOne({ _id: red42.variants[0]._id }, { $set: { status: 'discontinued' } });
        assert.equal((await service.search({ q: 'cao cap' })).total.value, 0);
        await Variant.updateOne({ _id: red42.variants[0]._id }, { $set: { status: 'active' } });
    });

    await t.test('source query edits invalidate search until bounded rebuild without inventing publication dates', async () => {
        const changed = await product('Before refresh');
        await Product.updateOne({ _id: changed.doc._id }, { $set: { name: 'After refresh' } });
        await rejectsCode(service.search({ q: 'before refresh' }), 'SEARCH_INDEX_NOT_READY');
        await rejectsCode(service.search({ q: 'after refresh' }), 'SEARCH_INDEX_NOT_READY');
        const report = await rebuild({ apply: true, batchSize: 2 });
        assert.ok(report.updated > 0);
        assert.equal((await service.search({ q: 'after refresh' })).total.value, 1);
        await Product.updateOne({ _id: changed.doc._id }, { $rename: { name: 'oldName' } });
        await rejectsCode(service.search({ q: 'after refresh' }), 'SEARCH_INDEX_NOT_READY');
        await Product.updateOne({ _id: changed.doc._id }, { $set: { name: 'After refresh' } });
        await Product.collection.updateOne({ _id: changed.doc._id }, { $unset: { publishedAt: '' } });
        const missing = await rebuild({ apply: true });
        assert.equal(missing.missingPublishedAt, 1);
        await rejectsCode(service.search({ q: 'after refresh' }), 'SEARCH_INDEX_NOT_READY');
        // The operational owner supplies a factual publication time; the rebuild must not invent one.
        await Product.collection.updateOne({ _id: changed.doc._id }, { $set: { publishedAt: changed.doc.publishedAt } });
        await rebuild({ apply: true });
        const indexes = await Product.collection.indexes();
        assert.ok(indexes.some((index) => index.name === 'product_keyword_tokens'));
        const plan = await Product.find({ publicationState: 'published', searchTokens: 'giay' })
            .hint('product_keyword_tokens').explain('executionStats');
        assert.ok(plan.executionStats.totalKeysExamined > 0);
    });

    await t.test('mounted HTTP APIs validate, project, suggest, expose vocabulary and rate limit', async (httpTest) => {
        const app = express();
        app.use('/api/catalog', require('../src/routes/RoutesSearch'));
        const server = await new Promise((resolve) => { const instance = app.listen(0, '127.0.0.1', () => resolve(instance)); });
        httpTest.after(() => new Promise((resolve) => { server.closeAllConnections(); server.close(resolve); }));
        const base = `http://127.0.0.1:${server.address().port}/api/catalog`;
        const search = await fetch(`${base}/search?q=giay`);
        assert.equal(search.status, 200); assert.equal(search.headers.get('cache-control'), 'no-store');
        assert.ok((await search.json()).items.length > 0);
        const injection = await fetch(`${base}/search?q[$regex]=.*`);
        assert.equal(injection.status, 400);
        assert.ok((await injection.json()).error.requestId);
        assert.equal((await fetch(`${base}/search?sale=true`)).status, 400);
        const suggestions = await (await fetch(`${base}/suggestions?q=giay`)).json();
        assert.ok(suggestions.items.length > 0); assert.ok(suggestions.items.length <= 8);
        assert.ok(suggestions.items.every((item) => item.type === 'product'));
        const options = await (await fetch(`${base}/filter-options`)).json();
        assert.equal(options.sizeCharts.length, 1); assert.equal(options.brands.length, 2);
        let throttled = false;
        for (let count = 0; count < 121; count++) {
            const response = await fetch(`${base}/search?invalid=1`);
            if (response.status === 429) { throttled = true; assert.ok(response.headers.get('retry-after')); break; }
        }
        assert.equal(throttled, true);
    });
});
