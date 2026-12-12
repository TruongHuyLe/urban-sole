# Urban Sole — Recommendation Implementation Design

Design date: 10 November 2026 (Asia/Saigon). Status: proposed implementation; no application changes made.

## CURRENT_SCOPE

Translate the recommendation plan into implementable contracts for React, Express and MongoDB. Cover Similar Products, Same Brand, Same Category, Frequently Bought Together, Recently Viewed and Personalized Recommendations. Keep the first release attribute-based and independently deployable from behavioral features.

## FILES_USED

- [.codex/instructions.md](../.codex/instructions.md): scope, architecture, security and performance requirements.
- [recommendation-plan.md](recommendation-plan.md): authoritative feature meanings, eligibility, evidence gates and rollout boundaries.
- Ponytail plugin entry and core workflow: choose the smallest architecture that satisfies those requirements.

No application source, live database or other project document was inspected for this task. Current behavior below is inherited from the source plan, rather than independently reverified. Proposed names and endpoint paths require integration review against existing modules before implementation.

## ANALYSIS

The source plan describes slug-regex related products, first-match brand selections and order data that lacks reliable variant/payment provenance. Those mechanisms do not establish recommendation relevance or trustworthy co-purchase evidence.

The implementation therefore has two readiness boundaries:

1. Public contextual discovery needs canonical product/category/brand attributes, eligible variants, current inventory and public product-card projection. Session Recently Viewed needs only public card lookup and browser memory.
2. Private preferences, behavioral profiles and co-purchase relations additionally need verified identity, settings enforcement, trustworthy order outcomes and appropriate data controls.

These foundations are dependencies, not capabilities verified by this document. A recommendation cannot fix missing stock or payment integrity. It cannot authorize a price, reserve inventory or bypass checkout validation.

## PLAN

### 1. Delivery boundary and module responsibilities

Keep one recommendation service inside the existing Express application. Use ordinary functions for candidate selection, scoring and response assembly. Do not introduce a separate deployment, vector database, AI provider, general ranking framework or event broker for the initial release.

| Component | Implementation responsibility |
| --- | --- |
| Routes and controller | Parse allowlisted inputs, apply authentication/rate limits, call the service, use centralized errors |
| Recommendation service | Dispatch a supported mode, enforce request budget, retrieve/rank candidates, produce reasons and honest fallback metadata |
| Existing catalog functions | Publication checks, same-variant eligibility, current offer/card projection and inventory availability |
| React placement | Select mode, send explicit context, handle stale responses, render cards/heading and report defined interactions |
| Conditional scheduled task | Build qualified item relations outside requests; publish only completed builds |

Reuse existing catalog functions directly within Express. Avoid internal HTTP calls to public search endpoints. During integration, identify actual reusable functions before adding replacements; their availability has not been checked here.

Initial contextual modes are `similar`, `same_brand` and `same_category`. Reserve `frequently_bought_together`, `recently_viewed`, `personalized` and `curated` as distinct response meanings. Only enable modes whose dependencies pass their release gate.

### 2. Shared request and eligibility pipeline

Every recommendation request follows this sequence:

1. Validate identifiers, mode, placement and limits; reject unknown operators or nested query objects. Default to six cards, allow one through twelve, and reject larger requests.
2. Load a public anchor when required. Use the same safe not-found response for unknown and private anchors. Validate that any selected variant belongs to that anchor.
3. Derive trusted context. Resolve account/cart identity server-side. Treat explicit size, color, budget and activity constraints as filters; an anchor's attributes are relevance context unless explicitly selected as constraints.
4. Retrieve bounded candidate IDs and minimal scoring attributes through indexed queries. Apply publication and explicit restrictions during retrieval where possible.
5. Deduplicate by product ID and exclude the anchor and trusted cart contents where applicable. Batch-load eligible offers, current availability and media.
6. Rank only eligible products, apply limited diversity, and choose a representative offer satisfying all explicit constraints on that same variant.
7. Recheck final public eligibility and assemble current cards. If concurrent catalog changes remove candidates, use only the remaining request allowance to refill. Return fewer cards when exhausted.

The overall allowance is 100 distinct candidate products per request, including fallback/refill retrieval. Also cap query attempts so overlapping generators cannot cause endless reads without consuming new distinct IDs. Initial proposal: three candidate queries for a contextual request; tune only after staging measurements. Batch hydration must remain bounded by the same candidate allowance.

