# Urban Sole — Implementation Priority

Assessment date: 10 November 2026 (Asia/Saigon). Status: prioritization only; nothing marked implemented.

## CURRENT_SCOPE

Rank the future capabilities identified throughout the current `docs` directory using Business Value, Technical Complexity, Demo Impact and Project Score Impact. Assign P0, P1, P2 or P3, preserve dependencies and distinguish delivery commitments from conditional ideas.

This is a deduplicated feature/workstream register. Related fields, endpoints, indexes, validation rules and failure cases belong to their parent capability rather than being counted as separate features. Conversely, distinct recommendation modes and major search/data extensions remain separately visible. Existing functionality is listed only where future repair or evolution is documented.

No source-code scan, implementation, database change or new vendor selection is included. This document does not replace the roadmap, revise its estimates or establish that any existing milestone is complete.

## FILES_USED

All eight files present inside `docs` before creating this document were reviewed:

| Key | Document | Contribution |
| --- | --- | --- |
| A | [project-analysis.md](project-analysis.md) | Current defects, incomplete capabilities and runtime evidence limits |
| G | [adidas-gap-analysis.md](adidas-gap-analysis.md) | Sixteen comparison areas, quick wins and conditional investments |
| C | [current-state.md](current-state.md) | Consolidated strengths, weaknesses and highest-priority concerns |
| R | [master-roadmap.md](master-roadmap.md) | All 55 tasks, dependencies, release gates and estimates |
| P | [product-evolution-plan.md](product-evolution-plan.md) | Product, variants, size/color, gallery, inventory, taxonomy and reviews |
| S | [search-system-plan.md](search-system-plan.md) | Query/filter/facet semantics, indexes, APIs and scale gates |
| N | [recommendation-plan.md](recommendation-plan.md) | Six modes, evidence requirements, privacy and evaluation |
| D | [database-redesign.md](database-redesign.md) | Collections, relationships, order/payment integrity and migration |

[.codex/instructions.md](../.codex/instructions.md) governs the prioritization. No additional project modules were read. Document findings and hypothetical future designs are not treated as verified live deployment behavior.

## ANALYSIS

Urban Sole already has a broad prototype shopping journey. Its largest blockers are unreliable identity boundaries, client-controlled commercial values, unverified payment callbacks, absent variant/stock truth and weak order history. The strongest next project demonstration is a coherent, correct purchase journey with visible product/size/stock behavior, not a larger set of disconnected widgets.

The register has **87 deduplicated capabilities/workstreams**. It includes all roadmap work plus later design extensions and explicitly deferred ideas. P3 inclusion means “assessed and deferred,” not “approved backlog.” An absence mentioned in the technical report does not automatically become a product requirement.

### Scoring definitions

All four dimensions use **1–5**. Values are qualitative planning judgments, not measured revenue, delivery estimates or promised academic marks.

| Dimension | 1 | 3 | 5 |
| --- | --- | --- | --- |
| Business Value | Little current need | Useful conversion/operations improvement | Essential trust, transaction integrity or core commerce capability |
| Technical Complexity | Bounded content/configuration | Coordinated UI/API or moderate domain change | Security/payment/concurrency, difficult migration or multiple coupled systems |
| Demo Impact | Mostly invisible | Clearly explainable workflow improvement | Strong, repeatable end-to-end demonstration |
| Project Score Impact | Weak connection to core objectives | Adds completeness or evidence | Demonstrates substantial architecture, correctness, validation and integrated business behavior |

Technical Complexity is **cost/risk**, not a benefit. Higher is harder. Demo Impact rewards repeatability and clear behavior, not animation alone. Project Score Impact assumes a typical software-project assessment of requirements, data design, security, integration, testing and presentation; no actual grading rubric was supplied. Confirm that rubric before using these ratings to allocate final submission time. A feature scoring 5 does not imply five academic points.

### Priority policy

