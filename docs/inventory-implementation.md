# Urban Sole — Inventory Management Implementation Design

Design date: 10 November 2026 (Asia/Saigon). Status: proposed; not implemented.

## CURRENT_SCOPE

Design stock tracking, inventory updates, order stock deduction and admin inventory management for the existing React/Express/MongoDB stack. Follow the collections, ownership and transaction boundaries in [database-redesign.md](database-redesign.md).

Start with one stock location, real product variants, whole-order fulfillment and bounded checkout lines. Backorders, negative stock, partial shipments, warehouse transfers and supplier purchasing automation are outside the initial release. No code, index, stock record or order is changed by this document.

## FILES_USED

- [.codex/instructions.md](../.codex/instructions.md).
- [docs/database-redesign.md](database-redesign.md), read in full.

No source scan or live database inspection was performed. The source document is an architecture proposal, not evidence that variants, reservations or verified payment handling already exist. Live stock, duplicate records, MongoDB transaction support and production integrations require confirmation before implementation. Official MongoDB references below clarify transaction and expiry mechanics.

## ANALYSIS

Inventory must identify a sellable SKU/size/color variant, not just a shoe product. The redesign separates current balances, reservation ownership and an immutable movement ledger. Cart contents are purchase intent, while an accepted order has an immutable stock/price snapshot.

Stock deduction has two distinct moments: **available stock falls at checkout reservation; physical on-hand stock falls at shipment**. Payment acceptance changes allocation state without deducting the same units again. Cancellation and expiry release an unshipped commitment; a refund alone cannot restock goods.

## PLAN

### 1. Stock tracking

#### 1.1 Quantities and identities

| Term | Meaning / invariant |
| --- | --- |
| Variant | Stable `variantId` and internal SKU identifying one real colorway/size offer |
| Location | One stable initial `locationId`; no multi-location UI or warehouse hierarchy required |
| `onHand` | Book quantity physically held at that location, including reserved units not yet shipped |
| `reserved` | Units committed by held checkouts or allocated accepted orders |
| `available` | Derived `onHand − reserved`, never an independently editable field |
| Sales hold | Explicit operational restriction; prevents new sales of an affected offer without rewriting historical quantities |
| Balance version | Revision used for optimistic admin updates and ledger reconciliation |

On-hand and reserved are bounded nonnegative integers; reserved cannot exceed on-hand. Quantities are whole pairs/units of the variant, with one consistent unit-of-measure definition. A sale is eligible only if product/variant publication rules pass, no operational sales hold applies and the required available units exist.

Zero stock is a valid known balance. A missing balance or failed inventory lookup is **unknown**, not zero and never permission to sell. Variant creation can provision a zero balance; opening quantities are then recorded through an audited receipt.

#### 1.2 Persistence

| Collection | Required fields / responsibility |
| --- | --- |
| `inventoryBalances` | Variant/location, on-hand/reserved, version/timestamps; optional audited sales-hold flag/reason; quantity authority |
| `stockReservations` | Immutable order/checkout owner and bounded variant/location/quantity lines, operation key/fingerprint, state, expiry and transition times |
| `stockMovements` | Operation/variant/location, delta on-hand, delta reserved, before/after balance or resulting version, reason, actor, order/reservation and timestamp |
| `orders` | Accepted variant/quantity snapshots, fulfillment and cancellation facts, settlement exceptions; no competing mutable stock balance |
| `domainEvents` | Stock-operation receipt/outcome, significant state transitions and durable summary-refresh/alert work |

Reservations use `held`, `allocated`, `consumed`, `released` or `expired`. Terminal records remain for history. Movement entries are immutable; corrections are compensating entries with a reason/reference. Product availability summaries are rebuildable read projections, not the stock authority.

Proposed indexes: unique variant/location balance; unique scoped reservation key; reservation state/expiry/date for due work; unique movement operation/variant/location; variant/location/time movement history; order-to-reservation lookup. Inventory command receipts need a unique scoped operation key in the designated inventory-operation event records. Build constraints only after duplicate/mapping review.

