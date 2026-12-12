# Urban Sole — Product Evolution Plan

Design date: 10 November 2026 (Asia/Saigon). Status: proposed architecture; not implemented.

## CURRENT_SCOPE

Design the product domain for React, Express, MongoDB and Mongoose: products, sellable variants, sizes, colors, inventory, category/brand hierarchies, gallery assets and reviews. Include consistency boundaries, indexes, API responsibilities and incremental migration. Begin with Vietnamese content, VND pricing and one stock location.

Preserve existing working routes and data during transition. A product-domain design does not resolve the separately documented authentication/payment defects or authorize production migration. No framework rewrite, microservice split, external search engine or multi-warehouse system is required by this proposal.

## FILES_USED

- [.codex/instructions.md](../.codex/instructions.md): operating rules and product priorities.
- [docs/project-analysis.md](project-analysis.md): current data design and known limitations; relevant database section read.
- [docs/master-roadmap.md](master-roadmap.md): Foundation, Product System and discovery dependencies; relevant phase sections read.
- [ModelProducts.js](../server/src/models/ModelProducts.js): current product schema, read only.
- [ModelPayment.js](../server/src/models/ModelPayment.js): current purchased-line snapshots, read only.

`.codex/ui-rules.md` and `docs/architecture.md` were unavailable at the referenced paths when this design was prepared. No entire-project scan was performed. Actual production topology, data quality, indexes and supplier inventory remain unverified. Official MongoDB references below support database constraints; they do not imply a database-version upgrade.

## ANALYSIS

The current product contains image filenames, free-text brand, provenance/SKU strings, name, price, slug, description and numeric audience type. It does not represent a specific size/color offer or stock. Purchased lines copy display values without a catalog product/variant reference. The documented application offers hardcoded sizes and accepts cart prices from the browser.

The proposed boundary is therefore:

- **Product:** one shoe model with shared descriptive identity.
- **Colorway:** a bounded product-owned color presentation and gallery selection.
- **Variant:** one sellable product + colorway + size combination with its own stable SKU and price.
- **Inventory:** quantity and reservation truth for a variant at a location.
- **Order line:** stable references plus an immutable purchase-time snapshot.

Reviews and stock movements are separate collections because their histories grow independently. Small product-owned colorway/gallery metadata can be embedded, with explicit limits. Taxonomy and size/color vocabularies are referenced rather than copied as uncontrolled strings. Derived summaries and purchase snapshots are deliberate duplication with a defined owner and rebuild strategy.

## PLAN

### 1. Domain structure and ownership

```mermaid
erDiagram
    BRAND ||--o{ PRODUCT : identifies
    CATEGORY }o--o{ PRODUCT : classifies
    PRODUCT ||--o{ VARIANT : offers
    SIZE_CHART ||--o{ VARIANT : defines_size
    COLOR }o--o{ PRODUCT : labels_colorways
    MEDIA_ASSET }o--o{ PRODUCT : illustrates
    VARIANT ||--o{ INVENTORY : stocked_at_location
    VARIANT ||--o{ RESERVATION : reserves_units
    INVENTORY ||--o{ STOCK_MOVEMENT : records_change
    PRODUCT ||--o{ REVIEW : receives
    USER ||--o{ REVIEW : authors
```

The diagram expresses logical relationships. Colorways, chart size entries and gallery placements are embedded structures specified below; a reservation contains bounded variant lines rather than one document per relationship in the diagram. MongoDB references require application-enforced validation; they do not provide foreign-key constraints.

| Collection | Owns | Storage decision |
| --- | --- | --- |
| `products` | Shared shoe identity, colorways, gallery placements, taxonomy references, derived summaries | Bounded descriptive aggregate |
| `productVariants` | Sellable SKU, colorway/size references, current price and sales status | Separate document per purchasable combination |
| `sizeCharts` | Brand/model/audience-specific sizing rules and stable size entries | Versioned chart with bounded entries |
| `colors` | Canonical filter colors and accessible swatch metadata | Shared vocabulary |
| `inventoryBalances` | Current physical and reserved quantities | Separate document per variant/location |
| `stockReservations` | Checkout/order stock ownership, expiry and state | Bounded lines per reservation |
| `stockMovements` | Immutable quantity changes and business reasons | Append-only history; paginated |
| `categories` | Parent/ancestor hierarchy and publishing metadata | Separate taxonomy nodes |
| `brands` | Canonical brand identity and optional brand lines | Small bounded-depth hierarchy |
| `mediaAssets` | File identity, validated renditions and processing status | Separate asset metadata; image bytes outside product documents |
| `reviews` | Customer feedback, purchase verification and moderation | Separate growing collection |