| Level | Meaning | Decision rule |
| --- | --- | --- |
| **P0** | Protect correctness, data and release safety | Repair/contain before depending on the affected capability or exposing real commerce; a high implementation cost cannot demote a critical control |
| **P1** | Build the essential integrated project | Core product/stock/discovery/purchase functionality and minimum usable presentation after prerequisites |
| **P2** | Improve completeness and customer value | Valuable experience, retention, reporting and measured optimization after a dependable core |
| **P3** | Conditional or explicitly outside current scope | Start only with a demonstrated need, reliable data, operational support and a separately scoped estimate |

Ratings inform judgment; there is no artificial weighted total that can let visual impact outvote security or a missing dependency. Rows within a level form a practical work sequence, with related capabilities grouped. The dependency column overrides row order: a P0 commerce control may need a P1 data capability first. That does not permit unsafe interim behavior; contain/disable that flow until its prerequisites are ready.

`P0–P3` here are priority labels. `P1-03`, `P2-07`, etc. are **existing roadmap task IDs**, whose prefix indicates a roadmap phase, not this document's priority.

## PLAN

### P0 — Correctness, security and release prerequisites

| ID | Future capability / scope | Business Value | Technical Complexity | Demo Impact | Project Score Impact | Dependency / rationale and source |
| --- | --- | --- | --- | --- | --- | --- |
| F01 | Verified implementation/data baseline and release scope | 5 | 2 | 2 | 4 | First identify real source/build/data/provider access; R P1-01, A, C |
| F02 | Source/credential containment and safe secret handling | 5 | 3 | 2 | 5 | F01; remove documented source exposure and rotate exposed credentials; R P1-02, A, D |
| F03 | Verified authentication, refresh, recovery, logout and session revocation | 5 | 5 | 4 | 5 | F01; fix signature/purpose/cookie/retry behavior before private features; R P1-03, A |
| F04 | Ownership, admin authorization, safe user projections and privileged-account safeguards | 5 | 4 | 4 | 5 | F03; includes initial admin provisioning and private order/report access; R P1-04, D |
| F05 | Validated API contracts, completed error paths, bounded input and abuse controls | 5 | 3 | 3 | 5 | F03/F04 for private requests; reject invalid quantities/operators and avoid hanging handlers; R P1-05, S |
| F06 | Safe product HTML, uploads and inactive AI/API surfaces | 5 | 3 | 3 | 4 | F02/F04/F05; prevent unsafe content and unrestricted upload/resource abuse; R P1-02, A, P |
| F07 | Reproducible CI build, protected staging, deployment/readiness and rollback | 5 | 3 | 3 | 5 | F01; deploy current source with safe environment/callback configuration; R P1-06 |
| F08 | Database/media backup, restore rehearsal and recovery controls | 5 | 3 | 2 | 4 | F07; required before migration, not a screenshot-only backup claim; R P1-07, D |
| F09 | Minimal operational alerts, event definitions and data-use/consent controls | 5 | 3 | 3 | 4 | F04/F07; detect failures before growth; analytics depth comes later; R P1-08, N |
| F10 | Approved commerce policies, recipient rules and acceptance/revenue definitions | 5 | 2 | 3 | 4 | F01 plus business owner; truthful demo/live promises and enabled payment scope; R P1-09, G |
| F11 | Versioned schema evolution, safe mappings and legacy history preservation | 5 | 5 | 3 | 5 | F08, F19–F24; no fabricated old variants, dates, paid evidence or stock; R P2-02, P, D |
| F12 | Authoritative cart prices, offer identity, quantity and ownership | 5 | 4 | 5 | 5 | F03–F05, F19–F22; client display values cannot set payable totals; R P2-05 |
| F13 | Durable order snapshots, idempotent acceptance and separate lifecycle/settlement facts | 5 | 5 | 5 | 5 | F12/F16; exact order outcome survives retries and catalog edits; R P2-06, D |
| F14 | Verified VNPay/MoMo attempts, receipt deduplication and reconciliation | 5 | 5 | 5 | 5 | F02/F07/F13; contain current unsafe callbacks immediately, enable each provider only after verification; R P2-07, D |
| F15 | Retained cancellation, refund reservations/ledger and exceptional-payment handling | 5 | 5 | 4 | 5 | F13/F14/F16; no destructive history deletion, excess collection discarded or double refund; R P2-08, D |
| F16 | Atomic stock/order guards, reservation expiry, idempotent movement and reconciliation | 5 | 5 | 5 | 5 | F19/F22 plus verified transaction support; last-unit and late-payment races need a defined outcome; R P2-04/P2-06/P2-12, P, D |
| F17 | Durable business events and post-commit notification delivery/retries | 5 | 4 | 4 | 5 | F13/F14/F09; accepted order survives failed email; consumers handle repeated delivery; R P2-09, D |
| F18 | Critical security, migration and commerce regression/pilot acceptance | 5 | 4 | 5 | 5 | Verify relevant F02–F17 and core catalog/stock dependencies; includes restore, duplicate callbacks, last-unit, COD and refund cases; R P1-10/P2-12 |

