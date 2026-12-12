# Urban Sole — Search Implementation Design

Design date: 10 November 2026 (Asia/Saigon). Status: proposed; not implemented.

## CURRENT_SCOPE

Specify Mongo indexes, API design, React frontend filters and search ranking for the source-backed search architecture in [search-system-plan.md](search-system-plan.md). Initial implementation uses the existing Express/MongoDB stack and a small search service, without a separate search provider, machine-learning ranking, Redis or framework migration.

Prerequisites are factual product/variant, size/color, taxonomy and inventory contracts. These remain proposed capabilities; this document does not assume they already exist. No source scan or code modification is included.

## FILES_USED

- [.codex/instructions.md](../.codex/instructions.md).
- [docs/search-system-plan.md](search-system-plan.md), read in full.
- Selected [Ponytail](plugin://engineering-suite-ponytail@openai-curated-remote) entry and core workflow instructions: use the smallest implementation meeting the requested contract; do not remove correctness, security or accessibility requirements.

Official MongoDB references support index/aggregation constraints. Actual deployed database version, existing indexes, source touchpoints and query performance must be checked when implementation is authorized. This design creates no schemas, endpoints, indexes or UI components.

## ANALYSIS

The source plan identifies whole-catalog browser filtering, disconnected regex search and absent offer-aware facets. The implementation must move matching to one server contract, not add another client algorithm over the same downloaded data.

Three correctness boundaries govern delivery:

1. Size, color, price, sale and stock conditions refer to the **same eligible variant**.
2. Results and facet buckets count distinct products, after relevant offer filtering and before page slicing.
3. Ranking considers the complete matching set within the server execution budget; arbitrary candidate truncation is not global relevance.

Exact stock and price remain authoritative at cart/checkout. Search is public discovery with an observation timestamp, not a reservation or payment authorization.

## PLAN

### 1. Implementation shape

Introduce one search controller/service path with these responsibilities: validate/canonicalize input → resolve taxonomy/size semantics → retrieve candidate products → match offers and inventory → group by product → rank/facet/count → paginate and project cards.

Use pure shared functions for normalization and predicate construction. Keep HTTP validation/errors in controllers and matching/ranking rules in the service. Reuse product eligibility rules directly, not internal HTTP calls to public catalog endpoints. No generic provider/plugin framework is needed for one implementation.

Maintain these derived product search fields alongside their source content:

| Field | Purpose |
| --- | --- |
| `nameNormalized`, `nameSortKey` | Exact normalized name comparison and deterministic normalized-name sorting |
| `modelNamesNormalized` | Bounded approved full model-name aliases for exact-name ranking |
| `nameTokens`, `modelTokens`, `brandTokens`, `activityTokens`, `tagTokens` | Field-level coverage for scoring; bounded normalized arrays |
| `searchTokens` | Bounded deduplicated union for candidate matching |
| `searchNormalizationVersion` | Detect/rebuild obsolete derived fields |

Normalization preserves display content separately: Unicode normalization, lowercase, diacritic removal, explicit `đ` → `d`, whitespace collapse and consistent punctuation tokenization. SKU normalization is separate and preserves the agreed identifier structure. Do not use every substring or an uncontrolled HTML description as search-token material.

An initial versioned synonym dictionary supports at most three approved single-token alternatives per query token. Multiword phrase expansion, typo correction and semantic inference are later scope unless explicitly specified and tested. Repeated query tokens are deduplicated. Every query-token group must match at least one allowed alternative; alternatives within one group are OR, groups are AND.

Source edits/imports update or durably invalidate affected search fields. Brand/category vocabulary changes trigger bounded dependent refresh jobs. Do not silently serve mixed normalization versions after changing the matcher; stage a complete rebuild and version cutover first.

### 2. Mongo indexes

#### 2.1 Initial index set

Directions below describe proposed index keys, not runnable index-creation code. Add only indexes justified by the supported query shapes, after inspecting existing definitions and data.

| Name | Collection and ordered keys | Need / limitation |
| --- | --- | --- |
| `product_public_newest` | Products: status ascending, publishedAt descending, ID descending | Baseline published browse; later joins/filters can still require additional work |
| `product_brand_newest` | Products: status, brandId ascending; publishedAt/ID descending | Root-brand browse; does not cover all optional dimensions |
| `product_category_newest` | Products: status, categoryIds ascending; publishedAt/ID descending | Category candidate selection; multikey planning/sort needs verification |
| `product_keyword_tokens` | Products: status + searchTokens ascending | Token candidate retrieval; computed relevance sorting remains separate |
| `product_public_name` | Products: status + nameSortKey + ID ascending | Name ordering and full-label prefix product suggestions |
| `variant_sku_unique` | Product variants: skuNormalized, unique | Exact internal-SKU resolution and concurrent identity constraint |
| `variant_parent_options` | Product variants: productId + status + colorwayId + sizeOptionId ascending | Indexed product-to-offer lookup; unique tuple constraint remains a separate domain index |
| `balance_variant_location_unique` | Balances: variantId + locationId, unique | Resolve stock for one actual offer/location |
| `category_tree` | Categories: parentId + sortOrder + ID; ancestorIds separately | Resolve bounded hierarchy/subtree, not an unbounded tree populate per card |
| `taxonomy_prefix` | Categories and brands separately: status + normalized label/key + ID | Bounded public prefix suggestions and controlled value lookup |

Unique canonical taxonomy keys, chart identities and product/variant tuple constraints belong to their domain migration; search must confirm them rather than recreate competing identity rules. An optional price-led variant index is added only if measured selective-price queries benefit: it does not automatically order grouped product min/max prices.

Do not put independent `searchTokens`, `categoryIds`, `audiences` or color arrays in one compound index. MongoDB permits at most one indexed array field per document in a compound multikey index. Also, a unique multikey index does not establish uniqueness within one embedded array. [MongoDB multikey constraints](https://www.mongodb.com/docs/manual/core/indexes/index-types/index-multikey/).

`available = onHand − reserved` is evaluated after the exact variant/location lookup. Indexing on-hand alone does not index that expression. A derived availability/search-offer projection is a later optimization with explicit synchronization/reconciliation, not a shortcut around source stock rules.

#### 2.2 Index rollout and validation

1. Record existing indexes and representative query plans; confirm actual field names/types, duplicate SKU conditions and database version.
2. Backfill normalized fields in idempotent bounded batches. Preserve original display/identity fields and a migration report.
3. Introduce staged indexes and verified uniqueness only after conflicts are resolved. Do not normalize unknown legacy identifiers into guessed default values.
4. Measure broad browse, multi-token queries, brand/category paths, selective and broad price/stock filters and size/color combinations. Inspect examined/returned work, sort/memory stages and lookup access.
5. Retain only useful indexes and document their write/storage cost. No promise is made that one index covers every arbitrary filter combination.

There is no initial legacy `$text` index or user regex search. Full keyword matching uses controlled token predicates and deterministic scores. Suggestions use escaped case-sensitive anchored prefixes on normalized scalar labels, without `i`; index usefulness must be checked for the actual expression. [MongoDB regex index behavior](https://www.mongodb.com/docs/manual/reference/operator/query/regex/).

### 3. Search ranking strategy

#### 3.1 Matching and tiers

Apply publication and explicit shopping filters before ranking. The initial rank tuple is tier ascending, field score descending, normalized name ascending, product ID ascending.

| Tier | Match requirement | Treatment |
| --- | --- | --- |
| 0 | Exact normalized active internal SKU | Anchor to that variant; never satisfy conflicting size/color/price/stock through a sibling |
| 1 | Full normalized product/model name | Name or approved complete model alias equals the normalized query |
| 2 | All query tokens match literal name/model tokens | Partial names are allowed as whole-token coverage, not arbitrary substring fuzzy matching |
| 3 | All query tokens match literal structured searchable fields | Coverage may include brand/activity/tag fields |
| 4 | Complete coverage needs at least one approved synonym alternative | Lower than comparable literal matches; never broaden silently to unrelated use cases |

`sku` selects strict exact-SKU mode. With `q`, a verified public active exact internal-SKU match is resolved first and handled as exact mode; incompatible filters return an empty result, not a different size as a replacement. A private/draft SKU must not disclose hidden product existence. Otherwise `q` follows keyword tiers. Supplier identifiers are not assumed globally unique.

For tiers 1–4, an initial secondary score gives each deduplicated query token its strongest matching field contribution: name 8, model 6, brand 4, activity 3, curated tag 1. Literal coverage beats synonym coverage through the tier rule. A token matching several fields is not counted repeatedly. These are versioned starting heuristics, not measured learned weights.

Do not use raw review count, supplier margin, undocumented popularity or newest insertion order as hidden relevance. Freshness is an explicit sort choice, not a way for irrelevant products to win. Names containing many duplicate tokens gain no advantage.

If a keyword token has no permitted complete coverage, return no result with useful recovery suggestions. Do not silently remove it or replace an AND query with OR. Price/stock observation changes may alter eligibility, but never justify weakening an explicit customer filter.

#### 3.2 Non-relevance sorts

| API sort | Product-level key |
| --- | --- |
| `relevance` | Tier/score/name/ID tuple above; requires nonempty `q` or `sku` |
| `name_asc` | Normalized name, then product ID ascending |
| `price_asc` | Minimum price among matching eligible offers, then product ID ascending |
| `price_desc` | Maximum price among matching eligible offers descending, then product ID ascending |
| `newest` | Published timestamp descending, then product ID descending |

Default to relevance for query mode and newest for empty browse. Explicit price/name/newest sorts override the relevance order; matching eligibility still applies. Missing publication/price data must be resolved before a product becomes eligible, not ranked using misleading zero/default values.

Price sorting and cards exclude shipping and checkout-only coupons. A product's unrelated cheap variant cannot determine the card price for a selected red size 42 offer. Bestseller/rating sorting is unsupported until its data and semantics are separately approved.

### 4. Query and facet execution

Use a validated canonical query object, with OR within a selected dimension and AND across dimensions. Resolve size labels through supplier-supported chart mappings; no conversion by arithmetic or raw label equality across unrelated systems. For a chosen brand root/line, enforce hierarchy compatibility.

The results pipeline:

1. Match published product/query candidates using indexed fields, with no arbitrary pre-limit.
2. Join active variants and their referenced colorways/chart entries. Apply color, size, price and optional supported sale filters to the same variant.
3. Resolve the exact inventory balance for the initial location when needed. `in_stock` requires valid positive available quantity and any operational eligibility checks defined by the inventory domain.
4. Group once per product. Compute matching price range, representative eligible offer/image and rank components from the matching set.
5. Compute full filtered distinct-product total if requested. Sort and apply the cursor for items; fetch limit plus one to determine `hasNext`.
6. Hydrate only bounded card media/brand data, using batch lookups/projections rather than per-card queries.

For exact-SKU mode, the matching offer set remains that SKU alone even when its product has other eligible variants.

Self-excluding facets require distinct logical queries: each requested facet retains all other filters but omits its own current selection. For each bucket, apply that bucket against the appropriate product/same-offer conditions and count distinct product IDs. Keep selected known values visible at zero. Price bounds/histogram omit only the current price interval.

Choose the simplest initial execution: reuse the predicate builder for the result query and a bounded set of requested facet queries. Set an initial maximum of four facet dimensions per request; request additional dimensions in a subsequent metadata refresh if necessary. These calls can run with controlled concurrency, but are not an atomic shared snapshot and carry generation/revision metadata.

Do not run every facet from the already fully filtered result page or assume `$facet` can restore discarded records. If later consolidating into `$facet`, move only safe shared constraints before branching and account for its hard memory/output limits; `allowDiskUse` does not make `$facet` spill beyond its memory limit. [MongoDB aggregation facet behavior](https://www.mongodb.com/docs/manual/reference/operator/aggregation/facet/).

Facet counts overlap across buckets and cannot be summed into a total. Counts refer to products, not sizes/variants. A query timeout is not a zero count or permission to return a truncated “exact” set.

### 5. API design

#### 5.1 Additive routes

| Method / route | Responsibility |
| --- | --- |
| GET `/api/catalog/search` | Public published-product results, applied query, keyset pagination and requested metadata |
| GET `/api/catalog/suggestions` | Bounded prefix-based product/model/brand/category destinations, no facet/count workload |
| GET `/api/catalog/filter-options` | Bounded taxonomy/brand/size-system vocabulary, labels and supported-filter/normalization revisions |

Keep old `/api/products`, `/api/search` and `/api/product` response shapes during migration. Switch the header/catalog caller to the new service contract incrementally; do not replace a legacy array with a new envelope in place. Rebuild/synonym administration is private, audited operational work, not a public endpoint.

#### 5.2 Request validation

| Parameter | Rule |
| --- | --- |
| `q` | Empty browse or 2–100 characters; at most 10 normalized unique tokens |
| `sku` | Exact internal identifier under domain normalization; reject simultaneous nonempty `q` |
| `brandId`, `brandLineId`, `categoryId`, `audience`, `activity`, `colorId` | Repeated scalar parameters; up to 10 values per dimension and 40 total; validate controlled IDs/enums |
| `sizeOptionId` | Repeated stable entry IDs, resolved with their chart context |
| `sizeSystem` + repeated `sizeLabel` | Alternative to entry-ID mode; approved system/mapping, not mixed with `sizeOptionId` |
| `minPrice`, `maxPrice` | Inclusive nonnegative safe whole-VND integers; minimum ≤ maximum |
| `availability` | `any` default or `in_stock`; public location is server-selected |
| `sale`, `minRating` | Explicitly enabled capability only; unsupported requests fail validation, never silently disappear |
| `sort` | One allowlisted value; default depends on query mode |
| `limit`, `cursor` | Default 12, maximum 48; signed query-bound opaque cursor |
| `facets` | Up to four allowlisted dimensions; omitted means no facet calculation |

Initial results requests include total metadata when needed by the listing. Suggestions require at least two normalized characters and return at most eight destinations. Define request-size and server execution limits separately; an acceptable page size alone does not bound aggregate workload.

Reject unknown fields, nested objects in scalar parameters, raw MongoDB operators/regex/field paths, malformed IDs, incompatible hierarchy/size modes and oversized selections. Do not automatically clear a valid but zero-result filter combination.

#### 5.3 Response and cursor

| Field | Required content |
| --- | --- |
| `items` | Distinct product ID/name/route, brand label, ready image dimensions/URL, current matching offer/range/currency, variant/color context and availability observation |
| `appliedQuery` | Canonical accepted parameters and safe labels; indicates exact versus keyword mode |
| `pagination` | Returned count, `hasNext`, next cursor or null |
| `total` | Full-set value when computed, relation and read basis; not current-page length or a global stock promise |
| `facets` | Requested product-count buckets, selected values, count basis/completeness and self-excluding semantics |
| `meta` | Request ID, generation time, normalization/ranking/taxonomy revisions, supported-capability flags and explicit metadata degradation |

Bind the cursor to canonical query/filter/sort/limit hash, ranking/normalization versions, last group-level sort tuple and product ID. Set a bounded lifetime and reject tampering/mismatched parameters. Total/facets ignore the cursor and describe the full filtered set; the cursor restricts only the returned item slice.

Price/stock/publication changes mean later pages are not a frozen snapshot. Document the possibility of changed counts/order, reset on filter edits and deduplicate product IDs when continuing. A future fixed-result snapshot requires a separately justified design; do not claim strict stable traversal across mutable keys.

Suggestions reuse public label projections. Initially make three bounded indexed prefix queries over published products, active brands and active categories, merge with a defined type/label/ID order and deduplicate destinations before returning up to eight. This is a bounded suggestion heuristic, not an exhaustive global relevance result. Clicking a suggestion performs full destination/search eligibility checks.

Errors use a safe request-correlated envelope: 400 invalid/unsupported query or cursor; 409 obsolete contract requiring reset; 429 rate-limited with retry guidance; 503 timeout/dependency failure preventing correct results. A legitimate no-result query returns 200 and an empty set. Optional metadata can be explicitly unavailable under an agreed degradation policy, never falsely zero.

Public search returns no draft product, supplier cost, exact stock ledger, reservation identity or private review/customer data. Catalog publication checks remain server-side. Search does not mutate inventory, set paid status or grant order access.

### 6. Frontend filters

#### 6.1 State contract

Use the URL as the committed query/filter/sort source of truth. Keep only draft input and pending mobile/filter form values locally. Derive results/counts from the server response; do not filter the returned page again to simulate missing server functionality.

| User action | React behavior |
| --- | --- |
| Type search | Update draft and debounce suggestions around 300 ms; do not send all facets per keystroke |
| Submit / select suggestion | Commit canonical URL state, clear cursor and fetch the full search response |
| Open/filter form | Show controlled labels/known options and selected values; pending edits are distinct from applied results |
| Apply filters | Validate price/selection input, commit all pending changes together and reset pagination |
| Remove applied chip / reset | Commit the explicit change immediately, retain other selections and clear cursor |
| Change sort | Preserve query/filters, reset cursor; show matching server order |
| Next page / browser back | Navigate committed URL/query state; restore previous filters, then refetch if necessary; explain expired-cursor reset |
| Rapid changes | Abort obsolete calls where possible and ignore any response not matching the current query key |

Use one filter form model for desktop and mobile, with an explicit Apply action for grouped changes. Mobile can render it in the existing drawer pattern; there is no need for a new UI/state library. Cancellation/dismissal drops pending changes rather than accidentally applying them.

#### 6.2 Controls and feedback

| Control | Requirement |
| --- | --- |
| Brand/category/activity | Labeled controlled options; populated taxonomy only; current selections retained even if a bucket is zero |
| Audience | Explicit unisex inclusion semantics from the backend; no second frontend rule |
| Size | Identify size system/chart meaning; display supplier-supported labels; do not reuse numeric size equality across brands |
| Color | Swatch plus text and selected state; color alone is insufficient |
| Price | Whole-VND minimum/maximum inputs, inline range errors and visible applied values |
| Availability | Explicit in-stock toggle/default semantics matching the server |
| Sale/rating | Hide unsupported controls; shared URL requesting unsupported capability shows a validation message rather than silent removal |
| Results/counts | Loading status, safe error/retry, empty-state recovery and honest unavailable metadata; no stale result-count announcement as if current |

Forms need visible labels, keyboard navigation, focus restoration after drawer close, usable touch targets and accessible result-count announcements. Render all query/suggestion text safely as text. Keep focus predictable when replacing results; do not forcibly focus the grid on every selection.

Suggested no-result recovery offers explicit removals or alternative queries for the shopper to choose. It must not silently clear size/stock constraints. Card money/images come from matching offer data; adding to cart still requires the valid variant selection and authoritative backend validation.

### 7. Performance, rollout and verification

Reuse taxonomy/synonym metadata by version. Start without a shared query cache; add one only when measured, with public-only canonical keys and explicit freshness/invalidation. No cached result can grant stock or payment permission. Personalized/admin data never shares these responses.

Apply database deadlines, bounded facet concurrency, rate controls and response-size limits. Cache/index failure either uses the same correct source contract within budget or returns recoverable failure; never relax filters or label partial results exact. Measure latency distributions, timeouts, examined/returned work, bytes and search/no-result progression on a current source-derived deployment.

| Slice | Implementation deliverable | Gate |
| --- | --- | --- |
| S1 | Validate product/offer prerequisites and agree normalization, filter and ranking fixtures | No hardcoded size/stock data presented as real |
| S2 | Backfill normalized fields, stage indexes and build query/predicate service | Duplicate review and representative query-plan checks |
| S3 | Add search/filter-options API, exact SKU, rank/sort/cursor and core facets | Full eligible-set correctness; bounded failures explicit |
| S4 | Connect header/catalog URL state, frontend filter form and prefix suggestions | No full-catalog client matching or obsolete-response overwrite |
| S5 | Run relevance, privacy, facet, browser and performance acceptance; migrate old callers safely | Stable existing read contracts and rollback/read recovery |

Future checks must cover:

1. Accent/case/`đ` normalization, complete token-group coverage, approved synonyms and exact-SKU behavior under conflicting filters.
2. Deterministic tier/score/tie-breaks; no repeated-token or arbitrary pre-limit ranking advantage.
3. Red 40 plus blue 42 does not match red 42; filtered stock and price come from one offer.
4. Distinct-product totals/self-excluding buckets are correct across pages and multiple variants; total/facets do not shrink to the cursor slice.
5. Price/newest/name cursor directions and query-version binding; live mutable-data limitations are represented honestly.
6. URL/back/reset/pending-filter behavior, invalid prices, stale suggestions, keyboard/mobile controls and no-result recovery.
7. Draft/private product leakage, unsupported filters, operator injection, rate-limit and timeout handling.
8. Broad and selective workloads, bounded facet memory/queries, no per-card database calls, no inaccurate page-derived counts.

Document failed cases and tune queries/ranking before considering a specialized engine. Dedicated search, a variant-offer materialization, persistent result snapshots and learned ranking remain conditional upgrades after a measured limit, not initial dependencies.

## IMPLEMENTATION

Documentation only. No source code, database/index, API, frontend component, previous document, dependency or deployment was changed. No application, query-plan, browser or load tests ran as part of this design task.

## RESULT

The design specifies a minimal source-backed search implementation with concrete Mongo index candidates, additive API contracts, frontend state/filter behavior and deterministic ranking, preserving the source plan's same-offer/count/freshness constraints.

## NEXT_STEP

Confirm S1 prerequisites and the relevance fixture set, then implement the bounded source-backed service/index slice separately. Verify actual source touchpoints, schema fields and database behavior at that time; this document is not an implemented search system.
