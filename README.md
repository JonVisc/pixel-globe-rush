# Pixel Globe Rush

Pixel Globe Rush is an interactive atlas built with Next.js 15, React 19, TypeScript, and react-globe.gl. Select a geographic pixel on the 3D globe or the equal-area map to see the same cell ID, coordinates, area, and available location details.

## Run locally

Use Node.js 22 or later and the pnpm version pinned in `package.json`. If Corepack is installed, `corepack enable pnpm` makes the pinned version available.

```sh
pnpm install --frozen-lockfile
pnpm run dev
```

Open http://localhost:3000. To run a production build, use `pnpm run build` followed by `pnpm start`. The project also provides `pnpm run lint` and `pnpm run typecheck`.

## Shared code

Keep reusable logic in `lib/` alongside the domain it serves.

- `pixel-grid.ts` owns projection and cell IDs. Use `pixelIndex(cell)` for storage and `cellFromPixelIndex(index)` to recover the cell. Validate external indices with `isPixelIndex` first.
- `pixel-paint.ts` owns paint colors, pixel counts, and price formatting. `drawing.ts` validates complete drafts.
- `drawing-http.ts` handles request validation and responses. `drawing-errors.ts` defines errors and conflict checks shared by both drawing stores.
- `math.ts` and `canvas.ts` contain general numeric and canvas helpers. Shared React markup lives in `components/`, including `DocumentShell.tsx` for informational and policy pages.

## Tests

Run `pnpm test` for the TypeScript tests in `tests/`. They cover the shared grid, click and drag detection, camera easing, location lookups, and Wikipedia links. The place API tests mock the geocoder, so they run without credentials or network access.

Run `pnpm exec playwright install chromium` once, then `pnpm run test:browser` for the coastal painting regression. It starts a local mock server and requires no PostgreSQL connection.

## Explore

**Demo artists** toggles fictional bordered ads, hand-drawn sketches, personal notes, clusters of small signs and vector illustrations on the globe and map. The original 60 sites start a piece every 20 seconds. Another 36 miniature scenes, patterns and doodles start one every 16 seconds. Across both groups, 78 are complete, 12 are paused and six are drawing. Selecting a pixel freezes the scene, and reduced motion shows a still frame. Choose **Start painting** on a demo piece to replace it with your own work. Demos disappear in Paint Mode and shared purchase views. They never create draft records, claims, payments, or inventory changes.

The 25 vector designs in `lib/artwork/designs.ts` combine with eight palettes and five poses in `lib/artwork/catalog.ts`. Run `node --import tsx scripts/export-demo-art.ts /tmp/my-art-gallery` with a new folder name to export all 1,000 SVGs and a browsable `index.html`. Adjust timing and site placement in `lib/simulation/`.

Press **Shift+T** to toggle the red camera route on the globe or equal-area map. Adjust the waypoints in `lib/globe-tour.ts` to change both the preview and the tour.

- Both views fill the viewport. Selecting a pixel opens a details panel and centers the pixel in the open space. Close the panel with its close button or Escape.
- **Globe** · Drag to rotate and scroll to zoom. Individual cells and sharper coastlines appear at close zoom. Select a cell to highlight it and center the globe on it. The 3D view requires WebGL 2.
- **Equal-area map** · Use the scroll wheel or zoom buttons to show individual cells, and drag to pan at higher zoom. Select **World view** to reset the map. With the map focused, use the arrow keys to move one cell at a time.
- Switch views to carry the selection with you. The information panel shows the cell immediately and fills in geographic context as it becomes available.
- The home globe opens over the visitor’s approximate country when available. The server uses Vercel’s country hint or the region in the browser’s language preferences.
- Use the search field in the map’s upper-right corner to find a city or town. Add a state or country to narrow the matches, then choose a result to frame and highlight its approximate area in either view.

## Paint pixels

Choose **Paint** on either view, zoom in, then click or drag with the brush. A pixel is eligible when land touches it or any of its eight immediate neighbors, including diagonals. Use **Move** to reposition the view and **Eraser**, **Undo**, or **Redo** to edit the draft. The same draft appears on both views. It is saved to PostgreSQL when configured and backed up in the current browser.

Saved drafts appear on other visitors’ maps and globes with a 60% white tint for 30 minutes after the last save. The preview refreshes every 15 seconds and on focus. It shows up to 25,000 recently saved pixel entries, with the newest draft winning overlaps. Purchases and your own work take priority. Drafts never reserve pixels or affect inventory. Shared purchase pages omit other visitors’ drafts.

