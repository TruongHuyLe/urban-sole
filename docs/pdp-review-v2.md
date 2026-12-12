# Urban Sole — PDP Fix Review v2

Review date: 10 November 2026 (Asia/Saigon). Review only; no application fixes applied.

## CURRENT_SCOPE

Review the PDP-01, PDP-02 and PDP-03 regression fixes, including the cart API, optional cart/order metadata, cart display and account order display needed by the restored purchasing path. Inventory, search and recommendation implementations are outside the change scope; their existing regression tests were run for compatibility.

**Verdict: PDP-02 and PDP-03 are verified fixed. PDP-01 restores adding eligible variants to cart, but the purchasing integration cannot receive an unconditional safety sign-off. A new P1 cart identity collision across cart lifecycles is reproducible against the existing VNPay callback.**

The automated suites pass. Those suites do not cover the failing delete/recreate/payment-callback sequence. Legacy catalog display remains compatible; legacy records without verified offers remain intentionally unavailable for purchase. PDP-04 remains open and outside the preceding fix scope.

## FILES_USED

The review followed [.codex/instructions.md](../.codex/instructions.md), read the bounded fix surface and its direct consumers, and did not rescan the entire project. The original `docs/pdp-review.md` is absent from the workspace at review time; the original report was consulted from its existing `F:/Download/pdp-review.md` copy and the preceding task context. This review does not recreate or modify that external copy. `.codex/ui-rules.md` is also absent; no assumptions are made about its contents.

### Fix surface reviewed

| File | Relevant change |
| --- | --- |
| [DetailProducts.js](../client/src/Pages/DetailProducts.js) | Canonical IDs, conditional purchase controls, authenticated cart request, pending/error/success feedback |
| [DetailProducts.module.scss](../client/src/Styles/DetailProducts.module.scss) | SKU wrapping, purchase control and cart feedback styling |
| [DetailProducts.test.js](../client/src/Pages/DetailProducts.test.js) | Existing interaction coverage plus purchasing and uppercase-ID regression cases |
| [Provider.js](../client/src/store/Provider.js) | Exposes the cart state setter for successful cart responses |
| [Cart.js](../client/src/Pages/Cart.js) | Exact size label and optional color display |
| [InfoUser.js](../client/src/Pages/InfoUser.js) | Exact order size/color labels with historical numeric-size fallback |
| [cart.js](../server/src/services/cart.js) | New trusted variant/cart service, stock checks and concurrent-update handling |
| [catalog.js](../server/src/services/catalog.js) | Enables purchasing for verified in-stock v2 offers |
| [ModelCart.js](../server/src/models/ModelCart.js) | Optional product/variant/SKU/size/color fields |
| [ModelPayment.js](../server/src/models/ModelPayment.js) | Optional snapshot identity and labels |
| [ControllerCart.js](../server/src/controllers/ControllerCart.js) | New add-item controller; existing legacy add route retained |
| [ControllerPayments.js](../server/src/controllers/ControllerPayments.js) | Optional metadata copied in existing order mappings; existing VNPay callback examined as a direct integration dependency |
| [RoutesCart.js](../server/src/routes/RoutesCart.js) | JWT-protected POST `/api/cart/items` |
| [routes/index.js](../server/src/routes/index.js) | Mounts the new endpoint |
| [cart-pdp.test.js](../server/test/cart-pdp.test.js) | Validation, ownership, cart concurrency and compatibility checks |
| [catalog.test.js](../server/test/catalog.test.js) | Product contract and purchase eligibility checks |
| [CATALOG.md](../server/CATALOG.md) | Documents the bounded purchasing contract and remaining limitations |

Direct supporting context included existing JWT middleware, Axios behavior, search eligibility, inventory balance reads, product/media data, the local legacy import dataset and relevant backend regression tests. Ponytail's minimal-change guidance and browser/accessibility review workflows were used; no simplification or refactoring was performed.

The previous task's recorded change boundary is used rather than treating all pre-existing uncommitted repository changes as PDP fixes.