This is one Express application and one MongoDB database with domain service boundaries. The collections need not all be introduced in the same release; review functionality follows the commerce foundation.

### 2. Product Model

| Field / group | Proposed type | Rules and responsibility |
| --- | --- | --- |
| `_id`, `schemaVersion` | ObjectId; integer | Preserve existing product IDs where mapping is unambiguous; version migration explicitly. |
| `name`, `slug`, `summary` | Bounded strings | Required Vietnamese display content; unique normalized slug for new-model records; retain rename redirects. |
| `description`, `materials`, `care`, `fitNotes` | Sanitized rich text or bounded structured text | Prefer plain/structured text; sanitize any permitted HTML. |
| `brandId`, optional `brandLineId` | ObjectIds | Reference a root brand and a line belonging to that same root. |
| `primaryCategoryId`, `categoryIds` | ObjectId; bounded ObjectId array | Primary must be included; direct assigned nodes, not every ancestor. |
| `audiences`, `activities`, `tags` | Bounded controlled arrays | Replace overloaded numeric type; permit an item to serve multiple audiences. |
| `sizeChartId` | ObjectId | One applicable chart per product initially; audience/fit must agree. |
| `colorways` | Bounded embedded array | Immutable entry ID, label, supplier color code, canonical color IDs and status. See section 5. |
| `gallery` | Bounded embedded placements | Media reference, optional colorway ID, order, role and context alt text. |
| `status` | `draft`, `published`, `archived` | Publication separate from variant availability; no destructive deletion of referenced products. |
| `provenance` | Bounded source identifiers/URLs | Import traceability; supplier article code is not necessarily a sellable variant SKU. |
| `priceSummary`, `availabilitySummary`, `ratingSummary` | Derived bounded values | Explicitly rebuildable, dated summaries; never authoritative checkout stock/price. |
| `createdAt`, `updatedAt`, `publishedAt`, `version` | Dates; integer version | Audit publication and reject conflicting administrative edits. |

Keep canonical current money on variants, not a competing editable product `price`. Product price range is derived from eligible variants. Catalog cards must disclose a range/from-price when appropriate. Brand, size/color meaning, identity and price mutations are audited; timestamps alone are not an audit history.

Publication requires valid references, ready hero/gallery assets, factual mandatory content and at least one active valid variant. Zero stock does not require archiving a product: it may remain visible as unavailable, with purchasing disabled. Related product IDs can be a bounded curated override later; do not embed a recommendation engine or review history.

Initial guardrails: up to 10 direct categories, 20 colorways, 30 gallery placements and 30 tags per product. These are proposed application limits, not MongoDB limits; validate against the real catalog. A breached limit triggers a domain review, not silent truncation.

### 3. Product Variant Model

| Field / group | Proposed type | Rules and responsibility |
| --- | --- | --- |
| `_id`, `productId` | ObjectIds | Stable identity and parent; variant belongs to exactly one product. |
| `sku`, `skuNormalized` | Strings | Required globally unique internal SKU; keep original display form and canonical comparison form. |
| `supplierSku`, `barcode` | Optional strings | Supplier-scoped identifiers; do not assume global barcode/SKU uniqueness without validated source data. |
| `colorwayId` | Product subdocument ID | Must belong to `productId`; immutable after the variant has purchase references. |
| `sizeChartId`, `sizeOptionId` | Chart ObjectId; embedded entry ID | Chart must equal the product chart; size entry must exist and be usable. |
| `priceAmount`, `currency` | Safe integer; `VND` initially | Nonnegative amount; VND amounts are whole dong. Reject unsupported currencies/unsafe numeric ranges. |
| `compareAtAmount`, optional sale window | Safe integer; dates | Only show an original/sale comparison when truthful and valid; no implicit promotion stacking. |
| `status` | `draft`, `active`, `discontinued` | Sales eligibility distinct from stock. Discontinued variants remain referenceable. |
| `availability` | Derived summary with version/date | Listing convenience; purchase authorization always checks inventory. |
| `createdAt`, `updatedAt`, `version` | Dates; integer | Support safe concurrent edits and traceability. |

