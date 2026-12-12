# Urban Sole — Technical Project Analysis

Analysis date: 10 November 2026 (Asia/Saigon).

This report describes the current files in `D:\urban-sole`. It documents implementation, gaps, and risks; it does not propose solutions, refactorings, or a roadmap. No application source code was changed.

## Scope and evidence

The review covered the client and server entry points, every handwritten JavaScript/JSX module under their source directories, routes, controllers, middleware, models, styles, HTML shell, package manifests and lockfiles, Dockerfiles, catalog importer, and both catalog JSON files. Uploaded assets were inventoried and catalog image references checked. The existing build was inspected through its HTML, asset sizes, and source map. Dependencies and Git object contents were not treated as application source.

`.codex/instructions.md`, `.codex/ui-rules.md`, `docs/architecture.md`, `docs/roadmap.md`, and this report's destination were empty before this review. No applicable `AGENTS.md` file was found in the project inventory. The workspace contains separate Git repositories in `client/` and `server/`, with substantial pre-existing changes; the root is not a Git repository. Findings refer to working files, rather than assuming either repository's committed revision represents the application.

Evidence labels used below:

- **Observed:** directly present in source, configuration, local data, or generated artifacts.
- **Inferred:** a consequence of those files, without a live reproduction.
- **Unverified:** requires deployment, live database, browser, provider, or traffic evidence unavailable in this review.

No live database connection, catalog import, payment request, email delivery, vulnerability exploit, dependency installation, build, or application test suite was run. Read-only Node scripts inspected JSON/source maps and instantiated Mongoose schemas without connecting to MongoDB. Performance findings are structural unless a local artifact size is explicitly given. No dependency vulnerability database was queried, and this is not a CVE audit. Credential values are intentionally omitted.

## Project overview

Urban Sole is a Vietnamese-language footwear storefront with a customer account area and an administrator dashboard. It supports catalog browsing, brand/audience/price filtering, product details and size selection, an authenticated persistent cart, shipping information entry, COD checkout, MoMo and VNPay sandbox payment initiation, order history, and basic administration.

The architecture consists of a browser-rendered React SPA, one Express HTTP application, MongoDB accessed through Mongoose, and local filesystem product images. The backend also integrates Gmail OAuth2 email delivery and a Gemini sales assistant. The chatbot API is active on the server, but its React widget is not mounted by the current application source. Socket.IO is initialized but has no application event handlers.

The footer explicitly identifies the storefront as a project/demo and its pricing and size choices as illustrative. Branding is mixed: the current storefront says Urban Sole, while some retained components and emails refer to NIKE SHOP, GLAB, NIKESHOP, or Alibarbie.

## 1. Tech stack

### Frontend

| Area | Implementation |
| --- | --- |
| Language | JavaScript and JSX; no TypeScript configuration or typed source found |
| UI runtime | React / React DOM 18.3.1 |
| Build tooling | Create React App through `react-scripts` 5.0.1 |
| Navigation | React Router DOM 6.23.1, `BrowserRouter` |
| Shared state | React Context, `useState`, and custom `useStore` hook |
| HTTP | Axios 1.7.2, shared credentialed instance |
| Styling | SCSS Modules, global CSS, Bootstrap CSS, inline styles |
| UI libraries | React Bootstrap 2.10.2; MUI 5.15.19 with Emotion |
| Icons | Font Awesome; inline SVGs in the newer header |
| Forms/editor | Handwritten stateful forms; TinyMCE React 5.0.1 for product descriptions |
| Charts | Chart.js 4.4.4, react-chartjs-2 5.2.0 |
| Carousel | react-slick 0.30.2; Slick CSS from CDN |
| Notifications/cookies | react-toastify 10.0.5; js-cookie 3.0.5 |
| Test tooling declared | Testing Library and CRA/Jest integration |

Versions above are lockfile resolutions. Package manifests generally declare caret ranges. Redux, socket.io-client, crypto-js, and jwt-decode appear in client dependencies but are not used in the current source import graph. `useDebounce` exists but has no current consumer.

### Backend and infrastructure

| Area | Implementation |
| --- | --- |
| Runtime | Node.js; Dockerfiles select Node 20, local runtime is not pinned by an engines field |
| Web framework | Express 4.19.2; CommonJS modules |
| Database | MongoDB through Mongoose 8.4.1 in lockfile (`^8.3.2` in manifest) |
| Identity | bcrypt 5.1.1; jsonwebtoken 9.0.2; jwt-decode 4.0.0 |
| Request handling | body-parser, cookie-parser, cors |
| Uploads | Multer 1.4.5-lts.1, disk storage |
| Payments | Axios + Node crypto for MoMo; vnpay 2.1.1 |
| Email | Nodemailer 6.9.13 + googleapis 137.1.0, Gmail OAuth2 |
| AI | `@google/generative-ai` 0.24.0; configured model string `gemini-1.5-flash` |
| Other | slugify; dotenv; Socket.IO 4.7.5 |
| Process command | `npm start` runs nodemon, including in the server Docker image |
| Client container | Nginx `stable-alpine`, serving an existing build directory |

`express-session`, crypto-js, and uuid are declared server dependencies without observed application use. There is no active server-side session store. Both npm lockfiles use lockfile format 3. No root package/workspace manifest, Docker Compose file, CI pipeline, or deployment orchestration configuration was found.

Primary evidence: `client/package.json`, `client/package-lock.json`, `server/package.json`, `server/package-lock.json`, and both Dockerfiles.

## 2. Frontend architecture

### Bootstrap and composition

`client/src/index.js` renders `StrictMode → Provider → BrowserRouter → Routes`. `Route/index.js` defines route objects that import page components eagerly. Pages compose their own header/footer rather than sharing a router layout. The landing page is `App.js`; it is one routed page, not the application bootstrap component.

There is no route-based `React.lazy`/Suspense boundary, central error boundary, server-side rendering, or static prerendering in the provided source. Unknown paths render the landing page through a wildcard route.

| Browser route | Page and behavior |
| --- | --- |
| `/` | `App`: catalog-driven hero, selected brand products, collection links |
| `/category` | `Category`: full-catalog browsing/filtering/sorting/pagination |
| `/category/:slug` | Same page; recognizes `giay-nam`, `giay-nu`, `giay-tre-em` |
| `/product/:id/:slug` | `DetailProducts`: detail lookup by ID, gallery, sizes, related products |
| `/cart` | Persistent cart display and item removal |
| `/payments` | Customer delivery form and payment method selection |
| `/paymentsuccess` | Displays latest order returned for current cookie identity |
| `/login`, `/register` | Account forms |
| `/forgotpassword` | Request reset email, then manually enter token/OTP/new password |
| `/info` | Profile display and customer order history |
| `/admin` | Admin shell, sidebar-selected management panels |
| `*` | Landing page fallback |

All rendered routes come from `publicRoute`, including `/admin`. A separate `privateRoute` array exists but is unused by the bootstrap. Admin access is checked in an effect after the admin page starts rendering; the page redirects home if `/api/admin` fails. This is UI gating, distinct from backend authorization.

