# Urban Sole — MongoDB Database Redesign

Design date: 10 November 2026 (Asia/Saigon). Status: proposed, not implemented.

## CURRENT_SCOPE

Design an incremental MongoDB/Mongoose architecture for catalog, variants, inventory, taxonomy, reviews and orders. Extend the [product evolution plan](product-evolution-plan.md) with customer/cart ownership, payment records, transaction boundaries, indexes, retention and migration. Preserve React/Express and existing working contracts during transition.

“Future-proof” here means stable identities, explicit ownership, bounded documents and evolvable schema contracts. It does not mean introducing sharding, multi-tenant commerce, multiple currencies, warehouse orchestration or distributed services before demand exists. Start with one database, one fulfillment location, Vietnamese content and VND.

## FILES_USED

- [.codex/instructions.md](../.codex/instructions.md).
- [Project analysis](project-analysis.md), read as the documented current implementation and evidence baseline.
- [Product evolution plan](product-evolution-plan.md), read as the proposed product-domain contract.

No source scan, database access, index creation, migration or load test was performed. Actual database version/topology, live indexes, duplicate records and operational retention requirements remain unverified. Official MongoDB documentation below supports database mechanics; field choices and limits are Urban Sole design proposals.

## ANALYSIS

The current database has users, products, carts and payment documents used as orders. Ownership links use email strings. Product variants and inventory do not exist; cart/order lines contain copied descriptions without product/SKU references. Effective required-field constraints, declared secondary indexes and timestamps are absent from the documented models.

Current payment callbacks trust unverified inputs, cancellation deletes order records, and order/cart/email writes are not coordinated. Renaming collections or adding schemas alone will not fix those application defects. Verified identity, ownership, payment evidence and disciplined write paths are prerequisites for the proposed data guarantees.

Retain the product plan's central boundaries: Product → colorway/size Variant → Inventory. Add immutable purchase snapshots and separate payment evidence rather than overloading the current `payments` document with every business concern.

## PLAN

### 1. Collections and aggregate boundaries

| Collection | Responsibility and principal data | Storage boundary / release stage |
| --- | --- | --- |
| `users` | Stable account ID, normalized email, password hash, permissions, account state, phone string, bounded saved addresses, timestamps/version | Existing collection evolved; no embedded order history |
| `products` | Model identity, descriptive content, brand/category references, bounded colorways/gallery, publication state and derived summaries | Catalog aggregate; retain IDs where mappings are unambiguous |
| `productVariants` | Product/colorway/size identity, normalized internal SKU, price/currency, sales status | One document per sellable combination |
| `sizeCharts` | Brand/model-specific chart revision with bounded immutable size entries | Shared sizing definitions |
| `colors` | Canonical color identity, label and safe swatch metadata | Shared filter vocabulary |
| `categories` | Parent/ancestor tree, labels, publication and SEO metadata | Independent taxonomy nodes |
| `brands` | Root brand and optional subordinate product lines | Independent controlled identity |
| `mediaAssets` | Storage key, type/dimensions, renditions, checksum, processing/retention state | Image metadata only; bytes remain outside commerce documents |
| `inventoryBalances` | Variant/location, on-hand, reserved and version | Current quantity authority |
| `stockReservations` | Checkout/order owner, bounded variant/location lines, expiry, state and idempotency | Holds and allocations, not a cart field |
| `stockMovements` | Operation identity, quantity deltas, order/reservation, reason, actor and balance version | Immutable append-only history |
| `carts` | Verified account or guest owner, bounded variant/quantity lines, optimistic version and activity/expiry metadata | Mutable intent; not purchase or stock truth |
| `orders` | Customer ownership, immutable purchased lines/recipient/totals, lifecycle and derived settlement summary | Purchase aggregate; replace legacy order responsibility incrementally |
| `paymentAttempts` | Order, method/provider, expected amount, merchant request key, provider reference, attempt status and reconciliation state | One document per attempt; many attempts may target one order |
| `paymentReceipts` | Verified callback/status evidence, provider-scoped deduplication identity, payload digest and processing result | Separate replay/evidence history; no growing callback array inside order |
| `refunds` | Order/attempt, requested amount and reason, provider idempotency/reference, processing state and evidence | Financial reversal record; not proof of physical restock |
| `domainEvents` | Aggregate/type/version, event ID, actor/time, bounded factual payload and delivery metadata | Audit/order history and a minimal durable outbox; immutable event content, mutable delivery state |
| `reviews` | Product/user, private purchase evidence, rating/text, moderation state and timestamps | Later release after trustworthy order identity/eligibility |