Track SKU, product, size/color labels and location in authorized views, but resolve identity through stable references. Renaming a product does not rewrite old stock-operation evidence. Public APIs return availability observations, not exact ledgers, reservation customers or operational notes.

### 2. Inventory updates

#### 2.1 Allowed commands

| Command | On-hand effect | Reserved effect | Required evidence |
| --- | --- | --- | --- |
| Opening balance / stock receipt | Increase | None | Physical receipt/count source and operation identity |
| Positive/negative adjustment | Signed delta | None | Reason, expected balance version, actor and count/correction reference |
| Checkout hold | None | Increase | Validated variant quantities and immutable pending order/checkout |
| Allocation | None | None | Verified online payment or authorized COD order acceptance |
| Hold expiry / unshipped cancellation | None | Decrease | Claimed reservation and expected state |
| Shipment | Decrease | Decrease | Allocated reservation and recorded fulfillment handoff |
| Inspected sellable return receipt | Increase | None | Order-line reference, received quantity and inspection outcome |
| Sales hold/release | None | None | Authorized actor, expected version and reason; separate from order cancellation |

Generic product/variant editing cannot set on-hand or reserved. Admin receipt/adjustment commands cannot directly release an order allocation. Positive/negative adjustment cannot leave on-hand below reserved, and a sales hold cannot silently cancel accepted orders.

For a physical count, the admin submits the observed count and expected balance version. The service derives the delta against that exact revision. If receipts/reservations/shipments changed the version, require a refreshed reconciliation rather than applying a stale absolute count blindly.

If observed physical stock is below allocated/reserved quantity, record the discrepancy and apply an operational sales hold. Resolve affected order commitments with operations before posting the compatible final adjustment. Keep both observed count and unresolved discrepancy visible; do not pretend the old book count is a verified physical count or force a negative balance.

#### 2.2 Atomic command contract

Every mutating command has a scoped idempotency key, normalized request fingerprint, actor, reason where applicable, and expected record versions/states. Coalesce duplicate variant/location lines before execution and reject more than the redesign's 50 distinct reservation lines.

Processing order:

1. Authenticate/authorize and validate the bounded request. Derive the account/order owner server-side.
2. Look up the durable command outcome. The same key/fingerprint returns the existing result even if current stock/version later changed; the same key with different content is a conflict.
3. In one short transaction, claim the command identity, perform guarded balance and reservation/order writes, append each movement and store event/outcome records. Validate all lines; if any fails, commit none of the stock changes.
4. Return committed identifiers, quantities/state and new versions. An uncertain network outcome is recovered by retrying the same key or inspecting the command outcome, not creating another adjustment.
5. Publish noncritical availability/notification work after commit through durable events. It cannot roll back an otherwise accepted stock operation.

Use atomic conditional quantity updates, not a separate available-stock read followed by an unconditional write. Consistent variant/location processing order can reduce contention, but it does not replace database guards or transaction retries. An operation cannot report success before commit.

