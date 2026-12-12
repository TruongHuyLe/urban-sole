# Urban Sole — Master Ecommerce Roadmap

Planning date: 10 November 2026 (Asia/Saigon).

## Purpose and source of truth

Transform Urban Sole from an illustrative multi-brand footwear store into a dependable, modern ecommerce platform with customer-facing capabilities comparable to the adidas Vietnam benchmark: intentional merchandising, product-specific size/color selection, useful discovery, dependable purchasing, customer self-service, and measurable operations.

This roadmap synthesizes [the technical project analysis](project-analysis.md) and [the adidas gap analysis](adidas-gap-analysis.md). Both documents were read; the application source was not rescanned. The adidas comparison inherits the evidence limitations in the gap analysis: private admin tools, internal data models, actual recommendation algorithms, and relative runtime speed were not verified. This roadmap makes no new claims about adidas's current implementation.

Comparable means a trustworthy and useful shopping experience appropriate to Urban Sole's assortment. It does not mean copying adidas branding, matching its catalog size, building an enterprise ERP, or assuming enterprise infrastructure is needed. Urban Sole retains its multi-brand identity.

This document plans future work. It does not implement changes, choose new vendors, approve spending, or authorize production migration. No source code is included or modified.

## Planning assumptions

- Initial scope: Vietnamese-language, VND-denominated footwear ecommerce, one fulfillment location, desktop and mobile web. Broader categories, languages, currencies, and locations are separate scope decisions.
- Preserve useful existing React/Express/MongoDB capabilities. Framework rewrites, microservices, native apps, separate search infrastructure, and a general-purpose CMS require evidence beyond visual parity.
- Start with a controlled catalog and an authenticated purchasing path; add guest purchasing deliberately in Phase 4. Do not delay security or basic mobile usability until the visual redesign.
- Retain COD and plan verified MoMo/VNPay support. Merchant approval, provider access, and production callback testing are external prerequisites; a provider can remain disabled until ready without blocking a safe COD pilot.
- Existing database contents, duplicates, deployments, and provider access are not established by seed data. Migration effort assumes a modest catalog and a manageable order history; task P1-01 must validate that assumption before dates are committed.
- A product/operations owner supplies real sizes, images, prices, stock counts, delivery/refund policies, and support contacts. Engineering cannot infer these from illustrative values.
- Proposed owners: product/operations owner, frontend engineer, backend engineer, and QA/release owner. One person may cover multiple roles, reducing parallel capacity.

## Estimation model

**Estimated Effort** is total person-days (PD) of active team work: one PD is approximately one working day for one contributor. It is not elapsed time. Ranges include task design, implementation, task-level checks, review, and task documentation. Phase acceptance tasks cover cross-feature verification and release rehearsal, not repeating all unit checks.

Estimates exclude waiting for approvals/provider onboarding, sourcing bulk product content, supplier/warehouse data cleanup beyond the assessed migration scope, ongoing customer support, cloud/provider fees, and accumulating enough traffic for experiments. Product/operations participation is required even where it is not engineering effort.

**Technical Complexity:** Low = bounded content/UI/configuration change; Medium = coordinated frontend/backend change or modest domain addition; High = security, payment/inventory consistency, material migration, or cross-system behavior.

Every task has an ID and explicit dependencies. An ID in Dependencies is a completion prerequisite unless the task describes a contract/design handoff. `—` means no other roadmap task is required. Phase headings organize work; they do not force independent tasks to wait unnecessarily.

Tasks marked **Conditional** are estimated separately and are not required to complete the core roadmap. Their evidence gates must be met first. All other task rows are **Core**.

## Phase 1 - Foundation

**Outcome:** a controlled, secure, observable environment and a reliable identity/API boundary on which the commerce system can be built. This phase closes exposure and authentication defects; it is not sufficient on its own to launch real-stock ecommerce.

