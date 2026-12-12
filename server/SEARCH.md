# Search backend — indexes and APIs

This phase adds Express/Mongoose search APIs. Existing `/api/search`, `/api/products` and `/api/product` contracts remain intact. No frontend or configured project database was changed. No production dependency was added.

## Supported source contract

Search uses factual v2 published products, canonical root brands, active variants, owned colorways, published chart entries, ready media and the configured inventory location. Legacy product-level prices/images are not synthesized into variants or opening stock. Existing v1 records remain on legacy APIs until a separately verified variant migration.

Minimal `brands` and `categories` schemas supply the canonical IDs and controlled vocabulary needed by filtering and suggestions; this phase adds no taxonomy administration endpoints. Brand lines reference a root through `parentId`. Category `ancestorIds` must be populated from a verified tree; subtree resolution permits up to 500 active nodes and rejects broader scopes rather than truncating them. Future taxonomy writers must validate hierarchy ownership/cycles and synchronize dependent product search labels/fields under a controlled refresh. This read API does not provide a taxonomy mutation workflow.

Product `brand` is the maintained searchable display label; `brandId`/`brandLineId` are canonical filter identities. Keep that denormalized label consistent when renaming taxonomy. `modelNames`, `activities` and `tags` are approved source attributes, not scraped description tokens. Activities use controlled lowercase keys. Audience choices are `men`, `women`, `unisex`, `kids`; men/women include unisex, while kids does not. Audience facet counts follow the same rule.

Use MongoDB 6.0 or newer: the aggregation uses pipeline lookups and `$sortArray`. Tests ran on MongoDB 7.0.16 and installed Mongoose 8.4.1. Production database version/topology/data quality remain unverified.

## Endpoints

| GET path | Contract |
| --- | --- |
| `/api/catalog/search` | Product cards, applied query, keyset page, optional full total and self-excluding facets |
| `/api/catalog/suggestions?q=...` | Up to eight bounded prefix destinations from public names, active brands and categories |
| `/api/catalog/filter-options` | Bounded public brand/category/color/chart vocabulary and supported capabilities; accepts no query parameters |

Search parameters:

- `q`: empty browse or 2–100 characters, at most ten unique normalized tokens. Matching is AND across token groups. Accent/case/punctuation normalization includes `đ` → `d`.
- `sku`: strict internal SKU; cannot accompany nonempty `q`. A public active exact SKU found through `q` also becomes exact mode. Conflicting offer filters produce an empty result, never a sibling size.
- Repeated `brandId`, `brandLineId`, `categoryId`, `audience`, `activity`, `colorId`, `sizeOptionId`: OR within one dimension, AND across dimensions. Maximum ten per dimension and forty selections overall.
- Alternatively, `sizeSystem=eu|uk|us` plus repeated `sizeLabel`, using only chart-provided mappings. It cannot mix with entry-ID mode. Entry IDs resolve to one published chart, rather than treating numeric sizes as globally interchangeable.
- Inclusive whole-VND `minPrice` and `maxPrice`; minimum cannot exceed maximum.
- `availability=any|in_stock`, default `any`. Missing/invalid inventory is unknown, not in stock. Sales holds block in-stock discovery. Known zero-stock offers may appear unavailable under `any`.
- `sort=relevance|name_asc|price_asc|price_desc|newest`. Query mode defaults to relevance; browse defaults to newest. Relevance without a query is invalid.
- `limit`: 1–48, default 12. `cursor`: opaque signed token returned by the previous response. Changing accepted parameters resets pagination.
- Repeated `facets`: at most four of `brand`, `category`, `color`, `size`, `price`, `audience`, `activity`. Omit for no facet work.
- `includeTotal=true|false`, default true. Totals count the full matching distinct-product set, ignoring the cursor.

Example: `/api/catalog/search?q=giay&availability=in_stock&minPrice=500000&sort=price_asc&limit=12&facets=color&facets=price`.

Unknown, nested/operator, excessive or unsupported parameters fail validation. Sale/rating, fuzzy search and learned ranking are unsupported. The reviewed synonym dictionary starts empty; the matcher supports versioned single-token groups, but this release does not invent merchandising synonyms.

Cards contain a matching eligible offer and matching price range; explicit red/size-42/stock/price constraints must all pass on one variant. A representative offer prefers an in-stock match, then lower price and stable ID. Price ascending sorts by the matching minimum; price descending sorts by the matching maximum. Ready colorway media wins over a product fallback. No exact stock, supplier metadata, reservation, owner or movement data is returned. Search never reserves inventory or authorizes checkout money.

Ranking: exact SKU; full normalized name/model alias; literal name/model token coverage; literal structured coverage; approved synonym coverage. Secondary token field weights are 8/6/4/3/1 for name/model/brand/activity/tag, counting each token once at its strongest field. Duplicate query tokens do not alter ranking. Ties use normalized name and product ID.

Facets reuse the matching pipeline with only their own selection removed. Color/size buckets come from surviving offers; counts are distinct products. Known selected values remain visible at zero. Category buckets include active ancestor scope. Price facets omit only the current interval and return matching bounds. Facet buckets overlap and cannot be summed into the total. Size buckets identify the chart and stable entry; labels are not arithmetic conversions.