### State and network boundaries

`store/Provider.js` owns `dataUser`, `dataCart`, and `getCart`. On first mount it reads the JavaScript-visible `logged` cookie. If its value is `1`, it fetches `/api/auth` and `/api/cart`. Pages also perform their own overlapping requests, so the provider is not a complete cache or query layer. It does not expose a general user-state update method. Login reloads the page; header logout reloads through navigation; profile logout does not explicitly clear provider state.

`Config/api.js` creates an Axios instance using `REACT_APP_SERVER`, `withCredentials: true`, and an `X-Custom-Header`. It exposes convenience functions alongside direct page-level Axios calls. Its response interceptor handles HTTP 401 through a shared refresh flag and queued retries.

Observed interceptor defects:

- The first failing request is added to the queue **after** refresh completes and after the queue has already been drained. That request can remain unresolved; concurrent requests may resume while the initial request hangs.
- A 401 with no `logged` cookie returns `undefined`, rather than preserving the original rejected request.
- Refresh itself uses the intercepted Axios instance; a 401 from refresh can join the queue that depends on that same refresh completing.
- An invalid or expired access token produces backend HTTP 403, which this interceptor does not refresh. With current configuration the cookie expires after 15 minutes but the JWT is valid for one day, so missing-cookie and expired-JWT cases differ.
- The failure branch redirects and clears localStorage, but does not itself clear authentication cookies or provider state.

### Catalog and UI behavior

The category page fetches all products once per mount/retry, then filters and sorts in the browser. It supports brand, audience type, normalized name/brand text, three price bands, and name/price sorting. Pagination displays 12 products per page. Types 1 and 2 include unisex type 4. URL query parameters initialize brand and text search; changing filter controls does not serialize the complete filter state back into the URL.

The header search navigates to `/category?q=...`; it does not call the backend search endpoint. Home and footer brand links use `?brand=...`. The home page selects the first matching product per brand for featured content; there is no persisted merchandising configuration.

The newer header/home/catalog/card/footer use compact SCSS modules, Urban Sole colors, responsive grids, image lazy loading on cards, focus styles, and reduced-motion overrides. Older account/cart/checkout/admin screens retain Bootstrap tables/forms, Font Awesome, and older styles. Responsive rules are present, but this was not a browser accessibility or visual audit. Examples visible in code include clickable non-button containers, icon-only product controls without accessible names, duplicate form IDs, and `lang="en"` on a predominantly Vietnamese interface.

Retained but not mounted from the current entry graph: `ProductsTab`, `FeatureGrid`, the old `Components/Slider`, `ModalDetailProduct`, `Chatbot`, and `ScrollToTop`. `ManageRevenue.js` is commented-out code; the active revenue view is `ChartLine`. The nested admin `InfoUser` component is an empty placeholder. Retained files are not evidence that their features appear in the current storefront.

Primary evidence: `client/src/index.js`, `Route/index.js`, `store/*`, `Config/api.js`, `App.js`, `Pages/*`, `Components/Header.js`, and `Styles/*`.

## 3. Backend architecture

`server/src/server.js` creates Express and an HTTP server, attaches Socket.IO, registers cookie parsing, credentialed CORS, URL-encoded/JSON parsing, and static serving, then registers routes and calls `connectDB()`. It listens on hardcoded port 5001. Database connection is not awaited before listening; connection failure is logged without terminating startup or exposing a readiness state.

Request flow:

```text
Browser / payment redirect
  -> Express global middleware
  -> method-specific registration in routes/index.js
  -> domain Express Router
  -> JWT middleware where explicitly attached
  -> controller singleton
  -> Mongoose and/or payment/email services
  -> JSON response or browser redirect
```

The router registry attaches a whole domain router to each individual method/path, while the domain router repeats that full `/api/...` path. This works as matching through the router, rather than conventional prefix-based mounting. `/api/admin` is implemented directly in the route registry. `/chat` is registered directly in `server.js`.

Controllers contain business rules, queries, token decoding, response formatting, and external payment calls. There is no separate service/repository layer, transaction boundary, validation middleware layer, or central async error handler. Classes are instantiated once and exported as singletons. Database operations mix async/await, callbacks, and promise chains. Several paths log errors, swallow exceptions, or return without sending a response.

Static serving uses `express.static(path.join(__dirname, ''))`: the entire `server/src` tree is the static root. Thus images are accessible under `/uploads/...`, but source files under `/controllers`, `/models`, `/routes`, `/jwt`, and `/utils` are also within that root. The `.env` file is outside this particular static root. No application TLS listener is configured; any reverse-proxy TLS behavior is unverified.

Socket.IO has CORS configuration but no `connection` listeners, rooms, event handlers, or use by current client modules. The chatbot is ordinary HTTP, not Socket.IO.

### Configuration and external integrations

| Configuration | Actual use |
| --- | --- |
| `REACT_APP_SERVER` (client) | Axios API origin; local file uses `http://localhost:5001` |
| `REACT_APP_IMG` (client) | Image prefix; local file uses `http://localhost:5001/uploads` |
| `CONNECT_DB` | MongoDB connection string; value omitted |
| `JWT_SECRET` | Signing/verification key shared across access, refresh, and reset tokens |
| `EXPIRES_IN` | Access JWT lifetime; local value `1d` |
| `REACT_APP_URL` (server) | HTTP and Socket.IO CORS origin; local value `http://localhost:3000` |
| `REACT_APP_URL_DOMAIN` (server) | MoMo callback redirects; local value `http://localhost:3000` |
| `EMAIL_USER`, `CLIENT_ID`, `CLIENT_SECRET`, `REDIRECT_URI`, `REFRESH_TOKEN` | Gmail OAuth2 configuration |

MoMo and VNPay identifiers/secrets, the Gemini API key, callback localhost URLs, and the backend port are embedded in source. TinyMCE's frontend API key is also embedded; a browser editor key is distinct from a backend secret. Provider credential validity and model availability were not tested.

Email helpers obtain an OAuth access token and construct a transport per call. Reset email is invoked without awaiting delivery. Order flows await the helper, but that helper catches/logs delivery failures internally. Emails do not include an itemized order or durable transaction identifier. The generic `SendMail.js` helper has no observed caller.

The chatbot queries every product, builds an HTML representation into a prompt, and sends it with the current question to Gemini. There is no persisted conversation or server session history; no retrieval subset is selected. Its generated links and image instructions refer to localhost. Exceptions return a friendly HTML error string, which `/chat` still sends with HTTP 200.

## 4. Database design

There are four Mongoose models. Read-only inspection of the installed Mongoose runtime confirmed the collection names, no declared secondary indexes, empty required-path lists, strict schemas, and no timestamps for all four. MongoDB's normal `_id` index remains implicit; deployed database indexes were not inspected.

### Users — `ModelUser.js` → `users`