| ID | Task and deliverable | Business Value | Technical Complexity | Dependencies | Estimated Effort |
| --- | --- | --- | --- | --- | --- |
| P1-01 | Establish delivery baseline: identify actual deployed source/build, database data volume/duplicates, environment ownership, existing integrations, and pilot scope; record acceptance criteria and risks. Inspect only the relevant implementation during execution. | Prevents planning around stale bundles, demo data, or unavailable integrations. | Medium | — | 3–5 PD |
| P1-02 | Contain exposed surfaces and credentials: restrict static serving to public assets, remove embedded backend secrets from delivery paths, rotate exposed credentials, limit uploads and unsafe HTML, and define safe behavior for the unmounted AI widget/API. | Reduces source disclosure, credential abuse, malicious content, and uncontrolled resource use. | High | P1-01; credential/account owners | 4–7 PD |
| P1-03 | Repair authentication lifecycle: verify refresh credentials, separate token purposes, align cookie policy/lifetimes, fix refresh retry handling, and support safe logout, recovery, revocation, and session invalidation. | Protects accounts and removes session/reset failures from the shopping journey. | High | P1-01 | 7–11 PD |
| P1-04 | Enforce authorization and customer privacy across all APIs: ownership for customer records, admin checks for operations, private reporting, safe user responses, controlled admin provisioning, and privileged-account safeguards. | Prevents cross-customer data access, unauthorized order deletion, and administrative misuse. | High | P1-03 | 5–8 PD |
| P1-05 | Establish validated API contracts and error behavior: validate field types/ranges and identifiers, enforce bounded queries and request limits, handle missing records consistently, and ensure failed handlers complete a response. | Turns unpredictable failures into recoverable customer/operator outcomes. | Medium | P1-01; P1-03 for identity-sensitive contracts | 5–8 PD |
| P1-06 | Make builds and deployment reproducible: build current source in CI, preserve lockfile consistency, create protected staging, configure environment validation, HTTPS/callback origins, direct-route handling, readiness, and rollback to a known artifact. | Makes releases reviewable and removes source/build mismatch and local-only deployment assumptions. | Medium | P1-01; hosting access | 5–8 PD |
| P1-07 | Establish recoverability: protect database and image backups, demonstrate restore in an isolated environment, document migration rollback/reconciliation limits and sensitive-data handling. | Limits permanent data loss and migration risk. | Medium | P1-06; database/storage access | 3–5 PD |
| P1-08 | Add operational observability and minimum telemetry: request/error correlation, payment/checkout failure signals, critical alerts, baseline frontend timing, and a minimal product/cart/checkout event dictionary with consent/preferences rules. | Detects failure early and creates measurement foundations before personalization. | Medium | P1-04, P1-06; product definitions | 4–7 PD |
| P1-09 | Establish commerce acceptance rules: real service promises, shipping/COD boundaries, cancellation/refund ownership, revenue definitions, recipient data requirements, gateway success evidence, and release go/no-go checklist. | Aligns software behavior with what the store can fulfill and support. | Medium | P1-01; product/operations owner | 3–5 PD |
| P1-10 | Foundation verification: exercise identity failures, ownership boundaries, source/secret exposure, upload/content handling, deployment rollback and restore; introduce targeted automated security/critical-journey regression coverage. | Demonstrates that known critical foundations are repaired before product migration. | High | P1-02, P1-04, P1-05, P1-07, P1-08, P1-09 | 5–8 PD |

**Exit criteria**

- Forged/expired/cross-purpose credentials cannot establish identity; session refresh and recovery have verified success and failure paths.
- Customer APIs cannot expose another customer's orders, administrator-only actions, password hashes, source code, or backend secrets.
- Staging runs a known source-derived artifact, supports direct page navigation, and has demonstrated backup restoration and release rollback.
- Real-commerce exposure remains controlled until Phase 2 transaction/inventory acceptance. Unsafe online payment callbacks are repaired or disabled pending replacement; legacy query parameters cannot mark an order paid.
- Minimal telemetry definitions and privacy choices exist. Full dashboards are not required yet.

## Phase 2 - Product System

**Outcome:** truthful product/variant data and a complete, auditable commerce transaction from stock to accepted order. This phase includes foundational cart/order/payment work because reliable discovery and polished checkout depend on it.