P0 is not a claim that the project already needs every enterprise control. It targets documented exposure, correctness failures and the minimum evidence needed to use the new design safely. A closed synthetic university demo can use sandbox payments and clearly labeled sample stock; it must not present them as verified real commerce.

### P1 — Essential integrated product and demonstration

| ID | Future capability / scope | Business Value | Technical Complexity | Demo Impact | Project Score Impact | Dependency / rationale and source |
| --- | --- | --- | --- | --- | --- | --- |
| F19 | Product/variant separation, stable SKU and explicit money/publication rules | 5 | 4 | 5 | 5 | F05/F10; central dependency for accurate purchases and all offer-aware discovery; R P2-01, P, D |
| F20 | Versioned size charts, product-specific options and verified fit mapping | 5 | 3 | 5 | 5 | F19 and real supplier data; no global numeric-size equivalence; P, D, R P2-01/P2-11 |
| F21 | Canonical colors, supplier colorways and same-offer identity | 4 | 3 | 5 | 5 | F19; preserve commercial color identity and accessible labels; P, D |
| F22 | Single-location balances, opening stock, movements and adjustment workflow | 5 | 4 | 5 | 5 | F19, verified opening count; use F16 before claiming safe stock acceptance; R P2-04, P, D |
| F23 | Maintained category hierarchy, activities and unisex classification | 4 | 3 | 5 | 5 | F19; cycle-safe populated categories unlock intent shopping; R P3-01, P, D |
| F24 | Canonical brand/line hierarchy and alias mapping | 4 | 2 | 4 | 4 | F19; reliable brand filtering and multi-brand identity; P, D, R P2-01/P3-01 |
| F25 | Product/colorway gallery, ready assets and safe retained media | 4 | 3 | 5 | 4 | F06/F19/F21; valid hero, ordering, image dimensions and replacement/history safety; P, D |
| F26 | Catalog admin for variants, attributes, publication and valid content | 5 | 4 | 5 | 5 | F04/F19–F25; staff maintain sellable offers without editing database records manually; R P2-03 |
| F27 | Structured catalog import preview, mappings and duplicate/invalid-row handling | 4 | 3 | 4 | 5 | F19–F26/F11; safe JSON/CSV/feed ingestion before autonomous collection; R P2-03, P, D |
| F28 | Server-side bounded catalog queries, projections, pagination and measured indexes | 5 | 3 | 4 | 5 | F19/F22–F24/F05; replace full-collection client processing; R P3-02, S, D |
| F29 | Vietnamese keyword normalization, exact SKU and deterministic relevance | 4 | 3 | 5 | 5 | F28; one search contract rather than disconnected regex/client paths; R P3-03, S |
| F30 | Same-variant size/color/price/stock filtering and distinct-product facets | 5 | 4 | 5 | 5 | F20–F24/F28; red 40 plus blue 42 cannot match red 42; R P3-04, S |
| F31 | Shareable filter/sort URLs, stable pagination and back-navigation state | 4 | 2 | 5 | 4 | F29/F30; prevent lost search context; R P3-04, S |
| F32 | Functional PDP: real variants, available sizes, factual fit/material data and add-to-cart feedback | 5 | 3 | 5 | 5 | F19–F25/F12; use current pages before cosmetic redesign; R P2-11/P4-04 |
| F33 | Cart line merging, quantity/size edits and explicit price/stock conflicts | 5 | 3 | 5 | 5 | F12/F16; usable correction of actual variant choices; R P2-05/P4-05 |
| F34 | Complete recipient/address/notes capture and exact-order pending/failure/success UX | 5 | 4 | 5 | 5 | F13/F14; persist intended data and recover from failed payment without false success; R P4-05/P2-06 |
| F35 | Basic fulfillment, shipment references/order timeline and verified COD collection | 5 | 4 | 5 | 5 | F13/F15/F16; delivery and collected funds remain distinct; R P2-08/P4-07 |
| F36 | Correct current revenue totals and financial status labels | 5 | 3 | 4 | 5 | F13–F15/F35; fix omitted unisex and faulty accumulation before rich dashboards; R P2-11/P6-02, A |
| F37 | Core mobile/keyboard usability, accessible controls, form errors and journey checks | 5 | 3 | 5 | 5 | Core flows available; fixes can proceed incrementally, not wait for visual polish; R P4-10 |
| F38 | Consistent Urban Sole naming, truthful size/shipping/demo copy and real contacts | 4 | 1 | 4 | 4 | F10; quick win, without asserting unfinished capabilities; G, R P4-09 |
| F39 | Reliable core admin task feedback, audit visibility and order exceptions | 5 | 3 | 4 | 5 | F04/F15/F22/F26; no stale post-mutation lists or ambiguous delivery controls; R P4-08 |
| F40 | Discovery relevance/URL/facet/direct-link acceptance fixtures | 4 | 3 | 4 | 5 | F28–F31; demonstrate correctness beyond attractive result cards; R P3-08, S |

