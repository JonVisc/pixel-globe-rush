# Pixel Globe Rush implementation plan

**Schema status** — The Step 3 ownership, Step 4 pixel content, and Step 12 simulated checkout changes are approved. Production payment and moderation changes follow their implementation steps.

Step 6 uses a compact encoding of the existing drawing UUID as the share code. The public lookup reads published claims from confirmed drawings using the existing drawing-to-claims relationship.

## Player experience

1. Visitors see purchased colors on the globe and equal-area map. Selecting a paid pixel opens its statement and website alongside the geographic details.
2. The primary highlight covers all pixels owned by that buyer with the same statement and URL, across islands and purchases. A secondary highlight shows the buyer’s remaining pixels. Both overlays preserve the purchased colors. For blank content, the proposed default is to emphasize the selected cell and show the buyer’s other cells with the secondary highlight.
3. Visitors can paint anonymously and sign in at checkout. Review shows the unique pixel count and the server-calculated total. Drafts can overlap freely. If another buyer saved an overlapping draft within the last 30 minutes, show one private banner without counts, cell locations, or buyer identities.
4. After payment, a buyer can assign a statement and URL to one owned pixel or a selection of pixels. Editing one pixel preserves the content on other pixels.

### Eligible pixels

A pixel qualifies if the land geometry touches it, including at a corner. All eight immediate neighbors of each land-touching pixel also qualify. Eligibility extends one ring from land. Use the same mask in both views and on the server, with longitude wrapping at the antimeridian and latitude stopping at the poles. Small islands omitted by the bundled coastline data will not appear in the mask.

## Checkout

1. Freeze the reviewed pixel indices, colors, price, and currency in a checkout record. The provider collects card details and authorizes the amount. Pixels remain available through draft editing and card entry.
2. Before capture, atomically acquire claim rows for the entire selection and move the checkout to `securing`. The unique pixel index prevents two checkouts from securing or owning the same cell. If any pixel conflicts, roll back the entire acquisition, cancel the authorization, and return the buyer to their preserved draft.
3. Capture the authorized amount using an idempotency key. Publish the purchased colors only after verified capture and database confirmation. If capture definitively fails, release the claims. If the outcome is uncertain, keep the claims protected and reconcile with the provider before releasing or confirming them.
4. A refund or dispute keeps purchased pixels locked for review. Track payment and review status so support can determine what happened.

Draft overlap is advisory. If another active draft overlaps, show a general interest notice. If another buyer is securing overlapping pixels, show “Someone else is buying some of these pixels now.” Both notices let the buyer keep painting and disclose only the overlap state. The real drawing review has no timed reservation action. The legacy reservation flow is available only for mock purchases and for releasing previously reserved pixels.

## Proposed ERD

```mermaid
erDiagram
    OWNERS ||--o| PIXEL_DRAFTS : edits
    OWNERS ||--o{ PIXEL_DRAWINGS : checks_out
    PIXEL_DRAWINGS ||--o{ PIXEL_CLAIMS : claims
    OWNERS ||--o{ PIXEL_CONTENT : publishes
    PIXEL_CONTENT o|--o{ PIXEL_CLAIMS : appears_on
    PIXEL_DRAWINGS ||--o{ PAYMENT_ATTEMPTS : tracks
    PAYMENT_ATTEMPTS ||--o{ PAYMENT_EVENTS : receives
```

| Entity | Proposed responsibilities |
| --- | --- |
| `owners` | Stable owner ID, separate public ID, and optional unique authentication subject for linking an anonymous owner to an account. |
| `pixel_drafts` | One editable pixel and color selection per owner, with a revision and update timestamp. |
| `pixel_drawings` | Owner, immutable checkout selection, total in minor units, currency, checkout state, and timestamps. The drawing is the source of the `securing` or `confirmed` state. |
| `pixel_claims` | One row per claimed grid index, with drawing, paint color, and optional content assignment. The primary key on grid index enforces exclusive availability. |
| `pixel_content` | Owner, optional statement, and optional website URL. Reuse identical content within an owner’s collection. Changing an individual assignment preserves shared content on other cells. |
| `payment_attempts` | Drawing, provider references, idempotency key, payment and review status, and timestamps. Limit each drawing to one active payment attempt. |
| `payment_events` | Verified provider event IDs and processing status, keyed by provider and event ID for safe retries. |