| ID | Task and deliverable | Business Value | Technical Complexity | Dependencies | Estimated Effort |
| --- | --- | --- | --- | --- | --- |
| P2-01 | Define product family, sellable color/size variant, stable product/SKU identity, audience, brand, activity/category attributes, money representation, lifecycle, and required-field/uniqueness rules. | Establishes trustworthy purchasing units and enables size/color discovery. | High | P1-01, P1-05, P1-09; verified supplier data | 5–8 PD |
| P2-02 | Plan and execute staged catalog/cart/user/order migration: assess duplicates, map identity safely, preserve historical snapshots, normalize phone/address handling, validate backfills, reconcile records, and rehearse restoration/cutover. | Preserves existing customers and history without inventing missing historical values. | High | P2-01, P1-03, P1-07 | 6–10 PD |
| P2-03 | Upgrade catalog administration: manage product variants, brand/category attributes, fit/material content, publication status, image lifecycle and validation; provide importer preview and reject invalid rows. | Lets staff maintain the real catalog without developer intervention or unsafe uploads. | High | P2-01, P1-02, P1-04 | 7–11 PD |
| P2-04 | Introduce single-location inventory: opening balances, stock movements, available/reserved quantities, concurrent reservation/release, adjustments with reason/actor, and reconciliation. | Prevents accepting stock the store cannot fulfill and makes discrepancies traceable. | High | P2-01, P1-04, P1-09; physical opening stock count | 8–13 PD |
| P2-05 | Rebuild authoritative cart behavior: variant-linked lines, server pricing, valid integer quantities, line merging, quantity/size changes, bounded cart size, single-cart ownership, and predictable stale-price/stock errors. | Prevents fabricated/underpriced orders and lets shoppers correct their cart. | High | P2-01, P2-04, P1-03, P1-05 | 6–10 PD |
| P2-06 | Establish durable orders and checkout snapshots: explicit timestamps, recipient/address, totals/currency, separate payment/fulfillment states, idempotent acceptance, stock coordination, cancellation records, and guest-compatible order access boundaries. | Makes each purchase traceable and safe under retries or concurrent actions. | High | P2-04, P2-05, P1-09 | 8–13 PD |
| P2-07 | Implement verified payment lifecycle for selected MoMo/VNPay methods and COD rules: persist attempts/provider references, verify callback evidence and amount, reject replay/forgery, handle timeout/failure and reconciliation, and bind results to the intended order. | Makes paid status trustworthy and avoids duplicate orders or lost payment outcomes. | High | P2-06, P1-02, P1-06; gateway credentials/onboarding | 9–15 PD |
| P2-08 | Establish fulfillment, cancellation and refund operations: controlled transitions, stock release/restock rules, shipment references/tracking links, support reasons, refund ledger and verified completion, and COD collection evidence. | Enables staff to resolve real orders without deleting history or confusing payment with delivery. | High | P2-06, P2-07; fulfillment and refund access | 7–12 PD |
| P2-09 | Make customer notifications reliable: send itemized confirmations after durable acceptance, identify the exact order/payment method, record delivery status and retries, and expose safe history/receipts. | Reduces uncertainty and makes support possible when email delivery fails. | Medium | P2-06, P2-07, P1-08; email-provider access | 4–7 PD |
| P2-10 | Introduce explicit commercial rules: shipping charges/free-shipping thresholds, promotion eligibility, original/sale-price validity, rounding, total breakdown and refund allocation, with a small admin-managed rules scope. | Replaces contradictory promises with reproducible totals and defensible offers. | High | P2-05, P2-06, P1-09 | 6–10 PD |
| P2-11 | Expose variant-backed product and stock behavior through existing pages and operations screens; remove illustrative size/availability assumptions and false revenue labels. | Makes the new system usable before a later visual redesign and avoids misleading customers. | Medium | P2-02, P2-03, P2-04, P2-05, P2-08, P2-10 | 5–8 PD |
| P2-12 | Rehearse migration and commerce pilot: test last-unit races, stale carts, duplicate callbacks, payment-without-return, partial failure, failed email, cancellation/refund/restock, COD collection, and restored-history reconciliation. | Establishes a defensible launch gate for real-stock transactions. | High | P1-10, P2-02, P2-07, P2-08, P2-09, P2-10, P2-11 | 7–11 PD |

**Exit criteria**

- Every live sellable offer has stable identity, real size/color data, authoritative price, and known stock. Historical records retain their original meaning and ambiguous migration cases are flagged rather than guessed.
- Retries and concurrent actions cannot accept the same stock/order/payment twice. Gateway returns alone cannot manufacture a paid order.
- A payment can be reconciled if the customer never returns to the site. Refunds and COD collections have recorded evidence; an uncollected COD order is not paid revenue.
- Staff can fulfill, cancel, and refund without deleting records. Notifications cannot precede failed order persistence.
- A controlled authenticated pilot may launch only with enabled methods that pass acceptance. If a gateway is unavailable, its adapter acceptance remains outstanding and that method stays disabled; do not mark the entire payment task complete.

