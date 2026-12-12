# Urban Sole — Search System Plan

Design date: 10 November 2026 (Asia/Saigon). Status: proposed; not implemented.

## CURRENT_SCOPE

Design server-side product search, filtering, facets, pagination and suggestions for React, Express, MongoDB and Mongoose. Preserve current routes while introducing a consistent catalog contract. Define query correctness and operational limits before selecting advanced search infrastructure.

This plan builds on the proposed product/variant/inventory architecture; those models are not assumed to exist already. Initial scope is Vietnamese-language footwear discovery, VND pricing and one stock location. Search is public read access to published merchandise, not an authorization mechanism for checkout.

## FILES_USED

- [.codex/instructions.md](../.codex/instructions.md): product, security, incremental-change and performance rules.
- [Project analysis](project-analysis.md): frontend catalog behavior, search endpoints and performance findings.
- [Product evolution plan](product-evolution-plan.md): product/variant, chart/color, inventory and query contracts.
- [Master roadmap](master-roadmap.md): Phase 3 discovery tasks and their product-system prerequisites.

Only relevant document sections were read; no source-code scan, database query, index change or performance test was performed. Official MongoDB references below verify database constraints. Actual deployment/search capabilities must be checked before implementation.

## ANALYSIS

The documented storefront downloads the whole catalog and filters name/brand in React. The separate backend search uses a case-insensitive name regex and is not used by the current header search. Related-item selection uses another slug regex. There is no unified relevance, exact-SKU lookup, server pagination or size/stock-aware facet contract. Schemas declare no secondary indexes; live database indexes remain unknown.

Advanced discovery depends first on stable variant identity, factual size/color mappings, category/brand taxonomy and inventory. Search must not fabricate those capabilities from the existing hardcoded sizes. A listing may become stale after it is read; authoritative cart/checkout validation remains necessary.

## PLAN

### 1. Search Architecture

#### Request flow

```mermaid
flowchart LR
    UI[React search and URL filters] --> API[Express validation and public projection]
    API --> SVC[Catalog search service]
    SVC --> N[Normalize query and resolve taxonomy]
    N --> P[Find published product candidates]
    P --> O[Match actual variant offers and inventory]
    O --> G[Group products and derive matching price]
    G --> R[Rank, count, facet and paginate]
    R --> UI
```

The search service owns filter semantics, normalization, eligibility, ranking and result shaping. Controllers handle HTTP validation/errors; Mongoose provides indexed persistence/aggregation. React does not download the catalog or maintain a second matching algorithm.

#### Search modes and relevance

| Mode | Behavior | Initial capability |
| --- | --- | --- |
| Browse | Empty query; apply chosen filters and explicit sort | MongoDB indexed catalog retrieval |
| Exact identifier | Resolve normalized internal SKU, product ID or approved supplier identifier | Unique/internal SKU lookup; supplier identifiers remain scoped and may be ambiguous |
| Keyword search | Match normalized terms in names, brands, model families, activities and curated synonyms | Controlled token matching with transparent ranking |
| Suggestions | Small set of product/model, brand and category destinations | Bounded indexed prefix lookup on a normalized scalar label |
| Fuzzy/semantic expansion | Correct typos or broaden meaning | Conditional later capability; never silently claimed for the initial mode |

For keyword matching, precompute a bounded `searchTokens` array on each product from searchable fields. Require all normalized query tokens to match, using curated expansions as explicit alternatives for an individual token. Do not confuse that contract with MongoDB legacy `$text`'s default behavior. Token strings are normalized words/identifiers, not an array of all possible substrings.

Default relevance tiers: exact active internal SKU; exact product/model name; complete name-token coverage; remaining complete coverage through brand/activity/curated synonym fields. Compute deterministic tier/field scores, followed by normalized name and product ID. An exact-SKU match must survive explicit size/color/price/availability filters; it does not override them. Its card/deep link identifies the matching variant, not another size of the same model.

Rank the eligible product set in the database before pagination. Do not fetch the first arbitrary candidate batch, rank only that batch, and call it global relevance. Expensive broad ranking may hit an explicit query budget; report an error or request narrower filters rather than silently omit matches.

#### Vietnamese normalization