Backfill stable owners from existing draft owner IDs and preserve confirmed claims and payment references. Verify the upgrade against a database containing existing drafts, holds, and confirmed drawings. Resolve legacy in-flight holds before switching checkout behavior.

## Commit checkpoints

| Commit | Deliverable | Acceptance checks |
| --- | --- | --- |
| 1. Pin the painting baseline | Cover the existing mock flow and shared draft behavior before changing checkout. | Ordered draft revisions, persisted edits, unique pixel counts, and selection continuity between views. |
| 2. Enforce land and coastal eligibility | Derive a shared eligibility mask from the existing geometry and grid. | Inland, corner-only land contact, diagonal neighbors, open ocean, and antimeridian wrapping. Both views and checkout agree. |
| 3. Add buyer identity and ownership | After ERD approval, add the owner schema, backfill existing data, and link anonymous drafts at sign-in. | Draft survives sign-in, legacy confirmed claims remain visible, and accounts can edit only their own pixels. |
| 4. Add pixel content and highlights | Support single-pixel and bulk edits, details panel content, and two highlight styles. | Same content across islands and purchases, different content for the same owner, isolated single-pixel edits, map keyboard navigation, and view switching. |
| 5. Show draft overlap | Show one advisory banner based on a boolean overlap query. | Two distinct active drafts can overlap and proceed to checkout. The query exposes no count, locations, or identities and excludes the current buyer. |
| 6. Add share links for purchased pixels | Give buyers a copyable short link on the site’s domain, such as `/s/<code>`, for each confirmed purchase. Opening it centers and zooms the globe to fit the purchase and highlights its published pixels, including disconnected groups. | An anonymous visitor can open the link and switch between the globe and map while retaining the highlight. Test one pixel, disconnected groups, and a purchase spanning the antimeridian. Verify that the link still works after content edits and never exposes draft, payment, or private account data. |
| 9. Make painting and checkout mobile-friendly | Tune the globe, map, and paint tools for touch. Make review, sign-in, and the Stripe checkout handoff usable on small screens. | Verify on iOS Safari and Android Chrome that buyers can pan, pinch to zoom, paint precisely, undo a stroke, and review the total. Cover keyboard and safe-area layout, card authentication, and preserving the draft on return, cancellation, or interruption. |
| 10. Define purchase terms and enforce content rules | Draft purchase terms and an acceptable-use policy for pixel colors, statements, and linked sites, including changes after purchase. Define prohibited content and when a violation can lead to removal or permanent forfeiture of the affected pixel rights. Obtain legal review of enforcement, notice, appeals, and refund and dispute handling. | Show the terms before payment and record the version accepted. Test a prohibited post-purchase edit through reporting, review, notice, appeal, and the approved outcome. Verify that any forfeiture applies only to the affected pixels and that paid records remain available for audit. |
| 11. Prepare SEO and the launch promotion plan | Make public pages discoverable with descriptive titles, canonical URLs, a sitemap, and share previews. Write a channel and timing plan covering prelaunch outreach, launch-week community and creator promotion, and follow-up advertising. Use the chosen domain when it is purchased and connected. | Verify crawlable public pages and accurate share previews on the launch domain. Document the audience, promotion channels, dates relative to launch, creative, links, and success measures. Schedule the advertising push around the domain going live and checkout passing its launch checks. |
| 12. Implement checkout with fake payments | Add a simulated provider to exercise database acquisition, capture, recovery, and review without a live connection to the payment provider. | Real PostgreSQL race with one winner and no partial claims or losing charge. Cover retries, declined and uncertain capture, interrupted confirmation, and locked pixels during refund or dispute review. |
| 7. Integrate Stripe in test mode | Integrate hosted card collection, transactional claim acquisition before capture, verified events, and reconciliation after the simulated checkout passes. | Test card authentication, concurrent checkout, duplicate and out-of-order events, payment amount and currency checks, and provider success before database confirmation. |
| 8. Enable live checkout | Enable live payments after staging purchase, policy enforcement, and recovery checks. | Verify purchase through public display and confirm that checkout can be disabled while existing purchases remain visible. |