## ANALYSIS

### 1. New confirmed finding

#### PDP-V2-01 — Recreated carts reuse an old payment identity

**Priority: P1 / High. Status: open. Attribution: new cart identity policy interacting with the existing payment handler.**

**Locations:** [cart creation](../server/src/services/cart.js#L65), [VNPay transaction reference](../server/src/controllers/ControllerPayments.js#L116), [callback lookup and order creation](../server/src/controllers/ControllerPayments.js#L128).

The new service creates an absent cart with `_id: user._id`. This prevents two concurrent first additions through this service from creating separate carts, but also gives every replacement cart for that account the same ID after deletion. Existing VNPay requests use the cart ID as their transaction reference/order information. The existing success callback looks up the current cart using that ID, snapshots its current contents and total into a paid order, then deletes it.

A delayed or repeated callback referring to a deleted cart can consequently resolve to a replacement cart. This is a cross-lifecycle identity collision, not an ordinary simultaneous-add race.

**Reproduction on disposable MongoDB using actual application services and the actual callback handler:**

1. Add one eligible variant through `addItem`; retain cart A's ID. Its quantity is 1 and total is VND 2,400,000.
2. Delete cart A, representing an ended cart lifecycle.
3. Add quantity 2 of the same eligible variant. The service creates cart B with total VND 4,800,000 and the same ID as A.
4. Invoke `checkPaymentVnpay` with success response code `00` and the retained old cart ID in `vnp_OrderInfo`.
5. Observe the handler creating a paid order from B's quantity and total, deleting B and issuing its success redirect.

| Observation | Result |
| --- | --- |
| Cart A ID equals replacement cart B ID | `true` |
| Original cart quantity / total | 1 / VND 2,400,000 |
| Replacement cart quantity / total | 2 / VND 4,800,000 |
| Paid order saved by old-reference callback | Quantity 2 / VND 4,800,000 |
| Carts remaining for the fixture buyer | 0 |
| Email function | Mocked; called once |
| Success redirect | Issued |

**Business impact:** a callback for an earlier purchase can consume the shopper's later cart and record different items/quantities or a larger total as paid. A successful add-to-cart response alone does not establish a safe downstream purchasing journey.

**Attribution boundary:** the callback's existing lack of robust payment verification and its reliance on a mutable cart are inherited weaknesses. This review does not attribute those implementations to the PDP fixes. Reusing the account ID for successive carts is new and makes old references identify a different cart lifecycle. The probe does not establish a real bank settlement, a signed gateway exchange or an actual customer incident.

No gateway request, real email, configured database write or production payment was performed. No source change was made to reproduce the issue. The callback was invoked directly with a synthetic request; only email delivery was stubbed.

**Coverage gap:** the new tests cover concurrent first additions and metadata preservation, but not cart deletion/recreation or payment references surviving that boundary. The passing tests therefore do not contradict this finding.

### 2. Status of original findings

| Original ID | Status | Evidence and qualification |
| --- | --- | --- |
| PDP-01 — No purchase path | **Partially resolved; safety sign-off blocked by PDP-V2-01** | A verified in-stock v2 size enables the CTA. Browser addition succeeds and updates the cart badge; the cart displays the exact size/color. Unknown legacy offers remain blocked by design. End-to-end payment safety is not established. |
| PDP-02 — Uppercase ObjectId loader | **Fixed in tested cases** | Route ID, response comparison and selection parameters are normalized to lowercase. The uppercase 24-character fixture URL loads a heading with `aria-busy="false"`; the React regression test passes. |
| PDP-03 — Mobile SKU overflow | **Fixed in tested cases** | The full 64-character SKU wraps at a 375 px iframe viewport. Document client width and scroll width both measure 360 px, with the remaining viewport width occupied by the scrollbar. No SKU truncation is required. |
| PDP-04 — Search eligibility suppresses PDP offers | **Open; intentionally outside fix scope** | V2 fixtures missing a canonical brand mapping or publication timestamp still return a product with no colorways, no price, unknown availability and disabled purchasing, despite otherwise valid variant/stock data. |

PDP-01's conditional restoration is materially better than the universally disabled page. It does not restore buying for the entire old catalog. All 20 copied legacy records remain read-only because their offer/stock identity is unverified; no sizes or inventory are fabricated.

### 3. Review of the restored add-to-cart boundary

**Verified positive behavior:**

- The PDP sends only product ID, variant ID and quantity to POST `/api/cart/items`; it does not supply price, owner identity, labels or stock authority.
- JWT middleware and the account lookup determine ownership. Missing/invalid authentication and body-injected authoritative fields are rejected in backend tests.
- The service derives current offer price and exact product/variant/SKU/size/color identity, rechecks available quantity, and rejects unavailable, mismatched or held offers.
- Existing quantity for that variant participates in the stock check. Quantity, line count and total are bounded; integer money calculations are checked.
- Concurrent additions through this service are covered. Existing-cart updates compare observed version, products and total before writing. The first-creation policy nevertheless has the lifecycle defect above.
- Unknown legacy offers remain non-purchasable. Unrelated legacy cart lines remain present and the mixed total is recalculated. Ambiguous duplicate carts or conflicting unmapped lines are refused rather than silently rewritten.
- The frontend blocks duplicate clicks while the request is in flight, displays login/availability errors and distinguishes uncertain transport failure from confirmed success. Tests cover successful addition and 401/409 handling.
- A successful response updates shared cart state when its owner matches the current account. The isolated browser showed a cart badge of 1 and the expected cart line after navigation.

**Boundaries that remain:**

- Stock is read for eligibility; adding to cart neither reserves nor deducts it. The tests confirm unchanged inventory. This is the authorized regression-fix boundary, not a newly implemented stock lifecycle.
- The existing `/api/addtocart` endpoint remains available and unchanged. The new trusted endpoint does not establish equivalent security for every legacy cart writer or for checkout.
- There is no demonstrated exactly-once guarantee across a lost response and a user retry. The UI advises inspecting the cart after an uncertain failure; UI double-click protection is narrower than request idempotency.
- The verified currency/price path is the existing application flow. Broader multi-currency, settlement and fulfillment behavior was not reviewed or added.

### 4. Legacy and snapshot compatibility

The isolated fixture run copied 20 local legacy catalog records into disposable MongoDB. All 20 preserved their stored name, display price and expected image count in product-detail responses. They continued to report unknown stock, no invented options and disabled purchase eligibility. This validates the copied dataset, not every record in a deployed database.

Cart and payment models add optional fields, so old records are not required to contain variant metadata. The cart and account displays use `sizeLabel || size` and display color only when supplied. New labels such as `EU 40` remain visible while historical numeric size values retain a fallback.

Existing order mapping branches copy the optional metadata; the VNPay callback snapshots the cart products directly. Schema-level snapshot preservation and source-level mappings were checked. Real MoMo/VNPay settlement, full checkout and historical account rendering were not completed as end-to-end browser tests.

### 5. Runtime, mobile and accessibility

| Area | Review result |
| --- | --- |
| Uppercase product route | Product heading `Review Samba OG` rendered; loading state ended normally |
| Eligible size selection | CTA enabled for in-stock `EU 40`; unavailable `EU 42` remained disabled |
| Browser add/cart integration | Success status, badge 1, cart product, `EU 40` and `Cloud White / Core Black` observed |
| 375 × 812 CSS-pixel viewport | Full 64-character SKU visible; client width equals scroll width at 360 px; no horizontal document overflow before or after success feedback |
| 812 × 375 CSS-pixel viewport | Selected 64-character SKU retained; client width and scroll width both 797 px |
| Responsive method | Same-origin iframe with exact CSS viewport dimensions; not physical-device or touch-emulation certification |
| Accessible controls | Native buttons, selected-state ARIA, disabled unavailable options and existing option labels retained; success uses `role="status"`, errors use `role="alert"` |
| Automated accessibility | axe-core 4.7.0 on the loaded PDP `main`, with an eligible size selected: 21 passing rules, 0 violations, `color-contrast` incomplete |
| Runtime console | No PDP exception observed in the exercised flow. Existing react-bootstrap CDN 404/MIME errors remain visible in the page shell |

The axe result is scoped to the tested PDP state and excludes the shared header/footer. Incomplete contrast results are not a contrast pass. No full screen-reader, physical mobile, cross-browser or exhaustive keyboard audit was completed in this follow-up. Shared-shell language/title/form issues from the original review were not repaired by these fixes and are not reclassified as newly introduced defects.

## PLAN

The review used the previous finding definitions, inspected each affected producer/consumer, reran targeted React and backend regression suites, built the client outside the tracked build folder, exercised the PDP/cart with disposable fixtures, and probed the newly introduced cart identity policy against the existing payment consumer.

No implementation phase was started. Acceptance remains blocked on PDP-V2-01; PDP-04 stays separately tracked as an earlier deferred finding.

## IMPLEMENTATION

Only this report is created by the review. No application source, test, package, configuration, tracked build output, inventory implementation, search implementation or recommendation implementation is changed.

Before/after SHA-256 comparison of 25 relevant source/test/documentation/dependency/build files found no changes. This is a bounded integrity check, not a claim that the repositories had no pre-existing changes.

Temporary review scripts, generated client builds and evidence files were kept outside the repository. MongoDB fixtures used disposable local replica sets rather than the configured application database. Email was mocked for the payment-consumer probe; no payment provider was contacted.

## RESULT

### Executed verification

| Check | Result | Limit |
| --- | --- | --- |
| React PDP suite | **10/10 passed** | Mocked component/network tests; not full checkout |
| Backend regression suites | **66/66 passed; zero skipped** | Existing tests omit payment/cart lifecycle collision |
| Production client build | **Exit 0; compiled with warnings** | Temporary `BUILD_PATH`; existing lint/tooling warnings remain |
| Copied legacy catalog | **20/20 preserved checked display fields** | Local import dataset only; purchase remains blocked |
| Isolated browser purchase intent | **Passed** | Eligible fixture variant, synthetic authenticated account |
| Uppercase URL and 64-character SKU | **Passed in exercised browser cases** | No claim of every browser/device combination |
| PDP automated accessibility | **0 reported violations; contrast incomplete** | Scoped main content and one selected-size state |
| Delete/recreate/old VNPay reference probe | **Reproduced P1 failure** | Direct real-handler invocation with synthetic success request and mocked email |

Commands executed:

```text
# client, with CI=true
npm.cmd test -- --watchAll=false --runInBand src/Pages/DetailProducts.test.js

# server, with the installed temporary mongodb-memory-server runner
node --test test/cart-pdp.test.js test/catalog.test.js test/recommendations.test.js test/search.test.js test/product-variant-schemas.test.js test/inventory.test.js

# client, with temporary BUILD_PATH and local fixture API/image origins
npm.cmd run build
```

Known verification noise includes React test/CRA tooling deprecations, outdated Browserslist data, existing build lint warnings and MongoDB helper connection-reset messages during teardown. These did not change the recorded successful suite/build exit statuses. Existing CDN resource errors mean the result must not be described as a completely clean browser console.

**Release assessment:** the uppercase-ID and mobile-SKU corrections meet their tested regression criteria. The conditional add-to-cart happy path works, but its new cart identity policy causes a confirmed downstream payment-consumer error. The fixes as a whole are therefore **not approved as a safe purchasing release** on this evidence.

## NEXT_STEP

Address PDP-V2-01 within the cart/payment-reference compatibility boundary and validate the delete/recreate/delayed-callback sequence before purchasing sign-off. Preserve the verified PDP-02/PDP-03 behavior and keep PDP-04 explicitly open. This report supplies review evidence only; it does not authorize or apply further implementation work.