P1 completes a defensible product demonstration. Product/stock prerequisites needed by P0 purchase controls are built before those controls can pass acceptance. This dependency does not make business-domain design less important than security.

### P2 — Valuable completeness and measured improvement

| ID | Future capability / scope | Business Value | Technical Complexity | Demo Impact | Project Score Impact | Dependency / rationale and source |
| --- | --- | --- | --- | --- | --- | --- |
| F41 | Small shared design system and coherent page layouts | 3 | 3 | 5 | 4 | Reuse working components; core F37 accessibility is not deferred; R P4-01 |
| F42 | Intentional homepage/brand collections and compact campaign scheduling | 3 | 3 | 5 | 4 | F23–F26/F41; curate a small catalog before building a general CMS; R P4-02, G |
| F43 | Grouped navigation, breadcrumbs, service links and useful category content | 4 | 2 | 5 | 4 | F23/F24/F30; small accessible groups before a large mega menu; R P3-07/P4-03 |
| F44 | Bounded prefix suggestions, examples, selected-filter clarity and no-result recovery | 4 | 3 | 5 | 4 | F29/F30; no claimed fuzzy capability; R P3-05, S |
| F45 | Editable profile/address book and authenticated password-change convenience | 3 | 3 | 4 | 4 | F03/F04; critical recovery already P0; R P4-07, G/A |
| F46 | Guest cart/checkout, safe merge and explicit account association | 4 | 4 | 5 | 4 | F03/F04/F12–F16/F34; guest credential/claim ownership must be verified; R P4-06, D |
| F47 | Wishlist and saved-item continuity | 3 | 2 | 4 | 3 | F04/F19; owned saves and current public eligibility; R P4-07/P5-03 |
| F48 | Verified-purchase reviews, moderation and consistent rating summaries | 3 | 4 | 5 | 4 | F04/F13/F35; genuine eligible purchases, no fake social proof; P, D, G |
| F49 | Customer return/support request self-service and status | 4 | 4 | 4 | 4 | F15/F35 plus real operations policy; financial refund and restock remain distinct; R P4-07, G |
| F50 | Delivery/help/returns pages, branded communications and preference UI | 4 | 2 | 4 | 4 | F10/F17; public promises match supported operations; R P4-09 |
| F51 | Promotions/coupons, validated sale comparison and shipping/discount allocation | 4 | 4 | 5 | 4 | F12/F13/F15/F10; basic correct totals/shipping policy already P0; R P2-10 |
| F52 | Vietnamese SEO metadata, sitemap, canonicals, missing-page/redirect and structured publishing | 4 | 3 | 3 | 4 | F19/F23/F28/F07; preserve useful URLs and product facts; R P3-06 |
| F53 | Similar Products from activity/category/style/price attributes | 3 | 3 | 5 | 4 | F19–F24/F28 and eligibility validation; replace slug regex; N, R P5-02 |
| F54 | Same Brand recommendations | 3 | 2 | 4 | 3 | F24/F28; preserve brand meaning and offer constraints; N, R P5-02 |
| F55 | Same Category recommendations | 3 | 2 | 4 | 3 | F23/F28; disclose broader fallback rather than silently change meaning; N, R P5-02 |
| F56 | Recently Viewed, session-first with clear/reset controls | 3 | 2 | 4 | 3 | Public card lookup; consent/settings before persistent/account history; N, R P5-03 |
| F57 | Explicit preferences and simple explainable personal discovery | 3 | 3 | 4 | 4 | F04/F09/F45/F53–F56; opt-out/cold-start behavior; learned ranking is F68; N, R P5-03 |
| F58 | Recommendation input quality, placements, safe reasons and exposure attribution | 3 | 3 | 4 | 4 | F09/F53–F57; stock freshness, private contexts and visible impressions; R P5-01/P5-04, N |
| F59 | Recommendation relevance/holdout evaluation and evidence gates | 3 | 3 | 3 | 5 | F58; clicks are not incremental sales, sparse data can remain inconclusive; R P5-05 |
| F60 | Reconciled analytics and richer operations/revenue dashboards/exports | 4 | 4 | 5 | 5 | F09/F13–F15/F36; date/device/channel analysis and net collected revenue; R P6-01/P6-02 |
| F61 | Funnel diagnostics and controlled experimentation practice | 4 | 3 | 3 | 4 | F60 and sufficient observations; no invented statistical certainty; R P6-03 |
| F62 | Measured frontend loading/request/image/font optimization | 4 | 3 | 4 | 4 | F07/F09/F37; eliminate evidenced duplicate work and enforce budgets; R P6-04 |
| F63 | Backend load, query-plan, outage/retry and recovery validation | 4 | 4 | 3 | 5 | F16/F18/F28; raise proven critical failure to P0, do not wait for phase number; R P6-05 |
| F64 | Actual indexation, organic-category and catalog-quality review | 3 | 2 | 2 | 3 | F52/F60; measure intended pages rather than assume rankings; R P6-06 |
| F65 | Operational handover, incident drills, runbooks and owner assignment | 4 | 3 | 3 | 4 | F60–F64; essential basic rollback/restore already P0; R P6-07 |
| F66 | Scoped debt reduction: duplicate fetching, unused code/dependencies and async/error consistency | 3 | 2 | 2 | 4 | Touch relevant modules only; fix critical error paths under F05 immediately; A/C, R P6-04 |