Size context must include its chart/option identity. A numeric label alone does not establish compatibility across brands. Apply approved chart conversions only; if a hard size constraint cannot be resolved, return an explicit unsupported-context result rather than silently dropping it.

A public but out-of-stock anchor may produce available alternatives. Recommended cards require published products, active valid offers and ready images; zero stock is allowed only for explicitly unavailable Recently Viewed history. Never use stock on size 42 to satisfy a size-41 request. Return the matching offer price and image, rather than the cheapest unrelated variant.

### 3. Mode-specific retrieval and ranking

| Mode | Candidate retrieval | Ranking and fallback |
| --- | --- | --- |
| Similar Products | Compatible activity/audience and direct category/model-family attributes; bounded curated IDs may supplement the pool | Weighted attribute similarity; valid substitutes only. Fewer cards, explicitly relabeled Same Category, or hide |
| Same Brand | Exact canonical root brand, retaining all explicit constraints | Activity/category alignment, valid editorial order, price proximity, then verified recency and product ID. Fewer or hide |
| Same Category | Primary direct leaf first; configured useful parent expansion only | Direct category before broadened scope, activity alignment, editorial ordering, relevant variety. Disclose broadening; fewer or category link |
| Frequently Bought Together | Published qualified relations from the current completed build | Evidence-based complement ranking and current offer checks. Hide when evidence is absent |
| Recently Viewed | Bounded IDs in intentional-view recency order | Preserve history order; omit private/retired/current anchor items. Empty means hide |
| Personalized | Bounded category/brand pools from enabled explicit preferences or permitted behavior | Normalized preference/content alignment and relevant diversity. Clearly labeled contextual/curated fallback |

For Similar Products, retain the source weights: activity 40, category 25, model/style 15, brand 10 and price proximity 10. Represent supported components on a 0–1 scale and divide their weighted sum by the sum of available weights. A known mismatch scores zero; an unknown attribute is missing, not a match.

Avoid rewarding sparse records: prefer candidates with adequate known comparison coverage, then normalized score, then stable product ID. Candidates with no verified substitute relationship cannot enter merely because most fields are missing. Keep the reason tied to a positive factual match.

For a positive anchor price, a proposed price component is `max(0, 1 - abs(candidatePrice - anchorPrice) / anchorPrice)`. Use prices in the same currency and eligible offer context. Omit this component when the anchor price is missing/zero; an explicit budget still applies as a hard filter.

Initial diversity rule: at most two cards from one known model family where relevant alternatives exist. Relax this soft cap to avoid needlessly hiding useful results; never relax eligibility or explicit filters. Do not impose cross-brand diversity on Same Brand. Apply stable tie-breaks so unchanged data/context produces repeatable results.

Editorial boosts cannot bypass stock, semantic relevance or customer constraints. Scores are ranking aids, not probabilities. Do not expose “popular”, “best fit” or “bought together” reasons without the corresponding evidence.

### 4. MongoDB changes and index responsibilities

Start contextual serving without a new recommendation collection. Reuse canonical catalog storage and existing indexes. Add each optional collection only with the feature that consumes it.

| Proposed data | Minimum fields and constraints | Index intent |
| --- | --- | --- |
| Curated overrides, if needed | Anchor, mode, bounded target IDs, validity interval, editor and audit metadata | Unique anchor + mode; preserve change history through the established audit mechanism |
| Account settings, when enabled | User, preferences, separate history/behavior permissions, settings revision, update time | Unique user; bounded arrays, no embedded unbounded event stream |
| Optional account history | User, bounded recent product/context entries and timestamps | Unique user; bounded to 20 entries; expire individual entries during reads/cleanup |
| Optional interaction events | Issuer-scoped event ID, allowlisted type, server-derived actor, product, placement, response reference and event/receipt times | Unique issuer + event ID; actor/time and product/time only for actual consumers |
| Derived item relations | Build ID, mode, anchor/target, counts, score components, window and algorithm revision | Unique build + mode + anchor + target; serving index on mode, build, anchor, descending score, target tie-break |
| Relation build metadata | Build ID, status, source cutoff/window, completion time and active pointer | Unique build ID; one controlled pointer per serving scope |
| Optional derived profile | User, compact attribute weights, settings/source revisions, expiry | Unique user for the current-profile design; discard stale revisions |

