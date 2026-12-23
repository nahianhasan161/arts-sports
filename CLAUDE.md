# Arts Sports — Claude quick context

Bangladesh sports e-commerce + (planned) offline POS. Custom jersey is the key product.
**Read only what the task needs.** This file is the map; don't re-explore the repo.

## Context files (read at session start)
Always read `context/progress-tracker.md` first (current goal, in-progress work, open questions).
Read the others when the task touches them:
- `context/project-overview.md`: what the product is, user flows, scope
- `context/architecture.md`: stack, boundaries, storage, auth, **invariants** (new routes, tables, features)
- `context/code-standards.md`: TS/Next/i18n/API/migration conventions
- `context/ui-context.md`: colour tokens, fonts, radius, layouts, icons (any UI work)
- `context/ai-workflow-rules.md`: scoping, what to ask before doing, definition of done
After meaningful work, update `context/progress-tracker.md` (and the other context files if a decision changed).

## Stack
- Next.js 16 App Router (webpack mode), React 19, TS, Tailwind 3, shadcn/base-ui, Zustand, TipTap
- Supabase = DB + auth. Images = Cloudflare R2 (falls back to Tigris if R2 keys unset)
- Hosting: Cloudflare Workers via OpenNext (`wrangler.jsonc`, `open-next.config.ts`). Free plan (10 ms CPU): the domain belongs to the
  guard Worker `workers/guard/` (edge cache, retries, "try again" page instead of Error 1102), which calls `arts-sports` via a service binding
- Next 16 differs from training data: if unsure about an API, read only the matching file
  under `node_modules/next/dist/docs/01-app/` (see AGENTS.md). Uses `src/middleware.ts`.

## Commands
- `npm run dev` / `npm run build` / `npm run lint` / `npx tsc --noEmit` (typecheck)
- Branches: `dev` = testing site (arts-sports-dev Worker, own Supabase), `main` = production. Push deploys
  (`.github/workflows/deploy.yml`, per-env secret `APP_ENV`; `docs/cloudflare.md` §9). Work on `dev`, merge to `main` to release.
  GitHub Actions is the ONLY deployer. Cloudflare's own Git build (Workers Builds) must stay disconnected: it has no env and
  overwrote good deploys with sign-in-broken ones. `npm run build` runs `scripts/check-build-env.mjs` first and fails without NEXT_PUBLIC_SUPABASE_*.
- `npm run deploy` (Cloudflare, production, manual) — only when asked
- Migrations: `node scripts/apply-sql.mjs` (pending) or `--only <timestamp>`; needs
  `SUPABASE_ACCESS_TOKEN`. Supabase CLI can't reach the DB here. Never `--force`.
  **Ask before applying any migration to the live DB.**

## Layout (where to look)
- `src/app/` pages; `src/app/admin/*` admin pages; `src/app/api/*` route handlers
- `src/lib/admin/auth.ts` — `requireAdmin`, `requireSuperAdmin`, `requireUser`, `handleAdminError`
- `src/lib/auth/permissions.ts` — `requirePermission("orders.manage")` etc. (codes mirror `permissions` table)
- Supabase clients: `lib/supabase/client.ts` (browser, `getSupabaseBrowserClient`),
  `server.ts` (`getSupabaseServerClient`), `service.ts` (`getServiceSupabase`, bypasses RLS, server only),
  `lib/admin/supabase.ts` (`getAdminSupabase`)
- Website orders (2026-12-12): list `app/admin/online/orders/page.tsx` (Active / Rejected-cancelled), record page `orders/[id]` (`components/admin/orders/OrderRecord.tsx`, API `api/admin/orders/[id]`),
  Reject / Bring back `OrderActions.tsx` → `api/admin/order-confirmation` → SQL `admin_set_order_confirmation` (`20261212100000`, applied live 2026-12-12: reject cancels + frees stock), new-order bell `OrderBell.tsx` (browser → Supabase, no Worker), text `admin.orders.*`.
  Cancel / return from the order page or the Cancellations / Returns lists (order picker): `components/admin/orders/CancelReturn.tsx`; cancel execute → SQL `order_cancel_apply` (`20261212130000`, applied live 2026-12-12, frees stock).