These are logical responsibilities, not a mandate to deploy all collections in one change. Establish catalog collections first, then inventory/checkout/payment records as one coherent purchase release. Reviews follow later. Do not add recommendation-event storage, a warehouse ERP or a separate analytics database merely because they may eventually be useful.

`domainEvents` supports a small pollable outbox within the existing application. It does not turn the application into an event-sourced system: current orders and balances remain their respective state authorities. Split delivery queues from audit storage later only if retention/throughput demands it.

### 2. Relationships and embedding rules

```mermaid
erDiagram
    USER ||--o{ CART : owns
    USER o|--o{ ORDER : places
    BRAND ||--o{ PRODUCT : identifies
    CATEGORY }o--o{ PRODUCT : classifies
    PRODUCT ||--o{ VARIANT : offers
    SIZE_CHART ||--o{ VARIANT : defines_size
    VARIANT ||--o{ INVENTORY_BALANCE : stocks
    ORDER ||--o{ STOCK_RESERVATION : allocates
    ORDER ||--o{ PAYMENT_ATTEMPT : requests
    PAYMENT_ATTEMPT ||--o{ PAYMENT_RECEIPT : receives
    PAYMENT_ATTEMPT ||--o{ REFUND : reverses
    PRODUCT ||--o{ REVIEW : receives
    USER ||--o{ REVIEW : authors
```

Reservation lines reference variants/balances; order/cart lines embed bounded records rather than requiring their own collections. The diagram is logical, not a complete physical schema.

**Embed:** product-owned colorways/gallery placements, chart entries, cart lines, purchase-time order lines and address snapshots. They are bounded and read with the owning aggregate.

**Reference:** users, products/variants, taxonomy, stock balances, reviews, payment attempts and growing histories. Do not embed all user orders, reviews, callbacks or stock movements in a parent document.

MongoDB ObjectId references establish identity, not foreign-key enforcement. Express domain services verify parent existence, publication and reference compatibility. Publication/archival and checkout operations need guarded writes/version checks where concurrent changes could invalidate a purchase; a reference check followed by an unrelated unguarded write is insufficient.

Snapshots are deliberate duplication: catalog/user edits never rewrite what a customer bought or where an accepted order was addressed. Corrections after acceptance require a recorded amendment or new transaction, not silent mutation of historical facts.

### 3. Cross-cutting data contracts

| Contract | Decision |
| --- | --- |
| Identity | ObjectId internally; public order number is a separate unique human-readable identifier and never an access credential |
| Ownership | Account references use `userId`, not email; guest ownership uses a scoped secret token stored only as a digest |
| Money | Nonnegative safe integers, VND whole dong initially; validate representation/ranges at all write boundaries; never mix currencies in one order |
| Quantities | Positive bounded integers for lines; nonnegative integers for balances; no fractional shoes |
| Time | BSON dates stored in UTC; business display/reporting timezone is explicit; never derive purchase date from today's browser clock |
| Schema evolution | `schemaVersion` on migrated aggregates; explicit compatible readers and migration markers |
| Concurrency | Explicit version/expected-state guards; do not assume an incremented metadata field alone prevents lost updates |
| Status | Controlled enums with allowed transitions; never accept arbitrary client-supplied paid/delivered flags |
| Text | Bounded input; plain review text; sanitized permitted product HTML; no implicit customer HTML execution |
| Validation | Mongoose contracts plus database validators for types/local invariants where useful; services enforce cross-document rules; unique indexes enforce concurrent uniqueness |
| Audit | Actor, operation/request ID, time and reason for significant changes; redact unnecessary sensitive payloads |

A future currency must define its own minor-unit/rounding policy before adoption. VND integer conventions must not silently become a multi-currency money abstraction. Financial balances and snapshots are computed server-side from validated offers and policies.

Initial application limits: 50 distinct cart/order/reservation lines; 20 saved addresses; product limits of 10 direct categories, 20 colorways, 30 gallery placements and 30 tags; chart limit 80 entries. These are reviewable guardrails inherited/extended from the product plan, not MongoDB platform limits. Reject oversized operations explicitly; never silently truncate a basket.

### 4. Products and Product Variants

#### Products

