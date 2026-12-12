const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const mongoose = require('mongoose');
const express = require('express');
const recommendations = require('../src/services/recommendations');
const Product = require('../src/models/ModelProducts');
const Variant = require('../src/models/ModelProductVariant');
const Balance = require('../src/models/ModelInventoryBalance');
const Brand = require('../src/models/ModelBrand');
const Category = require('../src/models/ModelCategory');
const Color = require('../src/models/ModelColor');
const Chart = require('../src/models/ModelSizeChart');
const Media = require('../src/models/ModelMediaAsset');
const id = () => new mongoose.Types.ObjectId();
const rejectsCode = (promise, code) => assert.rejects(promise, (error) => error.code === code);

test('recommendation query rejects operators, unsupported modes and unbounded input', () => {
    const productId = String(id());
    for (const query of [{}, { productId: 'bad' }, { productId, mode: 'personalized' },
        { productId, product: 'other' }, { productId, limit: '13' }, { productId, limit: '0' },
        { productId: { $ne: null } }, { productId, excludeProductId: Array(21).fill(String(id())) },
        { productId, minPrice: '1.5' }, { productId, variantId: 'bad' }, { productId, minRating: '4' },
        { productId, mode: ['same_brand'] }]) assert.throws(() => recommendations.parse(query));
    const parsed = recommendations.parse({ productId, mode: 'same_brand' });
    assert.equal(parsed.limit, 6);
    assert.deepEqual(parsed.excluded, [productId]);
});

test('rank semantics exclude known incompatible activities and require an actual relationship', () => {
    const anchor = { brandId: id(), categoryIds: [id()], activities: ['running'], audiences: ['men'] };
    const basketball = { ...anchor, activities: ['basketball'] };
    assert.equal(recommendations.relevance(anchor, basketball, 'related', false, null, 1000).eligible, false);
    const unrelated = { brandId: id(), categoryIds: [id()], activities: ['basketball'], audiences: ['kids'] };
    assert.equal(recommendations.relevance(anchor, unrelated, 'same_brand', false, null, 1000).eligible, false);
    assert.equal(recommendations.relevance(anchor, unrelated, 'same_category', false, null, 1000).eligible, false);
});