- Bulk actions (2026-12-12): `components/admin/bulk/Bulk.tsx` (tick rows, floating bar, one request per row with progress/Stop), used on website orders, custom jersey board, products (AI search text / description) and Media (AI alt text); text `admin.bulk.*`.
- Payments: `lib/payments/` (gateway interface in `gateway/`, UnivaPayment impl, `state-machine.ts`)
- Courier: `lib/courier/` (Steadfast, Pathao). Tracking: `lib/tracking/` (`events.ts` browser fan-out to Meta/GA4/GTM dataLayer/TikTok/Pinterest,
  `server.ts` server events to Meta CAPI/TikTok/Pinterest/GA4 MP, ids + event names in `config.ts`; tags in `components/seo/Pixels.tsx`, off under /admin and on localhost).
  One source (2026-12-11): the site code, not GTM (GTM is skipped while the GA4/Meta id is set). Browser events also go through POST `/api/e` (shop API Worker) to Meta + TikTok with the same id; Lead/Purchase only from order/payment code.
  Small steps (view_cart, checkout_error...) = `trackStep()`, GA4 + Clarity only; bag / wishlist / sign-up are read from the stores in `components/seo/FlowTracker.tsx`. Every "add to bag" button calls `trackEvent("AddToCart")` itself. The `main` deploy drops the platforms' test codes from `APP_ENV`.
  Owner: a COD order = Lead, paid online = Purchase. Product ids are sent as `product_group` (= feed `item_group_id`). Clarity masks: `data-clarity-mask` on checkout, order, track, account pages. Owner's guide: `docs/ads-tracking.md`
- AI writer (2026-12-09): `lib/ai/json.ts` picks Cloudflare Workers AI (`lib/ai/cloudflare.ts`, REST, env `CLOUDFLARE_AI_*`) else Claude; every
  Workers AI call is counted in Neurons in app_settings `ai_usage` (`lib/ai/usage.ts`) and stops at the 10,000 free/day. Admin page
  `/admin/online/usage` (Free limits & usage, admins only; `components/admin/usage/UsageView.tsx`, API `api/admin/usage`, Cloudflare GraphQL in
  `lib/admin/cloudflare-usage.ts`). Uses: SEO text, product form "Write with AI" box on Description + Specs tabs (notes for the AI, description/specs/both; `AiWriteBox.tsx`, `writeProductCopy`, `api/admin/products/[id]/describe`), Photos library alt text (`api/admin/media/[id]/describe`).
- Print files (2026-12-11): `/admin/{online,offline}/dtf` (perm `custom_orders.manage`, text `admin.dtf.*`, UI `components/admin/dtf/`, `DtfTool` = two tabs). Nothing is stored; pixel work is in the browser.
  **Whole jersey** (`JerseyStudio`, sublimation, 150 DPI): Qwen 3.8 27B on Workers AI finds pieces + logos (`lib/ai/jersey-reader.ts`, `lib/dtf/jersey.ts`, API `dtf/read`); the browser paints over logos and backdrop
  (`lib/dtf/fill.ts`), the image AI draws each piece (`lib/dtf/{jersey-client,redraw}.ts`, API `dtf/redraw`; later pieces are shown the first), colours are moved back to the photo's, then size in cm + bleed + mirror → PNG.
  **One print or logo** (`DtfStudio`, DTF, 300 DPI): redraw on a key colour, cut-out, hard edges (`lib/dtf/{client,worker,pixels,png}.ts`).
  Image models: list + sizes + cost in `lib/ai/image-models.ts`, calls in `lib/ai/draw.ts` (Cloudflare free; OpenAI / Gemini / fal once `OPENAI_API_KEY` / `GEMINI_API_KEY` / `FAL_KEY` is set); default model, added models and
  daily $ stop = app_settings `image_ai` (admins, "AI settings" on the page, API `dtf/models`). app_settings is publicly readable: never store a key there. Provider replies are passed on unread because of the CPU limit.
  The screens show the free allowance as credits (1 credit = 100 Neurons, 100 a day; `lib/ai/credits.ts`); code and the `ai_usage` count stay in Neurons.
- SEO: `lib/seo/` (`product-seo.ts` auto text + `products.seo` override, `ai-writer.ts` prompts (via `lib/ai/json.ts`), `indexnow.ts`, `store-facts.ts`, `llms.ts`);
  product form SEO tab `SeoPanel.tsx` + API `api/admin/products/[id]/seo`; feeds `lib/feeds/items.ts` (`/api/feeds/meta`, `/feeds/google.xml`);
  `/llms.txt`, `/llms-full.txt`, sitemap, robots. SQL `20261126110000_seo_and_tracking.sql` (applied live 2026-11-27).