The table is in execution order and preserves the existing checkpoint numbers. Steps 7 and 8 are the final two checkpoints. Use the mobile and purchase-policy checks as sign-off for public launch.

### Step 12 simulated payments

Migration `004` extends drawings with `checkout` and `securing` states and stores a frozen draft revision and currency. Each simulated checkout has one payment attempt. Its UUID is the request key for authorization and capture. The provider simulator records outcomes in a separate PostgreSQL ledger, so a restarted checkout can reconcile a captured payment before publishing. A securing claim uses an infinite expiry, which keeps it unavailable and unpublished without a timer. Existing finite and null expiries retain their legacy meanings.

Run the simulator only against a separate development database. Checkout endpoints and controls require an explicit opt-in and are disabled in production. The event table records simulated refund or dispute review events and deduplicates them by provider and event ID. Paid claims stay locked. Signed Stripe webhooks, automated reconciliation, and terms acceptance remain later checkpoints.

### Step 9 first pass and hosted preview

- Start with touch painting, map navigation, safe areas, and drawing review using the existing stylesheet. Test on narrow Chromium viewports locally, then use a hosted preview to test iOS Safari and Android Chrome. Verify sign-in and the Stripe return and cancellation paths after the test-mode integration in Step 7.
- Deploy to Vercel Preview with a separate hosted PostgreSQL database and a Preview-scoped `DATABASE_URL`. Vercel installs with `npm ci` and runs the migration script before the app build. Use development Clerk credentials if testing sign-in.
- Smoke-test draft persistence across reloads, overlap in two browser sessions, and anonymous sharing from seeded confirmed purchases. Check query latency with representative data before enabling live payments. The hosted preview can run these checks before Stripe checkout is available.

### Step 10 policy and moderation

The `/purchase-terms` and `/content-policy` pages display the approved public text. Before accepting live payments, confirm the seller’s legal identity, jurisdiction, support and appeals channels, notice and appeal timing, refund treatment, and enforcement language with counsel. Assign effective dates and version identifiers for checkout acceptance. Disclose the price, availability, forfeiture, and permanent purchase ban beside the checkout action and obtain explicit acceptance before starting payment.

**Proposed schema for approval.** No migration is approved for these changes yet.

```mermaid
erDiagram
    POLICY_VERSIONS ||--o{ PURCHASE_POLICY_ACCEPTANCES : governs
    PIXEL_DRAWINGS ||--o| PURCHASE_POLICY_ACCEPTANCES : records
    PIXEL_DRAWINGS ||--o{ PIXEL_REPORTS : identifies
    PIXEL_DRAWINGS ||--o{ PIXEL_FORFEITURES : preserves
    OWNERS ||--o{ PIXEL_REPORTS : submits
    PIXEL_REPORTS ||--o{ PIXEL_MODERATION_EVENTS : records
    OWNERS ||--o{ PIXEL_MODERATION_EVENTS : acts
    PIXEL_MODERATION_EVENTS ||--o| PIXEL_FORFEITURES : authorizes
    OWNERS ||--o| OWNER_PURCHASE_BANS : receives
    PIXEL_MODERATION_EVENTS ||--o| OWNER_PURCHASE_BANS : establishes
```