test('real MongoDB contextual recommendations and compatibility discovery', {
    skip: !process.env.INVENTORY_TEST_RUNNER && 'Set INVENTORY_TEST_RUNNER to the temporary mongodb-memory-server installation.',
    timeout: 180000,
}, async (t) => {
    const { MongoMemoryReplSet } = require(process.env.INVENTORY_TEST_RUNNER);
    const repl = await MongoMemoryReplSet.create({ binary: { version: '7.0.16' }, replSet: { count: 1, storageEngine: 'wiredTiger' } });
    t.after(async () => { await mongoose.disconnect(); await repl.stop(); });
    await mongoose.connect(repl.getUri(), { dbName: `recommendations_test_${randomUUID().replaceAll('-', '')}` });
    await Promise.all([Product, Variant, Balance, Brand, Category, Color, Chart, Media].map((model) => model.init()));
    async function legacy(name, brand = 'Nike', type = 1, price = 1000, options = {}) {
        return Product.create({ name, slug: name.toLowerCase().replaceAll(' ', '-'), brand, type, price,
            img: [`${randomUUID()}.jpg`], ...options });
    }
    const anchor = await legacy('Nike Air Max 90');
    const related = await legacy('Nike Air Max 95', 'nike', 1, 1100);
    const categoryOnly = await legacy('Adidas Gazelle', 'adidas', 1, 900);
    const otherType = await legacy('Converse Chunk', 'Converse', 3);
    const draft = await legacy('Nike Air Max Private', 'Nike', 1, 950, { publicationState: 'draft' });
    const malformed = await legacy('Missing media', 'Nike', 1, 900, { img: [] });

    await t.test('same stored brand is case-insensitive, excludes anchor and has honest unknown stock', async () => {
        const result = await recommendations.products({ productId: String(anchor._id), mode: 'same_brand' });
        assert.deepEqual(result.items.map((item) => item.id), [String(related._id)]);
        assert.equal(result.items[0].offer, null);
        assert.equal(result.items[0].availability, 'unknown');
        assert.equal(result.items[0].purchaseReady, false);
        assert.equal(result.meta.source, 'legacy_catalog');
        assert.equal(result.meta.availabilityVerified, false);
        assert.ok(!JSON.stringify(result).includes('onHand'));
        assert.ok(!result.items.some((item) => item.id === String(draft._id) || item.id === String(malformed._id)));
    });

    await t.test('same legacy type is disclosed without inventing a canonical category', async () => {
        const result = await recommendations.products({ productId: String(anchor._id), mode: 'same_category' });
        assert.equal(result.meta.categoryBasis, 'legacy_type');
        assert.ok(result.items.some((item) => item.id === String(categoryOnly._id)));
        assert.ok(result.items.every((item) => item.id !== String(otherType._id)));
        assert.ok(result.items.every((item) => item.reasonCodes.includes('same_catalog_type')));
        const unknown = await legacy('Unclassified', 'NoBrand', 0);
        const empty = await recommendations.products({ productId: String(unknown._id), mode: 'same_category' });
        assert.equal(empty.items.length, 0); assert.equal(empty.meta.action, 'hide');
    });

    await t.test('related uses factual shared name terms; category fallback changes the heading', async () => {
        const result = await recommendations.products({ productId: String(anchor._id), mode: 'related' });
        assert.equal(result.returnedMode, 'related');
        assert.ok(result.items.some((item) => item.id === String(related._id)));
        assert.ok(!result.items.some((item) => item.id === String(categoryOnly._id)));
        const fallback = await recommendations.products({ productId: String(categoryOnly._id), mode: 'related' });
        assert.equal(fallback.returnedMode, 'same_category');
        assert.equal(fallback.heading, 'More in this catalog group');
        assert.equal(fallback.fallbackReason, 'NO_VERIFIED_RELATED_MATCH');
    });

    await t.test('legacy constraints are honored or rejected; never fabricated', async () => {
        const result = await recommendations.products({ productId: String(anchor._id), mode: 'same_brand', maxPrice: '1000' });
        assert.equal(result.items.length, 0);
        await rejectsCode(recommendations.products({ productId: String(anchor._id), sizeOptionId: String(id()) }), 'LEGACY_OFFER_CONTEXT_UNSUPPORTED');
        const excluded = await recommendations.products({ productId: String(anchor._id), mode: 'same_brand', excludeProductId: String(related._id) });
        assert.equal(excluded.items.length, 0);
        await rejectsCode(recommendations.products({ productId: String(draft._id) }), 'PRODUCT_NOT_FOUND');
        await rejectsCode(recommendations.products({ productId: String(id()) }), 'PRODUCT_NOT_FOUND');
    });

    const rootBrand = await Brand.create({ key: 'canonical', label: 'Canonical Brand' });
    const secondBrand = await Brand.create({ key: 'second', label: 'Second Brand' });
    const category = await Category.create({ key: 'running', label: 'Running' });
    const basketball = await Category.create({ key: 'basketball', label: 'Basketball' });
    const red = await Color.create({ key: 'red', label: 'Red' });
    const blue = await Color.create({ key: 'blue', label: 'Blue' });
    const chart = await Chart.create({ key: 'adult', revision: 1, source: 'Verified supplier', status: 'published',
        entries: [{ label: '40', sortOrder: 0 }, { label: '42', sortOrder: 1 }] });
    async function modern(name, offers = [{ color: red, size: 0, stock: 5, price: 1000 }], options = {}) {
        const asset = await Media.create({ storageKey: `${randomUUID()}.jpg`, mimeType: 'image/jpeg', width: 800, height: 800, status: 'ready' });
        const colorIds = [...new Set(offers.map((offer) => String(offer.color._id)))];
        const colorways = colorIds.map((colorId) => ({ _id: id(), name: 'Sourced color', colorIds: [colorId] }));
        const product = await Product.create({ name, slug: name.toLowerCase().replaceAll(' ', '-'),
            schemaVersion: 2, publicationState: 'published', brand: rootBrand.label, brandId: rootBrand._id,
            categoryIds: [category._id], activities: ['running'], audiences: ['unisex'], sizeChartId: chart._id,
            colorways, gallery: [{ assetId: asset._id, role: 'hero', alt: name }], ...options });
        const variants = [];
        for (const offer of offers) {
            const variant = await Variant.create({ productId: product._id, sizeChartId: chart._id,
                sizeOptionId: chart.entries[offer.size]._id,
                colorwayId: colorways.find((colorway) => String(colorway.colorIds[0]) === String(offer.color._id))._id,
                sku: randomUUID(), unitPrice: offer.price, currency: 'VND', status: 'active' });
            if (offer.stock !== null) await Balance.create({ variantId: variant._id, locationId: 'main', onHand: offer.stock,
                reserved: 0, salesHold: !!offer.hold });
            variants.push(variant);
        }
        return { product, variants, asset };
    }
    const current = await modern('Current running model');
    const cross = await modern('Cross color sizes', [
        { color: red, size: 0, stock: 0, price: 100 }, { color: blue, size: 1, stock: 4, price: 300 },
    ]);
    const actual = await modern('Red running 42', [{ color: red, size: 1, stock: 3, price: 500 }], { brandId: secondBrand._id, brand: secondBrand.label });
    const unavailable = await modern('No stock', [{ color: red, size: 0, stock: 0, price: 100 }]);
    const invalidUse = await modern('Different purpose', undefined, { activities: ['basketball'], categoryIds: [basketball._id] });

    await t.test('v2 same-brand and same-category stay within canonical identities', async () => {
        const sameBrand = await recommendations.products({ productId: String(current.product._id), mode: 'same_brand' });
        assert.ok(sameBrand.items.every((item) => item.brand.id === String(rootBrand._id)));
        assert.ok(!sameBrand.items.some((item) => item.id === String(unavailable.product._id)));
        const sameCategory = await recommendations.products({ productId: String(current.product._id), mode: 'same_category' });
        assert.ok(sameCategory.items.some((item) => item.id === String(actual.product._id)));
        assert.ok(!sameCategory.items.some((item) => item.id === String(invalidUse.product._id)));
        assert.equal(sameCategory.meta.availabilityVerified, true);
        assert.ok(sameCategory.items.every((item) => item.offer.availability === 'in_stock'));
        const men = await recommendations.products({ productId: String(current.product._id), mode: 'same_category', audience: 'men' });
        assert.ok(men.items.some((item) => item.id === String(actual.product._id)));
        const kids = await recommendations.products({ productId: String(current.product._id), mode: 'same_category', audience: 'kids' });
        assert.equal(kids.items.length, 0);
    });

    await t.test('v2 constraints never combine the stock/price/color of sibling variants', async () => {
        const result = await recommendations.products({ productId: String(current.product._id), mode: 'same_category',
            colorId: String(red._id), sizeOptionId: String(chart.entries[1]._id) });
        assert.deepEqual(result.items.map((item) => item.id), [String(actual.product._id)]);
        assert.equal(result.items[0].offer.unitPrice, 500);
        const blueOnly = await recommendations.products({ productId: String(current.product._id), mode: 'same_category', colorId: String(blue._id) });
        assert.equal(blueOnly.items[0].id, String(cross.product._id));
        assert.equal(blueOnly.items[0].price.min, 300);
    });

    await t.test('selected anchor variants enforce chart-specific size and reject foreign variants', async () => {
        await rejectsCode(recommendations.products({ productId: String(current.product._id), variantId: String(cross.variants[0]._id) }), 'INVALID_ANCHOR_VARIANT');
        await rejectsCode(recommendations.products({ productId: String(current.product._id), variantId: String(current.variants[0]._id),
            sizeOptionId: String(chart.entries[1]._id) }), 'CONFLICTING_ANCHOR_SIZE');
        const result = await recommendations.products({ productId: String(current.product._id), variantId: String(current.variants[0]._id) });
        assert.ok(result.items.every((item) => item.offer.sizeOptionId === String(chart.entries[0]._id)));
    });

    await t.test('out-of-stock anchors still find available alternatives; unknown/held inventory does not qualify', async () => {
        const alternatives = await recommendations.products({ productId: String(unavailable.product._id), mode: 'same_category' });
        assert.ok(alternatives.items.length > 0);
        await Balance.updateOne({ variantId: cross.variants[1]._id }, { $set: { salesHold: true } });
        const held = await recommendations.products({ productId: String(current.product._id), mode: 'same_category', colorId: String(blue._id) });
        assert.equal(held.items.length, 0);
        await Balance.updateOne({ variantId: cross.variants[1]._id }, { $set: { salesHold: false } });
        await Media.updateOne({ _id: actual.asset._id }, { $set: { status: 'failed' } });
        const failedMedia = await recommendations.products({ productId: String(current.product._id), colorId: String(red._id), sizeOptionId: String(chart.entries[1]._id) });
        assert.equal(failedMedia.items.length, 0);
        await Media.updateOne({ _id: actual.asset._id }, { $set: { status: 'ready' } });
    });

    await t.test('ranking/order repeat deterministically and never recommend the current product', async () => {
        const input = { productId: String(current.product._id), mode: 'related', limit: '12' };
        const first = await recommendations.products(input);
        const second = await recommendations.products(input);
        assert.deepEqual(first.items, second.items);
        assert.ok(first.items.every((item) => item.id !== input.productId));
        assert.equal(new Set(first.items.map((item) => item.id)).size, first.items.length);
        assert.ok(!first.items.some((item) => item.id === String(invalidUse.product._id)));
        assert.ok(first.meta.retrievalQueries <= 3);
    });

    await t.test('HTTP is additive, validates private/unknown context and rate limits', async (httpTest) => {
        const app = express();
        app.use('/api/recommendations', require('../src/routes/RoutesRecommendations'));
        const server = await new Promise((resolve) => { const instance = app.listen(0, '127.0.0.1', () => resolve(instance)); });
        httpTest.after(() => new Promise((resolve) => { server.closeAllConnections(); server.close(resolve); }));
        const base = `http://127.0.0.1:${server.address().port}/api/recommendations/products`;
        const response = await fetch(`${base}?productId=${anchor._id}&mode=same_brand`);
        assert.equal(response.status, 200); assert.equal(response.headers.get('cache-control'), 'no-store');
        assert.equal((await response.json()).returnedMode, 'same_brand');
        assert.equal((await fetch(`${base}?productId[$ne]=x`)).status, 400);
        const privateResponse = await fetch(`${base}?productId=${draft._id}`);
        const unknownResponse = await fetch(`${base}?productId=${id()}`);
        assert.equal(privateResponse.status, 404); assert.equal(unknownResponse.status, 404);
        assert.equal((await privateResponse.json()).error.code, (await unknownResponse.json()).error.code);
        let throttled = false;
        for (let count = 0; count < 121; count++) {
            const attempt = await fetch(base);
            if (attempt.status === 429) { throttled = true; assert.ok(attempt.headers.get('retry-after')); break; }
        }
        assert.equal(throttled, true);
    });

    await t.test('large candidate pools are bounded to 100 and response to 12 products', async () => {
        const poolAnchor = await legacy('Pool model A', 'Pool Brand', 99);
        await Product.insertMany(Array.from({ length: 130 }, (_, index) => ({ name: `Pool model ${index}`,
            slug: `pool-model-${index}`, brand: 'Pool Brand', type: 99, price: 1000 + index, img: [`pool-${index}.jpg`] })));
        const result = await recommendations.products({ productId: String(poolAnchor._id), mode: 'related', limit: '12' });
        assert.equal(result.meta.candidateCount, 100);
        assert.equal(result.items.length, 12);
        assert.ok(result.meta.retrievalQueries <= 3);
        assert.equal(result.meta.globalRanking, false);
        const indexes = await Product.collection.indexes();
        assert.ok(indexes.some((index) => index.name === 'product_legacy_brand'));
        assert.ok(indexes.some((index) => index.name === 'product_legacy_type'));
    });
});