While painting or reviewing a saved draft, you’ll see a private notice if another buyer saved an overlapping draft in the last 30 minutes. You can keep painting and reviewing your selection.

While Paint is active, press **Cmd/Ctrl+Z** to undo, **Cmd/Ctrl+Shift+Z** or **Ctrl+Y** to redo, and **B**, **E**, or **H** for Brush, Eraser, or Move. Hold **Space** while dragging to move the view temporarily, then release to resume your previous tool.

The selected color fills the land portion of each pixel. Water blends the selected color equally with a blue tint. **Checkout** opens drawing review with color counts and a $1.00 USD per-pixel estimate. Stripe checkout is available on deployments configured for payments. **Clear Selection** removes the current draft. Choose **Undo** to restore it. Confirmed colors appear in both views and cannot be repainted.

Select a purchased pixel to see its statement and website. Gold highlights the owner’s pixels with matching content, and blue highlights their other pixels. Signed-in owners can choose **Add content** or **Edit content**, then click more of their pixels or select a matching group before saving. Clearing both fields removes the content from the selected pixels.

Choose **Shareable Link** in the confirmation dialog or on a pixel you own to copy the link. Anyone can open it to see that purchase highlighted on the globe and equal-area map. Link previews include the purchase’s pixel count, area, location when available, and a public statement or website. The link keeps working when you edit that content.

## Search and share metadata

Set `SITE_URL` on Vercel to the final HTTPS origin when the launch domain is ready. The app falls back to Vercel’s production URL or the project’s `vercel.app` address. The homepage, Why, Learnings, Terms & Conditions, and Content Policy appear in `/sitemap.xml`. Confirmed purchase links provide their own canonical URLs and map previews. Preview deployments use `noindex`.

## PostgreSQL setup

1. Create a PostgreSQL database for Pixel Globe Rush.
2. Set `DATABASE_URL` in `.env.local` using the connection string for that database.
3. Run `pnpm run db:migrate`, then restart the app. The migration command records applied files and can be run again safely.

Set `ENABLE_EXPERIMENTAL_COREPACK=1` in Vercel for Preview and Production to use the pinned pnpm version. Vercel runs those migrations before each build using the target environment’s `DATABASE_URL`. Use a separate PostgreSQL database for Preview. The database role needs permission to apply the SQL migrations. A migration failure stops the deployment build.

An HTTP-only browser cookie identifies each anonymous draft. Previous reservations still expire automatically and can be released from the drawing review. With no database configured, the app still supports browser-only painting and price previews.

### Local pixel artwork benchmark

Create a dedicated local database named `pixel_globe_rush_benchmark` once. Set `BENCHMARK_DATABASE_URL` in your terminal using that database and your local credentials. Leave the normal development database in `.env.local`.

```sh
createdb -h localhost -U YOUR_LOCAL_ROLE pixel_globe_rush_benchmark
export BENCHMARK_DATABASE_URL='postgresql://YOUR_LOCAL_ROLE:YOUR_LOCAL_PASSWORD@localhost:5432/pixel_globe_rush_benchmark'
pnpm run bench:pixels
```

The benchmark applies the normal migrations and populates 100,000, 250,000, 500,000, 750,000, and then every currently purchasable cell. A seeded shuffle places pixel-art badges across the globe. The fixture uses confirmed drawings, owners, and content records with fictional brands and reserved `.invalid` URLs. Each stage reports storage and index sizes, query timings, index plans, and the size of a complete uncompressed pixel feed. These timings use one local client and omit HTTP latency and rendering.

```sh
pnpm run bench:pixels measure       # measure the current rows
pnpm run bench:pixels reset         # clear benchmark rows and keep schema/indexes
pnpm run bench:pixels run 500000    # seed one tier after reset
pnpm run bench:pixels reset
pnpm run bench:pixels run grid      # upper bound including all water cells
```

Run `DATABASE_URL="$BENCHMARK_DATABASE_URL" pnpm run dev` to inspect the artwork in the app. The benchmark command requires a local connection and checks the database marker before clearing any rows. `reset` also clears drafts or other activity created while using this benchmark database.

### PostgreSQL simulated checkout

