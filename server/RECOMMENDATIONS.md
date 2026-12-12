# Contextual recommendation engine

Implemented modes: `same_brand`, `same_category`, and `related` (`similar` is an accepted alias). Recommendations use MongoDB catalog attributes and deterministic rules. No AI provider, training, behavioral data, new collection or production dependency is introduced.

## API

GET `/api/recommendations/products?productId=<ObjectId>&mode=same_brand&limit=6`

| Parameter | Meaning |
| --- | --- |
| `productId` | Required public anchor product ID; unknown/private anchors share the same 404 response |
| `mode` | `same_brand`, `same_category`, `related`, or `similar`; defaults to `related` |
| `limit` | 1–12 cards; default 6 |
| `placement` | Optional bounded placement label; default `pdp` |
| Repeated `excludeProductId` | Up to 20 product IDs to omit in addition to the anchor; presentation exclusions only, never authorization to inspect a cart |
| `variantId` | Optional active variant owned by the v2 anchor; its chart-specific size becomes a hard constraint |
| `sizeOptionId`, `colorId`, `activity`, `audience` | Explicit offer/product constraints using the existing search validation contract; v2 only |
| `minPrice`, `maxPrice` | Inclusive nonnegative safe whole-VND range; cannot be silently relaxed |

Unknown/nested/operator parameters, unsupported modes and oversized selections are rejected. A selected variant must belong to the anchor and its chart; conflicting explicit size fails rather than silently changing size. No inferred cross-brand numeric sizing or category mapping is performed.

The response contains bounded `items`, `requestedMode`, `returnedMode`, `heading`, `fallbackReason`, placement and observation metadata. Cards include product links, matching money/image context and factual reason codes. An empty valid row returns 200 with `meta.action: hide`. Errors carry safe codes and a request ID: 400 validation/unsupported context, 404 inaccessible anchor, 429 quota, 503 timeout/dependency/budget failure.

Eight-second service budget, at most two seconds per database operation, 4 KiB URL and 2 MiB successful response are initial operational limits. The router uses the same bounded per-process fixed-window approach as search: 120 requests/IP/minute and at most 10,000 IP counters. Configure trusted proxies/gateway quotas for a multi-replica deployment. Responses use no-store caching. An optional recommendation failure must not block purchasing when the frontend is integrated later.

## Existing MongoDB data and compatibility

The current imported catalog contains the legacy `brand`, numeric `type`, `name`, `price`, `img` and `slug` shape. To satisfy the request to use existing data, the engine provides an explicit compatibility discovery path alongside the stricter variant path. It does not invent variants or stock and does not migrate records.

| Data path | Meaning and safeguards |
| --- | --- |
| Legacy records: schema version 1 or absent | Same Brand compares the stored brand label with case-insensitive equality; it does not assume a canonical brand alias or root/line relationship |
| Legacy Same Category | Uses the same positive stored `type` code and reports `categoryBasis: legacy_type`; heading says “catalog group”, not an invented running/lifestyle classification. Default/missing type 0 is unknown |
| Legacy Related | Requires informative shared literal name tokens plus same stored brand or type. Generic shoe/audience words are excluded from that signal; it makes no performance/fit guarantee |
| Legacy cards | Require usable stored name, whole nonnegative display price and a safe image filename; return `offer: null`, `availability: unknown`, `purchaseReady: false`, and `price.basis: legacy_display` |
| Legacy size/color/activity/audience constraints | Rejected as `LEGACY_OFFER_CONTEXT_UNSUPPORTED`; attributes are not guessed from titles/type or combined into fictitious offers |
| V2 records | Published parent, canonical active root brand, actual active variant, owned colorway/chart entry, ready media and positive available stock at the configured location |

Explicit draft/archived legacy products are excluded. Missing legacy publication state retains the existing public-catalog convention; this is not proof of a new publication workflow. Legacy image strings are stored catalog references, not an independent verification of storage delivery. Their unknown dimensions/readiness are not filled with invented values.

This legacy path deliberately differs from the design document's default requirement that recommendation offers be verified in stock: it supports **catalog discovery only** because this task explicitly requests existing MongoDB data. It is labeled throughout the response and never masquerades as a verified sellable variant. A new v2 anchor uses only v2 candidates; a legacy anchor uses only legacy candidates. A withdrawn or incomplete v2 product cannot fall back to its legacy display fields.

No live project database was inspected or mutated by this implementation session. Public catalog import shape was inspected locally, and both shapes were tested against disposable MongoDB fixtures. No seed record is treated as physical stock evidence.