| Field | Type/default | Meaning |
| --- | --- | --- |
| `_id` | Mongoose ObjectId | Primary identity |
| `fullname` | String | Display name |
| `email` | String | Login identity and logical link from carts/orders |
| `password` | String | bcrypt hash from registration/reset |
| `isAdmin` | Boolean / false | Only persisted role flag |
| `phone` | Number / 0 | Contact number |

The first three fields use `{ type: String, require }`, referencing CommonJS `require`; this is not Mongoose's `required` validator. Email has no declared uniqueness, normalization, or index. Registration checks for duplicates in application code but does not enforce a database uniqueness constraint. No user creation/update timestamps are defined.

### Products — `ModelProducts.js` → `products`

| Field | Type/default | Meaning |
| --- | --- | --- |
| `img` | Array of Strings | Local upload filenames |
| `brand` | String / empty, trimmed | Free-text brand |
| `sourceUrl`, `sku` | String / empty | Catalog provenance and SKU |
| `name`, `slug`, `description` | String / empty | Display name, URL text, HTML description |
| `price` | Number / 0 | Monetary value presented as VND |
| `type` | Number / 0 | 1 men, 2 women, 3 children, 4 unisex by UI convention |

Type is not an enum; price has no minimum validator. Slug/SKU are not unique. There are no product variants, stock quantities, availability flags, discounts, or category/brand references.

### Carts — `ModelCart.js` → `carts`

| Field | Type/default | Meaning |
| --- | --- | --- |
| `user` | String / empty | User email, not an ObjectId reference |
| `products` | Embedded line-item array | Snapshot fields listed below |
| `address`, `name` | String / empty | Checkout shipping details |
| `phone` | Number / 0 | Declared twice in schema literal; one effective field |
| `sumprice` | Number / 0 | Persisted cart total |

The application expects one cart per email, but no unique constraint enforces this. `GetCart` returns an array, while several updates use `findOne`. Concurrent first additions can create multiple carts and expose that mismatch.

### Payments/orders — `ModelPayment.js` → `payments`

| Field | Type/default | Meaning |
| --- | --- | --- |
| `products` | Embedded line-item array | Purchased snapshots |
| `sumprice` | Number / 0 | Order total |
| `tinhtrang` | Boolean / false | Fulfillment flag: false preparing, true delivered in most views |
| `trangthai` | Boolean / false | Payment flag: false COD/unpaid, true online-paid |
| `phone` | Number / 0 | Customer contact |
| `user`, `address` | String / empty | Email ownership and shipping address |
| `username` | String | Customer display name |
| `size` | Number with empty-string default | Redundant order-level field, separate from item sizes |

The model name is `payment`, but documents serve as the application's order records. No separate payment attempt, gateway transaction, refund, shipment, or order event collection exists. Read-only instantiation confirmed the order-level `size` default casts to null.

Both carts and orders embed line items with `nameProduct: String`, `quantity: Number`, `price: Number`, `size: Number`, `img: String`, and `type: Number`, with empty/zero defaults. Mongoose gives subdocuments their own `_id`; these are cart/order line identities, not product references. No catalog product ID or SKU is retained in a line item.

Relationships are logical email matching (`cart.user`/`payment.user` → `user.email`) and copied product values. There are no `ref` declarations, joins/populates, foreign keys, or cascading deletes. User deletion leaves carts/orders; product deletion preserves line snapshots but removes image files those snapshots may still reference.

All schemas use default strict behavior and Mongoose metadata such as `_id`, `__v`, and the default `id` virtual. `checkData` tries to allocate an incrementing `id`, but `id` is not a persisted schema path; `lastPayment.id` is the ObjectId string virtual, so its arithmetic is not a reliable numeric sequence. VNPay creation passes `typePayments`, also absent from the schema and not persisted. No explicit currency, tax, shipping-cost breakdown, timestamps, or validation ranges are stored.

### Local catalog data and importer

`server/data/urban-catalog.json` contains 20 rows: PEAK 7, adidas 6, Nike 1, Converse 1, New Balance 2, Puma 3. Audience types are 1: five rows, 3: four rows, 4: eleven rows; there are no dedicated type-2 rows, although the women's filter includes type 4. Prices span 590,000–3,290,000. All referenced local image files exist.

`products-before-1794245519452.json` contains seven older type-1 rows without brand/SKU/provenance fields, priced 590,000–890,000. It is a product snapshot, not a backup of all collections. The uploads directory contains 129 files, including image variants not referenced by the 20-row seed. Seed contents do not prove the current live database contents.

`scripts/import-urban-catalog.js` explicitly loads `server/.env`, connects to MongoDB, exports the existing product collection to a timestamp-named JSON file, then bulk-upserts seed rows by `_id`. It removes `imageSource` before writing and preserves `sourceUrl`. It does not delete products absent from the seed, download images, or wrap the operation in a transaction. The script was read, not executed.

## 5. Authentication flow

### Registration and login

1. Registration UI collects full name, email, phone, password, and confirmation. It checks for nonempty primary values, rejects uppercase email characters, and checks confirmation equality. These checks are client-side only.
2. `POST /api/register` checks for an existing email, hashes the supplied password with bcrypt cost 10, and saves a non-admin user. It does not validate email format, password strength, phone shape, or confirmation server-side.
3. Login sends email/password to `POST /api/login`. The server loads the user and compares the bcrypt hash.
4. On success it signs access and refresh JWTs containing email and admin flag using the same secret. The configured access JWT lasts one day; the refresh JWT lasts 30 days.
5. Login sends three cookies: `Token` (HttpOnly, Secure, SameSite Strict, 15-minute lifetime), `refreshToken` (HttpOnly, Secure, Strict, seven-day lifetime), and `logged=1` (JavaScript-readable, Secure, Strict, seven-day lifetime).
6. The frontend navigates home and reloads, triggering provider initialization.

`logged` is a UI hint, not signed proof of identity. Several pages use the existence of **any** `document.cookie` string as a login hint. Current local origins are HTTP localhost while login cookies are Secure; actual localhost cookie behavior was not browser-tested. Strict same-site cookies also make deployment topology and cross-site payment-return behavior relevant.

### Verification, refresh, and logout

`verifyToken` verifies `Token` with `jwt.verify`, writes `req.user`, and calls the controller. Missing cookies return 401; invalid/expired tokens return 403. `verifyTokenAdmin` wraps verification and looks up the current database user to check `isAdmin`. This protects product mutations and user administration.

`GET /api/refresh-token` only **decodes** the refresh cookie with `jwtDecode`; it does not verify signature or expiry, check token purpose, look up the account, or consult a revocation store. It signs a new access JWT from the decoded identity and emits a manually constructed cookie with `max-age=360000` seconds (100 hours), without HttpOnly, Secure, or SameSite attributes. Therefore refreshed access cookies have materially different protection and lifetime from login cookies. **Inferred:** a constructed refresh-cookie payload can cause the server to issue a valid access JWT for another email, including an existing admin account.

Logout is itself protected by access-token verification and clears all three cookies. It does not revoke already issued tokens. Missing/expired access credentials can block reaching the logout controller. There is no persisted refresh rotation, session/device registry, token version, or password-change invalidation.