## Phase 3 - Search & Discovery

**Outcome:** shoppers can find a relevant, actually purchasable shoe through categories, filters, search, and search-engine landing pages.

| ID | Task and deliverable | Business Value | Technical Complexity | Dependencies | Estimated Effort |
| --- | --- | --- | --- | --- | --- |
| P3-01 | Publish a compact multi-brand taxonomy: audience, use case/activity, product family, brand and collection, with clear unisex behavior and only populated destinations. | Helps customers shop by intent instead of knowing an exact product name. | Medium | P2-01, P2-03; merchandising owner | 3–5 PD |
| P3-02 | Provide bounded catalog retrieval: filtering, sort, pagination/counts, supported indexes and response fields, with stock/size-aware facets. | Keeps discovery responsive as assortment grows and prevents unusable size results. | Medium | P2-04, P2-11, P3-01, P1-05 | 5–8 PD |
| P3-03 | Deliver consistent keyword/SKU search: normalize Vietnamese text, prioritize exact identifiers and relevant names/brands, bound queries, and evaluate against a representative query set. | Serves high-intent shoppers and removes disconnected client/server search behavior. | Medium | P3-02 | 4–7 PD |
| P3-04 | Upgrade listing controls: size/color/availability and price filters, selected-filter summaries, useful sort options, reset/no-result handling, URL-backed state and reliable browser back behavior. | Reduces product-finding effort and preserves a shopper's progress. | Medium | P3-02, P3-03 | 5–8 PD |
| P3-05 | Improve search interaction: useful product/category suggestions where supported, explicit submit/loading/errors, SKU examples, and no-result alternatives without claiming unsupported matches. | Reduces search reformulation and dead ends. | Medium | P3-03, P3-04; category content | 4–6 PD |
| P3-06 | Establish search-facing publication: unique Vietnamese titles/descriptions, product/category metadata, canonical/filter indexation policy, sitemap, real missing-page behavior, redirect rules, and accurate structured product information. | Gives organic visitors stable and understandable shopping destinations. | Medium | P1-06, P2-01, P3-01, P3-02 | 5–9 PD |
| P3-07 | Define grouped desktop/mobile navigation, breadcrumbs, collection landing content and service links; add a larger mega menu only if the actual taxonomy needs it. | Improves findability without overwhelming a small assortment. | Medium | P3-01, P3-04, P1-09 | 4–6 PD |
| P3-08 | Validate discovery end to end: query relevance, unavailable-size exclusions, filter/back-link persistence, keyboard access, direct URLs and crawlable product content; establish zero-result and discovery metrics. | Confirms that discovery works beyond a visual demonstration. | Medium | P3-04, P3-05, P3-06, P3-07, P1-08 | 4–6 PD |

**Exit criteria**

- Exact known SKUs resolve correctly and agreed category/use-case queries produce relevant results in the maintained query set.
- Filtered size/stock claims agree with product and inventory truth; empty categories and fabricated bestselling/rating labels are not published.
- Search and listing state survives shared URLs and back navigation. Direct product/category links and genuine missing pages behave correctly.
- Intended pages expose useful search-facing content. If current rendering cannot meet verified crawl requirements, separately estimate a targeted publishing change; do not assume a framework rewrite in these estimates.

## Phase 4 - UX/UI Upgrade

**Outcome:** a cohesive Urban Sole identity and a proven mobile-first journey from discovery to purchase, account support, and return request. Functional/security fixes required to transact are already in Phases 1–2.