Catalog access needs selective paths for publication plus canonical brand, direct category and activity, followed by stable bounded retrieval. Exact compound keys depend on the actual catalog/search schema and query plans, which were not inspected. Do not create speculative indexes for every filter combination. Batch variant/stock/media reads and avoid per-card populate chains.

Persist only derived IDs/scores and necessary evidence, not duplicated authoritative prices or stock. Retention values require policy approval before enabling persistent collection. If TTL cleanup is used, application reads must still reject expired data; asynchronous physical deletion is not an access-control boundary.

### 5. Additive API contracts

All paths below are proposed. Preserve the existing `/api/similarproduct` response until its callers migrate and compatibility checks pass.

| Endpoint | Input and behavior | Access and caching |
| --- | --- | --- |
| GET `/api/recommendations/products` | Public anchor ID; allowlisted contextual mode; optional selected variant and explicit constraints; placement; limit | Public contextual data only; shared caching permitted only for context-independent candidate IDs under complete normalized keys |
| POST `/api/recommendations/cart` | Placement and limit; derive seeds/exclusions from the trusted current cart | Verified owner or scoped guest-cart credential; private/no-store |
| POST `/api/recommendations/recent-cards` | At most 20 distinct product IDs; preserve supplied order; optional current anchor | Public-card lookup only; no implicit history write; no-store to avoid retaining history-shaped responses in caches |
| GET `/api/recommendations/for-me` | Placement, limit and supported explicit constraints; derive user/settings internally | Authenticated account; private/no-store, including fallback responses |
| POST `/api/recommendations/events` | Proposed maximum 20 allowlisted events per batch with bounded payload/timestamps | Controlled issuer/authentication, deduplication, rate limits and permission checks; never accepts trusted purchase facts |
| GET/PATCH `/api/recommendations/preferences` | Read or update owned preferences and permissions using a settings revision | Authenticated owner; reject another user's ID and stale updates |
| DELETE `/api/recommendations/history` | Clear account history and dependent behavioral profile; return documented cleanup status | Authenticated owner; does not claim to erase other devices' local memory |

Provide owner-scoped feedback/removal controls when personalized serving is enabled; a proposed PUT `/api/recommendations/feedback` records a bounded product-level “not interested” preference. Define reset separately from history deletion so explicit preferences are preserved or cleared according to the user's chosen action.

Responses include a server response ID, placement, requested/returned mode, algorithm revision, optional build/settings revision, generation time, fallback reason and a bounded card list. A card includes public product identity/URL, matching-offer context, current price/currency, ready image, availability observation and factual reason code. Internal buyer identities, exact stock, raw profiles and small-group counts stay private. Version fields are for correctness/diagnostics, not UI copy.

Distinguish a valid empty response from invalid input, unauthenticated access, forbidden administration, stale settings and a service dependency failure. An optional row failure must not fail the parent PDP/cart/checkout. A mode change must change both metadata and visible heading. Never convert a timeout into an apparent successful popularity result.

Administrative override/build operations require verified permissions and audit records. Add them only when their feature is enabled; a rebuild endpoint must enqueue or trigger a controlled job, never run unrestricted order aggregation in a public request.

### 6. React integration and Recently Viewed

Use existing product cards and loading/error conventions. Begin with one primary Similar Products placement on PDP. Same Brand/Category may be a secondary destination, rather than three repetitive rows. Cart shows qualified complements only; recommendations never auto-add products or distract the payment action.

Maintain session history in shared browser memory for the current application session: successful intentional public PDP views move a product to the front, deduplicate and trim to 20. Skip route prefetch, failed loads, image loads and recommendation impressions. Protect against repeated render/effect execution recording duplicate view events. A hard reload may clear this initial memory-only history; persistent history is a separate opt-in capability.

Recently Viewed uses the batch lookup, removes the current PDP product from display and preserves the remaining order. Show an unavailable label for a still-public zero-stock product; omit archived/private products. Support remove, clear and disable controls. Reset account-related memory on logout/account switch and discard late responses from the previous account/context.