Response metadata identifies normalization/ranking versions, independent source-query read basis and observation time. No candidate pre-limit is applied before matching/ranking. Live publication/stock/price edits can change later pages: cursors are not frozen result snapshots. Facet queries also have independent read observations.

Suggestions are a bounded heuristic, not globally exhaustive ranking. Product links use the existing `/product/:id/:slug` route; taxonomy destinations use `/category` query parameters intended for the later frontend integration. Current frontend filtering is unchanged.

## Search fields, invalidation and index rollout

Product document validation derives bounded normalized name/model/brand/activity/tag fields and their union, with normalization version 1. It preserves original display text. A newly created already-published v2 product receives its actual creation/publication time. Existing missing publication times are never guessed.

Product query edits affecting searchable content durably mark normalization version 0. All three new APIs return `503 SEARCH_INDEX_NOT_READY` while any published v2 product has an obsolete/dirty version or lacks a publication date. This deliberately trades short search availability during refresh for avoiding incomplete sets labeled exact. Existing legacy APIs remain available. Complete the bounded rebuild before resuming discovery; future frequent-write workflows can refresh synchronously under a guarded catalog transaction.

The existing catalog import now explicitly invalidates search fields because Mongoose `bulkWrite` bypasses document/query hooks. Other future bulk/raw writers must use the same invalidation contract. Raw database edits bypass application guarantees. Freeze controlled vocabulary edits and coordinate refresh during a normalization/dictionary version cutover; do not expose a half-rebuilt version as complete.

The rebuild script is dry-run by default and does not read `.env`. Set `SEARCH_MONGO_URI` explicitly for the intended maintenance database. Review backups, mappings, missing publication dates, existing indexes and duplicate SKU/tuple/balance/taxonomy keys before applying changes.

```powershell
node scripts/rebuild-search.js
node scripts/rebuild-search.js --apply
node scripts/rebuild-search.js --apply --indexes
```

Rebuild reads bounded batches (default 100), preserves source/identity/stock fields, guards writes by observed product version/update time and reports conflicts/invalid records/missing publication dates. Rerun conflicts after reviewing concurrent edits. It creates no variants, stock, taxonomy assignments or fabricated publication dates.

`--indexes` creates declared indexes additively; it does not call `syncIndexes` or drop unrelated indexes. Duplicate data makes unique index creation fail for operator review. Schema registration also follows the deployment's existing Mongoose auto-index settings, so disable production automatic builds if maintenance controls require that. The implementation session built indexes only in disposable test databases.

Declared search paths include publication/newest, brand/newest, category/newest, keyword tokens, normalized name, parent variant options, taxonomy prefix/tree, and existing domain SKU/balance uniqueness. Independent array fields are kept in separate compound indexes. Stock availability is evaluated after the exact variant/location join; on-hand alone is not treated as an available-stock index.

## Operational bounds and configuration

- `SEARCH_LOCATION_ID`: server-selected stock location; defaults to `main`. A caller cannot choose a location via the public query.
- `SEARCH_MEDIA_BASE_URL`: public image base, default `/uploads`. Map the storage keys to the actual local/CDN delivery base; this phase introduces no storage provider. Unsafe traversal keys fail rather than generating an unsafe public URL.
- `SEARCH_CURSOR_SECRET`: shared strong signing secret for multi-process deployments. When omitted, a random process-local secret is used; restarts invalidate old cursors. Cursors expire after fifteen minutes and bind query/sort/limit/facets and contract versions. They contain ordering context, not private account data.
- Proposed staging budgets: eight-second service budget, at most two seconds per Mongo operation, two facet queries concurrently, 8 KiB request URL and 2 MiB successful JSON response. These are limits, not measured production latency promises.
- Per-process fixed-window rate limit: 120 combined requests/IP/minute, bounded to 10,000 IP entries. Configure trusted proxies correctly; use gateway enforcement for a shared quota across replicas. `429` includes `Retry-After`.
- Vocabulary/facet output caps are explicit: 500 values per dimension, 100 charts with at most 80 entries each. Oversized metadata fails explicitly instead of returning truncated exact counts.

Errors use `{ error: { code, requestId } }`: 400 validation/cursor, 409 obsolete cursor contract, 429 quota, 503 timeout/readiness/dependency/budget failure. Valid no-match searches return 200 and an empty set. Responses are public discovery observations with no-store caching. Source joins/computed ranking can be expensive; timeouts or aggregation memory failures return 503, never silently weakened predicates or a partial exact total. There is no Redis or external search-provider fallback.

## Verification

```powershell
node --test test/search.test.js test/product-variant-schemas.test.js test/inventory.test.js
```

Integration groups require the temporary `mongodb-memory-server` runner described in `INVENTORY.md`; otherwise they explicitly skip. Set `INVENTORY_TEST_RUNNER`, `MONGOMS_DOWNLOAD_DIR` and, if needed, `MONGOMS_DOWNLOAD_MIRROR` as documented there. Each group creates its own disposable localhost replica set/database and never reads project connection settings.

Checks cover same-offer matching, exact SKU conflicts, normalization/ranking, self-excluding facets, full-set totals across every sort cursor, publication/privacy, dirty refresh, unique/index declarations, HTTP validation/suggestions/vocabulary/quota, and existing inventory/variant behavior. A keyword index access plan was inspected on test data. Production index selectivity, broad-query memory and workload capacity still require representative staging measurements. This phase does not migrate callers or implement the frontend filter form.