Point `DATABASE_URL` at a separate test database and run `pnpm run db:migrate`. Set `PIXEL_SIMULATED_CHECKOUT=1` for `pnpm run dev` and leave `PIXEL_DRAWING_MOCK` disabled. Choose **Checkout**, then **Start simulated checkout**. Try a successful or declined payment, or interrupt capture. After an interruption, reopen the review and choose **Check simulated payment** to resume the same attempt. This mode runs only in development and uses its own simulated payment ledger.

Run the browser scenario with `TEST_CHECKOUT_DATABASE_URL` set to an empty, migrated test database and `pnpm run test:browser --workers=1 simulated-checkout.spec.ts`.

### Buyer sign-in

Configure email sign-in in a Clerk application and set `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` and `CLERK_SECRET_KEY` in `.env.local`. With both keys configured, buyers can paint anonymously and sign in from the drawing review to save their draft to their account. An existing account combines compatible browser and account drafts. If their colors conflict or a previous reservation is active, the app keeps both drafts and asks the buyer to resolve the conflict.

The database stores the verified account ID and a separate public owner ID. Mock mode and local development without authentication keys support anonymous painting.

### Stripe sandbox checkout

1. In Vercel, scope `STRIPE_SANDBOX_CHECKOUT=1`, the sandbox `STRIPE_SECRET_KEY` (`rk_test_…` or `sk_test_…`), and the Stripe destination’s `STRIPE_WEBHOOK_SECRET` (`whsec_…`) to the staging branch under Preview. Point that deployment at the separate staging database. Keep Cards enabled in the Stripe sandbox’s payment methods.
2. Redeploy staging. Use the sandbox’s **Your account** snapshot destination at `/api/stripe/webhook` and subscribe to the event types in the implementation plan. If the Preview domain uses Vercel Deployment Protection, configure the automation secret in the Stripe destination URL.
3. Paint an available pixel, open **Checkout**, and select **Continue to Stripe**. In Stripe Checkout, enter `4242 4242 4242 4242` with a future expiry and any three-digit CVC. The app verifies capture when you return. If you close the tab, the signed webhook can finish the purchase. After confirmation, the purchase should appear on a signed-out browser and be unavailable to other buyers.

For recovery without the buyer's browser, set a random `CRON_SECRET` in staging and schedule an authenticated `GET /api/stripe/reconcile` against the staging URL. Pass `Authorization: Bearer <CRON_SECRET>` and the Vercel automation bypass credential when required. Vercel's built-in cron only invokes Production deployments, so use a scheduler that can target Preview. The webhook also reconciles the individual event after storing it. Sandbox checkout is disabled on Vercel Production.

Refund or dispute events record the provider outcome and retain the pixel claims during review. From a terminal configured with staging's database and Stripe sandbox key, an operator can run `pnpm run stripe:sandbox:release <refund-or-dispute-id> <operator>` after a verified full reversal. The command rechecks the Stripe outcome, releases the claims in a transaction, and records the operator and timestamp. The public feed cache refreshes on its normal expiry.

### Live Stripe checkout on Vercel

1. Complete the mobile and policy launch checks in the implementation plan. In the live Stripe account, enable Cards and set the public Terms of Service URL to `https://<production-domain>/purchase-terms`. Live Checkout requires acceptance and records it on the Checkout Session alongside the app's terms version. Update that version in `lib/stripe-checkout.ts` when you revise the terms.
2. Create a live **Your account** snapshot webhook at `https://<production-domain>/api/stripe/webhook`. Subscribe to the same events listed for the sandbox in the implementation plan. In Vercel **Production**, configure `STRIPE_SECRET_KEY` with a live `rk_live_…` or `sk_live_…` key and `STRIPE_WEBHOOK_SECRET` with that endpoint's own `whsec_…`. Use the production PostgreSQL database and Clerk credentials. Keep mock and simulated flags disabled and leave the sandbox credentials scoped to Preview.
3. Set a random Production `CRON_SECRET`. Schedule an authenticated `GET /api/stripe/reconcile` against the production domain using `Authorization: Bearer <CRON_SECRET>`. Deploy with live checkout paused and confirm the job returns HTTP 200. The deploy applies the existing migrations, including `006` if needed.
4. Set `STRIPE_LIVE_CHECKOUT=1` in Vercel Production and redeploy when ready to accept real payments. Buy one available pixel with a real card. Confirm that Stripe shows one captured payment, the webhook delivery receives HTTP 200 or 202, the share link works while signed out, and a second buyer cannot buy the same pixel.
5. To pause new purchases, set `STRIPE_LIVE_CHECKOUT=0` and redeploy. Keep the live credentials and scheduler in place so existing Stripe sessions, payment recovery, and financial reviews can finish. Confirm that the review dialog shows the pause and that existing purchases remain public.