`/api/admin` only decodes its cookie and checks the decoded email's database role. Payment endpoints also decode identity without attaching the verification middleware. A JWT's presence and parsable payload are not equivalent to verified authentication.

### Password reset

1. `/api/forgotpassword` looks up the supplied email and returns 404 for an unknown account.
2. It generates a six-digit OTP using `Math.random`, signs `{ email, otp }` with the same JWT secret for 15 minutes, and emails both token and OTP.
3. The user manually enters token, OTP, and new password in the second stage of the page.
4. `/api/resetpassword` hashes the new password, verifies the token, compares OTP, and updates the password by decoded email.

There is no reset request storage, one-time consumption, retry counter, session invalidation, or rate limiter. The OTP is also readable from the token payload; supplying both is not a separate authentication factor. Reset, refresh, and access tokens lack explicit purpose separation. **Inferred:** a still-valid reset or refresh JWT signed by the shared secret can pass generic access verification because that middleware checks neither token purpose nor required claim shape beyond successful verification.

Primary evidence: `ControllerUsers.js`, `ControllerJWT.js`, `RoutesUser.js`, `routes/index.js`, `SendMail/ForgotPassword.js`, `Provider.js`, and `Config/api.js`.

## 6. Product management flow

### Read and discovery

- `/api/products` returns the entire product collection without pagination, projection, or explicit sorting.
- `/api/product?id=...` returns a one-element array or `[]` when no record exists; malformed IDs can fall into an empty catch without a response.
- `/api/search?nameProduct=...` performs case-insensitive MongoDB regex matching against name. It returns `[]` for blank input. This endpoint is not used by the current header/category search.
- `/api/similarproduct?nameProduct=...` performs case-insensitive regex matching against slug. Product detail passes the first 16 characters of the route slug and slices the response to eight items in the browser. There is no explicit exclusion of the current product or category-based relevance model.

### Administrative creation, editing, deletion

1. The products panel fetches all catalog records and paginates locally, six per page.
2. Creation collects name, brand, numeric price, type, TinyMCE HTML, and multiple files. Files are sorted by name on the client and submitted as `fileImg` multipart fields.
3. Verified-admin middleware runs before Multer. Multer stores files in `src/uploads` with field name, timestamp, and original extension.
4. The controller generates a slug with slugify, constructs a product, calls `save()` without awaiting completion, and immediately reports success. Write errors are not reflected reliably in the response.
5. Editing updates name, brand, price, and description only. It does not update slug, type, images, SKU, or provenance. Renaming therefore leaves the old slug in place.
6. Deletion removes the product document and attempts to unlink its associated files. Individual unlink failures are swallowed. No cart/order snapshot reconciliation occurs.

Creation has no implemented server-side field validation beyond Mongoose casting. Uploads have no configured file-type filter, file-size limit, or business limit on file count. Admin creation cannot manage per-size stock because neither schema nor UI represents stock.

Primary evidence: `ProductsRoutes.js`, `ControllerProduct.js`, `AddProducts.js`, `ManageProducts.js`, and product modals.

## 7. Cart flow

1. A customer opens a product and selects a hardcoded size and quantity. Men/unisex offer 39–45, women 35–39, and children 35–40. These are UI choices, not stored product variants. Quantity is clamped to at least one in the detail component.
2. `utils/HandleCart/AddToCart.js` posts product name, first image filename, unit price, quantity, size, and type from browser state. It also sends a computed `sumprice`, but the controller computes its own increment from the submitted price and quantity.
3. `/api/addtocart` verifies the access JWT. The controller performs truthiness checks on submitted fields, then identifies the cart by decoded email.
4. Existing carts receive a new embedded line through `$push` and a total increment through `$inc`; identical products/sizes are not merged. New carts copy the user's phone and persist the first line.
5. The client calls `getCart()` after additions and deletions, updating the header quantity count and cart screen.
6. `/api/cart` returns all carts matching email. The cart screen displays the first cart's lines, while some totals/counts derive from the entire returned array.
7. `/api/deletecart` removes a matching embedded line from the current user's cart and subtracts its stored line total. Removal is an in-memory read/modify/save operation.
8. `/api/update-info-cart` stores name, phone, and address on the cart. It requires truthy values but has no format validation. No response is sent when the cart is absent.

There is no guest cart, quantity-update endpoint, item-size update, cart merge, stock lookup, stock reservation, or server-side catalog price reconciliation. The cart API does not receive a product ID and never verifies that the submitted product exists. Truthiness checks accept negative numbers and do not enforce integer quantities or allowed sizes. The item price copied into the cart is trusted throughout later checkout calculations.

The cart's empty-state handling distinguishes an absent cart document from its contents imperfectly. Deleting the last item leaves a cart document with an empty products array. Checkout navigation reads `dataProducts.length` without guarding the initial undefined state. The add-to-cart helper catches errors without rethrowing, which can obscure the actual failure or cause callers to report an incorrect success/login message.

Primary evidence: `ControllerCart.js`, `RoutesCart.js`, `ModelCart.js`, `Pages/Cart.js`, `DetailProducts.js`, `AddToCart.js`, and `Provider.js`.

## 8. Order and payment flow

### Checkout preparation

`Payments.js` independently fetches the cart and totals its lines for display. It fetches provinces, districts, and wards from `https://esgoo.net/api-tinhthanh/...`. Province/district selections drive subsequent lookups, but province/district/ward values are not combined into the stored address. The ward selector has no state handler. The email and order-note fields are displayed without being captured or submitted.

An effect posts shipping name/phone/address on initial mount and on every field change. Initial/incomplete values produce failed requests; completed values may be saved out of order because requests are neither debounced nor serialized. Payment submission does not wait for the most recent shipping-info request. Shipping is always shown as free in cart/checkout, while product marketing says free shipping from 800,000; no shipping-charge rule exists in the backend.

### COD

1. Browser posts `/api/paymentcod` with address and a products array.
2. Controller decodes the cookie, loads the stored cart, rejects an absent/empty cart, and requires existing cart name/phone/address.
3. It recalculates total from stored line prices and quantities, not from current catalog prices; the submitted products array is unused.
4. It builds an order snapshot, using account full name as `username`, cart phone, and **request-body address**, despite validating the cart address.
5. It calls the email helper, saves the order with `trangthai=false` and `tinhtrang=false`, then deletes the cart.
6. Browser refreshes context cart and navigates to `/paymentsuccess`.

No verified-token middleware is attached. There is no stock change or transaction across email, order save, and cart deletion. Customer-entered cart `name` is validated but is not used as the COD recipient name.

### MoMo sandbox

