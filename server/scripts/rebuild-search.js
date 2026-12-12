const mongoose = require('mongoose');
const Product = require('../src/models/ModelProducts');
const Brand = require('../src/models/ModelBrand');
const Category = require('../src/models/ModelCategory');
const Variant = require('../src/models/ModelProductVariant');
const Balance = require('../src/models/ModelInventoryBalance');
const Chart = require('../src/models/ModelSizeChart');
const Media = require('../src/models/ModelMediaAsset');
const Color = require('../src/models/ModelColor');
const { deriveFields } = require('../src/utils/search');

async function rebuild({ apply = false, batchSize = 100 } = {}) {
    if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 500) throw new Error('Invalid batch size');
    const report = { inspected: 0, updated: 0, conflicts: 0, invalid: 0, missingPublishedAt: 0 };
    let afterId;
    while (true) {
        const products = await Product.find({ schemaVersion: 2, ...(afterId ? { _id: { $gt: afterId } } : {}) })
            .sort({ _id: 1 }).limit(batchSize).maxTimeMS(10000).lean();
        if (!products.length) break;
        const writes = [];
        for (const product of products) {
            report.inspected++;
            if (product.publicationState === 'published' && !product.publishedAt) { report.missingPublishedAt++; continue; }
            try {
                const fields = deriveFields(product);
                writes.push({ updateOne: { filter: { _id: product._id,
                    __v: product.__v, updatedAt: product.updatedAt ?? { $exists: false } }, update: { $set: fields } } });
            } catch { report.invalid++; }
        }
        if (apply && writes.length) {
            // Raw bounded writes deliberately bypass the query hook that invalidates application edits.
            const result = await Product.collection.bulkWrite(writes, { ordered: false });
            report.updated += result.matchedCount;
            report.conflicts += writes.length - result.matchedCount;
        }
        afterId = products.at(-1)._id;
    }
    return report;
}
async function createIndexes() {
    // createIndexes is additive; syncIndexes would drop unrelated domain indexes.
    for (const model of [Product, Brand, Category, Variant, Balance, Chart, Media, Color]) await model.createIndexes();
}
if (require.main === module) {
    (async () => {
        if (!process.env.SEARCH_MONGO_URI) throw new Error('Set SEARCH_MONGO_URI explicitly; this script does not read .env.');
        const flags = process.argv.slice(2);
        if (flags.some((flag) => !['--apply', '--indexes'].includes(flag))) throw new Error('Unknown flag');
        if (flags.includes('--indexes') && !flags.includes('--apply')) throw new Error('--indexes requires --apply');
        await mongoose.connect(process.env.SEARCH_MONGO_URI, { autoIndex: false, serverSelectionTimeoutMS: 10000 });
        console.log(JSON.stringify(await rebuild({ apply: flags.includes('--apply') })));
        if (flags.includes('--indexes')) { await createIndexes(); console.log('Declared indexes created; none dropped.'); }
    })().catch((error) => { console.error(error.message); process.exitCode = 1; })
        .finally(() => mongoose.disconnect());
}
module.exports = { rebuild, createIndexes };
