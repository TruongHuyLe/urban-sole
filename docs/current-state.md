# Urban Sole — Current State

Assessment date: 10 November 2026 (Asia/Saigon).

## Basis and status

This summary is based on three existing documents:

- [Project analysis](project-analysis.md): documented implementation, flows, defects, and evidence limits.
- [adidas gap analysis](adidas-gap-analysis.md): customer-experience and capability gaps relative to public adidas Vietnam evidence.
- [Master roadmap](master-roadmap.md): proposed work, dependencies, estimates, and release gates.

The application source was not rescanned. No application, database, gateway, or browser tests were run for this summary. Findings are inherited from the source documents; inferred risks are not presented as reproduced production incidents. Live deployment configuration, data volume, indexes, provider access, and traffic remain unverified.

**Current assessment: a functional ecommerce prototype with useful foundations and significant transaction-integrity gaps. Production readiness has not been demonstrated.** The storefront itself discloses illustrative pricing and size choices. The roadmap describes future work; its existence does not mean any phase has been implemented or accepted.

The documented stack is a React SPA with React Router, Context, Axios and SCSS Modules, backed by Express, Mongoose/MongoDB, and local image storage. The server exposes 33 explicit application method/path pairs. Four collections cover users, products, carts and payment documents that also serve as orders.

## 1. Strengths

| Strength | Existing capability | Practical value and boundary |
| --- | --- | --- |
| Broad initial shopping journey | Home, catalog, PDP, registration/login, persistent account cart, shipping form, COD, online payment initiation, success page and order history | A useful base for evolving the product; presence of the journey does not establish safe payment or fulfillment. |
| Multi-brand storefront | Brand links, audience categories, normalized name/brand filtering, price bands and sorting | Supports a clear multi-brand footwear proposition without needing adidas's full category breadth. |
| Usable catalog entry point | Responsive product grids, image dimensions/lazy loading on cards, gallery and size-guide content | Several existing components and accessibility measures can be retained. End-to-end usability remains untested. |
| Recognizable application boundaries | Separate client/server packages; routes, controllers and Mongoose models; shared HTTP client and context | The project is understandable enough to improve incrementally. No evidence requires a wholesale rewrite. |
| Some security controls already exist | bcrypt password hashing; initial HttpOnly/Secure/Strict access and refresh cookies; verified user middleware and database-backed admin checks on selected routes | These are real controls, but inconsistent endpoint coverage and refresh issuance undermine overall protection. |
| Basic administration | Product creation/edit/delete, image upload, order listing/status changes, user listing/deletion and a chart | Provides starting workflows for operators. Stock, auditability and financial accuracy are incomplete. |
| Integration starting points | MoMo/VNPay sandbox initiation, Gmail OAuth2 helpers, catalog importer and Dockerfiles | Reduces initial integration discovery; none is evidence of production approval, reliable delivery or deployment readiness. |
| Planning evidence is available | Technical report, 16-area gap analysis and dependency-linked six-phase roadmap | Gives future work an explicit baseline while keeping proposed capabilities separate from current behavior. |

Source: project analysis sections 1–12; gap analysis strategic assessment.

## 2. Weaknesses

### Commerce reliability

- **Product choices are illustrative.** Sizes are hardcoded by audience type, with no sellable size/color variant or stock availability model.
- **Prices are not authoritative.** Cart lines accept browser-supplied price and product details without catalog reconciliation. COD recomputation uses those stored line values, so it does not correct this trust problem.
- **Payment success is not trustworthy.** Provider-return query parameters can trigger paid-order creation without verified payment evidence. Durable attempts, provider transaction matching and duplicate-processing protection are absent.
- **Order state is too limited.** Payment and fulfillment use booleans; cancellation deletes records. There is no supported refund ledger, shipment lifecycle or reliable historical event trail.
- **Checkout information is incomplete.** Geographic selections are not assembled into the stored address, and email/notes controls are not persisted. Shipping information is written on every field change and can race with submission.
- **Cart correction is limited.** Customers can remove items but cannot change quantity/size through the current cart flow. Guest purchasing and cart merging are absent.