- Preserve original display text; build separate normalized searchable fields.
- Normalize Unicode, lowercase consistently, remove diacritics for matching and explicitly map `đ` to `d`.
- Collapse whitespace and tokenize punctuation consistently. Keep a separate SKU normalizer that preserves meaningful identifier boundaries; do not turn different SKUs into the same key casually.
- Maintain a small versioned synonym dictionary, such as approved equivalents for a use case. Do not treat every sneaker as a running shoe or rely on model-generated translations.
- Use chart-specific size mappings; normalization of text must not equate unrelated US/EU/children's sizes.
- Keep an evaluation set with accented/unaccented queries, mixed case, exact SKU, compound shoe names and known no-result inputs. Rebuild fields when normalization/dictionary versions change.

#### Data ownership and staged search projection

Product identity/publication, taxonomy and descriptive text stay in `products`; SKU, size/colorway and current prices stay in `productVariants`; stock truth stays in `inventoryBalances`. Reviews supply only the published aggregate if reviews are available.

Initially query these sources with a bounded server aggregation and indexed joins. Resolve a category subtree once per query, constrain candidates early, match eligible variants, and group once per product. Source request limits bound input and execution; they do not guarantee a cheap full result count for every broad query.

If measured catalog size, joins or facet latency exceed the agreed budget, introduce a rebuildable **one-document-per-variant search offer projection**. Include scalar product/variant IDs, publication status, normalized SKU/name, chart/size and colorway identity, money, availability summary, and bounded category/audience/color arrays. Keep a projection version and source versions. Update/mark dirty through a durable change mechanism and reconcile missed updates. New descriptions or stock must not depend on a best-effort unrecorded cache write.

This projection is optional, not a second authoritative catalog. Public stock remains a time-stamped discovery observation; checkout checks the source balances. Recheck publication eligibility before returning hits so delayed indexing cannot expose withdrawn products. Overfetching/revalidating one page is not enough to claim corrected global totals/facets; stale projection metadata must be labeled or rebuilt/requeried.

Dedicated MongoDB Search or another engine is a later deployment/cost decision after a verified relevance or latency limit. Evaluate Vietnamese analyzers, typo tolerance, autocomplete, same-offer semantics, distinct-product counts and index lag before selection. Keep the public API stable; a small internal search boundary is sufficient without a generic multi-provider framework.

### 2. Filter Strategy

#### Supported dimensions

| Filter | Semantic contract | Prerequisite |
| --- | --- | --- |
| Brand / brand line | Stable IDs; selected line must belong to selected root if both are supplied | Canonical brand hierarchy |
| Category | Direct assignment or descendant of requested category; bounded subtree expansion | Maintained hierarchy |
| Audience | Controlled audience values, with explicit unisex inclusion rules | Migrated audience model |
| Activity / model family | Approved structured IDs/values, not inferred from arbitrary description HTML | Classified product attributes |
| Color | Canonical color ID mapped through an actual product colorway | Color dictionary and colorway mapping |
| Size | Chart-aware option or explicit size-system/label mapping; resolve to actual variant entries | Verified chart data and variants |
| Price range | Inclusive whole-VND minimum/maximum of an eligible variant's current displayed unit price | Authoritative variant price |
| Availability | `any` or `in_stock`; in-stock means active offer with positive sellable quantity at the initial location | Inventory balances and reservation accounting |
| Minimum rating | Published review average with stated minimum/zero-review treatment | Gated until review system exists |
| Sale | Truthful currently effective sale comparison, not merely a supplied badge | Validated commercial price rules |

Initial search prices exclude shipping and checkout-only coupon discounts. Expose valid catalog sale prices and explain checkout-only benefits separately. Do not sort by hypothetical coupon totals or suggest that a cart-dependent discount applies to every visitor.

**Combining filters:** OR within one dimension, AND across dimensions, AND with the keyword condition. A size choice matches any selected valid size; a price range is one interval. Brand, category and audience are product-level conditions. Color, size, price, sale and stock must all match the **same variant offer**.

Example: product A has red size 40 and blue size 42. Querying red + size 42 must exclude product A. If red size 42 exists at 2,000,000 VND and only red size 40 costs 1,000,000 VND, querying red + size 42 + maximum 1,500,000 VND must still exclude it. Positive stock on a different size cannot rescue the match.