## Matching and ranking

Same Brand requires membership in the same actual root brand for v2, or the same stored legacy brand label. Same Category requires direct active category overlap for v2; it does not automatically broaden to all Footwear. Related requires a verified shared category/activity/model/tag relationship and rejects known conflicting activity/audience context. Unknown activity is not presented as a verified use-case match. There is no title-based inference of gender, age, medical needs or fit.

Known unisex audiences are compatible with men/women context, not automatically with kids. Explicit audience/activity filters remain hard predicates. Name/model/tag/brand context is used only as factual matching evidence.

Starting weights follow the design: activity 40, category 25, model/style or informative legacy name overlap 15, brand 10, price proximity 10. Missing components are omitted and scores are normalized over known weights; coverage precedes score so sparse records are not rewarded. A missing/zero anchor price omits proximity. Legacy uses its stored display price; v2 uses only a validated explicitly selected anchor variant price, otherwise that component is unavailable. Ties use stable product ID. These are heuristics, not probabilities or measured learned relevance.

Related may fall back to Same Category when the candidate pool contains no verified related match; `returnedMode` and visible heading change together. Same Brand never quietly substitutes other brands. Small assortments return fewer cards rather than arbitrary filler. A soft maximum of two results per known approved model alias encourages diversity where alternatives exist; the cap relaxes to fill from remaining relevant results.

## Retrieval, correctness and indexes

At most 100 distinct candidate products and three retrieval queries per request. Same Brand/Category get one bounded pool. Related retrieves category, activity where available, then brand candidates under the remaining allowance. IDs are deduplicated, the anchor/exclusions omitted, and explicit product/legacy price filters applied during retrieval. Legacy seed order uses stable IDs; v2 uses publication recency/ID to exploit existing browse paths. Ranking is within this bounded pool and `meta.globalRanking` is false.

For v2 hydration, the engine reuses `search.pipeline`, `search.resolve` and `search.publicCard` directly, not public HTTP calls. This preserves same-variant price/color/size/stock and current media checks. It does not apply search's unrelated global dirty-index gate; individual candidates still must meet that pipeline's search-ready/publication requirements. Ineligible candidates consume their retrieval allowance; the response can be smaller/empty without unbounded refill. There is no global-ranking promise.

Legacy candidates are reloaded before card projection to check current visibility/content, and anchor visibility is rechecked. V2 hydration rechecks publication, actual offer, media and stock; anchor publication is checked again before response. Results remain time-stamped observations: cart/checkout must revalidate authoritative price and stock.

No new recommendation collection or cache is needed. Reused catalog indexes support canonical brand/category and variant/balance/media lookups. Two additive indexes support compatibility reads: `product_legacy_brand` on brand/ID with matching case-insensitive collation, and `product_legacy_type` on type/ID. The existing `scripts/rebuild-search.js --apply --indexes` includes these declared product indexes; review that script's explicit database targeting and maintenance prerequisites in `SEARCH.md` before using it. This session built indexes only in disposable test databases. Review actual execution plans/latency before scaling the pool.

## Integration and deferred work

The new router is mounted at `/api/recommendations`. Existing `/api/similarproduct` and its array response remain unchanged; current frontend callers are not migrated by this task. A later PDP change can request the new endpoint, use `returnedMode`/`heading`, display legacy availability honestly and hide optional failures. Client exclusion IDs do not provide trusted cart contents; owned-cart integration needs its separate verified context.

Same-category parent broadening, editorial override storage, recent views, events, personalization and Frequently Bought Together are not enabled. No collection/AI scaffolding was added for them. Co-purchase wording is never used without evidence.

## Verification

```powershell
node --test test/recommendations.test.js test/search.test.js test/product-variant-schemas.test.js test/inventory.test.js
```

Use the temporary replica-set runner setup from `INVENTORY.md`/`SEARCH.md` to run integration groups; without `INVENTORY_TEST_RUNNER`, those groups explicitly skip. Tests create their own random disposable database and do not accept the project's connection URI.

Coverage includes legacy/canonical identities, honest unknown legacy stock, zero/unknown type, related/category fallback labels, wrong/private anchors, explicit exclusions, same-variant matching, selected-size ownership, out-of-stock anchors, sales holds, failed media, determinism, bounded candidate pools and HTTP validation/quota. Existing search, variant and inventory checks protect the shared code paths. No production recommendation uplift or capacity benchmark is claimed.