| ID | Task and deliverable | Business Value | Technical Complexity | Dependencies | Estimated Effort |
| --- | --- | --- | --- | --- | --- |
| P4-01 | Establish a small shared design system: typography, spacing, color/contrast, buttons, inputs, focus/error/loading states, responsive layouts and reusable page patterns, preserving Urban Sole's identity. | Removes inconsistent interactions and lowers future interface delivery cost. | Medium | P1-09; existing gap report; can start alongside Phase 2 design | 4–7 PD |
| P4-02 | Redesign homepage and campaign curation: intentional hero/featured selection, brand/use-case entry points, a compact scheduling/ordering tool, and truthful service content. | Converts generic browsing into relevant product discovery and supports regular merchandising. | Medium | P4-01, P2-03, P3-01, P3-07 | 5–8 PD |
| P4-03 | Upgrade header/navigation/listing presentation: consistent desktop/mobile grouping, accessible menu/search/filter interaction, cards with valid offer data, and a coherent empty-state experience. | Makes discovery easier to learn and usable on smaller screens. | Medium | P4-01, P3-04, P3-05, P3-07 | 5–8 PD |
| P4-04 | Upgrade PDP presentation: usable gallery, variant/size availability, fit guidance, materials/care information, clear service terms and add-to-cart feedback; make the selected offer unmistakable. | Improves purchase confidence and reduces size/variant mistakes. | Medium | P4-01, P2-03, P2-11 | 6–9 PD |
| P4-05 | Redesign cart/checkout UX: editable lines, full recipient/address capture, field-level errors, coherent totals/promotions, submission progress and durable success/pending/failure recovery tied to the exact order. | Reduces abandonment and prevents customer confusion about what was purchased or paid. | High | P4-01, P2-05, P2-07, P2-09, P2-10, P2-12 | 7–11 PD |
| P4-06 | Add secure guest purchasing and optional account association: anonymous cart ownership, checkout access token rules, controlled cart merge, safe order retrieval and explicit opt-in to account creation. | Removes forced registration while preserving customer/order privacy. | High | P1-03, P1-04, P2-05, P2-06, P4-05 | 6–10 PD |
| P4-07 | Improve account and post-purchase self-service: editable profile/address book, usable recovery, wishlist, meaningful order timeline, tracking and return/support request status without exposing other customers' records. | Makes repeat shopping and order support easier. | High | P1-03, P1-04, P2-08, P2-09, P4-01 | 7–11 PD |
| P4-08 | Make core admin workflows usable and consistent: product/variant/stock editing, order exceptions, role-appropriate controls, mutation feedback, filtering and audit context; retain a small operations-focused dashboard. | Reduces staff mistakes and manual handling time. | Medium | P4-01, P2-03, P2-04, P2-08 | 5–8 PD |
| P4-09 | Deliver consistent service content and communications: help/delivery/returns pages, contact details, order/reset email branding, demo-to-live wording, and consent/preferences interfaces. | Creates a credible brand promise across purchase and support. | Low | P1-09, P1-08, P2-09, P4-01; business-approved content | 3–5 PD |
| P4-10 | Run representative mobile/desktop usability and accessibility acceptance: keyboard/focus, labels, touch controls, form entry/autofill, zoom/overflow, loading/errors, guest/account journeys and payment-return recovery; repair findings. | Demonstrates shopping-task completion rather than merely responsive screenshots. | Medium | P4-02, P4-03, P4-04, P4-05, P4-06, P4-07, P4-08, P4-09 | 6–9 PD |

**Exit criteria**

- Representative customers can find an available size, understand the full price, complete guest or account checkout, and recover from a payment failure on representative phones.
- Critical interactions are keyboard-accessible, clearly labeled, usable at zoom, and do not rely on hover or color alone.
- Staff can complete common catalog/stock/order tasks without stale screens or ambiguous status controls.
- Brand and service promises agree across UI, emails, and actual operating rules. Published return options are supported operationally.
- Event coverage from P1-08 is extended by each upgraded journey; measurement does not wait for Phase 6.

## Phase 5 - Recommendation & Personalization

**Outcome:** relevant product alternatives and useful customer preferences, with data-driven personalization only when evidence justifies it. Curated and attribute-based recommendations are a valid completed core outcome.