Return one card per product, not one card per size. Derive its selected image/color and matching offer price/range from matching offers. Price ascending uses the minimum eligible offer price; price descending uses the maximum eligible offer price. Stable product ID breaks ties. If no query filters narrow the offers, the range reflects all active discoverable offers under the availability setting.

#### Facet semantics

- Counts are **distinct matching products**, not variant rows, inventory documents or reviews.
- Use self-excluding facets: for a color bucket, retain keyword/publication and all non-color filters, remove current color selections, then evaluate that bucket's color using the same-offer predicate. Apply the analogous rule to size, brand, category, sale and rating facets.
- For price bounds/histogram, remove only the current price interval and retain other conditions. Use fixed documented price buckets initially, not dynamically changing labels on every request.
- A product may count once in several buckets. Bucket counts must not be added together to infer the total result count.
- Selected values remain visible even at zero. Unknown IDs fail validation; a known but empty selection returns no products and explains which selections were retained.
- Bound requested dimensions/buckets. Do not return the complete size/brand universe with every keystroke. Exact core facets must not be approximated by sampling the returned page.
- All-of-selected-filters results and each self-excluding facet are separate logical result sets. A single prefiltered aggregate cannot recover values already eliminated by the facet's own filter.

#### Sorting and URL state

Allow relevance when `q` is present, normalized name ascending, price ascending/descending and newest published. Empty-query default is newest, with product ID tie-break. Do not expose bestseller sorting until trustworthy sales facts exist. Reject unknown sorts rather than silently changing them.

The URL owns query/filter/sort state. Reset pagination when any search condition changes; browser back restores it. Normalize value ordering for cache keys and shareable links. React debounces suggestion input, cancels obsolete requests and ignores out-of-order responses; explicit submission remains available. Removing a filter must never silently clear unrelated selections.

### 3. MongoDB Indexes

Indexes below are candidates tied to query shapes. Inspect existing indexes and measured plans before implementation; collection/field names follow the product evolution proposal and are not changes made by this document.

| Collection / path | Candidate index | Reason / constraint |
| --- | --- | --- |
| Products, brand browse | `status + brandId + publishedAt + _id` | Publication/brand selection and newest traversal |
| Products, category browse | `status + categoryIds + publishedAt + _id` | Direct/expanded-category matches; `categoryIds` is the single array field |
| Products, keyword candidates | `status + searchTokens` | Controlled all-token matching; this multikey index does not also guarantee relevance/name sorting |
| Products, name browse | `status + nameSortKey + _id` | Explicit normalized-name order; label this as deterministic normalized order, not perfect Vietnamese linguistic collation |
| Variants, identifier lookup | Unique `skuNormalized` | Exact internal SKU lookup; duplicate cleanup precedes constraint creation |
| Variants, product options | `productId + status + colorwayId + sizeOptionId` | Bound the actual offer set for a product |
| Variants, price-led queries | `status + priceAmount + _id` | Optional if selective price-led plans justify it; does not independently sort grouped product ranges |
| Inventory balances | Unique `variantId + locationId` | Indexed lookup of stock for the exact offer/location |
| Categories / brands | Unique normalized route key; `parentId + sortOrder + _id`; category `ancestorIds` | Resolve taxonomy/subtree and validate selected destinations |
| Suggestions | `status + labelNormalized + entityType + entityId` | Indexed escaped prefix over one normalized scalar label, one public destination per entry |
| Optional offer projection | Unique `variantId`; `status + productId`; targeted scalar size/price or color/category indexes after profiling | Accelerates offer-level filtering while preserving product-level grouping semantics |

`availability = onHand − reserved` is not automatically indexable through an ordinary index on `onHand`. Initially use the unique variant/location lookup to evaluate balances. A stored derived availability value requires an atomic maintenance/invalidation policy; stale caches cannot grant purchase permission.

