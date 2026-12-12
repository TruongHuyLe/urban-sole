# Urban Sole — Product Variant Implementation Design

Design date: 10 November 2026 (Asia/Saigon). Status: design only; not implemented.

## CURRENT_SCOPE

Define the implementation slices for Product Variants covering Size, Color, SKU, Inventory and Product Gallery across database, Express backend, APIs, admin and React storefront. Preserve the boundaries and compatibility rules in the two source designs.

Initial release: shoes, VND, one stock location, authenticated purchasing and existing React/Express/MongoDB stack. Guest checkout, reviews, advanced search, multi-location allocation and partial shipments are not introduced by this variant slice. Existing authentication/payment defects must be repaired or the affected purchasing flows kept disabled before real-stock acceptance.

## FILES_USED

- [.codex/instructions.md](../.codex/instructions.md).
- [Product evolution plan](product-evolution-plan.md).
- [Database redesign](database-redesign.md).

No source modules or entire project were scanned for this task. Implementation areas below are proposed responsibilities, not a claim that new services/components already exist. Live data, installed versions, indexes, transaction support and supplier variant/stock information require verification during implementation. Official references clarify database/validation mechanics without proposing dependency upgrades.

## ANALYSIS

The source designs establish one Product for the shared shoe model, product-owned colorways and chart-based sizes, separate sellable Variants, and separate inventory balances/reservations/movements. Cart/order lines must reference real offers while preserving purchase snapshots. Gallery content is owned by product/colorway, not duplicated for every size.

The implementation must deliver that vertical workflow: an admin creates a factual size/color offer with a unique SKU, records stock, publishes usable gallery data, and a shopper selects and purchases that exact offer. Merely adding a variant collection while retaining browser-supplied price or hardcoded size selection would not complete the feature.

## PLAN

### 1. Required behavior and invariants

| Requirement | Implementation decision | Acceptance evidence |
| --- | --- | --- |
| Size | Product selects an exact size-chart revision; variant points to a stable entry, never a raw global size number | Only sourced sizes appear; EU/UK/children's labels do not collapse accidentally |
| Color | Product-owned colorway points to canonical filter colors; variant references that colorway ID | Red size 40 and blue size 42 cannot create a red size 42 offer |
| SKU | Stable internal identity, globally unique normalized SKU; supplier code retained separately | Parallel duplicate creation produces one success and one conflict |
| Inventory | One balance per variant/location; stock changes through guarded audited operations | Reserved/on-hand remain valid under last-unit races and repeated operations |
| Product Gallery | Ready media placements grouped by colorway with deterministic fallback | Color switching changes relevant images; failed replacement preserves a usable gallery |

Use one unique product/colorway/size tuple. Do not automatically create a full size × color Cartesian product. Separate draft/active/discontinued variant status from quantity. A published shoe can remain visible as unavailable, but an invalid/missing variant cannot be purchased.

### 2. Database changes

#### 2.1 Product and variant records

| Collection | Add/change | Write rules |
| --- | --- | --- |
| `products` | Schema version, size-chart reference, bounded colorways/gallery, publication state, timestamps and explicit version; derived price/availability summaries | Keep shared name/description/brand/category and IDs; version-guard administrative updates |
| `productVariants` | Product ID, immutable colorway/chart/size-entry references, SKU/normalized SKU, optional supplier metadata, unit price/currency, status, timestamps/version | Exactly one purchasable size/color offer; no editable stock quantity field |
| `sizeCharts` | Key/revision, brand/model/audience applicability, bounded entries with stable IDs, display mappings, sort order and source | Published sizing meaning immutable; revision change is a controlled migration |
| `colors` | Unique canonical key, label and validated optional swatch | Controlled vocabulary; canonical color is not itself a sellable offer |
| `mediaAssets` | Storage identity, MIME/dimensions/renditions, processing status, timestamps | Product documents reference media IDs; do not store image bytes in variants |

Variant price is a safe nonnegative integer in whole VND; explicit currency is required. Product-level legacy price becomes a compatibility/display summary, not another editable price authority. Validate all numeric ranges and quantities rather than relying on Mongoose casting.

For this first implementation, product/colorway/size/chart and internal SKU identity are read-only after variant creation. Editing price/status uses the same record. Correct a misidentified offer through a reviewed migration or new genuinely different variant; do not repurpose an identity already referenced by a cart/order. Retired tuples/SKUs remain reserved; a later restoration reuses the same correct record after validation rather than inventing a replacement identity.