- Pricing: `lib/pricing.ts` (must match the order RPC in SQL; `scripts/test-pricing-parity.mjs`)
- i18n: `src/i18n/` + `messages/{en,bn}.ts`; new UI text goes through `t()`. DB has `*_bn` columns.
- Types: `src/types/index.ts` (large — grep for the type you need)
- Catalogue (Phase 2): `lib/services/catalog.ts` (terms, collections, reviews reads), pages `/team/[slug]`, `/collection/[slug]`,
  admin `/admin/online/catalog` + `/admin/online/reviews`; SQL `20261111100000_catalog_phase2.sql` (needs `20261108200000` first)
- Custom jersey (Phase 3): `lib/custom-jersey/` (`pricing.ts` shared estimate, `server.ts` status moves/payments/notify,
  `roster.ts` CSV/xlsx import), `components/custom-jersey/`, pages `/custom-jersey`, `/custom-jersey/order/[token]`,
  admin `/admin/online/custom-orders` (board) + `/admin/online/custom-jersey` (prices); SQL `20261113100000_custom_jersey.sql`.
  Staff "Edit page" on /custom-jersey: `AdminEditBar.tsx` toggles in-place edit mode (`lib/custom-jersey/edit-mode.ts`; pencil/+ on design + fabric
  cards, editors in `components/admin/custom-jersey/InlineEditors.tsx`); "All designs & prices" opens `PageEditor.tsx` (designs + `CustomJerseySetup`).
  Steps (owner, 2026-12-22): price sent → customer confirms → advance → queue → mockup → printing → cutting → sewing. Price confirmed or not = `isBeforeApproval()`, staff moves = `staffMoves()` (`types.ts`); SQL `20261222110000` (see tracker for live state).
  Its payments are in `custom_order_payments`, not `payments`. Customer access = `access_token` in the URL, no login.
  Fabric close-ups: `lib/custom-jersey/fabric-pictures.ts` (uploaded picture first, else `public/fabrics/` by name; drawn ones are marked `drawn`), zoom dialog `FabricViewer.tsx`, files made by `scripts/draw-fabrics.mjs`.
  Design catalogue: admin `/admin/{online,offline}/designs` (`components/admin/designs/DesignCatalog.tsx`, API `api/admin/custom-jersey/designs`);
  categories are rows in `custom_design_categories` (staff add them), designs are `custom_gallery`; helpers `lib/custom-jersey/designs{,-server}.ts`.
  Fabric stock (kg): `/admin/{online,offline}/fabric-stock`, API `api/admin/fabric-stock`, `lib/custom-jersey/fabric-stock.ts`,
  table `fabric_moves` + view `fabric_stock` + `fabric_purchase()`, SQL `20261118140000_fabric_stock.sql` (applied live 2026-11-18).
  Making cost: accessories stock (pcs) `/admin/{online,offline}/accessory-stock` + production batches `/production`
  (`components/admin/production/`, APIs `api/admin/{accessory-stock,production}`, `lib/custom-jersey/production.ts`; garments rate card
  in `app_settings.garment_rates`). SQL `20261118150000_production_costing.sql` (applied live 2026-11-19): batch = many orders, print shop +
  garments are suppliers (their charges go into `supplier_balances`), cost views `production_batch_totals` / `production_line_costs`.
- Shop (Phase 4): `lib/pos/` (`server.ts` helpers + error text, `codes.ts` Code128/QR, `types.ts`), `components/admin/pos/` +
  `components/admin/inventory/`, pages under `/admin/offline` (see below), `/admin/online/inventory`, `/admin/online/customers`;
  APIs `api/admin/{pos,inventory,customers}`; SQL `20261114100000_pos_stock_crm.sql` (needs `20261113100000` first).
  Shop sales are in `pos_sales`/`pos_sale_items`/`pos_payments`, not `orders`. Stock changes go through `stock_apply()`.
  Register catalogue is cached on the device: `lib/pos/catalog-store.ts` (IndexedDB) + `lib/pos/catalog.ts`, APIs `api/admin/pos/{catalog,stock}`.
  Due + collect later (`20261223100000_pos_due_pickup.sql`): `pos_sales.due_amount` / `pickup_status`, `DueBox.tsx`, API `pos/sales/[id]/collect` → SQL `pos_sale_collect`; text `shop.due.*`.
  POS catalogue is kept on the device: `lib/pos/catalog-store.ts` (+ `catalog.ts`, APIs `pos/catalog`, `pos/stock`); screens search it locally.
  Text for these screens: `i18n/messages/shop.{en,bn}.ts`. Staff accounts enter `/admin`; the menus filter by permission.