For an approved full reversal, run `pnpm run stripe:live:release <refund-or-dispute-id> <operator>` with the production `DATABASE_URL` and live `STRIPE_SECRET_KEY` injected into the command environment. The live command checks the current Stripe outcome and records the release in PostgreSQL.

A restricted key needs write access to Checkout Sessions and Payment Intents for session creation, expiration, authorization cancellation, and capture. It also needs read access to Charges, Refunds, and Disputes for financial review. Verify the assigned permissions in Stripe when testing the purchase and review flows. [Stripe restricted keys](https://docs.stripe.com/keys/restricted-api-keys)

### Mock drawing data

Run `PIXEL_DRAWING_MOCK=1 pnpm run dev` to test painting, drafts, conflicts, and simulated purchases without connecting to PostgreSQL. The mock seeds a 3×3 color grid on the Senegal coast near cell `1482:387`. Colored cells in that sample are already owned and uncolored cells are available. Choose **Checkout**, then **Start mock checkout** and **Confirm mock payment**.

Mock ownership and holds reset when the dev server restarts. Mock drafts use separate browser storage and a separate session cookie. Production always uses PostgreSQL when configured.

### Legacy payment confirmation

Set a long random `PIXEL_CONFIRMATION_TOKEN` on the server for your payment integration. After verifying a successful USD payment, have the trusted integration send `POST /api/drawing/confirm` with an `Authorization: Bearer <token>` header and a JSON body containing the hold `id`, a unique `paymentReference`, integer `amountCents`, and `currency: "USD"`. Keep the token server-side.

Confirmation checks that the hold is still active and its stored total matches the payment. It then locks all of the held pixels in the same transaction. Retrying with the same payment reference and hold ID returns the confirmed drawing. Checkout and payment-provider verification belong in the calling integration.

Run `TEST_DATABASE_URL=postgresql://... pnpm test` to include the PostgreSQL integration test. The test creates and removes an isolated schema.

## Geographic grid

`lib/pixel-grid.ts` defines a single cylindrical equal-area grid using a sphere with a radius of 6,371.0088 km and the projection `x = R × longitude`, `y = R × sin(latitude)`, with angles in radians. The grid has 3,281 columns and 1,044 rows. Each cell covers about 148.9 km², roughly the area of a 12.2 km square. The two surface dimensions vary with latitude.

IDs use `column:row` with zero-based indices from the western edge and the north pole. Longitude wraps at the antimeridian. Both views resolve clicks against the full grid and draw individual cell boundaries when they are large enough to read.

One million land-equivalent cells is an area estimate based on approximately 149 million km² of land. The project does not count land-intersecting or partially covered coastal cells. The coarse coastline and country data are intended for world-scale context and omit some small islands and coastal detail.

## Location data

- World geometry and the offline country and nearby-city lookups use [Natural Earth](https://www.naturalearthdata.com/about/terms-of-use/) 1:110m land, admin-0 countries, and populated places.
- City and town search uses [GeoNames](https://www.geonames.org/export/) data under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The bundled snapshot converts `cities500.zip` and `admin1CodesASCII.txt` into a smaller search file, with rounded coordinates and subdivision records. To rebuild it, download both files from the [GeoNames data directory](https://download.geonames.org/export/dump/) and run `python3 scripts/build-place-search-data.py path/to/downloads` from the repository root.
- A pixel counts as land if any part of it touches the bundled land geometry. Reverse geocoding uses the center of a land pixel and shows the neighborhood, city, and region when available. The atlas uses bundled country and nearby-place data as a fallback.
- To enable [Nominatim reverse geocoding](https://nominatim.org/release-docs/latest/api/Reverse/), set `GEOCODING_CONTACT` and run the database migrations. Set `NOMINATIM_REVERSE_URL` for a hosted or self-hosted endpoint that allows persistent caching. PostgreSQL keeps successful lookups by grid pixel without a time limit. Changing providers or deleting a cache entry allows a fresh lookup. One request at a time can look up each pixel. When the default public service is in use, requests sharing the database also share a cooldown. Excess requests use cached or bundled details without queueing. Keep public service use within the [Nominatim usage policy](https://operations.osmfoundation.org/policies/nominatim/), including the app-wide rate limit, attribution, and restriction against preloading a grid.