P2 does not make a feature dispensable in the complete roadmap. It identifies what follows the safe core when time is constrained. Shipping/totals correctness, privacy, accessibility and honest labels remain mandatory even if coupons, a visual redesign or advanced reports are postponed.

### P3 — Conditional, expanded scope or assessed deferral

These scores assess current fit, not the maximum theoretical value at enterprise scale. Each row needs a new evidence/scope decision before implementation.

| ID | Future capability / scope | Business Value | Technical Complexity | Demo Impact | Project Score Impact | Evidence gate / scope boundary and source |
| --- | --- | --- | --- | --- | --- | --- |
| F67 | Frequently Bought Together based on retained co-purchase evidence | 2 | 4 | 4 | 4 | F13–F15/F59; qualified real baskets and sufficient support; otherwise hide, never fake pairs; N |
| F68 | Behavioral/learned personalization, collaborative filtering or embeddings | 2 | 5 | 5 | 4 | F59 proves simple baseline insufficient; consented clean data and adequate traffic; R P5-06, N |
| F69 | Loyalty benefits, rewards ledger and later tiers | 2 | 4 | 4 | 3 | Actual repeat demand, margin and operational support; R P5-07, G |
| F70 | Dedicated fuzzy/semantic search or advanced autocomplete engine | 2 | 5 | 5 | 4 | F29/F44/F63 reveal unmet query quality/latency; verify language and cost; S, R P6-08 |
| F71 | Materialized offer index, durable reindexing or fixed-result search snapshots | 2 | 4 | 3 | 4 | Actual source-query/snapshot need; preserve same-offer/distinct-product/freshness semantics; S, D |
| F72 | Query caching, shared object delivery/CDN and separated background workers | 2 | 4 | 3 | 3 | Measured demand beyond initial durable uploads/application jobs; basic persistence is not deferred; R P6-08, P/D/S |
| F73 | Multiple stock locations, allocation, store pickup and automated carrier integration | 1 | 5 | 5 | 3 | Business actually operates locations/providers; basic single-location tracking remains F22/F35; G/R/P/D |
| F74 | Partial fulfillment/line-level shipment or advanced return allocation | 2 | 5 | 4 | 4 | Actual partial-shipment need; evolve reservations/lines before enabling; P, D |
| F75 | Additional sellable dimensions such as width/material | 2 | 4 | 4 | 3 | Sourced offers require them; explicitly migrate variant identity/uniqueness; P, D |
| F76 | Native app, installable/offline shopping and service-worker flows | 1 | 5 | 5 | 3 | Proven mobile-web limitation and maintenance capacity; responsive web first; A/G/R |
| F77 | Additional markets, languages/currencies, broader apparel and external tax automation | 1 | 5 | 4 | 3 | Approved business scope and verified commercial data; VND correctness is F19/F12, not optional; A/G/R/D |
| F78 | Marketplace sellers, ERP integration and enterprise admin/permission tooling | 1 | 5 | 4 | 3 | Actual staff/integration/marketplace need; current admin boundaries remain F04/F39; G/R |
| F79 | General-purpose CMS and large managed mega menu | 2 | 4 | 5 | 3 | Catalog/content depth exceeds small curation and grouped links; G/R |
| F80 | Reactivated AI shopping assistant or conversational recommendation agent | 2 | 5 | 5 | 3 | Verified relevance, grounded data, content safety, quotas and cost; existing API containment is F02/F06; A/G/R/N |
| F81 | Autonomous AI catalog collection/enrichment and last-resort scraping | 2 | 5 | 4 | 3 | Structured API/feed/JSON/CSV first; reviewed mapping/provenance, duplicates and asset handling; instructions, P/G |
| F82 | Review photos, helpful votes, anonymous reviews or generated review summaries | 1 | 4 | 4 | 2 | Genuine review volume/moderation need after F48; do not invent evidence; P |
| F83 | Social/customer OAuth sign-in | 2 | 4 | 4 | 3 | Verified customer need and provider/privacy scope; Gmail delivery OAuth is not customer sign-in; A |
| F84 | Additional customer activation/MFA/remember-me product options | 2 | 4 | 3 | 3 | Explicit requirements; privileged safeguards, verified account claims and safe session handling stay P0; A, R P1-04 |
| F85 | Wallet/balance features suggested by the unsupported profile `surplus` display | 1 | 5 | 4 | 2 | No established product requirement; remove misleading display through F38 rather than create a wallet to justify it; A |
| F86 | Customer-facing real-time Socket.IO business features | 1 | 4 | 4 | 2 | A defined real-time problem; initialized transport alone is not demand; A |
| F87 | Framework rewrite, microservices, sharding or new generic infrastructure layers | 1 | 5 | 2 | 2 | Not a feature requirement; only a justified measured architectural limit can open scoped work; instructions, A/G/R/P/D |