Unique constraints: `skuNormalized`; and the combination `productId + colorwayId + sizeOptionId`. Retain those identities across archival rather than recycle old SKUs. If width or another option becomes commercially necessary, explicitly evolve the option identity and uniqueness rule; do not disguise different sellable items as the same variant.

A cart submits variant ID and positive integer quantity. Express resolves product/variant eligibility, current price, size/color and availability; the browser cannot override them. Historical order lines retain product/variant/SKU references plus the purchased name, price, currency, size/chart display, color label, image and quantity snapshot. Later renames, prices, chart revisions or retirement do not rewrite past purchases.

### 4. Size Management

Represent sizes as chart entries rather than global integers. `EU 42`, `UK 8.5`, children's sizes and a supplier's `42` cannot be treated as universally equivalent.

| Size-chart element | Design |
| --- | --- |
| Chart identity | Stable chart ID, brand ID, optional model/brand-line scope, audience/fit scope, revision, status and source provenance |
| Entry identity | Immutable `sizeOptionId`, canonical code, display label and explicit numeric `sortOrder` |
| Display systems | Optional EU/UK/US/CM labels as strings, with gender/market context where relevant |
| Fit guidance | Optional foot-length range in millimeters, measurement instructions and product-specific caveat |
| Applicability | A product selects an exact chart revision; only actual sourced variants become size choices |

Do not infer conversions from arithmetic or recreate size stock from the current hardcoded selector. Size-chart conversions require supplier-verified data. A published revision's sizing meaning is immutable; corrections create a new revision and explicit migration of affected variants. Old entries remain resolvable for history.

PDP size choices come from active variants of the selected colorway, with unavailable choices visibly distinguished. Size filters use chart-aware meaning: a request for EU size must match that system's mapping, not an unrelated chart's internal label. Bound chart entries, for example 80 entries, and expose only relevant mappings to React.

### 5. Color Management

Separate **canonical filter color** from **supplier colorway**.

| Structure | Fields and meaning |
| --- | --- |
| Shared `colors` document | Unique normalized key/slug, localized label, optional validated swatch HEX, status and timestamps |
| Product-owned colorway | Immutable ID/key, supplier color code, display label, bounded canonical `colorIds`, optional pattern/material label, display order and status |
| Variant link | Exactly one product colorway ID, plus its size entry |

An illustrative white/black/gum colorway can map to several canonical colors while remaining one commercial presentation. Variants reference its stable ID, not a concatenated color string. Do not create a separate SKU for every canonical color in that mapping. A texture image is gallery/media metadata rather than an arbitrary executable swatch URL.