| ID | Task and deliverable | Business Value | Technical Complexity | Dependencies | Estimated Effort |
| --- | --- | --- | --- | --- | --- |
| P5-01 | Validate recommendation inputs and consent: audit product attributes, event completeness, stock freshness, guest/account identity boundaries, preference retention and opt-out behavior. | Prevents irrelevant recommendations and inappropriate use of customer history. | Medium | P1-08, P2-01, P2-04, P4-07, P4-09 | 3–5 PD |
| P5-02 | Replace slug-prefix recommendations with explainable alternatives by product family/use case/brand/price, exclude the current item, check sellability, and support a small curated override. | Rescues product mismatches without needing an AI system. | Medium | P5-01, P3-02, P2-03 | 4–7 PD |
| P5-03 | Introduce customer-controlled preferences and recently viewed/saved-item continuity with anonymous fallbacks and deletion/reset controls. | Makes return visits more useful without forcing opaque profiling. | Medium | P5-01, P4-06, P4-07 | 4–6 PD |
| P5-04 | Add relevant recommendation placements to PDP, cart and selected landing pages, with stable layout, useful empty fallbacks and exposure/click-to-order attribution. | Creates measurable cross-discovery without distracting from checkout. | Medium | P5-02, P5-03, P4-04, P4-05, P1-08 | 4–6 PD |
| P5-05 | Evaluate relevance and incremental value against simple curation: define a holdout or appropriate low-traffic evaluation, review exclusion/stock rules, customer control and operational cost; decide whether further personalization is warranted. | Avoids mistaking recommendation clicks for additional sales. | Medium | P5-04; sufficient observation period | 4–6 PD |
| P5-06 | **Conditional — behavioral/learned personalization:** introduce a modest ranking experiment only if clean consented data and enough traffic support evaluation, retaining simple cold-start and opt-out fallbacks. | Can improve relevance after simpler alternatives demonstrably fall short. | High | P5-05 passes its evidence gate; sufficient data volume | 10–18 PD |
| P5-07 | **Conditional — retention/loyalty pilot:** define a single affordable benefit, eligibility, margin guardrails, consented communications and a basic rewards ledger; use tiers only if a later pilot supports them. | Tests repeat-purchase value without copying an enterprise loyalty program. | High | P5-05; P2-07, P2-08; proven repeat demand and funded benefit economics | 8–14 PD |

**Exit criteria**

- Recommendations exclude the current/unavailable offer, have an understandable reason, and have a useful fallback for new visitors or insufficient data.
- Customers can control preferences and understand the personalization offered. Sensitive account information is not exposed through recommendation APIs/events.
- Exposure, engagement, and accepted-order attribution are distinguishable. A low-traffic inconclusive result is not reported as uplift.
- Core completion does not require P5-06 or P5-07. Proceeding to Phase 6 must not depend on waiting indefinitely for traffic or positive personalization results.

## Phase 6 - Analytics & Optimization

**Outcome:** trusted business reporting, a repeatable improvement loop, and measured performance/reliability. This phase deepens measurement established earlier; it is not the first time analytics is considered.

| ID | Task and deliverable | Business Value | Technical Complexity | Dependencies | Estimated Effort |
| --- | --- | --- | --- | --- | --- |
| P6-01 | Reconcile analytics end to end: event definitions, deduplication, guest/account transitions, device/channel segmentation, privacy suppression and accepted/paid/refunded/canceled order facts. | Gives staff a consistent answer to what happened in the funnel and in revenue. | High | P1-08, P2-07, P2-08, P4-06; P5-04 for recommendation events | 5–8 PD |
| P6-02 | Deliver accurate operations/revenue dashboards: date ranges, unisex and all categories, gross/net collected revenue, refunds, shipping/promotions, COD collection, stock exceptions and actionable exports with access controls. | Replaces misleading totals with decision-ready reporting. | High | P6-01, P2-08, P4-08 | 5–8 PD |
| P6-03 | Establish funnel and experimentation practice: channel/device discovery and checkout diagnostics, search quality review, hypothesis backlog, primary metrics/guardrails, minimum-data criteria and stopping rules. | Directs effort toward measured friction and avoids unsupported uplift claims. | Medium | P6-01, P3-08, P4-10; P5-05 when available | 4–6 PD |
| P6-04 | Optimize measured frontend bottlenecks: initial bundle/route loading, duplicated libraries/requests, images/fonts and layout stability; set budgets for representative mobile journeys and monitor regressions. | Improves perceived speed and completion where real shoppers experience delays. | Medium | P1-06, P1-08, P4-10 | 5–9 PD |
| P6-05 | Validate backend capacity and recovery: bounded query/index performance, payment/email timeouts and retries, concurrent stock/order behavior, provider outages, backup recovery and load limits; fix measured bottlenecks. | Establishes a safe traffic envelope and reduces failure under demand. | High | P2-12, P1-07, P1-08, P3-02 | 6–10 PD |
| P6-06 | Review SEO acquisition and catalog quality: actual indexation/crawl errors, structured content accuracy, useful category demand, unavailable/discontinued product handling and organic landing outcomes. | Sustains qualified discovery without accumulating thin or misleading pages. | Medium | P3-06, P3-08, P6-01; search-console access and observation time | 3–5 PD |
| P6-07 | Operational handover and controlled growth: rehearse incidents/refunds/reconciliation, assign metric and alert owners, document support/release procedures, review security/privacy regressions and run a growth-readiness review. | Keeps the platform dependable after initial delivery and makes ownership explicit. | Medium | P6-02, P6-03, P6-04, P6-05, P6-06 | 4–7 PD |
| P6-08 | **Conditional — scale investment:** address one demonstrated capacity limit, such as durable shared media delivery, a dedicated search index, caching or worker separation; choose the smallest justified scope and benchmark the result. | Adds capacity only where demand proves current limits. | High | P6-05; measured bottleneck, budget and focused design review | 8–15 PD |