F82 and F87 deliberately retain exclusions/architectural options mentioned in the documents so they are not silently promoted into requirements. F83–F86 cover reported absences/retained surfaces, not approved commitments. The opportunity to use an advanced technology is not, by itself, project-score evidence.

### Full roadmap traceability

Every existing roadmap task is mapped below. A task may span multiple priority levels: deliver its integrity-critical minimum first, then its experience/conditional scope. These splits do not add a second copy of the same task or permit summing the roadmap estimate once per feature row.

| Roadmap task | Priority-register coverage |
| --- | --- |
| P1-01 | F01 |
| P1-02 | F02, F06 |
| P1-03 | F03 |
| P1-04 | F04 |
| P1-05 | F05 |
| P1-06 | F07 |
| P1-07 | F08 |
| P1-08 | F09 |
| P1-09 | F10 |
| P1-10 | F18 |
| P2-01 | F19, F20, F21, F23, F24 |
| P2-02 | F11 |
| P2-03 | F25, F26, F27 |
| P2-04 | F22, F16 |
| P2-05 | F12, F33 |
| P2-06 | F13, F16 |
| P2-07 | F14 |
| P2-08 | F15, F35 |
| P2-09 | F17, F50 |
| P2-10 | F10, F12, F51 |
| P2-11 | F32, F36, F39 |
| P2-12 | F18 |
| P3-01 | F23, F24 |
| P3-02 | F28 |
| P3-03 | F29 |
| P3-04 | F30, F31 |
| P3-05 | F44 |
| P3-06 | F52 |
| P3-07 | F43 |
| P3-08 | F40 |
| P4-01 | F41 |
| P4-02 | F42 |
| P4-03 | F43, F31, F37, F41 |
| P4-04 | F32, F41 |
| P4-05 | F33, F34, F41 |
| P4-06 | F46 |
| P4-07 | F35, F45, F47, F49 |
| P4-08 | F39, F41 |
| P4-09 | F38, F50, F09 |
| P4-10 | F37 |
| P5-01 | F58 |
| P5-02 | F53, F54, F55 |
| P5-03 | F47, F56, F57 |
| P5-04 | F58 |
| P5-05 | F59 |
| P5-06 | F68 |
| P5-07 | F69 |
| P6-01 | F60 |
| P6-02 | F36, F60 |
| P6-03 | F61 |
| P6-04 | F62, F66 |
| P6-05 | F63 |
| P6-06 | F64 |
| P6-07 | F65 |
| P6-08 | F70, F71, F72; only one measured intervention within its original estimate |