MongoDB compound multikey indexes cannot combine independent arrays in the same document. Do not define a single compound index over `categoryIds`, `audiences`, `colorIds` and `searchTokens`. Use targeted indexes and measured aggregation; never promise that every arbitrary filter combination is fully index-covered. [Multikey restrictions](https://www.mongodb.com/docs/manual/core/indexes/index-types/index-multikey/).

For prefix suggestions, normalize labels in advance and escape input; do not use an arbitrary case-insensitive contains regex. A suitable case-sensitive anchored prefix can use index range behavior, while case-insensitive regex has different index limitations. [MongoDB regex index behavior](https://www.mongodb.com/docs/manual/reference/operator/query/regex/).

Legacy `$text` is not the initial contract: a collection has at most one text index, it does not optimize sort, and compound text indexes have special restrictions. It is not a drop-in fuzzy/autocomplete or Vietnamese intent engine. If evaluated, test its token semantics and actual language support rather than assuming parity with the controlled matcher. [Text index restrictions](https://www.mongodb.com/docs/manual/core/indexes/index-types/index-text/text-index-restrictions/).

Do not create every proposed index blindly. Validate index size/write overhead, examined-to-returned work, sort stages, bounded joins and representative combined-filter workloads. Index builds and full projection backfills are staged operational changes with rollback/reconciliation plans.

### 4. Performance Considerations

#### Query execution and pagination

1. Parse/validate before querying; resolve IDs/subtrees and select a documented query path.
2. Apply keyword/publication/product constraints early, but preserve the broader sets needed by requested self-excluding facets.
3. Match actual offers and inventory before product grouping, counts and pagination. Use indexed lookups and batch asset/taxonomy hydration; avoid per-card queries or unlimited `populate`.
4. Compute only requested metadata. A main results request may include selected core facets; full facet exploration need not run with suggestions.
5. Project bounded card data; use read-only lean results when hydration behavior is unnecessary. Do not return descriptions, all variants, images or review histories on listings.
6. Apply execution deadlines and limited concurrency. Page size limits do not bound aggregation counts/sorts by themselves; enforce and observe server budgets too.

Use stable keyset cursors for supported sorts: normalized query/filter hash, sort/version, last product ID and actual group-level sort key. Relevance cursors also bind ranking/normalization version. Sign/validate opaque cursors, cap their lifetime, and reject changed-query or obsolete-version cursors.

Mutable prices, stock, publication and reviews mean keyset pagination is not a multi-request snapshot. Document that results/counts may change; reset on filter changes and let the client deduplicate IDs if continuing during live updates. A future fixed-result snapshot requires explicit storage/cost scope. Do not claim duplicate-free frozen results across changing sort keys without it.

Counts/facets have a response generation timestamp and basis. Source-backed results may still observe changes during execution unless snapshot reads are deliberately configured. Checkout rechecks source truth. Metadata produced by a search index/projection reports index revision/freshness and must not be labeled an exact current database count.

#### Request limits and caching

Initial proposed limits, to validate in staging:

| Control | Initial rule |
| --- | --- |
| Query | Empty browse allowed; otherwise 2–100 characters, at most 10 normalized tokens; exact SKU parameter uses its own identifier validation |
| Page | Default 12, maximum 48 products; opaque cursor only in the new API |
| Selected values | At most 10 IDs per dimension, 40 across dimensions; reject oversized values/URLs |
| Suggestions | Minimum two normalized characters, maximum eight results; no facets/count calculation |
| Taxonomy expansion | Maximum supported depth and bounded descendant set; reject an unsupported expansion rather than truncate |
| Query execution | Separate deadlines for results/metadata, response-size limits and per-client/IP rate controls; thresholds approved from baseline |
| Input behavior | Debounce suggestions around 250–350 ms; explicit search submit and accessible feedback; cancellation does not replace backend limits |

Cache public taxonomy/synonyms by revision. Add a small short-lived public query cache only after profiling, keyed by normalized query, filters, sort, cursor, currency and relevant revisions. Catalog/price/publication changes invalidate or version it. Avoid shared caching of private/admin responses, account IDs or exact stock details.

Keep stock-bearing result cache lifetimes short and state freshness explicitly. On index/cache failure, an approved source-query fallback may serve the **same** filter/ranking contract within its budget; otherwise return a recoverable unavailable response. Do not silently drop filters, return all products or send stale draft/private content.

#### Measurement and scale gates

Track result/suggestion latency distributions, timeout/error rate, database work, response bytes, cache hits, projection lag and source/index mismatch. Product metrics include zero-result rate, reformulation, exact-SKU success, listing-to-PDP progression and accepted-order outcomes, with device segments and privacy controls. Query logs must not retain accidental email/phone or raw session identifiers without a defined handling policy.

Set numerical service targets after measuring a source-derived deployment, representative device/network conditions and catalog/variant sizes. Exercise broad browse, popular categories, many selected filters, no-result inputs, size/color/stock combinations and concurrent inventory changes. No comparable adidas speed measurement or traffic capacity is currently established.

If specialized search is later justified, compare relevance and operational cost against this baseline. MongoDB Search faceting operates on indexed data and can be memory-intensive; variant-document counts must still be transformed into the distinct-product semantics required here. Native facet output is not automatically a correct grouped commerce count. [MongoDB Search facets](https://www.mongodb.com/docs/search/query/operators-collectors/facet/).

### 5. API Requirements

#### Additive contracts

Proposed endpoints below do not replace the existing `/api/products`, `/api/search` or `/api/product` response shapes in place.

| Endpoint | Purpose | Access |
| --- | --- | --- |
| GET `/api/catalog/search` | Unified browse/search results with optional selected facets | Public; published merchandise only; rate-limited |
| GET `/api/catalog/suggestions` | Small prefix-based product/model/brand/category destinations | Public; only active public destinations |
| GET `/api/catalog/filter-options` | Bounded taxonomy, brand and size-system vocabulary with revisions | Public; no private stock/administrative fields |
| Administrative reindex/rebuild capability | Rebuild search fields/projection or publish synonym changes | Verified admin permission; audited and bounded; no public rebuild endpoint |

A separate facet request is optional later. If added, it accepts the exact same query contract and returns its own timestamp/revision; it must not imply an atomic snapshot shared with a different results request.

#### Search input contract

| Parameter | Requirement |
| --- | --- |
| `q` | Optional normalized keyword query; display form can be echoed safely as plain text |
| `sku` | Optional exact internal SKU; reject simultaneous nonempty `q` initially to avoid ambiguous mode |
| `brandId`, `brandLineId`, `categoryId`, `audience`, `activity`, `colorId` | Repeated scalar values from an allowlisted URL encoding; validate IDs/enums and selection limits |
| `sizeOptionId` or `sizeSystem` + `sizeLabel` | Mutually exclusive modes; option identifies a specific chart entry, or service resolves a supplier-supported conversion across charts; no global numeric size assumption |
| `minPrice`, `maxPrice` | Optional inclusive nonnegative safe whole-VND integers; minimum cannot exceed maximum |
| `availability` | `any` default, or `in_stock`; no arbitrary location selection in initial public API |
| `sale`, `minRating` | Explicit typed filters; return unsupported-filter validation until their prerequisite domains are enabled |
| `sort` | Allowlisted relevance/name/price/newest order; relevance requires query/SKU mode |
| `limit`, `cursor` | Bounded page size and query-bound cursor |
| `facets` | Requested allowlisted dimensions; omitted means results/pagination only; bounded metadata work |

Do not accept MongoDB operators, user-supplied field paths, raw regex, custom sort expressions or aggregation fragments. Unknown parameters, nested objects where scalars are required, malformed IDs and inconsistent hierarchy/size selections produce explicit validation errors.

#### Search response contract

| Response field | Required meaning |
| --- | --- |
| `items` | Distinct product cards: product ID, name, route, brand, ready image metadata, eligible offer price/range/currency, matched color/variant context, availability observation and published rating summary when supported |
| `appliedQuery` | Canonical accepted parameters and human-readable labels; no silently discarded selections |
| `pagination` | Returned count, next cursor or null and `hasNext`; no fabricated page count without total metadata |
| `total` | Optional value with explicit relation (`exact_observed`, `lower_bound`, `unavailable`) and source/revision basis; count is over the full filtered product set, never current page only |
| `facets` | Requested distinct-product buckets, selection markers, self-excluding semantics and completeness/relation; no unlabeled sampled counts |
| `meta` | Request ID, generated time, source/index/projection revision, normalization/ranking version and any explicit metadata-degraded state |

An exact-observed total means computed over the complete logical result set read by that query, not guaranteed current stock or a cross-request snapshot. Lower-bound totals are a future explicitly supported mode, not an excuse for truncating normal candidate retrieval. Core source-backed filtering should either complete correctly or fail clearly.

Suggestions return typed public destination, ID, plain-text label, optional image and match context. The service deduplicates destinations; it does not return one suggestion per shoe size. Suggested navigation then runs the full search/PDP validation contract.

#### Errors and security boundaries

- `200`: completed response, including a legitimate empty result. If optional metadata fails under an approved degradation policy, mark it unavailable explicitly; never invent zero counts.
- `400`: malformed or unsupported parameters, invalid cursor, incompatible filters or excessive input size/selections.
- `409`: obsolete cursor/index contract requiring a fresh query where version recovery applies.
- `429`: rate-limited, with bounded retry guidance.
- `503`: search/query budget or dependency failure prevents a correct result; no unfiltered success fallback.

Use a common request-correlated error envelope with field-level details suitable for UI recovery. Strip stack traces and private database/provider fields. Catalog visibility is enforced at the server; draft products, exact stock/reservation owners, costs and private review moderation data never enter responses or suggestions.

Search endpoints do not mutate carts, reserve stock or verify payments. Stock mutation, order ownership and payment authorization remain in their verified domain endpoints. A public product price/availability result is not proof that an eventual purchase can be accepted.

### 6. Rollout and acceptance

| Stage | Deliverable | Dependencies / completion evidence |
| --- | --- | --- |
| 1. Agree semantics | Query normalization, ranking fixtures, filter/facet rules, sort and API limits | Product owner agreement; P2 variant/taxonomy/inventory contracts |
| 2. Enable source-backed retrieval | New additive server search, exact SKU and indexed bounded queries | Real variants and stock; query-plan/latency checks; no fabricated unsupported filters |
| 3. Move storefront discovery | Header, catalog, filter URLs, back navigation and suggestions use unified contracts | Preserve legacy routes; representative mobile/keyboard and stale-response checks |
| 4. Verify correctness and telemetry | Same-variant tests, full-set counts/facets, relevance and no-result baselines | P3-08 acceptance; safe event/logging policy |
| 5. Scale only when measured | Optional offer projection or specialized engine with rebuild/lag controls | Demonstrated bottleneck; equivalent API/filter semantics and source reconciliation |

Required future acceptance scenarios:

1. Accented/unaccented Vietnamese and `đ` normalization behave consistently; exact SKU retrieves the right public offer and respects explicit filters.
2. Red 40 + blue 42 does not match red 42; cheap unavailable variants do not determine an in-stock filtered card's price.
3. Multiple variants and stock rows do not inflate product totals. Each self-excluding bucket is correct under the retained filters; selected zero-count values remain visible.
4. Cursor/query mismatch is rejected; filters reset pagination; updated prices/stock do not bypass checkout validation. Live pagination limitations are represented honestly.
5. Draft/archived products, private inventory and internal user/review information cannot leak through search, suggestions, cache or a delayed projection.
6. Empty queries browse safely; no-result searches, timeouts, unsupported filters and dependency failures return distinct recoverable outcomes.
7. Representative broad/faceted queries meet agreed budgets without per-card database queries, unbounded application-side sorting or candidate truncation. Rebuild/reindex changes preserve old API compatibility.

These are verification requirements for a future implementation. This task ran no application or load tests and created no indexes.

## IMPLEMENTATION

Documentation only. No source code, database records, indexes, dependencies, deployed routes or existing documents were modified. No dedicated search provider was selected or installed.

## RESULT

A search/filter design with explicit architecture, same-offer correctness, facet semantics, MongoDB index candidates, performance limits and additive API requirements. It supports a small initial MongoDB deployment and defines evidence-based upgrade paths without making advanced infrastructure a prerequisite.

## NEXT_STEP

Complete the product/variant/inventory prerequisites, then agree the Phase 3 query fixtures and API semantics before implementing a small source-backed search slice. Confirm actual MongoDB version, deployment capabilities and query plans during that implementation; this plan itself is not an implementation change.