| Entity | Proposed fields and constraints |
| --- | --- |
| `policy_versions` | Immutable version ID, effective timestamp, and archived purchase terms and content policy text. Only reviewed, effective versions are eligible for acceptance. |
| `purchase_policy_acceptances` | Drawing ID as primary key, policy version ID, and server-recorded acceptance time. The drawing identifies the buyer. Existing drawings keep their history without a fabricated acceptance record. |
| `pixel_claims` | Active pixel claims remain unique by grid index. Add `moderation_state` with `published` and `hidden`. Existing claims default to `published`. Hide a pixel during review while keeping it unavailable for purchase. Public colors, content, and share previews omit hidden pixels. |
| `pixel_reports` | ID, pixel index, original drawing ID, reporter owner ID, reason, optional bounded details, creation time, and a private snapshot of the reported color and content. Identify a purchase by drawing and index so historical reports remain attached to that purchase after resale. Restrict duplicate active reports from one reporter for the same purchase and pixel. Index open reports and purchase history. |
| `pixel_moderation_events` | Append-only event ID, report ID, actor owner ID, event type, reason, and server time. Record review decisions, delivery of notices, appeals, and final outcomes. Index by report and event order. |
| `pixel_forfeitures` | Archive the affected drawing and pixel with the final moderation event, timestamp, and private evidence. The primary key is `(drawing_id, pixel_index)`, which allows the same pixel to be bought again while preserving earlier decisions. |
| `owner_purchase_bans` | One permanent ban per durable owner ID, with the authorizing moderation event and server timestamp. Keep the ban attached to the owner through account linking. Check it server-side before creating a payment attempt and again before acquiring claims for capture. |

1. Let signed-in visitors report a confirmed pixel. Validate claim identity and capture the reported content server-side. Reports alone do not affect publication or ownership.
2. Restrict decisions to authorized moderators. Scope a hide, restoration, or forfeiture to the specifically reviewed pixels. Validate the original drawing and current content in the same transaction so an old report cannot suppress a replacement edit or a later buyer’s claim. Prevent owners from republishing a hidden pixel while review is open.
3. Notify the buyer of the decision, policy basis, affected pixels, and appeal path. When the forfeiture decision is final, archive the affected claims, permanently ban the buyer from future purchases, and release those exact active claims in one transaction. Other buyers can then purchase the released pixels. Preserve the original purchase, payment, and moderation records. Serialize the ban and checkout eligibility checks on the owner record. Cancel attempts that have yet to enter capture and reconcile any uncertain capture or open payment dispute before releasing a claim with an unsettled financial state.
4. Test that a report alone leaves the claim intact, a hidden pixel remains unavailable, and a final forfeiture releases it exactly once. Verify that another account can buy the released pixel, the banned buyer cannot start or complete a later purchase, and an old report or share link cannot affect the new owner. Include simultaneous checkout, case replay, notices, appeals, and versioned policy acceptance.

### Step 11 search and launch promotion

Set `SITE_URL` to the final HTTPS domain once it is connected in Vercel. Redirect alternate production domains to the chosen domain through Vercel. The sitemap lists the public homepage, Why page, Terms & Conditions, and Content Policy. Share links carry their own canonical URL, text, and map image. Vercel previews carry a `noindex` directive, and preview robots files omit the sitemap announcement. Once the domain is live, verify the canonical URLs, submit `/sitemap.xml` in Google Search Console, and check homepage and purchase cards using their public URLs. [Google sitemap guidance](https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap)

Define launch day as the first day on the chosen domain after checkout, mobile review, and policy sign-off. Use the prior two weeks for testing and outreach.