**SKU policy:** accept a supplier-backed internal SKU or generate a server SKU using a stable variant identifier. Normalize by trim and uppercase under an agreed ASCII identifier policy, preserving meaningful hyphens; reject unsupported/ambiguous input rather than erasing punctuation until two different codes collide. Proposed length: 3–64 characters. Do not generate from mutable product names, prices or human size/color labels. Store supplier article code/SKU separately with its source scope.

#### 2.2 Inventory and purchase linkage

| Collection / aggregate | Change |
| --- | --- |
| `inventoryBalances` | Variant/location unique pair, `onHand`, `reserved`, version/timestamps; available = onHand − reserved |
| `stockReservations` | Checkout/order ownership, scoped operation key, fingerprint, bounded variant/location quantities, state and expiry |
| `stockMovements` | Immutable operation/variant/location deltas, resulting version, reason, actor and reservation/order reference |
| `carts` | Lines reference product/variant IDs and positive integer quantity; retain an expected cart revision; displayed prices are advisory |
| `orders` | Lines retain product/variant/SKU references plus immutable purchased size/chart/color/name/image/price/currency/quantity snapshots |
| `domainEvents` | Record significant catalog/stock changes and durable post-commit work such as summary refresh/notification |

Retain all-or-nothing reservations and whole-order shipping initially, as specified in the database redesign. Do not TTL-delete active reservation records. A worker releases expired holds through an explicit guarded transition; refunding money alone does not restock physical units.

#### 2.3 Indexes and validation

| Constraint / index | Purpose |
| --- | --- |
| Variant unique `skuNormalized` | Concurrent internal SKU uniqueness |
| Variant unique `productId + colorwayId + sizeOptionId` | One stored offer for each actual combination |
| Variant `productId + status + colorwayId + _id` | PDP choices and paginated admin variants |
| Balance unique `variantId + locationId` | One quantity authority per offer/location |
| Reservation unique scoped operation key; `status + expiresAt + _id` | Idempotent hold/release and due-expiry processing |
| Movement unique `operationId + variantId + locationId`; variant/location/time | Retry protection and stock history |
| Chart unique key/revision; color unique canonical key; asset unique storage key | Controlled option/media identities |

Verify and clean duplicates before building final unique constraints. If versioned product records coexist with legacy fields, stage relevant constraints with explicit partial applicability rather than invent default identifiers. Intra-product colorway/gallery ID rules require guarded service validation; array shape alone does not enforce valid ownership.

