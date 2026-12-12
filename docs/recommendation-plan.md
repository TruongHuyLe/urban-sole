# Urban Sole — Recommendation Plan

Design date: 10 November 2026 (Asia/Saigon). Status: proposed architecture; not implemented.

## CURRENT_SCOPE

Design six recommendation capabilities for React, Express and MongoDB: Similar Products, Same Brand, Same Category, Frequently Bought Together, Recently Viewed and Personalized Recommendations.

Start with explainable product attributes and small curated selections. Add behavioral or learned recommendations only after identity, product/variant, stock, order integrity and measurement prerequisites are dependable. Preserve current routes during transition. No AI provider, vector database, separate recommendation service or new framework is required for the initial release.

## FILES_USED

- [.codex/instructions.md](../.codex/instructions.md): incremental architecture, business logic, security and performance rules.
- [Project analysis](project-analysis.md): existing similar-product behavior, merchandising, chatbot and order-data limitations; relevant findings read.
- [Product evolution plan](product-evolution-plan.md): product/variant identity, chart/color management and stock/publication contracts; relevant sections read.
- [Search system plan](search-system-plan.md): same-offer eligibility, server filtering and query/index responsibilities; relevant sections read.
- [Master roadmap](master-roadmap.md): Phase 5 tasks, evidence gates and measurement prerequisites.

No application source scan, live database access, behavioral-data inspection or recommendation experiment was performed. Referenced product/search designs are proposals, not existing capabilities. Historical order quality, consent choices, traffic and available assortment remain unverified.

## ANALYSIS

Current related products use the first 16 characters of the route slug as a regex and can include the current product. Home selections take the first match for selected brands. Neither is a dependable relevance strategy. The Gemini chatbot loads the catalog into a prompt, but its frontend widget is unmounted and it is not the recommendation engine for the current shopping journey.

Existing orders lack reliable variant linkage and verified payment/duplicate-processing controls. They cannot automatically be treated as clean training or co-purchase data. The first useful improvement is therefore truthful, available product alternatives, not learned personalization.

## PLAN

### 1. Architecture and shared eligibility

Use one Express recommendation service with three steps: generate a bounded candidate set, score it, then enforce eligibility/diversity and shape the response. This separation is a common recommendation architecture; Urban Sole's initial scoring remains rules-based. [Google recommendation architecture](https://developers.google.com/machine-learning/recommendation/overview/types).

| Layer | Responsibility |
| --- | --- |
| React placement | Request the appropriate mode, retain request/context identity, show an honest heading, report visible impressions, and handle empty/unavailable rows |
| Express controller | Validate bounded inputs, authenticate private context, apply rate limits and return consistent errors |
| Recommendation service | Mode selection, candidate retrieval, ranking, reasons, exclusions and fallback policy |
| Catalog eligibility functions | Reuse search/product publication, variant, price, size/color and inventory rules without calling public APIs from inside the server |
| MongoDB | Indexed catalog candidates; optional consented history; versioned item relations and batch evidence |
| Scheduled task, when justified | Recompute co-purchase relations and rebuild derived profiles; no order-history scan per page view |

Shared rules for every displayed recommendation:

- Return distinct product cards, not repeated color/size variants. Exclude the current product and all products already in the current cart for alternatives/complements; Recently Viewed has its own history rules.
- Only published products, active valid offers and ready media are eligible. Default recommendation rows require an in-stock offer. Zero-stock products may remain in Recently Viewed as explicitly unavailable history.
- When a shopper explicitly selects a size, color or budget constraint, it must match one actual eligible variant. Stock on another size cannot satisfy the condition. Do not infer universal size compatibility from numeric labels across brands/charts.
- Use current eligible-offer prices/images; never display a cheaper nonmatching size as the recommended price. Recommendation results cannot reserve stock or authorize cart prices.
- Recheck publication/offer eligibility after loading cached/precomputed candidates. Overfetch within a bounded allowance if filtering removes candidates; return fewer items if needed, never fabricate a full row.
- Keep stable product-ID tie-breaks for equal scores. A bounded pool is heuristic recommendation retrieval, not a claim to globally rank every possible item.
- Preserve each mode's meaning. A fallback may change the mode only when the response and visible heading change accordingly. Never relabel editorial choices as popular or co-purchased evidence.

Start with six cards per placement, maximum twelve requested, and an overall candidate budget of 100 distinct products per request. These are proposed staging limits. Candidate pools use indexed constraints and bounded quotas rather than unlimited queries; measure coverage before changing the limits.