For optional local persistence, store bounded IDs, optional colorway context, version and expiry, with a proposed 30-day retention. Store no JWTs, account details, cached prices or purchase history in this feature. Account sync requires explicit permission and never silently imports guest browsing into a newly signed-in account.

All placements cancel or ignore stale requests after anchor/filter changes. Preserve accessible product links, keyboard controls and meaningful image text. Keep optional content outside the critical purchase-loading path. Empty history/qualified relations hide their row; they do not become editorial products with a misleading heading.

### 7. Events, permissions and personalized serving

Separate analytics permission, saved-history permission and behavioral-personalization permission according to the adopted policy. Authentication alone enables none of them. A minimal explicit-preference experience can operate without retaining browsing events.

Only count an impression after a card is actually visible. Proposed instrumentation rule: at least 50% visible for one continuous second while the page is visible; deduplicate per response/card/placement within that page-view instance. This is an implementation proposal, not an established measurement standard for Urban Sole. Clicks reference the served response/card. Validate event shape, scope and product references, but do not treat client telemetry as unquestionable evidence.

For optional behavioral profiles, use source weights view/save/cart/purchase = 1/3/4/5. Count at most one contribution per signal/product/day. A proposed linear decay gives a signal weight multiplied by `max(0, 1 - ageDays / 30)`. Only enabled, unexpired evidence contributes. Purchases and valid cart transitions originate from trusted backend facts; refunds/returns remove non-retained purchase contributions.

Normalize each generator's score before merging. Explicit shopping constraints remain hard filters; inferred affinity cannot invent size, gender, medical needs or wealth. Exclude current cart products and identical recent purchases for the proposed 90-day suppression, with a customer override. “Not interested” suppresses its target according to the owned preference record.

On opt-out/reset, advance settings revision, stop behavioral serving immediately, invalidate the derived profile and initiate the documented event/history cleanup. Check the current settings revision again before returning a private result; a job using an older revision cannot republish an enabled profile. Older in-flight responses are discarded by the client after a settings change. State the scope and completion status of local/server deletion honestly.

When no permitted usable profile remains, return a clearly labeled contextual/curated fallback or hide. It must remain private/no-store when served through the account endpoint. Learned ranking is deferred until reliable consented data and evaluation justify it.

### 8. Frequently Bought Together batch implementation

Do not run basket aggregation in recommendation requests. When evidence prerequisites exist, run a controlled scheduled build with a fixed cutoff and initial rolling 90-day window. Define the window by delivered time and require collected online payment or confirmed COD collection by the source snapshot. Capture retained/refund facts consistently; late corrections trigger a rebuild.

Build procedure:

1. Exclude unverified legacy, test, fraud, canceled and invalid order identities. Deduplicate orders deterministically.
2. Remove fully returned/refunded/non-retained items. Resolve stable product IDs and collapse all quantities/variants of one product into one basket presence.
3. Count N across eligible retained baskets, including singleton baskets; calculate A, B and AB counts from the same population. Generate each unordered pair once per basket and directional serving records where useful.
4. Calculate support `AB/N`, confidence `AB/A` and lift `AB*N/(A*B)`, excluding zero denominators. Store original counts and window for audit.
5. Require at least ten distinct shared orders, five reliably identified distinct customers and lift above 1.2, plus complement relevance review. Guest identity must be verified rather than inferred from session count. These pilot thresholds do not guarantee statistical reliability.
6. Rank qualified relations by support and smoothed directional confidence, with buyer-concentration control. A proposed confidence smoother is `(AB + 1) / (A + 2)`; use it for ranking only, never to pass raw evidence gates. Review concentration diagnostics and withhold suspicious relationships instead of inventing a universal concentration threshold.
7. Write a new build revision, validate it, then atomically switch the active pointer. Failed/partial builds cannot replace a completed build. Retried builds must not double-count evidence.

Serving loads bounded relations for cart seeds, unions targets and keeps a target's best qualified anchor score as the initial merge rule. Deduplicate and exclude cart contents. Do not multiply confidences into a bundle probability. Limit seed processing with an explicit documented cart policy if real cart sizes make the request budget insufficient; never perform an unbounded per-line lookup.

Recheck product/offer eligibility before returning cards. Publication changes apply immediately. Returned/refunded evidence changes trigger relation refresh; suppress affected known-invalid relations pending rebuild. Define maximum acceptable source age during the pilot and hide FBT if no sufficiently fresh valid build exists. If the shoe assortment produces no meaningful qualified complements, ship no FBT row. Editorial pairings require their own label.