`products` owns shared name/slug/summary, sanitized description/materials/care/fit notes, root `brandId`, optional `brandLineId`, direct `categoryIds` plus `primaryCategoryId`, audience/activity/tags, `sizeChartId`, colorways, gallery, publication state, provenance and timestamps/version.

Keep the product as one model across sizes/colorways. Its colorways have immutable embedded IDs, supplier color codes/labels and canonical color references. Gallery placements point to media assets and optionally a colorway. Product-level price/availability/rating summaries are rebuildable views with source versions/update time; they never override source variant price, stock or published reviews.

#### Variants

| Field group | Contract |
| --- | --- |
| Identity | `_id`, `productId`, globally unique `skuNormalized`, display `sku` |
| Options | `colorwayId` belonging to the product; `sizeChartId` equal to the product chart; valid stable `sizeOptionId` |
| Supplier metadata | Optional supplier-scoped SKU/barcode; distinguish a supplier model/article code from a sellable size SKU |
| Pricing | `priceAmount`, `currency`, optional valid compare-at price/sale dates; commercial policy version |
| Eligibility | `draft`, `active`, `discontinued`; stock availability is separate |
| Evolution | Created/updated dates, version; immutable option identity after references exist |

Unique tuple: `productId + colorwayId + sizeOptionId`. Retain SKU and tuple identities when retired; do not reuse them for a different offer. Width/material becomes an explicit option dimension only when actual assortment requires it and the uniqueness contract is migrated deliberately.

Sizes come from versioned brand/model/audience charts; EU/UK/US/CM values are labels/mappings, not globally interchangeable numbers. Chart meaning is immutable once used. Color canonicalization supports filtering while supplier colorways preserve real offer identity.

A product can be published with valid variants but zero current stock, displaying unavailable. Only actual sourced combinations exist: do not generate all size/color combinations or stock from UI options. Archival retains IDs and snapshots; it does not delete historical purchases or outstanding allocations.

### 5. Inventory

#### Core records and invariants

| Record | Fields / invariant |
| --- | --- |
| Balance | `variantId`, `locationId`, `onHand`, `reserved`, version/time; unique variant/location; `0 ≤ reserved ≤ onHand`; available = onHand − reserved |
| Reservation | Order/checkout ID, scoped idempotency key, request fingerprint, bounded lines, state, expiry, transition timestamps; owner/lines immutable after the hold is created |
| Movement | Unique operation/variant/location identity, deltas to on-hand/reserved, resulting balance version, actor/reason/order/reservation references |

Use one stable location code initially; a locations collection is unnecessary until actual location metadata/workflows warrant it. Quantities remain private operational information; public discovery exposes availability observations, not reservation owners or the ledger.

| Operation | State transition | Balance effect |
| --- | --- | --- |
| Hold checkout | New → held | Increase reserved only if available covers requested units |
| Accept verified online payment / valid COD order | Held → allocated | Keep reserved; clear transient hold expiry |
| Ship the initial whole order | Allocated → consumed | Reduce on-hand and reserved together |
| Cancel before shipment | Held/allocated → released | Reduce reserved once |
| Expire abandoned checkout | Held → expired | Reduce reserved once through an explicit worker transaction |
| Receive inspected sellable return | Separate audited receipt | Increase on-hand; refund status alone cannot perform this movement |