1. `/api/payment` (POST) decodes the cookie, loads the cart, and checks shipping fields and a supplied address.
2. It signs an outgoing request using hardcoded credentials and calls MoMo's test payment creation endpoint. Amount comes from stored `cart.sumprice`.
3. Both redirect and IPN URLs point to `http://localhost:5001/api/checkdata`; only a GET route is implemented there, so no POST IPN receiver is present.
4. The browser opens the returned `payUrl` in a new window.
5. `/api/checkdata` reads email from `orderInfo`, amount from `amount`, and address from `extraData`. Result code `1006` redirects back to checkout; other codes do not undergo an explicit successful-payment check.
6. It loads the cart/account by that email, sends email, creates a paid order from cart lines plus query amount/address, and deletes the cart. It redirects using `REACT_APP_URL_DOMAIN`.

There is no callback signature verification, provider-side status lookup, matching to a persisted payment attempt, or comparison of callback amount against the cart. Email identifies a mutable current cart rather than an immutable checkout snapshot. The controller's attempted numeric order ID is not represented in the schema.

### VNPay sandbox

1. `/api/paymentvnpay` decodes the cookie and checks cart shipping fields.
2. It builds a sandbox payment URL with hardcoded credentials, cart total, cart `_id` as transaction reference/order info, fixed `127.0.0.1` IP, and a next-day expiry.
3. The browser opens the URL in a new window.
4. GET `/api/check-payment-vnpay` accepts query response code `00`, reads a cart by `vnp_OrderInfo`, and creates a paid order from its current contents.
5. It sends email, saves, deletes the cart, and redirects to hardcoded `http://localhost:3000/paymentsuccess`.

It does not verify the return signature, amount, transaction reference against a saved attempt, or gateway transaction status. Non-`00` results have no response branch. An absent/deleted cart is dereferenced without a guard. It assigns `username` from nonexistent `cart.username` instead of `cart.name` or user fullname; `typePayments` is discarded by the strict payment schema.

### History, fulfillment, and cancellation

- GET `/api/payment` returns the latest order by descending `_id`, wrapped in an array. It is not tied to a specific checkout identifier. No order returns `[null]`, which parts of the success page do not safely render.
- GET `/api/payments` returns orders for decoded cookie email without signature verification.
- The success page displays the browser's current date, because orders have no timestamp. Its method label distinguishes the payment boolean rather than identifying MoMo versus VNPay. Contact placeholders remain in its copy.
- GET `/api/getallorder` returns all orders to any **verified logged-in user**, not only admins.
- GET `/api/dataorderuser` is public and returns all order product arrays for the revenue chart.
- Admin `/api/editorder` sets the fulfillment boolean using `valueOption === 0`. HTML selects supply strings, so selected `"0"` becomes true and can mark an order delivered. The UI label for false also differs between the edit modal and listing. The caller does not pass the address expected by the modal.
- `/api/cancelorder` has no authentication/authorization and permanently deletes a payment document by submitted ID. It does not preserve a cancellation state or issue a refund. It returns success without checking whether a document was deleted.

No checkout flow has a persisted pending payment, idempotency key, replay record, cross-document transaction, or durable email status. Concurrent submissions/callbacks can read the same cart before deletion and create duplicate orders. After deletion, callbacks can fail; an email can precede a failed save. These are inferred failure modes from operation ordering, not results of load tests.

Primary evidence: `ControllerPayments.js`, `RoutesPayments.js`, `ControllerProduct.EditOrder`, `Payments.js`, `PaymentSuccess.js`, `InfoUser.js`, and `ManageOrder.js`.

## 9. Admin features

The admin shell uses a numeric sidebar state rather than nested admin URLs. Selection is local and resets on remount.

| Panel | Implemented capability | Boundaries and inconsistencies |
| --- | --- | --- |
| Products | List; six-per-page local pagination; create with multi-image upload; edit; delete | Edit excludes image/type/SKU/provenance/slug updates; no stock management |
| Orders | List; five-per-page pagination; delivery toggle; cancellation modal | Order read lacks admin restriction; cancellation lacks authentication; cancellation deletes data |
| Users | List; ten-per-page pagination; display role; delete non-admin users | No edit/role assignment; password hashes included in underlying API response |
| Revenue | Pie chart of line totals by types 1/2/3 | No date range, payment/delivery filter, or type-4 category |
| Logout | Calls logout API and navigates home | Depends on valid access credentials |

The revenue component includes all stored orders whether paid or delivered. Its type-1 reduction accumulates correctly; type-2 and type-3 reductions replace the accumulator, so only the final matching line in each order contributes. Unisex revenue is omitted entirely. Therefore the chart is not a reliable accounting report.

Order confirmation/cancellation and user deletion modals generally do not close automatically on success. Their parent lists refetch when modal visibility changes, so successful mutations can leave stale lists until the user closes the modal. Product edit/delete do close their modals.

The user-delete controller rejects admin targets. Its attempted self-delete check compares the target's ObjectId directly to the supplied string, and does not compare against the requesting identity; it is not a valid self-identity check. Current admins are separately blocked from deletion by the role check. There is no endpoint or bootstrap script to promote/create the initial administrator; registration always uses the false default.

## 10. Existing APIs

Protection labels describe middleware actually attached, not intended audience:

- **Public:** no authentication middleware or cookie requirement.
- **Verified user:** `verifyToken` checks the access JWT signature/expiry.
- **Verified admin:** verified user plus database `isAdmin` check.
- **Decode only:** controller reads cookie claims without signature/expiry verification; not secure authentication.
- **Callback:** unverified provider-return query input, without authenticated callback validation.

### Catalog APIs

| Method and path | Protection | Inputs | Response/effect |
| --- | --- | --- | --- |
| GET `/api/products` | Public | None | All product documents |
| GET `/api/product` | Public | Query `id` | `[product]` or `[]`; malformed-ID catch may leave request open |
| GET `/api/search` | Public | Query `nameProduct` | Name-regex matches, array |
| GET `/api/similarproduct` | Public | Query `nameProduct` | Slug-regex matches, array |
| POST `/api/addproduct` | Verified admin | Multipart `nameProduct`, `priceProduct`, `description`, `checkType`, optional `brand`, repeated `fileImg` | Saves uploads/product; success JSON before save completes |
| POST `/api/editpro` | Verified admin | JSON `id`, `nameProduct`, `priceProduct`, `description`, optional `brand` | Updates selected fields; message JSON |
| DELETE `/api/deleteproduct` | Verified admin | Query `id` | Deletes document and attempts image deletion |

### Identity and admin APIs

| Method and path | Protection | Inputs | Response/effect |
| --- | --- | --- | --- |
| POST `/api/register` | Public | `fullname`, `email`, `password`, `phone` | Creates user; ignores confirmation field |
| POST `/api/login` | Public | `email`, `password` | Sets three cookies; message JSON |
| GET `/api/auth` | Verified user | `Token` cookie | Full user document, including password hash |
| POST `/api/logout` | Verified user | Cookies | Clears cookies |
| GET `/api/refresh-token` | Decode only, refresh cookie | `refreshToken` cookie | Issues signed access cookie |
| POST `/api/forgotpassword` | Public | `email` | Starts email delivery of token and OTP |
| POST `/api/resetpassword` | Signed reset token checked inside controller | `token`, `otp`, `newPassword` | Password update; no one-time record |
| GET `/api/admin` | Decode only + DB role lookup | `Token` cookie | 200 admin message or 403; malformed/missing identity not handled |
| GET `/api/getalluser` | Verified admin | None | All user documents including hashes |
| DELETE `/api/deleteuser` | Verified admin | Query `id` | Deletes non-admin account |

