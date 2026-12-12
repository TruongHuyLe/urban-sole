# Inventory backend — Phase 1

The inventory core is implemented in `src/services/inventory.js`. It uses the existing Mongoose connection and adds no production dependency. It is intentionally not mounted as an HTTP endpoint or connected to legacy payment/cart handlers yet: those handlers do not have authoritative variant/order/payment mappings.

## Database boundary

- `inventoryBalances`: quantity authority, `__v`, sales holds and unresolved physical discrepancies.
- `stockReservations`: immutable checkout/owner identity and quantities; held → allocated → consumed, or released/expired. Returned quantity counters are separate from reservation identity.
- `stockMovements`: append-only service ledger, including zero-delta provisioning/hold/discrepancy operations.
- `inventoryOperations`: durable idempotent command outcome and pending domain event. Receipts are retained; there is no automatic TTL cleanup or event consumer in this phase.

MongoDB must support transactions (replica set or supported sharded deployment). There is no standalone/nontransactional fallback. Review and create declared indexes before accepting live commands, including unique balance, checkout, movement, operation-key and physical-return-receipt constraints. Models imported by a connected application follow its Mongoose auto-index configuration; this task does not connect to the configured project database or build its indexes.

New balances are explicitly provisioned at zero through `initialize`, then real opening stock is received with evidence. A missing balance is unknown, not permission to sell. Existing balances without ledger baselines must be reconciled through a reviewed migration, not silently adopted. Existing products/prices and frontend behavior are preserved.

## Internal service contract

Mutation context is `{ userId, key, session? }`. `userId` must come from a verified server identity, never the request body's actor or role. The service reloads the user and enforces the current database admin role for privileged actions. `key` is a stable operation identity: retry unchanged input under the same key after a lost response. Different content under that scope/key conflicts. Replays return the original committed result even when current stock has moved on.

An optional `session` must already be in a transaction. The caller owns commit/retry in that case; use it to make future order snapshots and inventory one atomic unit. Without it, the service owns a snapshot/majority transaction. No network-provider calls belong in either callback.

| Function | Input and effect |
| --- | --- |
| `initialize` | `variantId`, `locationId`, `reason`, `reference`; admin provisions a real variant's zero balance |
| `receive` | Stock identity, positive integer `quantity`, `expectedVersion`, reason/reference; increases on-hand |
| `adjust` | Stock identity, nonzero signed integer `delta`, expected version and evidence; cannot reduce below reserved |
| `count` | Stock identity, integer `observed`, expected version and evidence; derives adjustment against that exact revision |
| `setSalesHold` | Stock identity, boolean `enabled`, expected version and evidence; no quantity effect |
| `reserve` | Unique `checkoutId`, server-selected ISO `expiresAt`, bounded `lines`; verified current user owns the hold |
| `allocateCod` | `reservationId`, reservation `expectedVersion`, reason/reference; admin accepts COD on an unexpired hold without physical deduction |
| `ship` | Reservation identity/version and evidence; admin consumes the whole allocation, reducing on-hand and reserved once |
| `release` | Reservation identity/version and evidence; owner can release their held checkout; admin can release held/allocated commitments |
| `receiveReturn` | Reservation identity/version, `lines`, `inspectionOutcome: 'sellable'`, reason and physical receipt `reference`; admin receives only previously shipped, not-yet-returned units |
| `expireDue` | Optional `limit` (default 25, maximum 100); internal worker releases one bounded batch of overdue holds |
| `getBalance` | Stock identity; admin-only quantity/version/discrepancy observation |
| `movementHistory` | Stock identity, optional `limit` (default 25, range 1–100), optional previous page's last `beforeId`; admin-only time/ID cursor history |
| `reconcile` | Stock identity; admin-only snapshot comparison of ledger, current balance and active commitments; reports issues, never repairs quantities automatically |

Stock identity means `variantId` and explicit stable `locationId`. A line adds positive integer `quantity`. Inputs must be whole safe integers; the service does not accept numeric strings as quantities. Up to 100 raw lines are coalesced into at most 50 distinct variant/location lines, processed in a stable order. One reservation uses one location. Choose and provision the initial location operationally; there is no warehouse allocation engine.

Only published v2 products, active variants, owned colorways and published size-chart entries can acquire new holds. Catalog revision writes contend with reserve eligibility checks. Existing valid allocations remain fulfillable after discontinuation or sales hold. A hold changes available quantity; allocation changes no quantity; shipment changes physical on-hand. Refunds have no stock function and cannot automatically restock goods.

When a physical count is below committed units, the service records the discrepancy and enables a sales hold while leaving book quantities valid. Resolve commitments and perform a compatible count before explicitly clearing the hold. A successful receipt/adjustment does not itself certify that an unresolved discrepancy was investigated.

Physical return `reference` identifies one receipt for one reservation and can contain several returned lines. Its unique business key prevents reusing the same receipt under a different command key. Inspection and carrier evidence are operational inputs, not facts inferred from a refund boolean.

## Integration gates

Before exposing commands through HTTP, add verified identity/ownership, allowlisted transport validation, appropriate rate limiting and safe `InventoryError` mapping (`code` and `status`). Do not expose arbitrary reserve/release quantities or accept paid flags. Mutation results and reconciliation contain private stock and operational details.

The future checkout must calculate expiry from an agreed server policy; do not pass a browser-selected lifetime into `reserve`. It must create an immutable variant/price/order snapshot in the same transaction. This phase does not verify online payments, persist late-payment exceptions, or convert legacy orders. `allocateCod` must not be used as a shortcut for online payment acceptance. A later online-payment integration must verify and persist financial evidence even when stock allocation fails.

Schedule `expireDue` from the application's controlled worker process; no background timer starts on module import. Monitor failures, overdue holds and pending events. Availability projections/notifications must consume committed pending operation events idempotently; this consumer and operational alert delivery are outside this phase. Reconciliation is one stock identity per invocation and should be scheduled in bounded operational batches. Do not auto-repair from its reports.

Schema immutability does not protect against privileged raw database writes/deletes. Restrict production database permissions and preserve ledger/receipt backups. After real movements, recovery must reconcile post-cutover stock/order/money facts rather than restoring an old stock snapshot blindly.

## Verification

Offline checks, with no database access:

```powershell
node --test test/product-variant-schemas.test.js test/inventory.test.js
```

The integration group explicitly skips unless `INVENTORY_TEST_RUNNER` points to an installed `mongodb-memory-server` module. Install that tool in a temporary directory, not the production package. It creates its own disposable localhost replica set and random database; it does not accept the application's database URI or read `.env`.

```powershell
$env:INVENTORY_TEST_RUNNER = Join-Path $env:TEMP 'urban-sole-inventory-tests/node_modules/mongodb-memory-server'
$env:MONGOMS_DOWNLOAD_DIR = Join-Path $env:TEMP 'urban-sole-mongodb-binaries'
$env:MONGOMS_DOWNLOAD_MIRROR = 'https://downloads.mongodb.org'
node --test test/product-variant-schemas.test.js test/inventory.test.js
```

The disposable test runner used for this work is version 10.1.4 with MongoDB 7.0.16. Tests cover real unique indexes, concurrent last-unit holds, multi-line rollback, duplicate command recovery, stock state transitions, ownership, expiry, cancel/ship races, inspected return limits, caller-transaction rollback and reconciliation. Passing these tests does not establish production topology, physical stock, payment readiness or migration safety.