A reservation expires through a claimed, state-guarded business transition, not document deletion. TTL cleanup is asynchronous and is not a stock-release scheduler. [MongoDB TTL behavior](https://www.mongodb.com/docs/manual/core/index-ttl/).

For multi-line holds, guard every balance update and commit reservation, balance deltas, movements and relevant pending order changes in one short transaction. Abort the whole hold if a line fails. Enforce idempotency and request fingerprint so retrying the same key cannot reserve twice or change the basket.

An expiry/payment race has one winner under the expected-state guard. A late verified payment after release creates a durable settlement exception: reacquire all required stock under the same rules or refund through controlled resolution. Do not mark an order accepted while stock acquisition failed. A physical shortage against reserved stock also requires an exception, not a negative balance.

Reconcile reserved totals with held/allocated reservations and movements with balance versions. Correct errors using compensating movements, not ledger edits. Partial shipment/reservation consumption is outside the initial all-or-nothing release and requires explicit line-level fulfillment modeling before it is enabled.

### 6. Categories

`categories`: stable ID, normalized globally unique route slug, label/description, `parentId`, service-maintained `ancestorIds`/depth, status, sibling ordering, SEO metadata and version/timestamps. Use a single-parent tree, initially at most four levels.

Products can have multiple direct assignments, with one primary category included in that array. Audience, brand, color and sport/activity remain independent attributes; avoid a category for every possible filter combination. Query parent categories through a bounded subtree resolution over directly assigned IDs.

Prevent self-parenting/cycles and invalid inactive assignments. Serialize hierarchy changes using a shared taxonomy revision/guard; concurrent moves cannot independently pass stale ancestry checks. Update descendants/path projections atomically within supported limits; oversized moves become a controlled migration.

Do not hard-delete nodes referenced by published products. Reassign products before retirement and preserve route redirects. Cache taxonomy with revision-based invalidation, not a stale infinite in-memory tree.

### 7. Brands

`brands`: canonical ID, unique normalized key/slug, label, optional aliases/provenance, `kind` (root brand or line), parent/root references, status, bounded hierarchy metadata, description/logo asset and version/timestamps.

Initially root brand → product line is enough. Products always retain the root `brandId`; optional line references must belong to that root. Further depth, capped at three in the product plan, is enabled only for real brand structure. A supplier or retailer is not automatically a brand parent.

Alias mapping is reviewed during imports, so casing differences do not multiply brands. Unknown mappings become explicit exceptions. Apply the category concurrency/cycle policy to moves and preserve references on archive. A root-brand listing can use product `brandId` without recursively populating brand trees per card.

### 8. Users, carts and ownership

Users retain existing IDs where possible. Add explicit normalized email uniqueness after duplicate review, account state, version/timestamps and safe bounded profile fields. Store phones as strings; legacy numeric values that lost leading information are not silently reconstructed. Keep password hashes and permissions out of public/customer projections.

Email is a mutable contact attribute, not the cross-collection key. Each active cart belongs to exactly one account ID or one controlled guest token digest, never both. A partial unique index enforces one active account cart; use a separate guest-owner constraint. Account deletion/anonymization must not cascade-delete orders or evidence.

Cart lines contain stable line ID, product/variant references and positive quantity; optional displayed-price snapshots are advisory. Server validation resolves current price/eligibility. Cart edits use an expected version; checkout snapshots the exact approved revision. A later cart edit cannot mutate a pending payment or accepted order.

Guest-order access is authenticated by a scoped expiring token digest and order context, not order number/email alone. Claiming a guest order into an account requires an explicit verified workflow. Authentication/session storage design remains a prerequisite security task; no plaintext JWT, card data or provider secrets belong in commerce documents.

### 9. Orders

#### Order aggregate

| Field group | Proposed data / invariant |
| --- | --- |
| Identity | ObjectId, unique public order number, schema version and optional legacy source ID |
| Ownership | Nullable `userId`; guest credential metadata if applicable; recipient email/phone/name captured independently |
| Lines | Stable line IDs, product/variant/SKU references, purchased labels/chart/color, safe retained image reference, quantity, unit and line-money snapshots |
| Recipient | Structured address snapshot plus display address; geographic/source codes when verified, delivery notes and contact data |
| Totals | Currency, item subtotal, item/order discounts, shipping, applicable tax treatment and grand total; all derived from an explicit pricing/policy version |
| Lifecycle | Separate order, fulfillment and derived payment states; cancellation/acceptance/shipment timestamps and reasons |
| Settlement summary | Verified collected amount, reserved refund amount, completed refunded amount and attention flags; transactionally maintained and reconstructible |
| Traceability | Checkout request scope/key/fingerprint, cart ID/revision, version/timestamps, source/migration markers |

For an initial simple pricing policy: subtotal minus valid discounts plus shipping plus any separately applicable tax equals grand total. Define inclusive versus additional tax before enabling it; do not add tax twice. Preserve line-level discount/refund allocation and rounding decisions. Prices/taxes are not calculated by arbitrary client fields.

Accepted purchase lines/totals are immutable. Changes create recorded amendments/replacement order/refund decisions with stock and settlement reconciliation. An order image snapshot must refer to retained media, not a file removed when a catalog product is deleted.

#### Independent states

- Order: `pending`, `accepted`, `canceled`, `completed`.
- Fulfillment: `unfulfilled`, `preparing`, `shipped`, `delivered`, `returned`; initial shipment is whole-order only.
- Payment summary: `unpaid`, `pending`, `paid`, `partially_refunded`, `refunded`; actual attempt failures live on attempts, so an old failed attempt cannot override a later success.
- Exception flags: amount mismatch, unexpected/duplicate collection, late payment, stock conflict or refund discrepancy. Keep them visible even if an otherwise valid order has progressed.

For COD, acceptance/allocation can occur while unpaid. Only verified collection creates collected funds; delivery alone is not evidence of payment. Cancellation is a retained state transition, never deletion. A financial refund and a physical return/restock are distinct operations.

#### Attempts, receipts and refunds

`paymentAttempts` stores order ID, provider/method, expected immutable amount/currency, merchant reference, scoped idempotency key/fingerprint, optional provider transaction ID, state, next reconciliation time and version/timestamps. An order may have multiple attempts; no single mutable payment URL constitutes its entire payment history.

`paymentReceipts` stores provider-scoped deduplication identity, verified evidence type, verification time, digest and minimized payload, mapped attempt/order, processing status and timestamps. Invalid inputs are rejected; if retained for investigation, they are explicitly unverified audit data and cannot update settlement. Providers without stable event IDs need a documented replay identity based on their actual transaction/status contract, not a guessed cross-provider rule.

Receipt deduplication is not enough by itself: attempt/order transitions also require guards. A new provider event ID can describe the same transaction. Preserve every genuine money outcome; if two attempts really collect funds, do not discard the second collection merely because the order was already paid. Record an excess-payment exception and reconcile/refund safely.

`refunds` links the order, successful collection attempt, bounded line/amount allocation, request key/fingerprint, reason, amount/currency, provider reference, processing state and verified completion. Reserve the refundable amount atomically when requesting a refund. Pending plus completed refunds cannot exceed verified collected funds for the affected collection; failures release the reservation. Concurrent requests must obey the same guard.

Provider status is not assumed from browser return parameters. All external verification/requests happen outside database transactions, with durable local attempt/job state before the request and idempotent reconciliation afterward. Do not promise distributed exactly-once payment execution; provider idempotency plus local deduplication/reconciliation handles retries.

### 10. Transaction and event boundaries

| Workflow | One local atomic boundary | Outside the transaction |
| --- | --- | --- |
| Checkout | Validate/guard cart revision and relevant catalog version/eligibility; create immutable pending order, hold balances, reservation, movements and checkout event | Gateway URL/request creation using persisted attempt identity |
| Payment acceptance | Record verified receipt once; transition attempt/order; allocate held stock when valid; record event | Provider verification call before local commit; confirmation delivery after commit |
| Expiry/cancellation | Guard expected state; release balances; record movements/order state and event | Provider refund/cancellation reconciliation if money arrived |
| Shipment | Guard allocated reservation and order; decrement stock; record fulfillment and event | Carrier call/retry using a durable operation identity |
| Refund request/completion | Reserve/refinalize refundable amount, update refund/settlement and event | Provider refund call/status query |
| Review moderation | Transition review and update its derived rating contribution or durable summary-refresh event | Nonessential notifications |

MongoDB supports single-document atomic writes and multi-document transactions on supported deployments; transactions have cost and must remain short. Verify replica-set/transaction capability, durability/read-concern choices and retry handling in staging. Do not keep a database transaction open during a provider request. [MongoDB transactions](https://www.mongodb.com/docs/manual/core/transactions/).

Every `domainEvents` record has a unique event identity and aggregate version; content is immutable. Delivery metadata has pending/claimed/delivered/failed state, lease expiry and attempt count. Claim with a guard, retry safely and recover expired leases. Email and projection delivery are at-least-once; consumers deduplicate by event ID. A crash after sending but before acknowledgement may otherwise duplicate a message, which must be accounted for explicitly.

Separate critical order/stock commits from optional email success. Publish notifications only after durable acceptance. Failed notification delivery must not erase an accepted order or reverse payment facts. Stock and financial records are the source of truth; events support audit/delivery rather than replace those records.

### 11. Reviews

Keep `reviews` separate with `productId`, `userId`, optional private purchased variant/order/line references, integer rating 1–5, bounded plain title/body, server-controlled verification and moderation state, timestamps/version. Enforce one review per user/product initially; an edit updates that record and returns changed content to moderation.

Only an authenticated owner of a delivered non-canceled purchased line can obtain the initial verified-purchase badge. Uncertain legacy references do not qualify automatically. Refund/return alone does not erase genuine purchase feedback; moderation handles abuse under an explicit policy.

Only published reviews contribute to count/sum/histogram. A derived product rating summary is rebuilt from eligible reviews and protected from duplicate edit/retry contributions. Moderation needs permissions and audited reasons. Public responses omit order IDs, email and internal review evidence.

### 12. Indexes and query design

Every collection has its normal `_id` index. The following index plan is scoped to actual operations, not every possible filter combination.

| Collection | Constraints / read indexes |
| --- | --- |
| Users | Unique normalized email for applicable migrated account records; account-state administrative queries only as needed |
| Products | Unique normalized slug; `status + brandId + publishedAt + _id`; `status + categoryIds + publishedAt + _id` |
| Variants | Unique normalized SKU; unique product/colorway/size tuple; `productId + status + colorwayId + _id` |
| Charts/colors/media | Unique chart key/revision, unique canonical color key, unique asset storage key; checksum lookup if deduplication needed |
| Categories/brands | Unique normalized route key; `parentId + sortOrder + _id`; category ancestors for subtree work |
| Balances | Unique variant/location |
| Reservations | Unique scoped operation key; `status + expiresAt + _id`; order/checkout lookup |
| Movements | Unique operation/variant/location; `variantId + locationId + createdAt + _id` |
| Carts | Partial unique account-owner active-cart index; separate guest-owner active-cart constraint; owner/activity lookup |
| Orders | Unique order number; unique scoped checkout key; partial unique legacy-source ID; `userId + createdAt + _id`; operational status/date indexes after query measurement |
| Attempts | Unique merchant/provider request identity; partial unique provider transaction reference where supplied; order/date and reconciliation-state/due-time lookup |
| Receipts | Unique provider + defined replay identity; attempt/date and processing-state/time lookup |
| Refunds | Unique scoped refund key; partial unique provider refund ID; order/date and processing-state/time |
| Events | Unique event ID; unique aggregate/type/version where defined; pending delivery/due-time and aggregate/date history |
| Reviews | Unique product/user; `productId + status + createdAt + _id`; moderation queue status/date |

Optional values such as guest user IDs and provider references must not use a naive unique nullable index. Partial unique predicates apply to the precise records with complete identifiers; verify support and inclusion semantics on the deployed MongoDB version. Queries must include the appropriate predicate to use a partial index safely. [Partial indexes](https://www.mongodb.com/docs/manual/core/index-partial/).

Do not combine independent category/audience/color arrays in one compound multikey index or assume a unique multikey constraint enforces uniqueness inside a single embedded array. Enforce intra-aggregate uniqueness in guarded domain updates. Confirm these constraints against the deployed version before creating indexes. [MongoDB multikey constraints](https://www.mongodb.com/docs/manual/core/indexes/index-types/index-multikey/).

Read paths are paginated with deterministic `_id` tie-breaks and projections/`lean()` for read-only responses. Batch relationships or use indexed aggregation; avoid per-card populate chains. Apply size/color/price/stock conditions to the same variant before product grouping and counts. Read-only catalog projections can lag with explicit freshness; checkout must not rely on them.

User order history is fetched by indexed owner/date; order detail reads its embedded snapshot without joining the current catalog. Reports distinguish accepted orders, verified collections, unpaid COD, refunds and retained cancellations. No full database download to React for pagination or financial aggregation.

### 13. Security, retention and operations

- Authorize by verified JWT/account or scoped guest credential, plus role/ownership at the service boundary. A public order number or matching email is not permission.
- Public catalog projections exclude stock ledgers, supplier costs, credentials and private customer/review/payment evidence. Database roles separate application, migration and backup privileges where supported operationally.
- Hash password/token secrets appropriately; minimize stored provider payloads and do not store payment-card credentials or integration secrets in database documents. Protect database and backups in transit/at rest through the selected deployment configuration.
- Archive referenced catalog/taxonomy/media instead of destructive cascade deletion. Account removal needs an explicit anonymization/retention workflow; it cannot remove financial/stock facts blindly.
- Approve retention separately for order/settlement evidence, audits, personal addresses, expired guest access and telemetry. No legal retention duration is invented here. Restrict sensitive data access throughout backups/exports.
- TTL may clean approved ephemeral data after business expiry, but service checks enforce expiry immediately. Do not TTL-delete orders, stock movements, payment evidence or active business reservations.
- Back up data and retained media consistently; rehearse restore and reconciliation, monitor overdue holds/reconciliation jobs and database readiness, and document recovery ownership. Replication alone is not a demonstrated restore plan.
- Validate data growth, query plans, index/write overhead, transactions and provider outage cases before choosing caches, worker separation or sharding. Shard-key/uniqueness constraints require a new design review if sharding is ever justified.

### 14. Migration without breaking current consumers

| Stage | Migration action | Safety/compatibility condition |
| --- | --- | --- |
| Baseline | Inspect live data/topology/indexes and current callers; inventory legacy IDs; take restorable backup and rehearse rollback | Documentation/seed data are not live-data proof |
| Expand | Add versioned fields/new collections/validators in staged compatible releases | No in-place destructive rename; existing read contracts continue |
| Catalog mapping | Resolve brand/category aliases, chart/size/colorway identities and real offer/SKU mappings | Preserve product IDs where valid; unknown mappings flagged, not guessed |
| Customer/cart mapping | Link email ownership only where identity is unambiguous; reconcile duplicate accounts/carts and cart prices | No automatic merge of conflicting identities; invalid size offers require reselection |
| Legacy orders | Map current `payments` documents into `orders` with source reference and unchanged purchase snapshots | Old booleans stored as legacy facts; paid status is not upgraded to verified collection without evidence |
| Stock opening | Import reconciled physical balances and record opening movements | No quantities invented from product catalog or historical sales alone |
| Integrity rollout | Build scoped unique indexes after duplicate cleanup; enable strict validators for migrated records | Audit rejected records and upgrade coverage incrementally |
| Write cutover | Move purchase/admin mutations to one authoritative service path and release matching clients | No independent dual-written legacy/new price, order or stock authorities |
| Read transition | Serve legacy API shapes through adapters while moving clients to new contracts | Legacy fields are compatibility projections, not mutable competing truth |
| Retire | Reconcile records/settlement/stock, monitor, then retire obsolete writes/collections after retention decision | Keep mappings and recovery evidence; never drop history merely to simplify the schema |

Legacy dates, size conversions, transaction IDs and verified-purchase evidence may be unknown. Preserve uncertainty explicitly. ObjectId creation time, where available, may be marked an approximation; it is not automatically a verified order/payment timestamp.

Before live write cutover, rollback can revert new read paths. After new purchases/movements exist, recovery must preserve those mutations and reconcile them with external payments; restoring an old database snapshot alone can lose paid orders. Migration checkpoints/idempotent batches and a verified reconciliation run are required.

### 15. Acceptance criteria

1. Duplicate identities cannot be created under concurrent writes; migration conflict records remain visible and no arbitrary account merge occurs.
2. Variant references stay within their product/chart/colorway boundaries; published offers derive from verified data, not all possible combinations.
3. Parallel last-unit and multi-line requests preserve balance invariants; retries/expiry/cancellation cannot double-release or double-consume stock.
4. Paid/expired/reserved state races, provider outages and duplicate receipts produce recoverable records; real excess collections are retained and resolved rather than discarded.
5. Concurrent refunds cannot exceed collected funds, including pending reservations; physical returns and restocking remain independent of financial reversal.
6. Historical order content survives catalog/account changes and retains uncertain legacy evidence honestly; order/customer access cannot cross ownership boundaries.
7. Taxonomy cycles and concurrent invalid moves are rejected; archive/migration cannot orphan live references or delete retained assets.
8. Review moderation and rating summaries remain consistent through edits/retries, and private evidence never appears in public responses.
9. Source-derived deployment, query/index plans, transaction support, restored data/media and migration cutover/rollback are demonstrated in staging before real-stock acceptance.

These are future implementation checks. None were executed as part of this documentation task.

## IMPLEMENTATION

Documentation only. No code, Mongoose schema, database record, index, collection, dependency, configuration or existing document was changed. No migration or deployment was executed.

## RESULT

A proposed MongoDB architecture covers collections, relationships, product variants, inventory, categories, brands, reviews and orders. It preserves the product-domain design while separating customer intent, stock ownership, accepted purchases and payment evidence into explicit consistency boundaries.

## NEXT_STEP

Confirm the actual deployment/data baseline, transaction capability, supplier offer mappings and physical opening stock. Then agree the first bounded catalog migration and compatibility contract before implementing changes. Security/payment defects in the current implementation remain prerequisites, not fixes delivered by this document.