### Cart APIs

| Method and path | Protection | Inputs | Response/effect |
| --- | --- | --- | --- |
| POST `/api/addtocart` | Verified user | `nameProduct`, `quantityProduct`, `priceProduct`, `imgProduct`, `size`, `type` | Appends line or creates cart; increments total |
| GET `/api/cart` | Verified user | Cookie identity | Array of matching cart documents |
| POST `/api/deletecart` | Verified user | `id` of embedded cart line | Removes own line and adjusts total |
| POST `/api/update-info-cart` | Verified user | `name`, `phone`, `address` | Updates cart delivery fields; returns pre-update document by default |

### Orders and payments APIs

| Method and path | Protection | Inputs | Response/effect |
| --- | --- | --- | --- |
| POST `/api/payment` | Decode only, presence check | Cookie; body `address` | MoMo sandbox response with payment URL |
| GET `/api/checkdata` | Callback | `orderInfo`, `amount`, `extraData`, `resultCode` | Creates paid order and redirects; special cancellation redirect |
| POST `/api/paymentcod` | Decode only, presence check | Cookie; body `address` | COD order creation and cart deletion |
| POST `/api/paymentvnpay` | Decode only, presence check | Cookie; stored cart | 201 `{ vnpayResponse }` URL |
| GET `/api/check-payment-vnpay` | Callback | `vnp_ResponseCode`, `vnp_OrderInfo` | Paid order creation and redirect for `00` |
| GET `/api/payment` | Decode only | Cookie identity | Latest order in one-element array |
| GET `/api/payments` | Decode only | Cookie identity | All orders for decoded email |
| GET `/api/getallorder` | Verified user | None | All customers' complete order records |
| GET `/api/dataorderuser` | Public | None | All orders' product arrays |
| POST `/api/cancelorder` | Public | `id` | Permanent order deletion |
| POST `/api/editorder` | Verified admin | `id`, `valueOption` | Changes fulfillment boolean |

### Other HTTP surfaces

| Surface | Protection | Behavior |
| --- | --- | --- |
| POST `/chat` | Public | Body `question`; JSON-encoded HTML string from Gemini or fallback |
| GET/HEAD under static source root | Public | Existing files under `server/src`, including `/uploads/...` and source `.js` files |
| Socket.IO transport | No application auth configured | Initialized transport; no business event protocol implemented |

There are **33 explicit application method/path pairs**: seven catalog, ten identity/admin, four cart, eleven order/payment, and chat. `/api/editorder` is grouped with orders even though its implementation lives in the product controller. Static files and the Socket.IO transport are additional surfaces. There is no API versioning, OpenAPI contract, shared response envelope, health endpoint, or pagination contract. Success codes vary (mostly 200; VNPay initialization 201); failures mix strings and objects, and some paths never complete a response.

## 11. Folder structure

```text
D:\urban-sole\
├── .codex/
│   ├── instructions.md                 # Empty project instruction file
│   └── ui-rules.md                     # Empty UI instruction file
├── .vscode/settings.json               # Format-on-save preferences
├── .prettierrc
├── docs/
│   ├── project-analysis.md             # This report
│   ├── architecture.md                 # Empty at review
│   └── roadmap.md                      # Empty at review
├── client/                             # Separate Git repository
│   ├── .env                            # Local API/image origins
│   ├── package.json, package-lock.json
│   ├── Dockerfile
│   ├── public/                         # CRA HTML, manifest, robots, icons
│   ├── build/                          # Existing compiled SPA and source maps
│   ├── node_modules/
│   └── src/
│       ├── index.js                    # React/bootstrap/router setup
│       ├── App.js, App.css              # Landing page and global styles
│       ├── Route/index.js              # Browser route definitions
│       ├── Config/api.js               # Axios instance, helpers, interceptor
│       ├── store/                      # Context and provider
│       ├── hooks/                      # useStore and unused useDebounce
│       ├── Components/                 # Shared UI and admin management panels
│       ├── Pages/                      # Customer pages and admin shell
│       │   └── Admin/
│       │       ├── SlideBar/
│       │       ├── HomePage/
│       │       └── ComponentsAdmin/    # AddProducts and empty InfoUser
│       ├── Styles/                     # SCSS Modules; active and retained styles
│       ├── assests/imgs/               # Local imagery; existing spelling
│       ├── utils/
│       │   ├── HandleCart/
│       │   ├── Modal/
│       │   ├── SelectSize/
│       │   └── Chatbot/                # Retained widget, not mounted
│       ├── setupTests.js
│       └── reportWebVitals.js
└── server/                             # Separate Git repository
    ├── .env                            # Database/JWT/CORS/Gmail configuration
    ├── package.json, package-lock.json
    ├── Dockerfile
    ├── node_modules/
    ├── data/                           # Seed and pre-import product snapshot
    ├── scripts/import-urban-catalog.js
    └── src/
        ├── server.js                   # Express/HTTP/Socket.IO bootstrap
        ├── Config/db.js                # Mongoose connection
        ├── routes/                     # Registry and four domain routers
        ├── controllers/                # User/product/cart/payment logic
        ├── models/                     # Four Mongoose models
        ├── jwt/ControllerJWT.js         # User/admin verification middleware
        ├── SendMail/                   # Reset/order/general Gmail helpers
        ├── utils/chatbot.js            # Catalog-to-Gemini prompt generation
        ├── assets/logo.svg
        └── uploads/                    # 129 local uploaded/catalog image files
```

Root and per-package Prettier configuration exists. There is no observed shared package, workspace dependency graph, domain type package, root task runner, migration directory, or source test collection. The frontend folder capitalization is mixed and `assests` is an existing misspelling; no rename was performed.

## 12. Design patterns in use

| Pattern | Concrete use | Scope |
| --- | --- | --- |
| Client/server separation | Independent React and Express packages communicating through HTTP | Two applications in one workspace |
| MVC-like backend | Router → controller → Mongoose model | Controllers also contain business/external integration logic |
| Middleware chain | Cookie parsing, CORS, body parsing, JWT verification, admin checks, Multer | Security checks are attached per endpoint rather than globally |
| Controller singleton | Exported instances of user/product/cart/payment classes | Shared stateless handler objects |
| Schema-based documents | Mongoose schemas and model methods | Mostly defaults/casting; little field validation |
| Embedded snapshots | Cart/order line copies of product display values | Historical values survive product record changes |
| Natural-key ownership | Email strings associate accounts, carts, and orders | No persisted ObjectId relationship |
| React composition | Pages combine header/footer/cards/modals | Layout is repeated per page |
| Context provider | Shared current user/cart | No Redux store despite installed package |
| Custom hooks | `useStore`; retained `useDebounce` | Shared context access / delayed state utility |
| HTTP facade/interceptor | Axios instance and request helpers | Cross-cutting credentials and refresh queue |
| CSS Modules | Component/page styling isolation | Global Bootstrap and CSS coexist |
| Modal-driven admin actions | Edit/delete/confirm dialogs | Local state and visibility-triggered refresh |
| Client-side query processing | Category/admin slicing and chart reductions | APIs return full data sets |
| Direct integrations | Controllers call gateway SDK/HTTP; helpers call Gmail/Gemini | No queue, event bus, or service boundary |