### 2. Similar Products

**Purpose:** offer substitutes when the current shoe is unsuitable, unavailable or outside a shopper's preference.

**Inputs:** public anchor product ID, optional selected variant/size context and explicit shopping constraints. Verify that the variant belongs to the anchor. An archived/private anchor must not expose its attributes through this endpoint.

**Candidate strategy:** retrieve active offers sharing verified activity, leaf category or model-family attributes; then consider close alternatives under the same audience/fit context. A product used for a different activity is not a substitute merely because its title looks similar. An out-of-stock but still public anchor can have in-stock alternatives.

Initial proposed relevance components:

| Signal | Initial weight | Meaning |
| --- | --- | --- |
| Activity/use-case match | 40% | Structured intended-use overlap |
| Category similarity | 25% | Direct leaf overlap before a declared nearby category |
| Product-family/style similarity | 15% | Verified structured model/style tags |
| Brand match | 10% | Helpful preference, not mandatory for substitutes |
| Eligible-offer price proximity | 10% | Relative to selected anchor offer or explicitly identified anchor price |

Normalize available components and omit unsupported attributes rather than filling them with guessed values. Price proximity decreases with relative distance; a missing/zero anchor price makes that component unavailable. Weights are starting hypotheses, not learned accuracy claims.

Add light diversity so one model family does not dominate every slot; adjust diversity only within relevant candidates. Curated related IDs may boost a valid substitute but cannot bypass publication, stock or explicit size constraints.

**Fallback:** fewer valid substitutes, a clearly relabeled Same Category row, or no row. Do not fall back to arbitrary catalog items under the Similar Products heading.

**Reason examples:** “Similar running use”, “Same footwear category”, “Comparable price”. Do not claim medically appropriate fit or performance equivalence from tags alone.

**Readiness:** possible without behavioral history after the factual product/variant taxonomy and stock contracts are available. Maps to P5-02.

### 3. Same Brand

**Purpose:** help a shopper continue within an explicitly relevant brand.

- Require the anchor's canonical root `brandId`, not a substring/casing match. A brand-line preference can boost products within that root.
- Retain explicit use-case/audience/size/price restrictions. Rank by activity/category fit, curated merchandising and price proximity; use verified recency as a tie-break where useful.
- Allow some model-family diversity; exclude the anchor/cart products. Do not force brand diversity inside a mode whose meaning is Same Brand.
- If the shopper selected a chart-specific size, map to other charts only through approved conversions. Otherwise label size availability without claiming their fit is identical.

**Fallback:** return fewer same-brand results or hide the row. A separate Same Category fallback must identify its different returned mode and heading.

**Reason:** “More from this brand” with factual brand/line labels. No “bestseller” wording without trustworthy sales facts.

**Readiness:** canonical brands and eligible offers; no customer tracking needed.

### 4. Same Category

**Purpose:** support broader category exploration, distinct from the narrower substitute claim of Similar Products.

- Prefer the anchor's primary direct leaf category and compatible activity/audience. Apply explicit variant constraints before ranking.
- Broaden to a known parent category only when configured for that category and the result remains useful; the API reason must disclose the broader scope.
- Use a category-aware rank combining relevant activity, explicit preferences and modest editorial ordering. Do not treat every descendant of Footwear as equally relevant.
- Give relevant brands/model families reasonable coverage rather than filling every slot with near-duplicate variants of one model.

**Fallback:** a smaller row or category navigation link. Do not silently mix unrelated branches to satisfy the card count.

**Reason:** “More road-running shoes” or another maintained category label. Category hierarchy changes invalidate/recompute candidate metadata.

**Readiness:** maintained category hierarchy and accurate product assignments, following P3-01/P3-02.

### 5. Frequently Bought Together

**Purpose:** recommend genuine complements based on validated shared-basket evidence. This is not another substitute row.

#### Evidence and computation

Use an initial rolling 90-day window of eligible orders: delivered, with collected payment or confirmed COD collection, excluding test/fraud/canceled records and non-retained returned units. Use stable product IDs; variants of one product collapse to one basket entry. A refunded/canceled/fully returned item cannot contribute evidence of a retained co-purchase. Rebuild relations when those facts change.

An eligible basket is a deduplicated set of at least one retained product; only sets with multiple distinct products generate pairs. Count each pair at most once per order, irrespective of quantity. Deduplicate order identity and investigate suspicious repeat-buyer concentration. Do not infer co-purchase from merely sharing a customer, category, cart addition or browsing session.