| Timing | Audience and channel | Material and destination | Measure |
| --- | --- | --- | --- |
| Two weeks before launch | Invite a small group of geography, mapping, and indie-project contacts to the hosted preview. | A short demo showing city search, touch painting, and an example share card. Link to the preview and collect feedback directly. | Testers who complete painting and review, plus reproducible mobile issues. |
| Launch day and the following week | Post in mapping and indie-builder communities where promotion is allowed. Share the Why page with graphics and geography creators. | Use a short globe recording for the launch announcement, the Why page for the build story, and real `/s/` examples shared with the buyers’ permission. | Tagged visits, starts in Paint Mode, checkout completion, and shares by channel. |
| Weeks two through four | Follow up with communities and creators that sent engaged visitors. Test a small paid campaign once an advertising budget is approved. | Use the best-performing creative, with tagged links to the homepage. Report the city-search-to-checkout funnel and verified purchases. | Cost per completed purchase and net contribution after processing fees and refunds. Expand spend only if the measured economics support it. |

#### Launch campaign

Lead with **What spot on Earth would you paint?** The initial audience is map and geography fans, local communities with a strong connection to a place, and indie builders interested in how the globe works. Exploring is free. Buying pixels lets people add a message or link, then share a view centered on their purchase. Use the pixel billboard inspiration and the equal-area grid as the build story.

Record one 15–20 second demo with captions. Start with a city search, cut to painting a few pixels, then open a purchase link to show the globe centering on the design and displaying its message. Use a labeled demo or a real example shared with the buyer’s permission. Export a vertical cut for Reels and Shorts and a square or landscape cut for feed posts. Save a still of the painted area for groups that prefer images. Replace `[launch URL]` with the final domain before publishing. Use the homepage for discovery, `/why` for the build story, and a specific `/s/` link to show someone’s design.