Use text labels alongside swatches; color is never the only indication of selection or availability. Canonical labels may change without changing identity. Administrative mapping changes must not alter purchase snapshots. Enforce uniqueness of colorway keys/IDs inside the product in the service layer; a unique multikey index does not enforce unique array values within one document. [MongoDB multikey uniqueness](https://www.mongodb.com/docs/manual/core/indexes/index-types/index-multikey/).

### 6. Inventory Tracking

#### Balance, reservation and movement models

| Model | Required data | Invariants |
| --- | --- | --- |
| Balance | Variant ID, location code, `onHand`, `reserved`, version and timestamps | One balance per variant/location; integer quantities; `0 ≤ reserved ≤ onHand`; available = onHand − reserved |
| Reservation | Owner checkout/order ID, unique idempotency key, request fingerprint, bounded lines containing variant/location/quantity, state, expiry and transition timestamps | Same key + same request returns the same outcome; changed request under that key is rejected |
| Movement | Operation ID, variant/location, delta on-hand, delta reserved, resulting version, reason, reservation/order reference, actor and timestamp | Append-only; unique operation/line identity; posted with the corresponding balance change |

Initially use one explicit location code. Introducing location identity now prevents another ambiguous stock field without requiring warehouse administration. Inventory quantities are private; public responses expose sellability/availability, not staff ledger details or customer reservations.

#### State transitions

| Business operation | Reservation transition | Quantity effect |
| --- | --- | --- |
| Start validated checkout | New → `held` | Increase reserved only if sufficient available stock; set expiry |
| Accept verified payment / accept COD order | `held` → `allocated` | No quantity change; keep units reserved for the accepted order; clear automatic hold expiry |
| Ship allocated units | `allocated` → `consumed` | Decrease on-hand and reserved by shipped quantity |
| Cancel before shipment | `held` or `allocated` → `released` | Decrease reserved once; record cancellation reason |
| Checkout hold expires | `held` → `expired` | Decrease reserved once after a guarded state transition |
| Receive inspected sellable return | Separate receipt movement | Increase on-hand once; a financial refund alone does not restock physical units |
| Staff receipt/adjustment | Separate audited movement | Apply validated change without making reserved exceed on-hand |

Initial fulfillment is all-or-nothing per reservation; partial shipment needs an explicit line-level allocation extension before it is offered. Physical shortages involving reserved stock create an exception requiring reallocation/cancellation, not a forced negative balance.

#### Concurrency and recovery

1. Validate active variants, prices, quantities and the bounded checkout snapshot server-side.
2. In a short database transaction, conditionally update each balance, create the reservation and movements, and record related order-state changes. Either all requested lines are held or none are.
3. Do not call payment/email providers inside the database transaction. External payment has its own persisted attempt identity; act on verified evidence and make local transitions idempotent.
4. A duplicate callback, worker retry or cancellation can only win the expected state transition once. Handle transient database transaction retries without duplicating external effects.
5. If payment arrives after expiry/release, do not allocate stock that no longer exists. Record a payment/stock exception for controlled reacquisition or refund; do not show an accepted paid order until the resolution is durable.
6. An expiry worker claims due held reservations and atomically releases them. Deletion/TTL cleanup is not the release mechanism. Retain reservation history and monitor overdue holds; checkout availability remains conservative until release completes.
7. Reconcile balances, active reservation quantities and movement history; alerts identify discrepancies. Archiving a variant does not delete outstanding reservations or inventory history.

This design requires transaction-capable MongoDB deployment, such as an appropriately configured replica set; verify the actual environment before enabling real-stock checkout. Single-document writes are atomic, while coordinated documents need an explicit transaction boundary. Transactions do not replace good schema design or extend atomically into a payment provider. [MongoDB transaction guidance](https://www.mongodb.com/docs/manual/core/transactions/).

### 7. Category Hierarchy

Use a single-parent tree for navigation with many-to-many product assignment. Example: Footwear → Running → Road running. Audience, brand and color are separate attributes, not duplicated category trees for every combination.

| Field | Rule |
| --- | --- |
| `_id`, `name`, `slug` | Stable ID, localized label, unique route slug initially |
| `parentId` | Null for root; otherwise an existing non-descendant node |
| `ancestorIds`, `depth` | Service-maintained ordered path excluding self; derived from parent, not client-writable |
| `status`, `sortOrder` | Draft/active/archived and sibling ordering |
| `description`, SEO fields | Bounded category-specific content and metadata |
| Timestamps/version | Safe concurrent administrative edits |

Start with maximum depth four. Prevent cycles and serialise hierarchy edits using a shared taxonomy revision/lock so concurrent moves cannot bypass ancestry validation. A move updates all affected descendants and relevant navigation projections together in a bounded transaction; reject moves too large for the supported operation and handle them as a controlled migration.

Products store direct assignments and a primary category. For a parent filter, resolve its bounded descendant IDs, then query direct product assignments. Do not populate the entire tree for every listing. Cache tree metadata only with revision-based invalidation; category membership remains authoritative in product data.

Archiving a category requires reassigning live products and managing routes. Renaming updates redirect handling; deleting referenced nodes is not a normal admin action.

### 8. Brand Hierarchy

Use `brands` for a root commercial brand and optional product-line nodes. A brand line belongs to one root; retailer/supplier/manufacturer identities are separate concepts and are not invented as parent brands.

| Field | Rule |
| --- | --- |
| `_id`, `name`, normalized key/slug | Stable identity and unique normalized route key |
| `kind` | `brand` or `line` |
| `parentId`, `rootBrandId` | Null/self root for a brand; validated parent and root for a line |
| Optional `ancestorIds`, `depth` | Bounded hierarchy metadata when nested lines are actually needed |
| `description`, `logoAssetId`, SEO fields | Managed content and ready media references |
| `status`, ordering, timestamps/version | Publication and safe updates |

Initially support root brand → line, with a maximum depth of three only if real brand data needs another level. Apply the same cycle/concurrent-move protection as categories. A product's `brandId` always points to the root; optional `brandLineId` points under that root. Filtering the root therefore works without an ancestry join per product.

Migrate free-text aliases through a reviewed mapping, such as casing differences, rather than treating every spelling as another brand. Unknown brand strings remain migration exceptions. Brand hierarchy is not a loyalty or recommendation hierarchy.

### 9. Product Gallery

| Component | Data and behavior |
| --- | --- |
| `mediaAssets` | Asset ID, storage key or legacy upload filename, checksum, MIME, dimensions, byte size, processing status, rendition metadata and timestamps |
| Product gallery placement | Asset ID, optional colorway ID, role (`hero`, `detail`, `lifestyle`, `sizeGuide`), sort order and context-specific alt text |
| Renditions | Validated thumbnail/card/PDP sizes with explicit width/height and supported formats; URLs are delivered by the API, not assembled from internal storage paths |
| Publication | Only ready, validated assets may appear on published pages; enforce one deterministic hero/fallback for each colorway |
| Retention | Archive/detach before removal; do not unlink images still used by another product or retained order image reference |

Keep image bytes outside product documents. Begin with protected persistent uploads behind a media delivery boundary if operationally sufficient; a durable object store/CDN can replace delivery later without changing product/asset IDs. Do not presume it already exists.

Upload authorization, size/count/type limits, content inspection, safe filenames and image decoding are required. Reject arbitrary HTML/SVG active content unless a separately reviewed sanitization path exists. Strip unnecessary embedded metadata. Server-side imports should accept allowlisted sources and constrained downloads rather than arbitrary private-network URLs.

React uses the selected colorway's ordered images and falls back to the product gallery. Reserve image dimensions, load card/secondary images lazily, and prioritize the visible PDP image. Never remove the only usable image during a failed replacement.

### 10. Review System

Reviews describe the shoe product, with optional purchased variant context. Do not duplicate the same customer's rating across every size/color variant.

| Field / group | Design |
| --- | --- |
| `_id`, `productId`, `userId` | Stable references; one review per user/product initially |
| Optional `variantId`, `orderId`, `orderLineId` | Private eligibility evidence; validate product and ownership against trusted order history |
| `rating`, `title`, `body` | Integer 1–5; bounded plain text, validated content; no raw customer HTML |
| `verifiedPurchase` | Server-controlled eligibility result with verification timestamp; never accepted from client claims |
| `status` | `pending`, `published`, `rejected`, `withdrawn`; moderation reason/actor/time retained privately |
| Timestamps/version | Editing returns content to pending moderation; history supports review of disputes |

Initially require an authenticated owner of a delivered, non-canceled order line. Historical lines with uncertain identity do not receive an automatic verified badge. A later physical return/refund does not automatically erase a genuine review or purchase evidence; suspected abuse follows a documented moderation policy.

Only published reviews contribute to rating count/sum/histogram. Store a rebuildable rating summary on the product. Apply review publication and summary changes transactionally, or use an explicitly idempotent reconciliation path; retries and edits cannot double-count. Public projections omit emails, order IDs, internal moderation notes and eligibility evidence.

Rate-limit submissions and enforce ownership for edit/withdrawal; moderators require a distinct permission. No staff-seeded fake reviews. Keep uploads, helpful votes, anonymous reviews and AI summaries outside the initial review scope. Reviews are a later release after identity, variant/order linkage and purchase verification are dependable.

### 11. Indexes, query paths and scalability

Each collection has its normal `_id` index. The following are proposed workload-driven indexes, not a requirement to add every permutation of a filter.

| Collection | Candidate indexes / constraints | Main read/write path |
| --- | --- | --- |
| Products | Unique normalized slug for migrated records; `status + brandId + _id`; `status + categoryIds + _id` | Published brand/category listings and direct PDP lookup |
| Variants | Unique normalized SKU; unique `productId + colorwayId + sizeOptionId`; `productId + status + colorwayId + _id` | Resolve an offer, enumerate PDP choices and prevent duplicates |
| Charts/colors | Unique chart key + revision; unique normalized color key | Resolve controlled options without broad scans |
| Balances | Unique `variantId + locationId`; optional location/availability index after measurement | Guard stock mutation and inspect location balances |
| Reservations | Unique scoped idempotency key; `status + expiresAt + _id`; order/checkout lookup | Retry protection, due-hold processing and order support |
| Movements | Unique `operationId + variantId + locationId`; `variantId + locationId + createdAt + _id` | Reconciliation and paginated stock history; coalesce same-variant lines per operation |
| Categories | Unique normalized slug; `parentId + sortOrder + _id`; `ancestorIds` | Tree navigation and subtree membership |
| Brands | Unique normalized key; `parentId + sortOrder + _id`; root lookup | Root/line management and brand mapping |
| Assets | Unique storage key; indexed checksum scoped to the storage policy | Safe file references and optional deduplication |
| Reviews | Unique `productId + userId`; `productId + status + createdAt + _id`; moderation queue by status/date | Public pagination, one-rating policy and moderator workflow |

Use an explicit partial unique policy for new schema-version records while legacy documents lack required identity. After backfill and duplicate resolution, enforce final uniqueness on all applicable records. Do not rely on an application pre-check alone. MongoDB enforces unique indexes against existing/concurrent data; conflicts require cleanup before completion. [Unique index build behavior](https://www.mongodb.com/docs/manual/core/index-creation/).

Product arrays are bounded. Do not propose a compound index containing independent `categoryIds` and `audiences` arrays; compound multikey indexes cannot index more than one array field per document. Validate query plans against actual filters and the deployed database version. [MongoDB compound multikey restrictions](https://www.mongodb.com/docs/manual/core/indexes/index-types/index-multikey/).

Query rules:

- Apply publication/authorization filters on the server; project only needed fields and use Mongoose `lean()` for read-only responses where document behavior is unnecessary.
- Use bounded pagination and deterministic sort with `_id` as tie-breaker. Cursor traversal is the default for large histories; a capped offset page is acceptable for a small initial catalog. Do not issue one query per product card.
- Batch product/variant/media reads or use a measured aggregation. Stock filters must match the **same variant** as size/color/price conditions: a red size 42 must not match because blue size 42 and red size 40 exist separately.
- Apply availability and variant filtering before product-level grouping, counts and pagination. Derive the displayed matching offer/range from the eligible subset. A bounded request can batch balances for candidate variants initially; if candidate work becomes unbounded, introduce an explicitly maintained offer projection and validate its freshness.
- Treat product-level price/stock/rating summaries as display projections with recorded update time. Update or mark them dirty with source changes, rebuild/reconcile them, and keep checkout on authoritative records. No cache can authorize stock or payment.
- Normalize controlled search fields and exact SKU lookup first. Broader Vietnamese relevance/search-index choice is a measured discovery decision; arbitrary user regex and a full-catalog AI prompt are not the query architecture.

### 12. Express and React contracts

These are proposed contract responsibilities, not generated handlers or replacements of current routes.

| Capability | Express responsibility | React responsibility |
| --- | --- | --- |
| Listing/filtering | Bounded results, server filters, eligible offers and appropriate facets | Preserve URL/filter state and display truthful availability/price ranges |
| PDP/options | Product detail plus bounded colorway/variant/size/media data | Track selected variant ID; resolve choices from actual offers |
| Cart/checkout | Validate variant, current money, quantity and identity; reserve/reconcile | Send identifiers/quantity; handle stale price/stock, hold expiry and exact order outcomes |
| Catalog administration | Validate references, permissions, optimistic version, publication and audit | Use controlled selectors, validation feedback and safe media previews |
| Stock operations | Restrict actor/operation; enforce balances, idempotency and ledger | Display current facts/conflicts; never edit stock via generic product patch |
| Reviews | Verify identity/purchase, moderate, paginate and redact | Render plain text and published ratings; submit owned feedback |

Keep routes thin. Controllers validate transport contracts and map errors; domain services own catalog eligibility, hierarchy moves, stock transitions and review moderation; Mongoose models handle persistence. Share transaction sessions only across operations that must commit together. Avoid adding a generic repository/factory layer without an actual need.

Enforce JWT verification, server-side role/ownership checks and allowlisted input fields. Product editors, inventory operators and review moderators can begin as capabilities under the existing admin role; a broader role model is introduced only as staff operations demand it. Client route guards are not authorization.

Cap page sizes and collection counts; return explicit not-found, validation, conflict, stale-version and rate-limit outcomes. Keep credential, supplier-cost, reservation-owner, moderation and private order fields out of public catalog projections.

### 13. Incremental evolution and compatibility

| Step | Deliverable and compatibility rule | Roadmap alignment |
| --- | --- | --- |
| 1. Establish prerequisites | Confirm actual data/duplicate conditions, backup/restore, indexes and transaction support; close documented auth/exposure defects before enabling sensitive operations | P1-01 through P1-07 |
| 2. Agree contracts | Approve product/variant IDs, chart/color mapping, money and availability semantics; add new schema fields/collections in a reversible staged release | P2-01 |
| 3. Backfill verified catalog | Preserve legacy product IDs; map brands/categories; create variants only from verified size/color offers; import actual opening stock | P2-02 through P2-04 |
| 4. Bridge old reads | Keep existing public routes operational through an explicit adapter: legacy brand/type/images and product price remain display views of the new model; old size-selector assumptions cannot authorize a purchase | P2-11 |
| 5. Move purchase writes safely | Release variant-aware client/server contracts together; reprice/revalidate existing carts; require reselection where no unambiguous variant exists rather than guess | P2-05 through P2-07 |
| 6. Cut over audited operations | Route catalog/stock writes to one authoritative path, verify reservations/movements and update admin screens; retire legacy write behavior only after callers migrate | P2-08, P2-11, P2-12 |
| 7. Add taxonomy/gallery discovery | Enable server listing filters and new product choices after valid references and asset processing are verified | P3-01 through P3-04; P4-04 |
| 8. Release reviews | Add verified-purchase eligibility, moderation and summary reconciliation after identity and order linkage are reliable | Extension of customer self-service; separately estimate before implementation |

Never manufacture variants by taking a Cartesian product of all chart sizes and colors: only sourced offers exist. Legacy supplier article codes may identify a colorway rather than a size SKU; keep provenance and generate a unique internal SKU only after the sellable mapping is established. Do not invent initial inventory or purchase verification from illustrative data.

Preserve old order snapshots exactly; add nullable references only when mapping is demonstrably correct. Removing a product or media placement cannot erase history. Do not dual-write old and new stock/price stores independently. Maintain one authority per capability and derive the temporary compatibility representation from it.

Before write cutover, rollback may revert the new read path. After real stock/order mutations begin, a rollback must preserve/reconcile those mutations; restoring an old database snapshot alone can lose purchases. Record migration version, mappings and reconciliation counts, and rehearse the actual recovery path.

### 14. Verification and acceptance

The future implementation is accepted only with focused checks covering these business invariants:

1. Duplicate internal SKU or duplicate product/colorway/size cannot be created concurrently. Invalid cross-product chart/colorway references are rejected.
2. Different chart labels and canonical colors do not accidentally create or merge sellable variants. Published size choices match actual variants.
3. Parallel requests for the last unit accept at most one reservation; a multi-line shortage leaves no partial holds. Retried movement/callback/release changes quantity at most once.
4. Expiry versus payment/cancellation races result in one valid state; late payment after release produces a visible exception instead of overselling. Database/provider failure is recoverable without holding a transaction across the network.
5. Size/color/price/stock filters match one eligible variant before grouping/pagination; listing counts and PDP offer identity agree.
6. Tree cycles, concurrent conflicting moves, cross-root brand lines and removal of referenced taxonomy are prevented.
7. Gallery replacement failure leaves a usable asset; detaching a product image does not break another product or an order's retained image.
8. Reviews require owned eligible purchase evidence, publish only after moderation, never expose order/account details and cannot double-count the rating summary.
9. Migration preserves old orders and route compatibility, flags unknown mappings, and demonstrates restoration/reconciliation in staging.

No tests were executed for the proposed model because no implementation was requested. These are acceptance criteria for subsequent scoped changes, not assertions about the current code.

## IMPLEMENTATION

Documentation only. No source schema, controller, API, UI, database record, index, upload or dependency was changed. No deployment or data migration was performed.

## RESULT

A proposed product architecture separates descriptive product identity, sellable size/color variants and stock ownership; it covers all nine requested domains with explicit consistency, query and migration rules. It supports incremental development within React/Express/MongoDB while preserving current data and historical meaning.

## NEXT_STEP

The next roadmap activity is P1-01 followed by the prerequisite security/deployment checks and P2-01 contract approval. Confirm actual supplier variant/size data, initial stock ownership, transaction-capable deployment and legacy mappings before authorizing a narrowly scoped implementation. This document itself does not grant that authorization.