### Discovery, customer experience and operations

- Search matches catalog name/brand locally; SKU/intent relevance and robust no-result recovery are missing. Categories do not express activity or product families through a maintained taxonomy.
- Related products use a slug-prefix regex and can include the current product. Featured home selections are the first matching products rather than deliberate merchandising.
- Account self-service is limited: no editable profile, address book or wishlist; reset requires manually entering a token and OTP.
- Newer storefront components and older checkout/account/admin views use inconsistent interaction and styling patterns. Branding and shipping promises conflict across screens/emails.
- Responsive styles, focus handling and reduced-motion measures exist, but mobile task completion, keyboard accessibility and error recovery have not been demonstrated end to end.
- Admin reporting is not reliable accounting: it omits unisex, misaccumulates some categories, and does not distinguish collected revenue from unpaid or unfulfilled orders.
- Search-facing publishing is incomplete: generic metadata, language mismatch, limited dedicated landing content and homepage fallback for unknown routes. Relative rankings or indexation losses have not been measured.

The largest gap against the adidas benchmark is dependable commerce and useful product information, followed by discovery and consistent service. A larger mega menu or more campaign content would not resolve those foundations.

Source: project analysis sections 4–10 and 13; gap analysis sections 1–14 and 16.

## 3. Technical debt

| Area | Documented debt | Effect |
| --- | --- | --- |
| Identity and session handling | Inconsistent JWT verification/cookie policies; refresh queue defects; UI login hints based on readable cookies | Fragile sessions and unclear authentication boundaries. Security consequences are detailed below. |
| Data identity and validation | Email-string ownership; no declared secondary/unique indexes or effective required fields; numeric phone storage; no timestamps | Duplicate/inconsistent records are possible; history, reporting and future migrations become harder. Deployed indexes remain unknown. |
| Product/order linkage | Cart/order lines copy display values without catalog product/SKU references; product variants are absent | Purchased offers are ambiguous; inventory, reconciliation and reporting cannot reliably connect to them. Historical snapshots still have value. |
| Business logic and errors | Controllers combine queries, integration calls and responses; mixed callbacks/promises/async handling; swallowed errors and unfinished response branches | Failures are difficult to diagnose and clients can hang or receive misleading outcomes. Lack of extra abstraction is not itself the defect. |
| Write ordering | Product creation reports success before awaiting persistence; email precedes order persistence; cart/order updates are not one coordinated workflow | Apparent success can disagree with durable state. Partial failure and retry behavior are undefined. |
| Frontend state/fetching | Overlapping provider/page requests, duplicated local state and inconsistent refresh behavior | Extra requests, stale views and difficult recovery after failed actions. |
| Retained code/dependencies | Unmounted widgets/components, unused dependencies, empty/commented admin views, initialized but unused Socket.IO | Increases maintenance confusion; a retained file does not prove a shipped feature. |
| Delivery consistency | Existing bundle differs from source in five compared components; client Dockerfile serves the existing build without building it | Deployed UI can differ from reviewed source, invalidating release assumptions and performance comparisons. |
| Verification and operations | No discovered application test suite or CI; server test is a placeholder; no demonstrated restore/release process or active telemetry pipeline | There is no repeatable evidence that changes preserve critical behavior or that failures are detected and recoverable. |

These are reasons to target specific correctness and delivery problems, not evidence that new frameworks, TypeScript, microservices or additional libraries are automatically required.

Source: project analysis sections 2–4, 6–9, 12–16.

## 4. Security issues

Severity follows the technical report's qualitative assessment. Impacts are inferred from documented behavior, not results of a penetration test. No credential values are reproduced here.