No repository abstraction, dependency-injection container, CQRS/event sourcing, microservice decomposition, or persisted order state machine is present. Socket.IO initialization alone does not establish a real-time architecture.

## 13. Missing and incomplete features

These are absences in the supplied implementation, not a proposed backlog or assertion that every item is a product requirement.

### Commerce and customer account

- No inventory tracking, per-size/per-color variants, stock validation, or reservation.
- No cart quantity/size editing, guest checkout/cart, saved address book, or wishlist.
- No reviews/ratings, promotions/coupons, discount rules, shipping rates, tax computation, or currency model.
- No editable customer profile or authenticated password-change flow. Profile UI reads a `surplus` balance that is absent from the user schema and has no supporting wallet API.
- No verification email/account activation, social sign-in, MFA, or implemented remember-me behavior. The login checkbox has no state or effect; Google OAuth use is for email delivery, not customer login.
- No persisted recipient email/notes/structured geographic address despite checkout form controls.
- No real shipment tracking, carrier integration, returns/refunds, or explicit cancellation history.

### Payment and administration

- No durable pending-payment entity, persisted provider method/transaction identifiers, reconciliation records, verified callback processing, or replay/idempotency tracking.
- No payment-pending/failure screen with stored state; failed VNPay callbacks lack a response.
- No user role editor, initial admin provisioning workflow, admin audit log, stock management, or bulk management UI.
- No reliable revenue period/filter/export flow. Unisex items are unsupported in the active chart calculation.
- No CMS for home featured selection or other storefront copy.
- Chatbot UI and quick product modal are retained but disconnected from the current application graph.

### Engineering and operations

- No discovered application tests (`*.test.*`/`*.spec.*`), despite frontend test libraries and `setupTests.js`. Server `npm test` is explicitly a failing placeholder.
- No CI configuration, health/readiness probes, centralized error reporting, structured request logs, tracing, or metrics pipeline.
- `reportWebVitals()` is invoked without a callback, so its dynamic collection branch is inactive.
- No database migration/versioning framework, scheduled backup policy, or recovery workflow. The importer snapshot covers products only.
- No supplied production reverse-proxy routing/configuration, secrets template, environment validation, or root deployment instructions.
- Basic manifest/robots files exist, but no service worker registration, offline application flow, or product-specific SEO metadata generation was found.

## 14. Performance issues and observations

All runtime performance impacts below are inferred from implementation; throughput, response latency, browser Web Vitals, MongoDB query plans, and memory under load remain unmeasured.

| Observation | Evidence | Consequence |
| --- | --- | --- |
| Unbounded list responses | Products, users, orders, and chart APIs call `find({})` without pagination/projection | Payload, DB hydration, and browser processing grow with collection size |
| Browser-only pagination | Category/admin lists download full collections then slice | Fewer visible rows do not reduce network/database work |
| Recomputed catalog filters | Category normalizes strings, filters, and sorts on each render | Work grows with catalog size and each search keystroke |
| No declared secondary indexes | All four inspected schemas report `indexes: []` | Email cart/account/order lookups and regex catalog search have no application-declared supporting indexes; live indexes unknown |
| Unbounded regex queries | Raw search/related-product input used as `$regex` | Expensive pattern execution and large match sets possible |
| Full catalog per chatbot question | `askQuestion` queries all products and emits all into prompt | Database work, token usage, cost, latency, and context size grow with catalog |
| Eager route imports | All pages/admin panels statically imported | Admin/editor/chart code participates in initial application bundle graph |
| Multiple CSS/framework loads | HTML loads Bootstrap 5.3.3 and 5.3.2; extra UMD React/DOM/React-Bootstrap scripts | Duplicate transfers and competing global library delivery; actual CDN outcomes unverified |
| External font CSS import | Global `App.css` imports Google Fonts | Adds external stylesheet/font dependency |
| Duplicate fetching | Provider plus account/detail/checkout pages request overlapping account/cart data | Extra requests and potentially inconsistent snapshots |
| Repeated shipping writes | Checkout effect fires on every name/phone/address change | Excess writes, including requests rejected while fields are incomplete |
| Redundant related lookup | Detail related-product effect depends on both slug and fetched detail state | Initial and post-detail related requests can duplicate work |
| Synchronous email dependency | Checkout awaits order email helper before save | Provider/token latency extends checkout critical path |
| Image preview URLs | Admin creation calls `URL.createObjectURL` during render without revocation | Browser object URLs can accumulate during repeated selection/rendering |

Measured local build artifacts: main JS **780,571 bytes** (~762 KiB), main CSS **51,802 bytes** (~50.6 KiB), main JS source map **4,450,529 bytes** (~4.24 MiB). These are filesystem sizes, not compressed transfer measurements. The small additional JS chunk is 4,517 bytes. Product cards already use lazy loading and explicit image dimensions; those existing measures are recorded without claiming overall page performance is adequate.

`client/public/index.html` adds unversioned CDN React/React DOM and `react-bootstrap@next` scripts alongside bundled dependencies. The response behavior and cache headers of those CDN URLs were not tested. Server-side compression, CDN image transformations, caching rules, and proxy performance cannot be established from the supplied project.

## 15. Security issues

The severities below are qualitative impact assessments from code, not penetration-test results. They describe current behavior without remediation instructions.

