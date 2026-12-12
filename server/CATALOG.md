# Public product detail and PDP

GET `/api/catalog/products/:productId` returns `{ product, meta: { requestId } }` for a public product. It is additive; existing product/search/recommendation APIs remain available. Query parameters are not accepted. Responses are no-store, capped at 2 MiB, and use safe 400/404/503 errors. The main catalog mount applies the existing catalog request quota before this route.

The response includes identity, name, brand, plain-text description, gallery, colorways, current money, availability and an observation time. Images contain URL/alt/dimensions; ready colorway images precede product fallback images. The image base follows `SEARCH_MEDIA_BASE_URL` or `/uploads`. Unsafe traversal keys are omitted. Dimensions remain unknown for legacy files.

V2 colorways expose only actual active offers. Size entries carry the chart-provided label, stable size option/variant IDs, public SKU, unit money and availability. The service reuses search offer/media/inventory eligibility with `availability=any` so known unavailable choices can be displayed disabled. Missing stock remains unknown; sales holds are unavailable. Exact on-hand/reserved quantities and supplier data are not public. Product detail does not depend on an unrelated keyword-field rebuild.

Legacy products keep their stored gallery and display price. They return no fabricated colors/sizes and report unknown stock. Explicit draft/private products are hidden; unknown and private IDs share 404 behavior. No data migration or stock mutation occurs.

The React PDP now consumes this contract and `/api/recommendations/products`. It provides thumbnail/previous/next gallery controls, color-specific images, size choices, matching price/stock feedback, loading/retry/error states and related cards. Selections are represented by `colorway`/`variant` URL parameters. Color changes preserve a selected size only when its exact option exists and is available in the new colorway. Invalid/unavailable deep links are explained. Obsolete requests are aborted/ignored on navigation.

Descriptions render as text rather than executable HTML. Missing/failed images have a labeled fallback. The layout supports mobile, keyboard controls, visible focus, reduced motion and text scaling; optional recommendations can fail without hiding the product.

**Purchase boundary (PDP-01 regression fix):** verified in-stock v2 offers now enable adding to cart after an explicit available size selection. Legacy products without verified offers, unknown inventory and unavailable selections stay blocked. POST `/api/cart/items` accepts only `productId`, `variantId` and a positive bounded integer `quantity`, verifies the existing JWT/account and derives labels, image, price and cart ownership on the server. The old `/api/addtocart` contract is unchanged and is not used by the PDP.

The cart path checks current available stock including quantities already in the cart, preserves exact variant/size/color metadata, recomputes totals, and guards concurrent cart updates. It does not reserve or deduct stock, introduce inventory operations or change payment acceptance rules. Optional identity/label fields are retained by existing order snapshots and displays; historical numeric-size records remain readable. Checkout/payment verification and inventory lifecycle remain outside these regression fixes.

PDP-02 canonicalizes hexadecimal route/selection IDs so uppercase links load the same product. PDP-03 wraps the full SKU in its helper text, preserving the identifier without horizontal overflow.

Verification includes React interaction tests, catalog tests and authenticated cart tests for current server price, exact offer identity, quantity limits, owner isolation, concurrent additions and unchanged inventory. Existing backend regression tests run on disposable MongoDB replica sets. Browser checks use clearly isolated local fixture data; they do not establish live database or payment readiness. The historical `docs/pdp-review.md` records the original defects; PDP-04 is outside this fix scope.

Build verification uses a temporary `BUILD_PATH`; committed `client/build` output is preserved. No production dependency or configured database was changed. Existing payment handlers only retain optional cart identity/labels; settlement and stock behavior are unchanged. Inventory, search and recommendation implementations are unchanged.