### Coverage of design extensions and gap-only options

- **Product evolution:** products/SKU, charts, colors, balances/reservations/movements, category/brand hierarchy, gallery, reviews and targeted query indexes map to F19–F30, F16/F11, F25 and F48. Later option dimensions/partial fulfillment map to F75/F74.
- **Database redesign:** users/guest ownership, immutable orders, attempts/receipts, refunds, durable event delivery, validation/indexes, retention and safe cutover map to F03/F04/F11–F18, F19/F22/F28 and F46. Bounded embedding and snapshots are requirements within those capabilities, not extra independent features.
- **Search design:** exact SKU/Vietnamese matching, same-offer filters, self-excluding distinct-product facets, URLs/cursors, bounded APIs/suggestions and error contracts map to F05/F28–F31/F40/F44. Materialized projections, specialized search and fixed-result snapshots remain F70/F71.
- **Recommendation design:** Similar, Same Brand, Same Category, Recently Viewed and simple personal preferences are F53–F57; private serving/events/placement controls and evaluation are F58/F59. FBT is F67 and learned personalization is F68, with their separate evidence gates.
- **Gap/current-state analysis:** homepage, grouped navigation, account/guest/wishlist, service trust, review/return convenience, SEO and analytic/operational improvements are represented across P1/P2. Full enterprise breadth, additional channels and inferred-but-unrequested features stay P3.