| Severity | Finding and evidence | Impact inferred from implementation |
| --- | --- | --- |
| Critical | `ControllerUsers.RefreshToken` decodes an unverified refresh payload and signs a new access JWT | Identity forgery, including issuance of valid tokens for existing admin accounts |
| Critical | Payment callbacks trust query data without provider signature/status verification | Paid orders can be created without evidence of payment; MoMo amount/address/email and VNPay cart selection are client-controlled |
| High | `/api/cancelorder` is public and deletes by ID | Anyone knowing an order ID can delete that order; no ownership/admin check or audit trail |
| High | Payment/history controllers and `/api/admin` use `jwtDecode` without verified middleware | Forged or expired cookie payloads can select another identity; admin screen gate is bypassable independently of correctly protected mutation routes |
| High | `/api/getallorder` only requires a verified user | Ordinary customers can retrieve all customers' full order/contact/address data |
| High | `/api/dataorderuser` is public | Order line data, quantities, sizes, pricing, and embedded IDs are publicly exposed |
| High | Cart creation trusts browser price, name, image, type, size, quantity | Catalog-independent fabricated/underpriced lines and negative/fractional quantities are accepted; downstream totals inherit them |
| High | Static root is all of `server/src` | Source-code disclosure, including hardcoded integration credentials in served files |
| High | Gemini key and MoMo/VNPay secrets are literals in source | Credential exposure; actual provider validity/limits are unverified |
| High | Product HTML rendered with `dangerouslySetInnerHTML` without observed sanitization | Stored XSS if malicious product description reaches the database; admin write access is one route to content |
| High, latent UI surface | Retained chatbot renders both user and model text as HTML | DOM XSS/prompt-generated malicious HTML if widget is mounted; not a currently mounted storefront feature |
| Medium | `/api/auth` and admin user listing return full Mongoose user documents | Password hashes are exposed to browser/API consumers instead of remaining backend-only |
| Medium | Refresh cookie construction omits HttpOnly/Secure/SameSite | Refreshed access cookie is JavaScript-readable and lacks login cookie protections |
| Medium | Access/refresh/reset JWTs share key and lack purpose checks | Valid tokens can cross authentication contexts; reset/revocation semantics are weak |
| Medium | No login/reset/chat rate limiting or application quotas | Credential attempts, reset email abuse, and AI resource consumption have no app-level throttle |
| Medium | Raw regex and nonvalidated body/query types reach queries | Resource-abuse risk and query-operator input surfaces; no live injection testing performed |
| Medium | Multer has no file filter or size/count limits, files are served publicly | Arbitrary uploaded content and storage exhaustion are possible from an admin session; same-origin active content depends on file type/browser handling |
| Medium | No single-use reset state; reset doesn't invalidate sessions | Reset token reuse within expiry and continued use of prior sessions |
| Medium | Missing account existence guard in admin middleware and multiple controllers | Invalid IDs/deleted accounts/malformed cookies can raise uncaught errors or leave requests unfinished |

Additional observed boundaries:

- Correctly attached admin middleware does verify access signatures and rechecks the database role. A forged cookie alone does not directly pass those endpoints; the refresh-signing flaw is the path that can produce a genuinely signed forged-identity token.
- Login passwords are bcrypt-hashed at cost 10, and initial access/refresh cookies are HttpOnly/Secure/Strict. Those protections exist even though refresh issuance and several other endpoints undermine the overall flow.
- CORS is configured to one environment-provided origin with credentials; it is not an authorization mechanism. No explicit CSRF token validation is present. Strict login cookies provide some cross-site protection, while callback GETs intentionally mutate state from query parameters and refreshed-cookie policy differs.
- Password reset distinguishes unknown emails, enabling account enumeration. OTP generation uses `Math.random`, and the OTP is present in the readable JWT payload emailed with it.
- There is no Helmet/CSP/security-header configuration in the Express application, and default error behavior can disclose implementation details. Header policy added by an external proxy is unverified.
- Local `.env` files contain sensitive configuration; values were not copied into this report. Dockerfiles use `COPY . .` with no observed `.dockerignore`, so server build context can include `.env`, repository metadata, and existing `node_modules`. Git ignore rules do not exclude files from Docker context. The final server image would contain copied server files; the final client image only copies the build directory.
- Source maps are present in the frontend build and would be copied to Nginx. They disclose shipped client source but are distinct from the backend source exposure.

## 16. Scalability and operational concerns

### Data volume and concurrency

- Embedded carts/orders grow as arrays with no application item-count limit. Full-document reads and MongoDB document size become constraints as line counts grow.
- Email-based ownership without declared uniqueness allows duplicate accounts/carts under concurrent creation. Query results can become inconsistent because some code expects arrays and other code selects the first match.
- Single update operations such as cart `$push`/`$inc` are atomic within one document, but remove-item read/modify/save, first-cart creation, and order creation/cart deletion are not one shared atomic workflow. Concurrent actions can lose updates or create duplicates.
- No stock entity or atomic inventory decrement exists, so there is no way for this model to coordinate scarce product availability.
- No payment-attempt snapshot freezes price/items/address during external checkout. The mutable cart can change between payment initiation and return.
- Boolean payment/fulfillment flags cannot represent a detailed lifecycle, refunds, partial fulfillment, or reconciliation history. Permanent order deletion also changes reported revenue without preserving historical context.
- No explicit timestamps limit historical reporting, auditability, retention, and reliable time-based analysis. Latest order relies on ObjectId ordering.

### Horizontal operation and external dependencies

- Images live on one server's local disk, including new admin uploads and deletions. Multiple replicas would not automatically share that state. No persistent volume or distributed object-storage configuration is supplied.
- One HTTP process performs web requests, database work, external AI calls, and email/payment integration. There is no separate worker/queue/backpressure model.
- Socket.IO exists without a multi-process adapter or business protocol; it is not presently used for customer-facing real-time behavior.
- There are no persisted retries or delivery records for email/gateway operations, and no explicit HTTP timeout configuration in the gateway Axios call or browser request instance.
- Hardcoded localhost payment callbacks and redirects make those flows specific to local addresses. Remote provider reachability and production redirect correctness are unverified.
- Server starts before MongoDB connection succeeds and catches connection failure without a readiness gate. Mongoose buffering and actual database outage behavior were not exercised.
- Gmail OAuth refresh and transport setup occur per email. Provider availability and quota constraints directly affect active requests; no shared delivery control is represented.

### Build/deployment consistency

The client Dockerfile installs dependencies and copies the project into a build stage but never invokes `npm run build`. Its final Nginx stage copies `/app/build`, so it serves the pre-existing local build. It does not establish that deployed assets correspond to current source.

A normalized source-map comparison found **43** comparable application JS/JSX files in the existing main build and **five** content differences: `App.js`, `Components/Header.js`, `Components/Footer.js`, `Components/CardBody.js`, and `Pages/Category.js`. This confirms that the existing bundle is not the current source build. The bundle's source map includes older home/widget/component content that is no longer mounted in current source. This report distinguishes current source behavior from artifact contents.

The client image supplies no custom Nginx config. BrowserRouter requires host support for application routes on direct navigation; that fallback is not configured by the supplied Dockerfile. A previously tracked `nginx.conf` appears deleted in the working tree and is not an available current configuration.

The server image launches nodemon through `npm start`, exposes 5001, and copies local files without a `.dockerignore`. Both images use mutable base-image tags and `npm install`. No supplied orchestration connects services, manages MongoDB, mounts uploads, injects runtime secrets, or sets readiness checks. Actual production topology, backup practices, TLS termination, process supervision, and capacity remain unknown.

## Validation boundaries and review completion

The report inventories the current implementation rather than certifying deployment behavior. The live database schema/indexes and data may differ from local seed files; gateway credentials, email delivery, Gemini model availability, browser cookie acceptance, CDN responses, and all user journeys were not exercised. No runtime benchmark, load test, exploit, or dependency security audit was performed.

The only intended workspace edit is this report. Architecture notes, roadmap, application source, configuration, seed data, and generated build assets were left unchanged. No recommendations or implementation changes are included.