| Severity | Issue | Potential impact |
| --- | --- | --- |
| Critical | Refresh endpoint decodes an unverified refresh payload and signs a new access token | Issuance of valid credentials for another identity, potentially an existing administrator. |
| Critical | MoMo/VNPay callbacks do not verify payment evidence, signature, amount and a persisted attempt | Orders marked paid without confirmed payment; manipulated order data and replay/duplicate processing risk. |
| High | Payment/history routes and admin gate decode claims without verified authentication; cancellation is public | Unauthorized identity selection or order deletion. Correctly protected admin mutations do verify tokens, but the refresh flaw can supply a signed forged identity. |
| High | All-order listing is available to ordinary verified users; chart input is public | Exposure of other customers' order/contact data or order-line information. |
| High | Browser-controlled product/price/quantity values are trusted by cart creation | Fabricated, underpriced, negative or otherwise invalid purchase lines. |
| High | Entire backend source directory is publicly served; backend integration credentials are embedded in source | Source and credential disclosure. Provider credential validity was not verified. |
| High | Product descriptions render unsanitized HTML | Stored XSS if malicious content reaches product data. The retained chatbot also renders raw HTML, but its widget is not currently mounted. |
| Medium | Full user responses include password hashes; refreshed cookies omit initial protections | Unnecessary hash exposure and weaker access-cookie handling. |
| Medium | Shared token purposes, reusable reset tokens, no session revocation or application rate limits | Cross-context token acceptance, recovery abuse and continued validity of existing sessions. |
| Medium | Upload type/size/count limits and input/query validation are incomplete | Storage/resource abuse and unsafe content/input handling. No live injection testing was performed. |

Docker build context lacks a documented exclusion file and can copy sensitive/local files; Git ignore rules do not protect container context. Application security headers/explicit CSRF-token checks are not documented, although Strict login cookies provide some protection. External proxy protections remain unverified and cannot be assumed to compensate for missing authorization.

Source: project analysis sections 3, 5, 7–10 and 15. The recommendations below are not evidence these issues have been repaired.

## 5. Scalability issues

| Constraint | Why it matters as usage grows |
| --- | --- |
| Full-collection reads and browser pagination | Products, users and orders are downloaded in full; visible page size does not bound database work or response payloads. |
| No application-declared supporting indexes; raw regex search | Email lookups and pattern searches can become expensive. Actual deployed indexes and query plans were not inspected. |
| No stock/concurrency coordination | Last-unit availability cannot be enforced; concurrent first-cart creation, read/modify/save and callbacks can create duplicates or lose updates. |
| Mutable cart used after external payment | Changes between initiation and return can disconnect paid amount from accepted items/address. |
| Unbounded embedded line arrays | Full-document processing and document-size limits become relevant; no application cart-item cap is documented. |
| Local-disk uploads | New images/deletions would not automatically synchronize between server replicas; durable shared storage/volume setup is not supplied. |
| One request process handles external integrations | Email/provider latency and outages affect active requests. Durable retries, delivery records and explicit integration timeouts are incomplete. |
| Full catalog in every AI prompt | The public chatbot API's database work, context size, cost and latency grow with catalog size, even though its frontend widget is unmounted. |
| Eager frontend loading and repeated work | Admin/editor/chart imports, duplicate frameworks, overlapping requests and per-keystroke checkout writes increase avoidable transfer and processing. |
| No verified capacity/recovery baseline | The server listens before database readiness; load capacity, production monitoring, backup restoration and failover behavior are not established. |

The recorded main JS build is **780,571 bytes on disk**, not a compressed transfer or user-experience measurement. That artifact differs from current source. No throughput, Web Vitals, latency, revenue impact, safe concurrent-user count or relative adidas performance has been established.

These constraints justify measurement and bounded improvements. They do not establish a current need for distributed services, enterprise search, native apps or multi-warehouse infrastructure.

Source: project analysis sections 14–16; gap analysis section 15.

## 6. Highest priority improvements

All items below are **proposed / not verified complete**. Roadmap IDs point to the existing plan, not new implementation commitments. Priority is ordered by exposure and commerce dependencies; independent work can proceed in parallel.