MongoDB single-document writes are atomic; coordinating balances, reservations, movements and orders requires an explicit multi-document transaction on a supported deployment. Confirm topology, concerns, retries and commit-outcome recovery before enabling real-stock purchasing. [MongoDB transaction guidance](https://www.mongodb.com/docs/manual/core/transactions/).

No gateway, carrier, email or file request runs inside the transaction callback. Database retries must not repeat external side effects. Reconciliation jobs and durable provider operation identities cover failures between external actions and local commits.

### 3. Order stock deduction

#### 3.1 Lifecycle

| Order event | Reservation transition | Stock rule |
| --- | --- | --- |
| Add/edit cart | None | Validate current eligibility/price; do not reserve merely because an item is in a cart |
| Start checkout | New → held | Snapshot approved cart/offer versions, create pending order and increase reserved for all lines atomically |
| Accept online payment | Held → allocated | Require verified provider evidence, exact order/amount and a valid unexpired hold; do not subtract on-hand |
| Accept COD | Held → allocated | Apply business validation; payment remains unpaid until verified collection |
| Ship/handoff whole order | Allocated → consumed | Decrease on-hand and reserved by exactly the allocated quantities in the fulfillment transaction |
| Record delivery/COD collection | Already consumed | No second quantity deduction; delivery and collected-money evidence are separate |
| Cancel before shipment | Held/allocated → released | Release reserved once; preserve order/cancellation history and settle any money separately |
| Abandoned checkout expires | Held → expired | Release reserved once, expire/cancel pending order as appropriate; retain audit |
| Refund after shipment | Remains consumed | No quantity change until physical sellable return is inspected and received |

“Ship/handoff” is the recorded stock handoff event, not merely printing a label. A verified failure to hand off after an operation was posted requires an audited recovery with the fulfillment state; do not casually replay shipment or manually undo only its quantity side.

#### 3.2 Quantity example

For an illustrative variant starting with ten units:

| Event | On-hand | Reserved | Available |
| --- | --- | --- | --- |
| Opening receipt | 10 | 0 | 10 |
| Checkout holds three | 10 | 3 | 7 |
| Payment verified / COD accepted | 10 | 3 | 7 |
| Three shipped | 7 | 0 | 7 |
| One inspected sellable unit returned | 8 | 0 | 8 |

Alternative branch: if the unshipped hold expires or is canceled, reserved returns from three to zero, on-hand stays ten and available returns to ten. Payment and shipment must not each subtract three from on-hand.

#### 3.3 Races and failure behavior

- **Last unit:** concurrent buyers compete through the guarded balance update; only one can reserve the final available unit. A disabled frontend button is not concurrency control.
- **Multi-line shortage:** reject the whole checkout hold if one line cannot be reserved. No orphaned successful lines remain.
- **Expiry/payment race:** allocation requires state `held` and expiry later than the authoritative acceptance time used by the service. A worker delayed beyond expiry does not make the hold valid. Allocation and release must contend on the same reservation/state; only one transition wins.
- **Late payment:** persist the verified financial evidence even if the hold expired. Under an explicit recovery command, reacquire all required stock or keep the order unaccepted with a visible refund/reconciliation exception. Never discard a real collection or oversell to hide the mismatch.
- **Failed/unknown payment:** a definitive failure may release the pending hold under policy. An unknown provider result remains a pending/attention case until expiry/reconciliation; do not infer success from browser redirect or failure merely because the shopper closed a window.
- **Repeated callback/cancel/ship:** expected-state guards and operation/receipt identities prevent a second stock effect even if provider event IDs differ for the same transaction.
- **Cancel versus ship:** coordinate reservation and order expected state atomically. Either unshipped cancellation releases allocation, or shipment consumes it; after consumption use a return workflow, not an unshipped release.
- **Staff stock edit versus purchase:** expected balance version and quantity guards prevent lost updates. An operational hold blocks new sales; it does not erase existing commitments.
- **Discontinued variant:** block new holds; keep accepted allocations fulfillable according to order policy and retain historical references.

Do not accept a customer-supplied paid flag, reservation owner, price or reserved quantity. Order number/email alone is not authorization for stock-changing cancellation. Checkout snapshots remain immutable even if the cart or catalog changes afterward.

### 4. Expiry, reconciliation and recovery

The expiry worker queries an indexed state/expiry range in bounded batches, claims work safely and commits release with its movements/order changes. A crashed worker can be retried without double release. Allocated accepted orders have no automatic checkout-hold expiry; stalled fulfillment needs an operational alert, not silent stock release.

Choose checkout hold duration with business/payment owners; do not invent a universal period or extend indefinitely on every page refresh. Server timestamps govern expiry. A new payment attempt must not create a second reservation or reset stock lifetime without explicit validated policy.

TTL is optional retention cleanup after a business decision, never the mechanism that releases a quantity or validates an expiry. MongoDB TTL removal occurs in the background and is not an immediate business callback. [MongoDB TTL indexes](https://www.mongodb.com/docs/manual/core/index-ttl/).

Reconciliation compares:

- Balance reserved quantity against reservation lines in held/allocated state, including overdue held records until they have actually been released.
- On-hand/reserved movement deltas from the opening baseline through committed balance versions.
- Shipped/accepted/canceled order facts against consumed/allocated/released reservation states.
- Command receipts, movements and events for duplicate/missing operation identities.

Use a consistent read basis or record versions and retry when concurrent mutations invalidate a comparison. Independent live reads can otherwise produce false discrepancies. Never auto-set a balance from an inconsistent comparison. Route confirmed discrepancies to an exception with evidence; authorized fixes append compensating commands rather than edit history.

Alert on overdue held reservations, unresolved stock/payment conflicts, sales holds, negative/invariant failures, repeated job failures and ledger/version mismatches. Low-stock thresholds are configurable operational hints, not stock authority or automatic supplier ordering.

### 5. Admin inventory management

#### 5.1 Screens and workflows

| View / action | Required behavior |
| --- | --- |
| Inventory list | Paginated SKU/product/color/size rows, on-hand/reserved/available, sales-hold state and observation time; server filtering by exact SKU, product and availability |
| Variant stock detail | Current version, linked active reservations/orders where authorized, movement cursor/history and discrepancy context |
| Receive stock | Positive quantity, receipt reference, reason and operation key; preview resulting balance before confirmation |
| Adjust / physical count | Signed delta or observed-count input with expected version, mandatory reason and evidence; show reserved commitments and block invalid reductions |
| Inspect/receive return | Select owned operational order line, received/inspected quantity and outcome; reject receipts exceeding eligible unreceived shipped units |
| Sales hold/release | Explicit reason, actor and version; clear impact on new sales versus already allocated orders |
| Reservation/exception queue | Due held reservations, late payment/stock shortages, failed jobs and links to controlled order resolution; no generic “set reserved” button |
| Stock movement history | Before/after values or version trace, deltas, operation/order/reference, actor/reason and time; no edit/delete action |

Initial list defaults to 25 rows, maximum 100; histories use cursor pagination and deterministic time/ID tie-breaks. Use indexed SKU/variant/location lookups and bounded batched label hydration. Do not download every movement or order into React for filtering.

Inventory viewers, stock operators and exception approvers are server-enforced capabilities. They may initially map to the current admin role; do not require a new enterprise role framework. Customer credentials and catalog-edit permission alone do not authorize stock adjustments. Every privileged mutation is audited.

React retains expected versions, displays loading/conflicts and refreshes the committed record after success. On a lost response, retry the same operation identity; do not generate a new one automatically. A conflict requires reviewing fresh stock rather than quietly overwriting it. Provide usable labels, keyboard controls and explicit errors alongside quantity fields.

#### 5.2 Proposed API boundary

These are future contracts, not implemented routes:

| Surface | Responsibility |
| --- | --- |
| GET `/api/admin/inventory` | Bounded server-side list/filter/sort and authorized balance summaries |
| GET `/api/admin/variants/:variantId/inventory` | Balance/version plus bounded related operational context |
| GET `/api/admin/variants/:variantId/stock-movements` | Paginated append-only movement history |
| POST `/api/admin/variants/:variantId/stock-movements` | Receipt/adjustment command: type, quantity/delta or observed count, reason/reference, expected version and idempotency key |
| POST `/api/admin/variants/:variantId/inventory-hold` | Explicit guarded sales-hold/release command; no direct quantity write |
| Order fulfillment/cancellation/return commands | Invoke the shared inventory service with validated order state/ownership; never expose an arbitrary public reserve/release amount endpoint |

Internal reserve/allocate/consume/release functions are called by the order/payment workflows. Keep one stock-mutation implementation; do not create a second deduction path in each payment controller. Existing catalog/cart APIs must not bypass this service when purchasing is migrated.

Return request ID, operation/result identity, new versions and committed state. Validation errors are distinct from authorization, unknown/inaccessible record, stale-state/stock conflict, rate-limit and dependency failure. Duplicate identical commands return their prior outcome; differing fingerprints under the same key are conflicts. No private ledger/owner data appears in public variant responses.

### 6. Rollout and implementation responsibilities

| Slice | Deliverable | Acceptance gate |
| --- | --- | --- |
| I1 | Verify actual variant IDs, opening physical count, current order mappings, auth/payment controls, backup/restore and transaction support | Do not derive quantities from seed data or assume old paid booleans are verified evidence |
| I2 | Add versioned balances/reservations/movements, unique indexes and durable operation receipts | Duplicate cleanup, local validation and concurrent operation contract verified |
| I3 | Build shared inventory service and expiry/reconciliation jobs | No negative/inconsistent quantity or partial multi-line effect under retries/failures |
| I4 | Deliver admin list/detail/receipt/adjustment/hold workflows | Staff can reconcile real SKU stock with permissions, reasons and conflict handling |
| I5 | Integrate checkout/payment/COD/cancel/shipment/return paths | One authoritative mutation path; correct hold versus physical deduction; late-payment recovery |
| I6 | Rehearse cutover and observe a controlled pilot | Restore/reconciliation, historical mappings, critical race tests and alerts verified |

Keep the initial inventory in the existing application; no microservices, distributed lock server, warehouse ERP or real-time socket layer is required. Use transaction/command boundaries for correctness, then measure contention/query plans before adding complexity.

Opening quantities are recorded exactly once through auditable receipt operations against verified variants. Unmapped old lines remain explicit exceptions. Historical order snapshots are preserved; they do not retroactively prove physical stock movement. Remove any legacy quantity writes at cutover and avoid independent dual-written stock authorities.

Before live mutations, a rollback can revert new read paths. After shipments/payments/movements occur, recovery must preserve and reconcile them; blindly restoring a pre-cutover snapshot may recreate sold inventory or lose paid orders. Rehearse that recovery, not just collection creation.

### 7. Verification and completion

| Check | Required outcome |
| --- | --- |
| Variant/location uniqueness and opening receipt retry | One balance and one logical opening-stock effect |
| Negative/fractional quantity, wrong variant, missing balance and unauthorized actor | Rejected without changing quantities or leaking private inventory |
| Concurrent final-unit orders and multi-line shortages | No oversell or partial abandoned hold |
| Receipt/adjustment/count versus checkout/ship race | Guards preserve the invariant and stale count is not blindly applied |
| Expired hold with delayed worker versus verified payment | No allocation of an invalid hold; late money evidence preserved with recovery/refund exception |
| Repeated payment, cancel, expiry and shipment events | At-most-once local stock/state effect and recoverable durable outcome |
| Cancel versus ship | One consistent whole-order result; never both release and consume the same allocation |
| Payment accepted then delivery/COD collection recorded | No second physical deduction; unpaid COD remains distinguishable |
| Refund without returned goods; duplicate/excess return receipt | No automatic restock; only eligible inspected units received once |
| Worker crash, unknown commit response and external provider outage | Safe retry/reconciliation, no external calls repeated inside database transaction |
| Live reconciliation and known physical discrepancy | Consistent/verified comparison, visible exception and compensating correction rather than history edit |
| Migration/restore and retired SKU | History remains interpretable and post-cutover movements are reconciled; accepted allocations are not orphaned |

Verify transaction/race behavior against the actual staging database; a mocked success test alone cannot establish stock safety. Browser checks cover staff validation/conflicts and customer availability/error recovery. This documentation task ran none of these future tests.

Completion requires a staff receipt/adjustment trail and a full SKU-specific order flow whose hold, allocation, shipment, cancellation and return outcomes reconcile to the same balance. An editable stock field or a single happy-path subtraction is not a complete inventory implementation.

## IMPLEMENTATION

Only `docs/inventory-implementation.md` is created. No source code, existing document, database/index, stock balance, order, API, dependency or deployed environment was modified.

## RESULT

A single-location inventory implementation design covers the four requested areas, with explicit stock arithmetic, order deduction timing, transaction/idempotency rules, admin workflows, recovery and staged acceptance.

## NEXT_STEP

Confirm I1 prerequisites and supplier-backed opening stock, then implement the first bounded balance/receipt/service slice as a separate task. The existing database design remains the architecture reference; this document specifies its inventory behavior without claiming delivery.