For one consistent eligible-order window, define:

- N: count of all eligible baskets, including single-product baskets.
- A and B counts: baskets containing each product; AB count: baskets containing both.
- Support: AB / N. Confidence for A → B: AB / A. Lift: AB × N / (A × B).

Store sample sizes and window with each relation. Confidence is directional; lift and pair count alone do not prove relevance or causal sales impact. Exclude zero denominators and ensure all statistics come from the same window/population.

Initial proposed evidence gates: at least ten distinct co-purchase orders, five distinct verified customer identities, and lift above 1.2, plus a merchandising relevance review. These are conservative pilot hypotheses, not statistical guarantees. A guest order counts toward distinct-customer support only when a safe, reliable identity link exists; do not guess uniqueness from browser sessions. Tune or defer with actual data quality/volume.

Rank qualified complements by support and smoothed directional confidence, with a lift guard and a penalty for concentration in very few buyers. Recheck target stock/current offers at serving time. For cart context, use the union of qualified relations from cart seeds, deduplicate targets and exclude cart contents; do not multiply pair confidences into an invented bundle probability.

#### Footwear-specific boundary

A shoe-only catalog may have little useful multi-product basket evidence. Another shoe is not automatically a complement. In the absence of qualified relations, hide this row. If future accessories produce real co-purchases, evaluate them then; adding accessory inventory is a separate product decision.

Editorial complements can appear in a separate “Suggested pairings” placement but must never carry a “Frequently Bought Together” claim. No auto-added items, inferred bundle discount or one-click bundle purchase is introduced by this plan.

**Readiness:** conditional on authoritative order/payment/refund/variant history and sufficient qualified evidence. Legacy orders are excluded until provenance and identity mappings are verified. No fabricated associations from the seed catalog.

### 6. Recently Viewed

**Purpose:** let visitors return to items they intentionally opened. This is a history feature, not an inference of buying intent.

| Concern | Proposed behavior |
| --- | --- |
| Record event | Successful intentional PDP view, not hover, image load, recommendation impression or automatic prefetch |
| Identity | Deduplicate by product ID and move the most recent view to the front; retain optional last selected colorway as display context |
| Initial storage | Session-only browser memory, maximum 20 IDs; no cross-device or server history by default |
| Optional persistence | Explicitly chosen local/account history with a proposed 30-day retention; validate policy and user expectations before enabling |
| Rendering | Fetch current public cards in a bounded batch, preserve recency order, omit current PDP anchor and retired/private items |
| Unavailable products | May remain labeled unavailable; do not substitute an unrelated product in the same history position |
| User control | Clear history, disable recording, and remove an individual item; reset in-memory history on logout to avoid exposing account context on shared devices |

Persistent local history must carry expiry/version and be bounded; do not store prices, email addresses or JWTs with product history. Account synchronization is opt-in, authenticated, and never a reason to attach another guest session's history automatically on a shared browser. Local/account clearing semantics must be explicit; authenticated server deletion does not by itself erase another device's local storage.

**Fallback:** hide the row when empty. Curated products are not recently viewed products.

**Readiness:** can begin with public product-card lookup and session memory. Persistent/account history requires the identity/preferences and data-handling foundations.

### 7. Personalized Recommendations

**Purpose:** improve future discovery using customer-controlled preferences and, where permitted, verified recent behavior.

#### Initial approach: preferences plus attributes

1. Use explicit selected brand/activity/category/budget preferences first. Do not infer gender, age, health needs or purchasing power from unrelated account information.
2. If behavioral use is enabled, construct a small decayed profile from deduplicated intentional views, saves, valid cart actions and trusted purchases. Browser events never establish payment or purchase facts.
3. As a starting hypothesis, weight view/save/cart/purchase signals 1/3/4/5, cap repeated same-product/day contributions, and decay signals over a proposed 30-day window. Return/refund facts remove purchase contributions according to the retained-item policy. These weights/window require evaluation.
4. Retrieve bounded candidates from preferred categories/brands and rank by preference/activity alignment, price proximity and diversity. Do not treat scores from different generators as directly comparable without normalization.
5. Exclude cart items and recently purchased identical products by default, with a proposed 90-day suppression that the user can override. A purchase may inform preferences for alternatives without repeatedly recommending the purchased shoe.
6. Offer explainable controls: “Based on your selected running preference”, preference editing, “Not interested”, reset history/profile and turn personalization off.