| When | Where | What to post |
| --- | --- | --- |
| 10–14 days before launch | Personal X and Bluesky accounts, plus direct outreach to a few geography creators and people who know the demo city | Show a search-and-paint clip and invite a small group to try the preview on their phones. Ask which step was unclear and which place they chose. |
| Launch day | Personal X and Bluesky accounts, personal Facebook profile or project page | Post the short demo with the hometown question and a link to explore. Pin the main announcement on X. Leave time to reply and fix launch issues. |
| Days 1–3 | [r/SideProject](https://old.reddit.com/r/SideProject/) and one relevant local Facebook group | Use a founder post and a specific feedback question on Reddit. For Facebook, feature the group’s city and use its self-promotion thread or ask an admin if permission is unclear. Check community rules on the day of posting. |
| Days 3–7 | Instagram Reels, YouTube Shorts, and direct outreach to map creators or publications | Reuse the vertical demo. Pitch the equal-area globe or coastal edge cases to one or two people whose work fits the topic. A relevant first pitch is [The Map Room’s editorial tip inbox](https://www.maproomblog.com/contact/). |
| Weeks 2–4 | The strongest organic channels, with Product Hunt as an optional second launch | Share the first real designs with permission or a short build update. For Product Hunt, use the working globe, the demo, and a maker comment written for that audience. If a paid budget is approved, test only the creative and channel that already brought engaged visitors. [Product Hunt launch guidance](https://help.producthunt.com/en/articles/17734384-5-how-to-promote-your-launch-and-what-to-avoid) |

Skip a launch pitch on r/InternetIsBeautiful because its rules restrict stores and paid services. Treat geography communities as a place for a mapping discussion when local rules allow it. [r/InternetIsBeautiful rules](https://old.reddit.com/r/InternetIsBeautiful/about/rules/)

#### Draft posts

**Reddit · r/SideProject**

> **I built a 3D globe you can paint, inspired by the Million Dollar Homepage**
>
> I wanted the spot you picked to mean something, so I put the pixels on Earth. You can search for a town, explore for free, and buy pixels to leave a short message or a link. Your share link takes people straight to what you painted.
>
> The fun part to build was making every pixel cover the same area, even near the poles. I’m curious how the painting feels on your phone. Did you find the place you wanted, and could you tell when a gesture would paint versus move the globe?
>
> [launch URL]

**X · attach the demo**

> I built Pixel Globe Rush, a 3D globe you can paint. Find your hometown, a favorite trail, or the city where your project started. Explore for free, or buy pixels to leave a message and share your spot. Where would you paint first? [launch URL]

**Bluesky · attach the demo or a coastline close-up**

> A pixel near the poles covers the same area as one at the equator. That was my starting point for Pixel Globe Rush, a 3D globe you can paint. What place would you pick? [launch URL]

**Facebook · use a version tailored to the group’s city**

> I made an interactive globe where people can paint places that mean something to them. Here’s what it looks like zoomed in on [city]. You can explore it for free. If you could leave a little marker anywhere around [city], where would it go? [launch URL]

**Reels and Shorts · on-screen text**

> What spot on Earth would you paint? → Find a place → Paint your design → Share your spot. Explore Pixel Globe Rush.

#### Measurement

Tag social links using a distinct `utm_source` per channel, `utm_medium=organic_social` or `paid_social`, `utm_campaign=launch`, and `utm_content` for the creative. For example, use `/?utm_source=bluesky&utm_medium=organic_social&utm_campaign=launch&utm_content=globe_demo`. Keep canonical URLs clean and use plain links where a community prefers them.

Review referrers and page views in Vercel and reconcile confirmed orders with payment records. Paint starts, checkout starts, and share clicks require event instrumentation. Vercel’s dashboard availability for custom events and UTM reporting depends on the plan. Treat results as aggregate until purchase attribution is in place. Judge paid tests by cost per confirmed order against revenue after processing fees and refunds. [Vercel Web Analytics plan features](https://vercel.com/docs/analytics/limits-and-pricing)

### PostgreSQL index review

| Read or write path | Index coverage |
| --- | --- |
| Find the owner, read one draft, or link sign-in | `owners` and `pixel_drafts` primary keys and the unique `owners.auth_subject` constraint support direct lookups. |
| Find an owner’s latest drawing | `pixel_drawings_by_owner` matches the owner filter and newest-first sort. |
| Acquire pixels and look up a selected pixel | The `pixel_claims` primary key enforces one claim per grid cell. |
| Page through published pixels or read a shared purchase | The confirmed-pixel partial index supports pagination, and `pixel_claims_by_drawing` supports lookup by purchase. |
| Poll for overlapping drafts | PostgreSQL expands the recent drafts’ JSON arrays. With 30,000 synthetic drafts and 600 recent drafts of 100 pixels each, a one-pixel no-overlap request took 18 ms locally. A B-tree on `updated_at` left the sequential scan in place. For a 100-pixel no-overlap request, the current query took 607 ms and a JSONB containment rewrite took 330 ms. The rewrite’s plan did not use its candidate 126 MB GIN index. These are single local measurements on synthetic data. |
| Read or refresh a pixel’s place names | `pixel_place_cache` uses the grid pixel index as its primary key. A short database lease prevents concurrent lookups for the same pixel. The index on provider and last attempt supports the public provider’s shared cooldown. |

The relational prototype used `draft_pixels` with primary key `(owner_id, pixel_index)`, a foreign key to `pixel_drafts`, and a secondary index on `(pixel_index, owner_id)`. With three million draft-pixel rows, the 100-pixel no-overlap lookup used the secondary index and ran in 0.07 ms. Replacing 100 rows took about 0.47 ms and the secondary index occupied 64 MB. This prototype used integer owner IDs and omitted application transaction and paid-claim checks. Verify with UUIDs, real save traffic, and contention before approval and a migration. For Step 7, verify payment-reference and provider-event uniqueness, plus indexes for reconciliation queries, against the approved payment schema.

Run tests, lint, and type checking at each checkpoint. Run PostgreSQL integration tests for schema and transaction changes. Verify visible changes on the globe in a WebGL 2 browser and on the map with keyboard navigation.

## Open decisions

- Confirm launch pricing and currency. The existing review uses $1.00 USD per pixel.
- Approve the Step 10 schema before implementing moderation migrations.