### 9. Performance, failure handling and operations

First measure uncached bounded reads. Add candidate-ID caching only if profiling demonstrates value. A safe public candidate key includes mode, anchor, normalized constraints, locale/currency where relevant, algorithm revision and catalog/curation revision. Context containing private preferences or cart contents cannot enter shared caching. A cache hit never skips final public offer validation.

Use bounded projections and batch hydration; do not fetch every review or catalog variant. Inspect actual query plans before selecting indexes or denormalized projections. Record retrieval counts, unique candidates, eligibility removals, row fill, fallback reason, stage latency and active build age. Avoid logging personal preference/history payloads or tokens.

Set measured timeouts and availability objectives in staging; no existing latency/capacity benchmark is claimed. Timeouts hide the optional placement and emit an observable error. Keep previous valid completed builds only within the adopted freshness policy. A recommendation outage cannot block catalog browsing, cart updates or payment.

### 10. Implementation sequence and acceptance gates

| Stage | Deliverable | Dependencies and release gate |
| --- | --- | --- |
| R1 — Contextual baseline | Shared eligibility, three public contextual modes, truthful reasons and compatibility-safe route addition | Canonical catalog/variants/stock; fixtures prove same-offer constraints, public visibility and deterministic ranking |
| R2 — Return journey | Session Recently Viewed and initial PDP placement | Public batch cards; intentional-view, clear/remove/disable/logout behavior verified |
| R3 — Owned preferences and measurement | Optional account preferences, private fallback, defined impressions/clicks and trusted outcome linkage | Verified identity/ownership/settings and adopted privacy policy; no cross-account/shared-cache leakage |
| R4 — Conditional co-purchase | Versioned batch relations and cart complements | Verified retained baskets, sufficient qualified evidence, complement review and safe rebuild/refresh behavior |
| R5 — Conditional behavioral personalization | Small decayed profile, negative feedback, suppression and reset | Explicit permissions, trustworthy signal sources, retention cleanup and baseline evaluation |
| Later, only with evidence | Learned/collaborative ranking | Demonstrated improvement over rules under cost, privacy and purchase-flow guardrails |

Future implementation checks should cover these consequential cases rather than mirror every helper:

- One product with size-41 zero stock and size-42 stock cannot satisfy size 41; incompatible charts and nonmatching cheap offers cannot pass.
- Private/archived anchors and cached candidates reveal no protected metadata; valid zero-stock anchors can still find substitutes.
- Each mode keeps its semantic contract, excludes the appropriate products and produces smaller/empty rows without arbitrary fill.
- Repeated React effects, event retries, scroll visibility and job retries cannot inflate views, impressions or basket evidence.
- Same-product variants never form a co-purchase pair; singleton baskets affect N; returned units, identity concentration and partial builds are handled correctly.
- Logout/account switch and settings changes prevent stale private serving; opt-out wins over stale jobs/profiles; another user's IDs cannot authorize access.
- Timeout/failure leaves PDP, cart and checkout usable; actual cart/checkout always revalidates price and inventory.

Evaluate against a curated/no-row baseline using relevance review, actual visible exposure and trusted order outcomes. Predefine the attribution window and count each eligible order once per chosen reporting rule. Recommendation-assisted orders are not proof of incremental revenue. Track size/availability violations, reason accuracy, abandonment, returns, latency and excessive model/brand concentration. Low traffic may support usability findings without supporting an uplift claim.

## IMPLEMENTATION

Documentation only: this task creates `docs/recommendation-implementation.md`. No source code, configuration, dependency, database collection/index, account setting, event stream or existing document is changed. API paths, ranking rules and jobs above remain proposed work.

## RESULT

A staged implementation design covering all six recommendation modes, shared eligibility, database responsibilities, API contracts, React integration, evidence processing, privacy controls and release checks. The initial engine uses existing application boundaries and factual catalog attributes; optional data-heavy features have explicit gates.

## NEXT_STEP

Before implementation, verify the catalog/stock and identity prerequisites against the actual modules, then agree the R1 API contract and a small representative relevance fixture set. Estimate implementation only after that integration check; this document does not change roadmap estimates or mark features complete.