- Supplier purchases: pages `/admin/{online,offline}/purchases` (POS-style buy screen) and `/suppliers`, `/suppliers/[id]`
  (details, bought/paid/due, pay form); `components/admin/purchases/`, `lib/pos/purchases.ts` + `purchase-types.ts`,
  API `api/admin/purchases` + `api/admin/inventory/suppliers?id=`. SQL `20261117120000_supplier_purchases.sql`
  (`supplier_purchase()` wraps `inventory_receive`, `supplier_pay()`, `supplier_payments`, view `supplier_balances`).
  Corrections: `supplier_purchase_edit()` / `supplier_payment_void()` (reason required, kept in `stock_receipt_edits`),
  SQL `20261117130000_audit_actor_and_corrections.sql`.
- Audit "who": routes that write must call `getServiceSupabase(user)` (sends `x-actor-id`; `audit_row_change` records
  that person). A bare `getServiceSupabase()` write is logged as "system". SQL fns can also `set_config('app.actor_id')`
  and `app.audit_reason`. History UI: `components/admin/purchases/History.tsx`, Stock row history `inventory/ItemHistory.tsx`.
- Shop contact (phone, WhatsApp, email, address, map link): Admin → Settings → app_settings `store_*`; `lib/store-contact.ts` (defaults),
  server `getStoreContact()` (`store-contact-server.ts`), client `useStoreContact()` / `<ContactPhone|Email|Address>` (`components/contact/StoreContact.tsx`, provider in root layout).
- Storefront menu, social links: `lib/nav.ts`. No root/shop `loading.tsx` (it hides server HTML and breaks redirects).
  Parts loaded on demand in the root layout must not throw when the download fails: use `loadChunk()` (`lib/load-chunk.ts`), as `Drawers.tsx` does. Error pages reload (`lib/use-error-recovery.ts`), never `reset()`.
  Old builds' JS stays live 7 days (`scripts/keep-old-files.mjs`, CI).
  Click feedback instead: `components/layout/NavProgress.tsx` (top bar, all pages) + product-card preview (`lib/store/nav-preview.ts`, `ProductPreview.tsx`, drawn by `SiteChrome`). Gold text on the storefront = `text-gold-ink` (readable), not `text-accent-gold`.
- Labels: one shared `components/admin/inventory/LabelSheet.tsx` (QR/barcode, price, buying-price mark, sheet presets, print via portal).
  Product sport = `products.sport_id` → `sports` (API `api/admin/sports`); gender may be `unisex`. Both written by the products API after
  `admin_save_product` (SQL `20261202100000_product_sport_unisex.sql`, applied live 2026-12-02).
  Shop sport filter (`/shop?sport=`, sidebar "Sport" card) uses `sport_id` first, words only for products with no sport (`lib/sports.ts`, `lib/services/sports.ts`).
- Sport pages (ad landing pages, 2026-12-10): `/sport/{football,cricket,badminton}` = `components/sport/` (hero grounds in `sport-hero.css`), data `lib/services/sport-landing.ts`,
  text `i18n/messages/sport.{en,bn}.ts`. What shows first here and on the home page (club jerseys, gear with big items first): rules in `lib/products/picks.ts`. A new sport = `STORE_SPORTS` + its entry in each per-sport map (tsc lists them).
- Custom jersey prices (owner, 2026-12-11): each fabric has the price of 1 piece and a lowest price from 10 pieces; `slideTiers()` fills `price_tiers` between them, staff type only the two ends
  (Jersey prices page, "Edit page" pencil; API `lowest_price`). Groups `custom_fabrics.category` = basic/premium/exclusive. Collar is free below `pricing.collar_from` (5) pieces. No % discount on the whole order
  (`normalizePricing()` forces `tiers` to 0%). Customer sees the steps in `components/custom-jersey/PriceLadder.tsx`. SQL `20261211100000_custom_jersey_price_groups.sql` (applied live 2026-12-11).