**Exit criteria**

- Revenue and refunds reconcile to authoritative payment/order facts; COD collection, delivered orders, and online payment are not conflated. Reports handle all audience types.
- Funnel measurements distinguish events, accepted orders, collected funds, cancellations, and refunds. Definitions and access ownership are documented.
- Performance is measured on the deployed current artifact under stated conditions. Set and approve numerical budgets from baseline evidence; no undocumented adidas speed comparison is used as a target.
- The team has a rehearsed incident/recovery path, usable alerts, known capacity limits and a prioritized improvement backlog.
- Conditional scale work is not necessary if the measured operating envelope meets demand. If migration or a new provider materially changes scope, re-estimate instead of hiding it within this range.

## Sequencing and release milestones

| Milestone | Required outcomes | Release meaning |
| --- | --- | --- |
| M1 — Controlled foundation | P1 exit criteria | Staging/demo and controlled internal evaluation; no claim of real-commerce readiness |
| M2 — Transaction-ready pilot | P1 and P2 exit criteria; real stock/policies; verified enabled payment methods; basic mobile/keyboard smoke checks within P2-12 | Limited authenticated real-stock pilot with staffed exception handling |
| M3 — Modern storefront release | M2 plus Phase 3 and Phase 4 exit criteria | Broader acquisition can begin after discoverability, mobile/guest journeys, and operational capacity are verified |
| M4 — Relevant discovery and retention | M3 plus core Phase 5 outcomes | Explainable recommendations/preferences; learned personalization and loyalty remain optional |
| M5 — Measured growth | Core Phase 6 exit criteria | Reporting, capacity, recovery, and experimentation support deliberate growth |

The principal dependency path is P1-01 → identity/authorization, deploy/restore and contract readiness → variant identity → inventory and cart → durable order/payment coordination → commerce acceptance → public discovery and complete mobile purchasing → recommendation evaluation → measured growth.

Work can overlap without violating gates: design-system work can start during Phase 2; category planning can follow the product contract; baseline telemetry and critical performance fixes start in Phase 1; Phase 6 reporting/performance work can begin once its listed dependencies are complete. A phase number is not a reason to defer a security defect, essential accessibility fix, or newly proven critical bottleneck.

## Effort and staffing summary

The following totals aggregate task ranges. They are a planning envelope, not a schedule commitment. Conditional tasks are excluded from core totals.

| Phase | Core tasks | Core effort | Conditional tasks | Conditional effort |
| --- | --- | --- | --- | --- |
| Phase 1 - Foundation | 10 | 44–72 PD | 0 | — |
| Phase 2 - Product System | 12 | 78–128 PD | 0 | — |
| Phase 3 - Search & Discovery | 8 | 34–55 PD | 0 | — |
| Phase 4 - UX/UI Upgrade | 10 | 54–86 PD | 0 | — |
| Phase 5 - Recommendation & Personalization | 5 | 19–30 PD | 2 | 18–32 PD |
| Phase 6 - Analytics & Optimization | 7 | 32–53 PD | 1 | 8–15 PD |
| **Total** | **52** | **261–424 PD** | **3** | **26–47 PD** |

All 55 tasks together would require **287–471 PD before reserve**, if every conditional investment were justified. This is not a recommendation to undertake them all.