Explicit shopping constraints are hard filters. Inferred affinities are soft signals: do not silently suppress all other brands or impose a guessed size. New products can enter through factual content features without purchase history. Brand/model repetition caps preserve useful variety; the rationale is to avoid an overly narrow feed, not to guarantee every brand a sales quota. [Google guidance on recommendation diversity](https://developers.google.com/machine-learning/recommendation/dnn/re-ranking).

#### Cold start and advanced gate

- New/anonymous user: contextual Similar/Same Brand/Same Category or a clearly labeled curated selection; no personalized claim.
- No usable preference/history after opt-out: contextual fallback only. Login does not constitute consent to use browsing history.
- New product: attribute-based retrieval; no invented popularity.
- Sparse account history: rely on explicit preferences and disclose that context rather than guessing a learned profile.

Collaborative filtering, embeddings or learned ranking are conditional on clean consented data, adequate interactions, offline/holdout evidence and measurable improvement over the simple baseline. They are not required to complete P5-01 through P5-05. A Gemini prompt or chatbot reactivation is not a shortcut around those gates.

### 8. Data, privacy and API boundaries

#### Minimal storage additions

| Data | Purpose and rules | Index candidates |
| --- | --- | --- |
| Optional curated overrides | Bounded targets per anchor/mode with validity dates and editorial actor | Unique anchor + mode; validate references and audit changes |
| Optional recommendation events | Event ID/type/time, product and bounded placement/request context; actor derived server-side where authenticated | Unique event ID within issuer scope; actor/time and product/time as needed |
| Optional account preferences/history | User ID, allowed preferences/history IDs, settings version, purpose/retention and update time | Unique user ID; bounded history, no unbounded embedded event log |
| Derived item relations | Anchor, target, mode, score components, evidence window/counts, algorithm version and build revision | Unique build + mode + anchor + target; mode/anchor/build/score lookup |
| Optional derived user profile | Small attribute weights, source/settings versions and expiry | Unique user + profile version policy; private serving only |

Use existing product/category/brand/variant indexes for contextual candidates and batch inventory/media hydration. Do not add all optional collections on day one. Reuse search eligibility functions; do not rescan the whole catalog or populate every review/variant for each recommendation request.

Offline jobs use a consistent source cutoff, deterministic deduplication and an idempotent build ID. Publish a completed relation build atomically via a current-build pointer; incomplete builds do not replace valid results. Record source freshness and correct/refill after returns or catalog changes. Privacy deletion/withdrawal also requires removal from identifiable profiles and the defined derived-data refresh path; identifier hashing alone is not a privacy policy.

#### Proposed additive API responsibilities

| Surface | Contract | Access/cache rule |
| --- | --- | --- |
| GET `/api/recommendations/products` | Anchor product, allowlisted contextual mode, optional validated variant/constraints, bounded limit | Public contextual cards only; safe shared cache by anchor/context/version |
| POST `/api/recommendations/cart` | Load the current cart from trusted session; propose qualified complements and exclude cart contents | Verified owner or scoped guest-cart credential; private, no shared caching |
| POST `/api/recommendations/recent-cards` | Bounded product IDs for local history, return only currently public data in requested order | Public card lookup; no personal server persistence implicit in the request |
| GET `/api/recommendations/for-me` | Derive identity/preferences server-side; return personalized or explicitly contextual fallback | Verified account; private/no-store; never accept another user's ID |
| POST `/api/recommendations/events` | Bounded allowlisted interaction batch; event deduplication and anti-abuse | Authenticated or controlled anonymous issuer; server order facts use a separate trusted path |
| Account preference/history controls | Read/update preferences, withdraw/reset/clear | Verified ownership; versioned settings and documented local/server effects |
| Administrative curation/rebuild | Change override lists, recompute or inspect builds | Verified permission, audited; no public rebuild endpoint |

Do not change `/api/similarproduct` response shape in place. Introduce the new contract, migrate callers, then retire obsolete behavior after compatibility verification.

Each response provides request/placement ID, requested and returned mode, algorithm/build/settings version where appropriate, generation time, fallback reason and bounded product cards with safe reason codes. Cards expose current eligible-offer context, price/currency/image and availability observation, not customer identities, exact stock, raw profiles, buyer counts from tiny groups or internal fraud/moderation facts.

Invalid context/IDs produce validation errors; a private/unknown anchor is not distinguishable through leaked metadata. Empty qualified results are a normal empty response with hide/fallback instructions. A recommendation dependency failure must not block PDP/cart/checkout; the optional row may disappear with an observable service error. Never turn a failure into invented popularity or relaxed customer constraints.

### 9. Performance, placements and evaluation

Contextual ranking uses bounded indexed pools, batch reads and read-only projections/`lean()` where suitable. Cache candidate IDs/scores rather than treating cached price/stock as truth. Revalidate public eligibility, use short freshness windows and invalidate on publication/curation changes. Personal data never enters a shared cache key/result; private response handling remains separate.

Candidate retrieval may produce fewer than the requested count. Use one request-level budget across bounded overfetch attempts; no unbounded retry/refill loop. Build co-purchase aggregates outside request handling and inspect query plans before adopting projections or a separate search/ML system. Numerical latency/capacity targets follow staging measurements; none are established by this document.

Recommended initial placements:

- PDP: one primary Similar Products row; Same Brand or Same Category as a separate secondary destination if useful. Avoid three repetitive rows filled with the same products.
- Cart: qualified complements only; do not distract checkout with replacement shoes or insert products automatically.
- Homepage/account: preference-based discovery only when enabled, otherwise honest curated/contextual content.
- Browsing/PDP return flow: Recently Viewed, preserving history semantics.

Measure real visible impressions separately from API responses and clicks. Deduplicate an impression by response/item/placement within a defined view event; retries and scrolling must not inflate exposure. Use trusted accepted-order/collected-payment facts for outcome attribution, not success-page views. Specify one attribution rule/window before reporting recommendation-assisted orders; assisted orders do not prove incremental revenue.

Primary evaluation: useful relevance and downstream order contribution against curation/no-row baseline. Guardrails: unavailable-offer rate, invalid-reason rate, size-constraint failures, latency, checkout abandonment, return/cancellation rate and brand/model concentration. Low traffic may support curated relevance/usability review without supporting causal uplift claims. Protect minimum group sizes and avoid exposing individual histories in dashboards.

Required future acceptance checks:

1. Same Brand/Category results obey their labels; Similar Products excludes the anchor and honors explicit offer constraints.
2. Cached/build candidates cannot expose drafts, retired private data or unavailable recommended offers; a smaller/empty row is handled normally.
3. One multi-quantity line contributes one basket presence; same-product sizes do not form a fake pair; canceled/refunded/returned evidence is corrected; no small-sample FBT label is published.
4. Session views preserve recency/deduplication, skip prefetches and support clearing/logout. Private history cannot be read using another user ID or shared cache.
5. Opt-out/reset removes personalized serving, triggers the documented history/profile cleanup and cannot be defeated by a stale settings version.
6. Scores/reasons are deterministic for a fixed eligible dataset/version; exact prices/stock are revalidated at cart/checkout regardless of recommendations.
7. Repeated events/build retries do not inflate evidence, and recommendation outages do not break the purchasing path.

No recommendation implementation, data-quality assessment, training, benchmark or experiment was performed by this task.

### 10. Delivery sequence

| Stage | Deliverable | Gate |
| --- | --- | --- |
| 1 | Similar Products, Same Brand and Same Category using factual attributes; curated controls | Product/variant/stock and publication eligibility available; P5-01/P5-02 |
| 2 | Session Recently Viewed; optionally selected account preferences | Public card lookup; verified identity/settings before persistence; P5-03 |
| 3 | Placements, reasons, private controls and exposure/outcome instrumentation | P5-04; safe telemetry and durable order facts |
| 4 | Evaluation and conditional FBT relations | P5-05; actual qualified co-purchase support, otherwise keep FBT hidden |
| 5 | Optional behavioral/learned personalization | P5-06 evidence gate; baseline outperformed with acceptable cost/privacy and reliable fallbacks |

These stages refine the existing roadmap without marking any task complete or changing its effort estimates. FBT evidence work is a conditional extension to estimate when reliable basket data exists. No waiting for ML is required to ship useful contextual recommendations.

## IMPLEMENTATION

Documentation only. No application code, configuration, database/index, existing document, analytics event stream or user preference was changed. No model was trained and no provider/dependency was installed.

## RESULT

A recommendation design covering all six requested modes with clear meanings, eligibility, cold-start behavior, evidence thresholds, privacy controls, API responsibilities and staged evaluation. Attribute-based relevance is the initial engine; co-purchase and learned personalization require evidence rather than labels.

## NEXT_STEP

Complete the product/variant/inventory and identity prerequisites, then agree a small relevance fixture set and contextual API contract for P5-01/P5-02. Validate actual order evidence before enabling Frequently Bought Together. Implementation remains a separate task.