- Custom jersey size chart (owner, 2026-12-11): `lib/custom-jersey/size-chart.ts` (data, boys' age sizes, `parseAgeSize`), `components/custom-jersey/SizeChart.tsx`. Website team list = chart sizes for boys; POS keeps `BOYS_SIZES`.
- Client i18n: `useT()` from `src/i18n/client.ts` (reads the `lang` cookie). **Bangla is the default locale**; English is the switch.
  Header/footer text: `i18n/messages/site.{en,bn}.ts`. Admin menu, dashboards, branches: `admin.{en,bn}.ts`.
- Theme: light/dark via the `dark` class on `<html>` (`lib/theme.ts`, toggles in `components/layout/Preferences.tsx`).
  Brand colours are CSS variables in `globals.css` (`--c-*`), mapped in `tailwind.config.ts`. Use the token classes
  (`bg-surface-card`, `text-on-surface`, `border-border-light`...), not `bg-white`/hex, or dark mode breaks.
- Admin = two apps under one gate (`app/admin/layout.tsx`: auth + permissions, context in `components/admin/access.tsx`):
  **`/admin/online`** (website; sidebar shell `online/layout.tsx`, menu `NAV` in `components/admin/nav.ts`) and
  **`/admin/offline`** (shop; top-menu shell `offline/layout.tsx`, menu `OFFLINE_NAV`). `/admin` is the app chooser.
  Products, stock, customers are shared: the offline pages re-export the online ones. Old `/admin/<page>` URLs are
  redirected in `middleware.ts` via `lib/admin/paths.ts`. A new page needs a nav entry and `admin.nav.<id>.{name,desc}` text.
  The site header/footer are hidden under `/admin` (`components/layout/SiteChrome.tsx`).
- Admin UI kit (Odoo-style, 2026-11-30): `components/admin/shell/` — `<PageBar>` fills the shop shell's control-panel row (title, primary, ⋮, search, right),
  `SearchFacets`, `DateRangeButton`, `DataTable`, `EmptyState`, `Record.tsx` (record page parts + `Timeline`), `CommandPalette` (Ctrl+K). New shop pages use these, not their own h1.
  Shop menus = `OFFLINE_MENUS` in `nav.ts`. Bills: `components/admin/pos/bills/` (list + `/admin/offline/orders/[id]` record page).
- Offline app: `/admin/offline` = Odoo-style app grid (one tile per page the person may open, `app/admin/offline/page.tsx`); `/admin/offline/dashboard` = shop summary (shop cards, `api/admin/store/overview`; owner sees `TodaySummary`), `/admin/offline/pos` = full-screen register
  (`components/admin/pos/register/`: bill + numpad, payment on the bill (`PayBox`, no payment page), product grid; text `shop.register.*`), `orders` (bills/returns),
  `custom-jersey`, `cash` (drawer), `branches` (= `showrooms` table); receipts at `/admin/offline/pos/{receipt,custom-receipt}/[id]`.
  Online dashboard: `/admin/online` (`api/admin/overview`); guide text in `components/admin/help/guide.ts`.
- Demo data: `supabase/demo/{seed,seed-extra,seed-accessories,seed-realistic,remove}.sql`, run with
  `node --env-file=.env.local scripts/demo-data.mjs seed|realistic|remove [--dry-run]`. `seed-realistic` makes it look like a real shop;
  photos from `public/demo/photos/<slug>.jpg`. Demo reviews are hidden on the site unless `SHOW_DEMO_REVIEWS=1`.
  All demo ids start with `demo-`. Ask before running it on the live DB.
- Search: `lib/search.ts` (synonyms) + `lib/services/search.ts` (`searchProductIds`), header suggestions `api/shop/suggest`;
  optional SQL `20261126110000_product_search.sql` (applied live 2026-11-27). Policy pages are bilingual (`LegalPage({en,bn})`, `app/<policy>/bn.tsx`).
- Product videos: `products.videos` JSONB (links + small R2 clips), `lib/media/video.ts` (parse/embed), `video-compress.ts` (browser shrink),
  API `api/admin/products/[productId]/videos`, admin `ProductVideoManager`, storefront `components/product/ProductVideo.tsx`. SQL `20261126100000_product_videos.sql` (applied live 2026-11-27).
- Product import + specs paste: `lib/products/{import,spec-paste}.ts`, `components/admin/products/ProductImport.tsx` (Import button on products page),
  API `api/admin/products/import` (`?sheet=` Google Sheet link → CSV, `?image=` picture proxy). Unknown sheet columns become specs.
- Rotate a product picture: `lib/media/rotate.ts` (browser canvas; reads `/api/media/<path>?raw=1`, answered by the guard from its R2 binding `MEDIA`; a plain `/api/media` link redirects to the media host, which has no CORS) → PUT `api/admin/products/[productId]/media` (new path, old file kept for published pages).
- Colour media: `products.color_images` (colour → list of pictures / `video:<key>`) + `products.default_variant` (shown first); paste hook `lib/media/paste.ts`, `lib/products/color-images.ts`, admin `ColorPhotos.tsx` (`VariationsPanel`: variation list + per-colour pictures in one, Variations tab), API `api/admin/products/[productId]/color-images`; SQL `20261127100000_product_color_images.sql` (applied live 2026-11-27).
- Product variations: admin `components/admin/products/VariantEditor.tsx` (WooCommerce-style list, add on purpose) + model `variants.ts`.
  Storage is still colour × size (`admin_save_product` stores every pair; pairs not added = off, 0 stock). Product page reads on-pairs via `getVariantCombos()`.
- Stock lots + numbered pieces (not custom jersey): every supplier purchase line = a lot (`stock_lots`, shelf per shop `stock_lot_stock`,
  history `stock_lot_moves`); products with `track_units` get one `stock_units` row per piece. A trigger on `inventory_movements` moves lots
  for every `stock_apply()` (sale FIFO unless a lot/piece is scanned, return back to its lot, transfer keeps lots); `stock_lot_sync()` lines
  lots up with `product_stock`. Hints from scans: `*_lots` wrappers (`pos_create_sale_lots`, `pos_return_sale_lots`, `inventory_adjust_lots`),
  API helper `lib/pos/lots.ts` (`rpcLots` falls back before the migration). Bill line `cost_price` = the lots' real cost (purchase discount/transport
  shared). Label number's last 7 digits = "1"+lot no / "2"+piece no (`labelRef` in `lib/pos/label-code.ts`). Trace page `/admin/{online,offline}/trace`
  (`components/admin/inventory/Trace.tsx`, `lib/pos/trace.ts`, API `api/admin/stock/{trace,lots}`), purchase label sheet `/admin/offline/pos/purchase-labels/[id]`,
  toggle `api/admin/products/[productId]/track-units`. SQL `20261129100000_stock_lots_units.sql` (applied live 2026-11-29). Plain products (no colour/size) and online orders are not lot-tracked.