| Order | Improvement | Why it comes first | Roadmap references | Acceptance outcome |
| --- | --- | --- | --- | --- |
| 1 | Establish actual release/data baseline and contain source/credential exposure | The deployed artifact and sensitive surfaces must be understood before changes or migration. | P1-01, P1-02 | Known source/build and environment ownership; public assets do not expose backend source/secrets; exposed credentials addressed. |
| 2 | Repair authentication, ownership and administrative authorization | Protects customer identity/data and prevents unauthorized destructive actions. | P1-03, P1-04, P1-05, P1-10 | Forged/cross-purpose tokens fail; customers cannot access other accounts/orders or admin actions; errors complete predictably. |
| 3 | Contain unsafe payment acceptance and replace it with verified processing | A success redirect must not manufacture a paid order. Unsafe methods should remain unavailable until validated. | Phase 1 exit gate; P2-06, P2-07, P2-12 | Payment outcomes match a durable order/attempt, amount and verified provider evidence; retries do not duplicate acceptance. |
| 4 | Establish reproducible deployment, backups, restore and minimum monitoring | Protects the rollout itself and makes failures detectable/recoverable. | P1-06, P1-07, P1-08 | Current source produces the deployed artifact; direct routes work; rollback/restore are demonstrated and critical failures are visible. |
| 5 | Define real variants and migrate data safely | Truthful size/color, stock and purchasing need stable identity and valid product data. | P2-01, P2-02, P2-03 | Sellable offers have stable SKU/variant identity; ambiguous historical values are flagged rather than invented. |
| 6 | Introduce stock control and authoritative cart pricing | Prevents selling unavailable or fabricated offers at customer-supplied prices. | P2-04, P2-05 | Server-calculated valid totals and quantities; known available stock; concurrent requests have a defined result. |
| 7 | Complete durable orders, cancellation/refund/fulfillment and notifications | Real transactions need supportable history and recovery after partial failure. | P1-09; P2-06 through P2-12 | Correct recipient/totals, preserved cancellation history, traceable payment/refund/COD facts and accurate order-specific notification. |
| 8 | Validate mobile purchasing, useful discovery and service consistency | Acquisition is ineffective if customers cannot find an available size and finish checkout. | P3-01 through P3-08; P4-01 through P4-10 | Usable search/filter/back navigation, direct/indexable destinations and completed mobile/keyboard journeys; promises match operations. |
| 9 | Establish accurate business reporting and measured optimization | Decisions require reconciled facts, not chart totals or success-page views. | P1-08; P6-01 through P6-07 | Collected revenue, unpaid COD, cancellations/refunds and funnel events are distinct; performance priorities follow measured evidence. |

Order 3 requires immediate containment while its full transaction replacement depends on orders 5–7. It is not a reason to skip product/inventory prerequisites. Basic accessible interactions and honest branding/service copy can improve early without waiting for the full Phase 4 redesign. Minimum telemetry starts in Foundation rather than waiting for Phase 6.

Advanced behavioral personalization, loyalty tiers, large mega menus and infrastructure expansion are lower priorities. The roadmap makes learned personalization, a loyalty pilot and a focused scale intervention conditional on evidence; simple relevant alternatives and a reliable core journey remain the nearer targets.

## Readiness and outstanding evidence

The documents establish no completed release milestone. Readiness must be demonstrated through the roadmap gates:

- **Foundation gate:** verified identity/authorization, contained exposure, known deployment, restore and observability.
- **Real-stock pilot gate:** actual product/stock data, authoritative pricing, coordinated orders/inventory, verified enabled payments and staffed exception handling.
- **Broader release gate:** usable discovery, mobile/guest/account journeys, supported service promises and adequate operational capacity.

Outstanding evidence includes live data quality/indexes, real catalog/stock ownership, provider onboarding, production callback reachability, privacy/service decisions, representative browser/device tests, security verification, restore rehearsal and measured customer/performance baselines. None can be inferred from sample data, existing integrations or roadmap estimates alone.

This task creates only `docs/current-state.md`. Source code, configuration, application data and the three input documents remain unchanged.