Calendar duration must account for team size, shared specialists, dependency bottlenecks, content availability, provider waiting time, and QA/release capacity. Dividing person-days by headcount is only a capacity lower bound, not a delivery forecast. Commit calendar dates after P1-01 and the Phase 2 data/provider assessment.

Allow an additional **20–30% planning reserve** on the core envelope for discovery uncertainty, integration issues and scope-neutral rework; reserve is not hidden inside individual task ranges. Applying 20% to the lower core bound and 30% to the upper bound gives an illustrative **314–552 PD capacity envelope**, rounded up. This is not a statistical confidence interval. Conditional features and explicitly expanded scope consume separately approved capacity, not that reserve.

## Dependency and risk register

| Risk / external dependency | Tasks affected | Planning treatment |
| --- | --- | --- |
| Unknown live-data quality and duplicate accounts/carts | P1-01, P2-02 | Assess before committing migration dates; preserve history and resolve ambiguous identities explicitly |
| Merchant access, callback reachability and provider approval | P2-07, P2-08, P2-12 | Start access/onboarding preparation in P1-09; keep unverified methods disabled; external waiting is not PD |
| Real stock and product-size content unavailable | P2-01, P2-03, P2-04 | Require operations-owned opening data; illustrative seed values cannot establish sellable stock |
| Transaction facilities or hosting differ from assumptions | P2-04, P2-06, P2-12 | Validate consistency strategy and failure recovery in staging before accepting stock/payments |
| Delivery/refund workflows are not operational | P1-09, P2-08, P4-07, P4-09 | Publish only supported promises; retain manual controlled handling where adequate, with recorded state |
| Insufficient traffic for causal personalization tests | P5-05, P5-06, P6-03 | Use relevance/usability evaluation; defer learned ranking and do not fabricate statistical confidence |
| Branding/content or privacy choices unresolved | P1-08, P1-09, P4-02, P4-09, P5-01 | Assign a business owner and settle publication/data-use decisions before dependent release |
| Larger catalog/history or additional markets/locations | P2-02 and downstream tasks | Re-estimate affected scope; do not generalize a single-location VND plan silently |

## Coverage of the adidas gap analysis

| Gap area | Roadmap tasks |
| --- | --- |
| Homepage | P4-02; P2-03 for merchandising data; P6-03 for evaluation |
| Navigation & Mega Menu | P3-01, P3-07, P4-03; expand menu only as taxonomy requires |
| Product Listing | P3-02, P3-04, P4-03 |
| Product Detail Page | P2-01, P2-11, P4-04 |
| Search Experience | P3-03, P3-05, P3-08 |
| Category Structure | P2-01, P3-01, P3-07 |
| Brand Experience | P1-09, P4-01, P4-02, P4-09 |
| Customer Account | P1-03, P1-04, P4-07 |
| Cart & Checkout | P2-05 through P2-10, P4-05, P4-06 |
| Mobile UX | P4-01, P4-03 through P4-07, P4-10; pilot basics in P2-12 |
| Recommendation System | P5-01 through P5-05; conditional P5-06 |
| Product Data Model | P2-01, P2-02, P2-03 |
| Inventory Model | P2-04, P2-06, P2-08, P2-12 |
| SEO | P3-06, P3-08, P6-06 |
| Performance | P1-06, P1-08, P3-02, P6-04, P6-05; conditional P6-08 |
| Admin Dashboard | P1-04, P2-03, P2-04, P2-08, P4-08, P6-02 |

## Definition of core completion and boundaries

Core completion means the non-conditional tasks and phase gates are satisfied with recorded verification: customers can discover a real available offer, purchase at an authoritative price, receive an accurate order outcome, and use supported post-purchase services; operators can maintain catalog/stock, reconcile payment/refund/COD facts, and recover from failures. UX, SEO, performance and business outcomes are measured against an agreed baseline rather than assumed from feature count.

Multi-warehouse allocation, broad apparel expansion, multiple currencies/languages, native apps, marketplace sellers, enterprise ERP, full general-purpose CMS, enterprise search, advanced AI shopping agents and adidas-style loyalty tiers are outside this core envelope. If later evidence justifies them, commission a scoped extension with its own dependencies and estimate. The optional P6-08 estimate covers one focused scale intervention, not all these systems.

No source code, existing documentation, configuration or application data was changed as part of creating this roadmap. Only `docs/master-roadmap.md` is created by this task.