- Shop price vs website price (SQL `20261224120000`): register = `get_effective_prices()`, website = `get_online_prices()` (less `online_discount_percent`); `products.price` is the WEBSITE price, so never use it for the shop.
- Database backup (`docs/backup.md`): nightly GitHub job → file in a private R2 bucket (not encrypted; owner-only download). The repo and its logs are public: never print data in a workflow, never store a dump as an artifact.
- Supplier stock on the website (2026-12-10, SQL `20261210100000_supplier_stock_online.sql`, applied live 2026-12-10): `stock` = ours, `online_stock`/`online_sizes` = ours
  free + suppliers' (triggers). Storefront reads must use `lib/services/online-stock.ts`; admin shows the two apart (`lib/pos/supplier-stock.ts`). Order lines that
  wait for a supplier = `order_supply` (website orders, and the register's pre-orders via `pos_sale_id`, SQL `20261224100000`), handled in Stock → "To bring" (`components/admin/inventory/ToBring.tsx`, API `api/admin/stock/to-bring`).
  Supplier's Google Sheet: `components/admin/inventory/SupplierSheet.tsx` (link rows / add products) + automatic check every 6 h
  (`lib/pos/supplier-sheet-sync.ts`, cron of the shop API Worker, last result in `supplier_sheet_checks`).
- Jersey kits = sub-categories of Jersey (`home`, `away`, `3rd-kit`); sleeve = catalogue term type `sleeve` (`half`/`full`), shop filter `?sleeve=`. A new `/shop` key goes in
  `SHOP_QUERY_KEYS`, the guard's and the snapshot's `SHOP_KEYS`.
- Business report (owner): `/admin/{online,offline}/reports` (perm `reports.financial`), sums in `lib/admin/report.ts` (rules at the top),
  API `api/admin/reports`; spendings `lib/admin/expenses.ts` + API `api/admin/expenses` + table `expenses` (SQL `20261128100000_expenses.sql`, applied live 2026-11-28);
  UI `components/admin/reports/` (print + CSV), text `admin.report.*`.
- Loyalty points (Phase 5): `lib/loyalty.ts` (rules mirror + error text), `lib/loyalty-server.ts`, SQL `20261129120000_loyalty_points.sql` (applied live 2026-11-29):
  ledger `loyalty_moves`, `customers.points_balance`, settings `loyalty_*`. Shop = `pos_create_sale` `points`; website = `create_order_with_points`;
  custom = `custom_order_use_points`. UI: `register/PointsPanel.tsx`, `account/MyPoints.tsx`, `admin/customers/PointsCard.tsx`, API `api/account/points`.
- Static storefront (Workers Free, 2026-12-04): `scripts/static-snapshot.mjs` (CI step "Save public pages") starts `.next/standalone/server.js`,
  crawls public pages + sitemaps/feeds into `.open-next/assets/__static/` + `manifest.json`; the guard answers from it (HTML, RSC payload,
  redirects; prefetches get 204). `/shop` filter sets without a file get plain `/shop` and `app/shop/ShopLive.tsx` rebuilds in the browser
  (`lib/services/shop-page.ts`). Product price/stock refresh in the browser (`app/products/[slug]/LiveProduct.tsx`). Browser reads:
  `lib/storefront/reads.ts`, `lib/custom-jersey/designs-browse.ts`. Admin "Publish site" (`components/admin/PublishSite.tsx`,
  API `api/admin/publish`, env `GITHUB_PUBLISH_*`) re-runs the deploy. Architecture invariant 9.
  Shopper APIs (checkout, payments + webhooks, track, account, returns, reviews, custom-jersey orders, `/api/auth/callback`...) run in the
  **shop API Worker** `workers/shop-api/` (`arts-sports-shop-api`, no public URL, guard binding `SHOP_API`): same route handlers, plain router,
  shims for next/server|headers|cache (`workers/shop-api/shims/`), env baked by `scripts/build-shop-api.mjs`. New shopper route = add to
  `workers/shop-api/routes.ts` + guard `SHOP_API_ROUTES` (build fails if they differ). New top-level folder in `src/app` = add to guard `APP_SEGMENTS`
  (unknown addresses get the saved 404 there; build fails if one is missing). Guard logs "guard: to site <path>" for non-admin requests that reach Next.js. Order pages are shells: `/order/[id]/confirmed`
  (`OrderConfirmedLoader` + `api/orders/[id]/confirmation`, data `lib/orders/confirmation.ts`), `/custom-jersey/order/[token]`;
  `/account` is guarded in the browser (`components/account/AccountGate.tsx`); `/admin` too (`app/admin/layout.tsx`), middleware does no auth.
  Admin off the Worker (2026-12-13, architecture invariant 10): every admin page is a saved shell (snapshot finds them in `src/app/admin`; `[id]` pages read the id with
  `useAddressId()`, not `params`), every `/api/admin/*` route runs in the **admin API Worker** `workers/admin-api/` (`arts-sports-admin-api`, guard binding `ADMIN_API`,
  table built from the folders by `scripts/build-shop-api.mjs`, AI + R2 bindings). A route that must stay on Next.js = guard `ADMIN_API_SKIP`.
- WebMCP (browser AI assistant tools): `lib/webmcp/` (`tools.ts` read-only, `cart-tools.ts` cart + `fill_checkout` → `checkout-prefill.ts` → checkout page; never places the order),
  mounted by `components/seo/WebMcp.tsx`; API name still moving, only `api.ts` touches it.
- Held stock (2026-12-13): every online order line holds stock in `stock_reservations` (its `expires_at` means nothing). `expire_stock_reservations(p_grace)` (SQL `20261213100000`) frees it only for unpaid
  "pay online first" orders older than 24 h (cancelled) and already-cancelled orders; run hourly by the shop API Worker cron (`lib/orders/expire-unpaid.ts`). Stock SQL helpers are service-role only.
- Root layout `<head>`: only short plain tags. Long inline text (scripts, JSON-LD) goes at the start of `<body>`: in `<head>` it caused random React #418 (React retried `<head>` and lost its place).
- Stores: `lib/store/` (cart, wishlist)
- DB schema: `supabase/migrations/*.sql` is the truth. `supabase/schema.sql` is old/legacy.
- `scripts/` = one-off diag/test scripts; ignore unless relevant.

## Big files — grep/read ranges, don't read whole
`components/admin/products/ProductFormModal.tsx` (1.5k lines), `types/index.ts` (1.1k),
`app/admin/online/users/page.tsx` (1k), `app/admin/online/products/page.tsx`, `app/admin/online/sizes/page.tsx`,
`app/checkout/page.tsx`, `docs/roadmap.md` (Bangla, 400 lines), `docs/3d-store-and-app.md`.
For docs, `grep -n '^#'` first and read just the relevant section.

## Conventions
- Phone = customer identity, format `01XXXXXXXXX` (`lib/phone.ts`)
- Currency BDT (৳). Delivery: Dhaka ৳70, outside ৳120 (live values = admin settings `delivery_fee_dhaka`/`_outside`)
- Speed: public pages read through `getPublicSupabase()` (`lib/supabase/public.ts`, no cookies) so they stay ISR-cacheable;
  home/product/team/collection use `revalidate = 60` (R2 cache in `open-next.config.ts`, binding `NEXT_INC_CACHE_R2_BUCKET`).
  Don't read cookies/headers on those pages. Middleware only does auth for `/admin` and `/account` pages; APIs check auth
  themselves (`sessionUser()` = `getClaims()`). Product grids show `thumbUrl()` (`lib/media/thumb.ts`, `<uuid>-thumb.webp`,
  made in the browser via `appendImageFiles`; old images: `node scripts/backfill-thumbs.mjs --run`).
- Features turn on only when their env keys are set (see `.env.example`); keep that pattern
- Migrations must be safely re-runnable (drop-if-exists before create)
- Never read or print `.env*` secrets; use `.env.example` for key names
- Don't touch `.next/`, `.open-next/`, `.wrangler/`, `node_modules/` (except Next docs)

## Current state
(Live detail, in-progress work and next steps: `context/progress-tracker.md`.)
- `20261118120000` (design catalogue: `custom_design_categories` table + `custom_gallery.category/title`) applied live 2026-11-18.
  `20261118130000` (`custom_gallery.images`, several pictures per design) applied live 2026-11-18.
- Branch `cloudflare-migration`. Phase 0 and 1 built (keys pending, see roadmap "পরে করার কাজ"). Phase 2 built except 2.2 picker + 2.4 bundles.
- Phase 3 (custom jersey) built; the seeded prices are placeholders. See the status box under Phase 3 in the roadmap.
- Phase 4 (POS, stock, staff, customers) built. Left out: supplier stock in online checkout, shop pickup, gateway QR at POS.
  See the status box under Phase 4 in the roadmap.
- All migrations up to `20261117120000` (supplier purchases) are applied live (2026-11-17). The Phase 4 SQL functions were smoke-tested in a
  rolled-back transaction; the screens have not been clicked through with real data.
  `20261117130000` (audit actor + purchase corrections) applied live 2026-11-17; `20261118100000` (roster fit/measurements) applied live 2026-11-18; `20261119110000` (custom payment guards) applied live 2026-11-19.
  Applied live 2026-11-21: `20261119120000` (supplier `categories`, `fabric_moves.move_date` + `fabric_purchase(date)`, `pos_sales.customer_address`, `customers.address`) and `20261119120100` (names/numbers free in the stored price table).
  Also applied live 2026-11-21: `20261121100000` (several designs per custom order: `custom_orders.items`, roster `item_id`/`pant_size`).
- Plans: `docs/roadmap.md` (phases), `docs/3d-store-and-app.md` (3D/360°/Flutter), `docs/cloudflare.md` (deploy/R2)

## Alpha → live checklist (do once, at launch; ask the user before each step)
Alpha data may be thrown away. Before the first real launch:
1. Remove demo rows: `node --env-file=.env.local scripts/demo-data.mjs remove` (ids `demo-*`).
2. Clear test orders/payments/POS bills made while testing (ask which; don't guess).
3. Apply any pending migrations (`node scripts/apply-sql.mjs`); all up to `20261117120000` are already live.
4. One-time infra: `npx wrangler r2 bucket create artssports-next-cache`; `node scripts/backfill-thumbs.mjs --run`;
   Supabase JWT signing keys on. None of these repeat per deploy.
Money rule: prices, totals and payment status are always decided server-side (order RPC, `pos_create_sale`,
custom-jersey `estimate()`, gateway webhooks). The 60 s page cache only affects what is *shown*.