Mongoose `unique` is an index helper, not a validator; duplicate-key errors need conflict handling. Update validators require deliberate configuration and do not replace checks of cross-document references or conditional balance updates. Verify behavior on the installed Mongoose 8 release. [Mongoose 8 validation](https://mongoosejs.com/docs/8.x/docs/validation.html).

Use existing product-plan bounds: 20 colorways, 80 entries per chart, 30 gallery placements and 50 distinct cart/order/reservation lines. Do not load every product's variants for a listing. Admin variant results are paginated; PDP choices are scoped to the selected colorway and bounded by the chart.

### 3. Backend changes

#### 3.1 Responsibility changes

| Area | Required work |
| --- | --- |
| Models | Introduce the versioned records/constraints above and explicitly bind collection names; extend existing product reads compatibly |
| Catalog service | Resolve valid product/chart/colorway/size relationships, create/update/discontinue variants, enforce publication and version guards |
| Inventory service | Own receipt/adjustment/reserve/allocate/consume/release transitions and movement history; no generic product patch can set stock |
| Media service | Validate/process uploads, manage readiness and retained references; update gallery placements without deleting shared/history assets |
| Cart/checkout integration | Resolve variant ID, current price and quantity, validate identity, snapshot the approved offer and coordinate stock/order acceptance |
| Controllers/routes | Thin transport parsing, verified authentication/authorization and common error mapping; no duplicate stock/business rules in routes |
| Background work | Recover expired holds and reconcile quantities/summaries using bounded idempotent jobs; monitor failed/overdue operations |

Introduce only the services needed by this slice; do not add a generic repository framework or rewrite unrelated controllers. Use async/await with completed error responses and await persistence before reporting success.

#### 3.2 Variant creation and publication

1. Verify admin identity/capability; validate the requested parent/product revision and bounded payload.
2. Confirm chart applicability, stable size entry and colorway belonging to the same product. Reject unavailable/retired definitions used for a new offer.
3. Claim SKU/tuple uniqueness through database constraints and a retriable creation operation key; the same key/fingerprint returns the same outcome after a lost response.
4. Create a draft variant and zero balance for the initial location, with audit event, in one local transaction. Opening stock is a separate authorized receipt, not an uncontrolled field on variant creation.
5. Record physical stock through inventory service. Enable an active offer only after valid price/options; publish its parent only after required shared content and ready gallery/fallback exist.
6. Recompute or durably mark relevant price/availability summaries for refresh. No display summary can authorize checkout.

Product/chart/colorway publication/retirement and variant writes need a common guarded product version so a concurrently removed colorway cannot leave a newly created orphan. Size-chart revisions in use are immutable, which reduces concurrent meaning changes.

#### 3.3 Stock and checkout transitions

| Action | Required effect |
| --- | --- |
| Stock receipt/adjustment | Expected balance version, integer delta, reason and operation key; update balance and write movement/audit together |
| Add/edit cart | Resolve active variant and authoritative price; verify quantity and current availability; cart does not reserve stock |
| Checkout | Guard approved cart/catalog versions, hold all variant quantities, create pending order/snapshots and events atomically |
| Verified payment/COD acceptance | Allocate a still-valid reservation; preserve late-payment exception if expired stock cannot be reacquired |
| Expire/cancel | Expected-state transition releases held/allocated units once; retain history |
| Ship | Consume allocated quantity by decreasing on-hand/reserved together once |
| Physical return | Explicit inspected receipt; independent from refund settlement |

Balance invariant: nonnegative integer reserved/on-hand with reserved ≤ on-hand. A shortage involving allocated units becomes an exception, not a forced negative adjustment. The same key with a changed quantity/reason is rejected; concurrent commands cannot rely on a client-side disabled button for safety.

Database transaction callbacks must not invoke payment, email or file-storage providers. External actions require persisted identities and retry/reconciliation after commit. Confirm transaction-capable MongoDB deployment and bounded retries before enabling real-stock checkout. [MongoDB transaction boundaries](https://www.mongodb.com/docs/manual/core/transactions/).

#### 3.4 Gallery workflow

Upload/process media outside a database transaction. Once ready, a guarded gallery update attaches approved asset IDs, colorway scopes, role/order and plain alt text. Validate asset eligibility and parent/colorway references. Enforce a deterministic hero per selected colorway, with product-level fallback.

Never detach the only valid fallback in a published product unless another ready asset replaces it atomically in the metadata. Failed database attachment leaves an unreferenced asset eligible for later safe cleanup, not a broken published gallery. Physical deletion requires a reference/retention check against other products and historical order assets.

### 4. API changes

These endpoints are **proposed additive contracts**, not newly implemented routes. Existing response shapes remain available through the migration window.

#### 4.1 Public and customer endpoints

| Method / path | Input / output responsibility | Access |
| --- | --- | --- |
| GET `/api/catalog/products/:productId` | Product summary, up to 20 public colorways, chart labels/guide, current selected colorway gallery and publication/version metadata | Public published products only |
| GET `/api/catalog/products/:productId/options` | Required `colorwayId`; at most 80 chart-ordered size choices with variant ID, display size, SKU, current unit money and availability observation | Public; active offers only, unpublished metadata excluded |
| GET `/api/catalog/variants/:variantId` | Resolve an active public offer, parent/option labels, current price and observed availability; no private stock numbers | Public published parent only |
| POST `/api/cart/items` | Variant ID, positive integer quantity, expected cart version and operation key; server resolves price/labels and merges the identical variant | Verified current owner |
| PATCH `/api/cart/items/:lineId` | Quantity update or validated target variant ID for size/color change, expected version and operation key; reprice/revalidate and coalesce duplicate target lines | Verified current owner |
| DELETE `/api/cart/items/:lineId` | Remove owned line with expected cart version; return updated cart/revision | Verified current owner |

Use the existing PDP URL by product ID/slug. A validated variant query parameter may deep-link a choice; an invalid or unavailable offer must be explained, not silently replaced by another size and auto-added. Blank size selection never authorizes a default variant purchase.

The first public product response identifies a deterministic colorway, honoring a valid requested variant/colorway where supplied. React fetches its option list. A color with no active offers is not a purchasable choice; a public color with active but zero-stock sizes can be shown clearly unavailable.

Cart quantity change does not imply stock reservation. A held checkout uses an immutable snapshot: later cart edits do not mutate its payment/order. Checkout must report expiry or changed price/stock explicitly. Guest purchasing uses the scoped ownership design later and is not enabled by these authenticated endpoints alone.

#### 4.2 Administrative endpoints

| Method / path | Contract |
| --- | --- |
| GET `/api/admin/size-charts` and `/api/admin/colors` | Bounded controlled choices; chart revision/applicability and canonical color identity |
| POST `/api/admin/size-charts` and `/api/admin/colors` | Validated new chart revision or canonical color; uniqueness and change audit; no rewriting published chart meaning |
| PUT `/api/admin/products/:productId/colorways` | Bounded replacement/merge policy agreed explicitly; expected product version; retain immutable entry IDs and reject removal of referenced identities |
| POST `/api/admin/products/:productId/variants` | Create one actual offer from colorway/size entry, SKU or generation request, price and expected parent version; no on-hand field |
| GET `/api/admin/products/:productId/variants` | Cursor pagination, status/colorway/size/SKU filters; default 25, maximum 100; include safe balance summaries for authorized staff |
| PATCH `/api/admin/variants/:variantId` | Allowlisted price/status fields plus expected variant/product versions where relevant; identity fields rejected |
| GET `/api/admin/variants/:variantId/inventory` | Current on-hand/reserved/available, version and bounded recent history or history cursor |
| POST `/api/admin/variants/:variantId/stock-movements` | Receipt/adjustment type, quantity/delta, reason, expected balance version and operation key; no setting reserved directly |
| POST `/api/admin/media-assets` | Authorized multipart upload with size/type/count limits; return processing status and asset ID |
| GET `/api/admin/media-assets/:assetId` | Processing outcome for upload recovery; private unsafe/unready asset metadata not published |
| PUT `/api/admin/products/:productId/gallery` | Bounded ready asset placements with colorway/role/order/alt, expected product version and operation key |

No hard-delete variant endpoint is required. Discontinue through a guarded status update without breaking reservations/history. Existing reservations can fulfill according to accepted-order rules even if a variant is subsequently withdrawn from new sales.

Bulk matrix creation is optional convenience: initially the admin can confirm a bounded explicit list of real combinations, and the backend creates them through the same validated command path. Define whether a batch is atomic or per-row before adding a bulk API; never let partial success look like full success.

#### 4.3 Versioning, idempotency and errors

Use one consistent transport convention: write bodies carry `expectedVersion` for the target aggregate and explicit `expectedProductVersion` where a parent guard is required; retriable creates/movements/gallery writes carry an `Idempotency-Key` scoped to actor/action. Store normalized request fingerprint and outcome. A repeated identical command returns the prior durable result; key reuse with different content is a conflict.

Successful responses identify affected records and new versions. Product, variant, balance and cart versions are separate; never pretend one version covers all documents. Every failure envelope carries a request ID, safe error code and field details where actionable.

| Status | Examples / client recovery |
| --- | --- |
| 400 | Malformed fields/IDs, missing size/color, invalid price/quantity, unsupported update field |
| 401 / 403 | Missing verified identity / insufficient role or ownership; public APIs never return privileged stock data |
| 404 | Unknown/private product, cross-product offer lookup or inaccessible record without leaking hidden details |
| 409 | Duplicate SKU/tuple, stale revision, unavailable stock, retired offer, changed cart price requiring confirmation, idempotency mismatch |
| 413 / 415 | Oversized upload / unsupported content type |
| 429 | Rate-limited writes, uploads or abusive lookups |
| 503 | Inventory/dependency readiness failure; no success response with unknown stock acceptance |

Treat zero-stock public discovery as a normal unavailable observation; purchase/movement failures are conflicts. Reject browser-supplied authoritative prices, reserved balances, owner IDs and paid flags. Never spread arbitrary request objects into database updates.

#### 4.4 Existing contract compatibility

Keep `/api/products`, `/api/product`, old PDP routes and current image paths readable while callers migrate. Derive legacy name/brand/type/img/price fields from the new authoritative model. Do not change an array response to an object in place.

The old add-to-cart payload cannot continue trusting name/price/size strings after write cutover. A transition adapter may accept it only when a verified mapping identifies exactly one actual variant and the server reprices it. Ambiguous legacy inputs return an actionable reselection conflict. Release the variant-aware client before making that stricter path mandatory; stale clients can fail safely but may not bypass new rules.

### 5. Admin changes

| Workflow | Interface change | Validation and failure handling |
| --- | --- | --- |
| Product setup | Select chart revision, define factual colorways and attach canonical color labels | Explain chart applicability; block incompatible mappings and unsafe removal |
| Variant matrix | Rows are actual colorway/size combinations with internal SKU, price, state and stock summary | Missing combinations are absent, not auto-created; identify duplicate tuple/SKU per row |
| SKU creation | Enter valid internal SKU or request server generation; preserve supplier article separately | Show final identity after successful create; do not regenerate on name/color-label edit |
| Stock handling | Receipt/adjustment dialog with reason; reserved read-only; show balance version and movement trail | Stale balances require refresh/review, not automatic overwrite; retry uses the same operation key |
| Gallery management | Upload progress/status, reorder, role/hero assignment, colorway scope and alt text | Attach only ready media; retain current gallery on processing/save failure |
| Publication | Readiness checklist for content, chart/colorway, valid active offers and hero/fallback | No “saved” success before persistence; zero stock clearly distinguished from invalid data |
| Discontinuation | Disable new purchases while preserving history and showing outstanding allocations | No destructive delete; staff can inspect why accepted orders still reference the offer |

Use paginated variant/history views and existing admin patterns where workable. Add conflict/loading/error states, role checks and accessible labels; avoid a general-purpose merchandising/admin rewrite. A product editor cannot change stock unless granted the corresponding capability, even if both permissions initially belong to the current admin role.

### 6. Frontend changes

#### PDP selection state

Maintain `selectedColorwayId`, `selectedSizeOptionId` and resolved `selectedVariantId` rather than trusting a displayed size string. Derive price, SKU and availability from the resolved offer response.

| Event | Required behavior |
| --- | --- |
| Enter PDP/deep link | Load product and validate requested choice; pick a deterministic colorway, but require an explicit size before add-to-cart |
| Change colorway | Load its option/gallery data; preserve size only if the exact compatible chart entry exists in the new colorway; otherwise clear selection |
| Size exists but has zero stock | Show the size unavailable and disable purchase; do not substitute another size |
| Select available size | Resolve exactly one variant and update money/SKU/availability and URL context |
| Rapid color/product navigation | Cancel/ignore obsolete responses and scope data by product/colorway; old price/gallery must not overwrite current selection |
| Add succeeds | Refresh owned cart and show actual chosen size/color/quantity; do not claim success when the helper swallowed an error |
| Stock/price conflict | Refresh the affected offer/cart, explain the change and require confirmation/reselection; no silent upsell or size replacement |

Color buttons have text labels and selection semantics; size choices are keyboard-usable controls. Reserve image space, load secondary gallery/card images lazily and use supplied renditions. Size changes within one colorway reuse the gallery; color changes choose that colorway's gallery with a clearly defined fallback.

#### Catalog, cart and order pages

- Catalog cards display truthful eligible price/range, image and availability summary. Full size/color/stock filtering uses the same offer semantics; it must not combine attributes from different variants.
- Cart lines show variant-specific color, size, SKU and unit/line money. Quantity/size changes use the new API and cart revision; changing to a variant already in the cart merges quantities under the same validation rules.
- Checkout freezes the approved variant/price/recipient snapshot server-side. Do not rebuild order content from current catalog cards after payment return.
- Order history/success renders the exact order and stored line snapshots, not the latest mutable product price or today's date. Product retirement and gallery changes must not erase purchased labels/images.
- Keep shared state updates explicit after mutation; do not introduce another global store solely for variants. Backend error codes drive bounded recoverable UI states.

### 7. Implementation order and migration

| Slice | Deliverable | Gate before advancing |
| --- | --- | --- |
| V1 — Confirm data/contracts | Supplier size/color/SKU mappings, real opening stock, identity/security readiness, backup and transaction capability | No invented variants or stock from old UI choices |
| V2 — Expand database | New models/indexes, schema version and staged validation; duplicate/mapping exception report | Reversible additive deployment; references/constraints verified |
| V3 — Admin and gallery | Draft creation, controlled options, actual variants, ready media and audited stock receipt | Staff can maintain a complete sample product without database edits |
| V4 — Public read/PDP | Additive product/options APIs, variant selection/gallery, compatibility adapters | Real size/color choices and zero-stock state work on representative devices |
| V5 — Cart/order/stock write integration | Server pricing, ownership/version guards, snapshots, reservation lifecycle and verified enabled payment flow | Concurrency/retry/late-payment tests pass; legacy purchasing cannot bypass variant truth |
| V6 — Cutover and acceptance | Reconcile migrated records/history, release matching client/server, observe conflicts/jobs and retire obsolete writes when safe | Known rollback/recovery path and all requirements below satisfied |

Preserve existing product IDs where valid. Old supplier SKU may identify a model/colorway rather than one size; create internal offers only after verified mapping. Convert existing carts only if each line maps unambiguously and is repriced; otherwise retain an explicit needs-reselection state. Preserve historical order snapshots and nullable unknown references rather than guessing a variant.

Maintain one authoritative price/stock write path. New live purchase writes make a simple old-database restore unsafe: recovery must reconcile all post-cutover stock/money/order facts. Record mapping versions and idempotent batch progress; rehearse restoration with the real cutover plan.

### 8. Verification matrix and completion gate

| ID | Check | Required result |
| --- | --- | --- |
| T01 | Concurrent same SKU or same colorway/size create | One logical variant; duplicate conflict or same-key prior result, never two offers |
| T02 | Wrong product colorway, incompatible chart or nonexistent size entry | Rejected before persistence; no orphan balance |
| T03 | Product/chart/colorway changes race variant creation/purchase | Expected-version guard prevents invalid reference/publication acceptance |
| T04 | Red 40 + blue 42 queried/selected as red 42 | No matching offer; SKU/price/stock never assembled across variants |
| T05 | Parallel last-unit and multi-line shortage | At most one successful unit hold; no partial abandoned multi-line hold |
| T06 | Movement, checkout, callback, expiry and cancel retries | At-most-once local quantity/state effect with retained audit; late payment has explicit resolution |
| T07 | Negative/fractional quantity, client price, reserved overwrite, unauthorized admin/user | Rejected; authoritative values and ownership remain server-controlled |
| T08 | Concurrent admin edits and cart mutations | Stale-version conflict; no silent overwrite or lost lines |
| T09 | Color switching/deep links/zero stock/obsolete network response | Correct current choice, price and gallery; explicit size selection; unavailable choice cannot purchase |
| T10 | Failed upload/attachment, shared asset detach and discontinued product | Usable published fallback/history retained; no broken order media or destructive catalog deletion |
| T11 | Catalog changes after accepted order | Purchased size/color/SKU/money/image snapshot unchanged |
| T12 | Migration, compatible reads, stale-client writes and restored-data reconciliation | Existing reads remain usable; ambiguous purchases fail safely; no guessed legacy evidence |

Implement targeted unit/service/API checks for identity/validation and real transaction/concurrency tests in staging. Use focused admin/PDP/cart browser checks for selection, loading/error handling, accessibility and gallery retention. Mocked stock success alone cannot verify last-unit safety. No tests were run by this documentation task.

Completion means an administrator can create a sourced offer with unique SKU and ready gallery, receive stock through a movement, and a shopper can select/purchase that exact size/color with server-resolved price and safe quantity coordination. A collection definition, visual matrix or successful happy-path demo alone is not completion.

## IMPLEMENTATION

Only this design document is created. No code, Mongoose schema, API, admin screen, React component, database/index, existing document or dependency was changed. No migration, deployment or payment action occurred.

## RESULT

A staged implementation design covers all five variant requirements across database, backend, APIs, admin and frontend, with concrete contracts, compatibility handling and acceptance checks. It follows the existing product/database architecture without introducing a competing variant or stock model.

## NEXT_STEP

Validate V1 data and prerequisites, then implement the first bounded database/admin slice in a separate task. Confirm actual source touchpoints and installed behavior at that time; this document does not claim those changes are already present.