This coverage is scoped to the documents present on the assessment date. New requirements need a new row or an explicit amendment to an existing row; they should not be hidden inside a similarly named task.

### Recommended implementation sequence

1. **Establish and contain:** F01–F10, with F18 checks introduced alongside repairs. Close source/auth/payment exposure or keep affected flows disabled; prepare real data and recovery before migration.
2. **Build commercial truth:** F19–F27 with F11, then F12/F16/F13/F14/F15/F17 and commerce acceptance. Size/color/stock, retries and exact-order outcomes form the strongest integrated technical demo.
3. **Demonstrate discovery and completion:** F28–F40. Show a real matching variant filter, SKU search, cart correction, trustworthy sandbox/COD outcome and correct admin state. Sandbox evidence remains labeled sandbox.
4. **Choose P2 features according to remaining time and rubric:** useful early choices are F43/F44, F53–F56 and a small F60 dashboard, once their prerequisites exist. Use F41/F42 for coherence rather than a visual-only rewrite. Reviews are valuable only with honest verified-purchase/moderation evidence.
5. **Measure before expanding:** F58–F65. Consider P3 only after the documented trigger is satisfied; a university submission does not need every enterprise extension to be complete.

Small honest copy/accessibility fixes can proceed early in parallel. The sequence is not permission to delay an active security issue, silently ignore stock rules during a demo, or label synthetic recommendation data as real customer evidence.

### Demo and project-score evidence

| Demonstration | Evidence to show | Relevant priorities |
| --- | --- | --- |
| Variant and stock correctness | Change color/size, show actual SKU and matching availability; last-unit race has one accepted outcome | F19–F22, F16, F32 |
| Search/filter correctness | Exact SKU and accented/unaccented query; red size 40 plus blue size 42 does not match red size 42; counts/URLs remain coherent | F28–F31/F40 |
| Complete purchase | Authoritative totals, correct recipient, exact order reference, retry-safe sandbox confirmation or COD acceptance, retained cancellation/refund state | F12–F18/F33–F35 |
| Authorization and operations | Customer cannot access another order/admin action; stock/order corrections have audit context; collected funds differ from unpaid COD | F03/F04/F22/F36/F39 |
| Safe recommendations | Explainable in-stock alternatives and real recent-view history; absent evidence hides FBT instead of inventing it | F53–F59/F67 |
| Engineering maturity | Targeted tests, repeatable build, restore/reconciliation rehearsal, known evidence limits and documented decisions | F07/F08/F11/F18/F40/F63 |

Use controlled test accounts and labeled synthetic fixtures without real personal data. Prefer a small repeatable set of acceptance cases over feature count alone. No numerical academic improvement is guaranteed; adjust scope once the actual marking rubric, deadline and team capacity are known.

## IMPLEMENTATION

Only `docs/implementation-priority.md` is created. No application code, source configuration, database, previous document, task estimate or feature status is changed. No P0 repair or P1 feature is claimed complete by writing this register.

## RESULT

The register assigns four explicit ratings and P0–P3 priority to 87 deduplicated capabilities, maps every one of the 55 roadmap tasks, and separates core delivery from conditional/unsupported expansion. It preserves the documents' critical dependency chain while making demo and project-assessment considerations visible.

## NEXT_STEP

Use F01 to confirm the real baseline and select the first bounded P0 repair. Then scope the variant/stock purchase slice with its acceptance evidence. Confirm the assessment rubric before trading away functional or security quality for additional demonstration breadth.
