/**
 * Arts Sports guard Worker.
 *
 * Sits in front of the main site Worker (`arts-sports`) on artssportsbd.com and
 * calls it through a service binding (env.APP). Why: on the Workers Free plan a
 * request may use only 10 ms CPU; when the site Worker goes over, Cloudflare
 * would show its own "Error 1102" page. Through a binding the guard gets that as
 * a normal exception ("Worker exceeded CPU time limit.") and keeps its own CPU
 * budget, so it can:
 *
 *   0. Static files (JS/CSS, public/) never reach this code: the assets binding
 *      in wrangler.jsonc serves them for free.
 *   ½. Public pages saved at deploy (scripts/static-snapshot.mjs → /__static/,
 *      listed in /__static/manifest.json) are answered from those files: HTML,
 *      the RSC payload of a client-side navigation, redirects, bot files. The
 *      site Worker is not woken at all. Shoppers stay off it entirely; it is
 *      left for sign-in, checkout and anything not in the manifest.
 *      Admin pages are saved too, as empty shells (the admin gate and all data
 *      load in the browser); a page with an id in its address (/orders/<id>)
 *      gets one shared shell (manifest "shells").
 *      Addresses outside the site's page folders (APP_SEGMENTS) get the saved
 *      404 page, a trailing slash is redirected here, and a 404 the site
 *      Worker rendered is kept at the edge for 10 minutes. Every other
 *      request that still reaches the site Worker is logged
 *      ("guard: to site"), to find what is left to move off it.
 *   ¾. API calls go to the Worker that runs them: shopper routes to the shop
 *      API Worker (SHOP_API), /api/admin/* to the admin API Worker (ADMIN_API,
 *      except ADMIN_API_SKIP), the rest to the site Worker.
 *   1. Serve public pages and product images from the edge cache (no site
 *      Worker run at all).
 *   2. Retry a failed GET/HEAD after a pause (0.4 s, 1.2 s, 2.5 s).
 *   3. Still failing: serve the last good copy of a public page, or a branded
 *      "busy, trying again" page that reloads itself.
 *   4. Non-GET (orders, POS bills, saves) is never retried, since the first try
 *      may have done the work. It gets a 503 JSON `{ error }` in the app's
 *      usual shape, so the screen shows a "try again" message.
 *
 * Keep this file tiny and dependency-free: its own CPU budget is also 10 ms.
 * Deployed by .github/workflows/deploy.yml after the site Worker.
 */

const PRIVATE_PREFIXES = ["/admin", "/account", "/api", "/auth", "/sign-in", "/checkout", "/cart"];
const STALE_TTL = 7 * 24 * 3600; // last good copy of a public page, used only when the site fails
// Waits before each extra GET/HEAD try. The free plan lets a Worker go over
// 10 ms now and then, then cuts it off for a short while; tries close together
// all fail (measured: /shop uses 28-49 ms), so they are spread out.
const RETRY_DELAYS = [400, 1200, 2500];
// Public pages Next.js marks "no-store" only because they read the query
// string. Their HTML is the same for every logged-out visitor (no cookies are
// read), so the guard caches them per full URL for 60 s.
const SHARED_DYNAMIC = ["/shop", "/privacy-policy", "/refund-policy", "/returns", "/shipping-policy", "/terms"];
const SHARED_TTL = 60;
// Never answered from the saved files. (Admin pages are: they are empty shells.)
const STATIC_SKIP = ["/_next", "/preview", "/cdn-cgi"];
// Shopper API routes run by the shop API Worker (workers/shop-api/, binding
// SHOP_API) instead of the Next.js Worker: same handlers, no Next.js router,
// a few ms CPU. Must match workers/shop-api/routes.ts (the build checks).
const SHOP_API_ROUTES = [
  "/api/checkout", "/api/checkout/lead", "/api/coupons/validate", "/api/payments", "/api/payments/online/[paymentId]",
  "/api/payments/retrospective", "/api/payments/webhooks/[gateway]", "/api/courier/webhooks/[courier]", "/api/track",
  "/api/account/orders", "/api/account/points", "/api/cancellations", "/api/cancellations/[id]", "/api/profile", "/api/returns",
  "/api/reviews", "/api/reviews/photo", "/api/questions", "/api/custom-jersey/config", "/api/custom-jersey/orders",
  "/api/custom-jersey/orders/[token]", "/api/custom-jersey/payments/[id]", "/api/custom-jersey/upload", "/api/custom-jersey/file",
  "/api/orders/[id]/financials", "/api/orders/[id]/confirmation", "/api/auth/callback", "/api/e",
  "/api/shop/products", "/api/shop/suggest", "/api/shop/categories", "/api/sizes", "/api/catalog/badges", "/api/catalog/nav",
  "/api/pricing/badges", "/api/pricing/quote", "/api/promotions/active", "/api/custom-jersey/designs",
];
// /api/admin/* routes that stay on the Next.js Worker instead of the admin API
// Worker (workers/admin-api/, binding ADMIN_API). Every other admin route runs
// there; scripts/build-shop-api.mjs builds its table from src/app/api/admin
// minus this list, and fails if a name here is not a route.
const ADMIN_API_SKIP = [];
// Staff-only routes outside /api/admin that also run in the admin API Worker
// (the storefront's "Edit page" mode). The build adds them to its table.
const ADMIN_API_EXTRA = ["/api/landing-content", "/api/upload-image"];
// Addresses only bots probe (WordPress, PHP, leaked files): answered with the
// saved 404 page instead of waking the site Worker to render one.
const JUNK = /\.(php\d?|asp|aspx|jsp|cgi|env|git|sql|bak|old|swp|ini|log|ya?ml|tar|gz|zip|rar|7z|DS_Store)$|^\/(wp-|wordpress|\.git|\.env|\.aws|\.ssh|vendor\/|phpmyadmin|cgi-bin|xmlrpc)/i;
// First parts of the addresses the site has (folders and files in src/app, not
// api/admin/_next, which never get here). Any other address that has no saved
// file cannot be a page: it gets the saved 404 instead of waking the site
// Worker to render one (bots, old links, /search, /.well-known/...).
// scripts/build-shop-api.mjs checks this list against src/app.
const APP_SEGMENTS = [
  "account", "auth", "checkout", "collection", "custom-jersey", "favicon.ico", "feeds", "indexnow.txt", "llms-full.txt", "llms.txt",
  "order", "preview", "privacy-policy", "products", "refund-policy", "reset-password", "returns", "robots.txt",
  "shipping-policy", "shop", "sign-in", "sign-up", "sitemap-index.xml", "sitemap.xml", "sitemap_index.xml", "sport",
  "team", "terms", "track",
];
// A 404 the site Worker rendered (deleted product, unknown team...) is kept at
// the edge this long, so a bot asking again does not wake it again.
const NOT_FOUND_TTL = 600;
const SHOP_API_PATTERNS = SHOP_API_ROUTES.map((r) => new RegExp("^" + r.replace(/\[[^\]]+\]/g, "[^/]+") + "$"));
const ADMIN_API_SKIP_PATTERNS = ADMIN_API_SKIP.map((r) => new RegExp("^" + r.replace(/\[[^\]]+\]/g, "[^/]+") + "$"));
// Query keys that change what /shop shows. Same list as SHOP_QUERY_KEYS in
// src/lib/services/shop-page.ts and in scripts/static-snapshot.mjs.
const SHOP_KEYS = ["sport", "category", "sub", "q", "search", "sort", "stock", "deals", "price_min", "price_max", "sizes", "team", "league", "player", "season", "brand", "edition", "sleeve"];

export default {
  async fetch(request, env, ctx) {
    try {
      return await handle(request, env, ctx);
    } catch (err) {
      // A fault in the guard itself: the visitor gets our page, not Cloudflare's "Error 1101".
      console.error("guard: own failure", request.method, new URL(request.url).pathname, String(err));
      return busy(request);
    }
  },
};

async function handle(request, env, ctx) {
  const url = new URL(request.url);
  const method = request.method;
  const safe = method === "GET" || method === "HEAD";
  const isRsc = request.headers.has("rsc") || url.searchParams.has("_rsc");
  const isPrivate = PRIVATE_PREFIXES.some((p) => url.pathname === p || url.pathname.startsWith(p + "/"));
  const cacheable = method === "GET" && !isRsc && !isPrivate && !hasAuthCookie(request);
  const cache = caches.default;
  // Keys carry the deploy (BUILD = git SHA, set by deploy.yml): cached HTML
  // names that build's JS files, which are gone after the next deploy.
  const build = env.BUILD || "0";
  const freshKey = new Request(`${url.origin}/__guard/${build}/fresh${url.pathname}${url.search}`, { method: "GET" });
  const staleKey = new Request(`${url.origin}/__guard/${build}/stale${url.pathname}${url.search}`, { method: "GET" });

  // /api/media/<folder>/<picture>?raw=1: the bytes from this origin, for the
  // admin's Rotate button. A browser may not read pixels through the redirect
  // below (the R2 domain sends no CORS header). Straight from the bucket, so
  // the site Worker is not woken.
  const raw = env.MEDIA && method === "GET" && url.searchParams.has("raw") && /^\/api\/media\/([\w-]+\/[\w-]+\.(?:webp|jpe?g|png|avif))$/i.exec(url.pathname);
  if (raw) {
    const object = await env.MEDIA.get(raw[1]);
    if (!object) return new Response("Not found", { status: 404, headers: { "cache-control": "no-store" } });
    return new Response(object.body, {
      headers: { "content-type": object.httpMetadata?.contentType || "application/octet-stream", "cache-control": "private, max-age=3600", "x-content-type-options": "nosniff", "x-guard": "raw" },
    });
  }

  // Old picture links (/api/media/<folder>/<file>) → the public R2 domain that
  // holds the same object (MEDIA_ORIGIN, e.g. https://media.artssportsbd.com).
  // A redirect costs nothing; proxying through the site Worker cost ~255 ms CPU.
  if (env.MEDIA_ORIGIN && safe && /^\/api\/media\/[^/]+\/[^/]+$/.test(url.pathname)) {
    return new Response(null, {
      status: 301,
      headers: { location: env.MEDIA_ORIGIN.replace(/\/$/, "") + url.pathname.slice("/api/media".length), "cache-control": "public, max-age=31536000", "x-guard": "media" },
    });
  }

  // Product pictures/videos (/api/media/<folder>/<uuid>.<ext>) never change
  // under a name, so one edge copy serves everyone for a month.
  const isMedia = method === "GET" && url.pathname.startsWith("/api/media/") && !request.headers.has("range");
  const mediaKey = new Request(`${url.origin}/__guard/media${url.pathname}`, { method: "GET" });
  if (isMedia) {
    const hit = await cache.match(mediaKey);
    if (hit) return withHeader(hit, "x-guard", "hit");
  }

  // /products/x/ → /products/x, as Next.js would answer, without waking it.
  if (safe && url.pathname.length > 1 && url.pathname.endsWith("/") && !/^\/(api|_next|admin|cdn-cgi)\//.test(url.pathname)) {
    const to = url.pathname.replace(/\/+$/, "") || "/";
    return new Response(null, { status: 308, headers: { location: to + url.search, "cache-control": "public, max-age=3600", "x-guard": "slash" } });
  }

  // JS/CSS that is not among this deploy's files (those never reach this code)
  // nor the kept older ones (scripts/keep-old-files.mjs). One look in the site
  // Worker, which is deployed a few seconds earlier, then a plain 404: no
  // retries, so the browser can load the page again at once.
  if (url.pathname.startsWith("/_next/static/")) {
    if (safe) console.log("guard: to site", method, url.pathname);
    const other = safe ? await env.APP.fetch(request).catch(() => null) : null;
    if (other && other.ok) return other;
    return new Response("Not found", { status: 404, headers: { "content-type": "text/plain", "cache-control": "no-store", "x-guard": "gone" } });
  }

  // ½. Saved public pages (see the header comment).
  if (safe && !STATIC_SKIP.some((p) => url.pathname === p.replace(/\/$/, "") || url.pathname.startsWith(p.endsWith("/") ? p : p + "/"))) {
    const saved = await serveSaved(request, url, env, isRsc).catch((err) => {
      console.error("guard: saved page failed", url.pathname, String(err));
      return null; // the site Worker answers instead
    });
    if (saved) return saved;
  }

  // 1. Edge cache hit: answer without waking the site Worker.
  if (cacheable) {
    const hit = await cache.match(freshKey);
    if (hit) return withHeader(hit, "x-guard", "hit");
  }

  // 2. Ask the site Worker (retrying GET/HEAD on a crash / CPU limit).
  let lastError = null;
  const tries = safe ? RETRY_DELAYS.length : 0;
  const shared = SHARED_DYNAMIC.includes(url.pathname);
  const target = pickWorker(url.pathname, env);
  // Every request that still wakes the site Worker (admin included, now that its
  // pages are saved and its API has its own Worker), so the Worker logs show
  // what to move off it. The address only: queries may carry a phone.
  if (target === env.APP) {
    console.log("guard: to site", method, url.pathname, isRsc ? "rsc" : "", hasAuthCookie(request) ? "signed-in" : "");
  }
  for (let attempt = 0; attempt <= tries; attempt++) {
    try {
      const res = await target.fetch(attempt === 0 ? request : new Request(request));
      if (cacheable && target === env.APP && res.status === 404 && (res.headers.get("content-type") || "").includes("text/html")) {
        const [a, b] = res.body.tee();
        ctx.waitUntil(storeNotFound(cache, freshKey, new Response(b, res)));
        return new Response(a, res);
      }
      if (isMedia && res.status === 200 && res.body && /immutable/.test(res.headers.get("cache-control") || "")) {
        const [a, b] = res.body.tee();
        const keep = new Response(b, res);
        keep.headers.set("cache-control", "public, max-age=31536000, immutable, s-maxage=2592000");
        keep.headers.delete("set-cookie");
        ctx.waitUntil(cache.put(mediaKey, keep));
        return new Response(a, res);
      }
      if (cacheable && res.status === 200 && isPublicHtml(res, shared)) {
        const [a, b] = res.body.tee();
        const out = new Response(a, res);
        ctx.waitUntil(store(cache, freshKey, staleKey, new Response(b, res)));
        return attempt ? withHeader(out, "x-guard", `retry-${attempt}`) : out;
      }
      return attempt ? withHeader(res, "x-guard", `retry-${attempt}`) : res;
    } catch (err) {
      lastError = err;
      if (attempt < tries) await sleep(RETRY_DELAYS[attempt]);
    }
  }
  console.error("guard: site worker failed", method, url.pathname, String(lastError));

  // 3. Fallbacks.
  if (cacheable) {
    const stale = await cache.match(staleKey);
    if (stale) return withHeader(stale, "x-guard", "stale");
  }
  return busy(request);
}

/** The "busy, try again" answer: JSON for saves and API calls, our page for a visitor. */
function busy(request) {
  const { method } = request;
  const url = new URL(request.url);
  const safe = method === "GET" || method === "HEAD";
  const isRsc = request.headers.has("rsc") || url.searchParams.has("_rsc");
  if (!safe || isRsc || url.pathname.startsWith("/api/") || wantsJson(request)) {
    return new Response(
      JSON.stringify({
        error: "সার্ভার এই মুহূর্তে ব্যস্ত, একটু পরে আবার চেষ্টা করুন। (Server busy, please try again.)",
        code: "server_busy",
        retry: true,
      }),
      { status: 503, headers: { "content-type": "application/json; charset=utf-8", "retry-after": "3", "cache-control": "no-store", "x-guard": "busy" } },
    );
  }
  return new Response(method === "HEAD" ? null : BUSY_PAGE, {
    status: 503,
    headers: { "content-type": "text/html; charset=utf-8", "retry-after": "3", "cache-control": "no-store", "x-guard": "busy" },
  });
}

/** Which Worker answers this address (see ¾ in the header comment). */
function pickWorker(pathname, env) {
  if (env.ADMIN_API && pathname.startsWith("/api/admin/") && !ADMIN_API_SKIP_PATTERNS.some((re) => re.test(pathname))) return env.ADMIN_API;
  if (env.ADMIN_API && ADMIN_API_EXTRA.includes(pathname)) return env.ADMIN_API;
  if (env.SHOP_API && SHOP_API_PATTERNS.some((re) => re.test(pathname))) return env.SHOP_API;
  return env.APP;
}

// ---- Saved pages -----------------------------------------------------------

let manifestFor = null; // { build, promise } — one parse per isolate and deploy

function loadManifest(env, origin) {
  if (!env.ASSETS) return null;
  const build = env.BUILD || "0";
  if (!manifestFor || manifestFor.build !== build) {
    const mine = { build, promise: null };
    const read = () => env.ASSETS.fetch(new Request(`${origin}/__static/manifest.json`)).then((r) => (r.ok ? r.json() : null));
    // A read that failed is tried once more and never remembered: it used to
    // stay "no saved pages" for the isolate's whole life, so every page it
    // answered went to the site Worker and its CPU limit.
    mine.promise = read()
      .catch(() => read())
      .catch(() => null)
      .then((m) => {
        if (!m && manifestFor === mine) manifestFor = null;
        return m;
      });
    manifestFor = mine;
  }
  return manifestFor.promise;
}

/** The key a page is saved under. Same rule as keyFor() in scripts/static-snapshot.mjs. */
function keyFor(url) {
  const p = url.pathname;
  // One saved shell per kind of order page (see SHELLS in the snapshot script).
  if (/^\/order\/[^/]+\/confirmed\/?$/.test(p)) return "/order/*/confirmed";
  if (/^\/custom-jersey\/order\/[0-9a-f]{64}\/?$/.test(p)) return "/custom-jersey/order/*";
  if (p === "/shop") {
    const keep = SHOP_KEYS.filter((k) => url.searchParams.get(k)).map((k) => [k, url.searchParams.get(k)]);
    keep.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
    return keep.length ? `/shop?${new URLSearchParams(keep)}` : "/shop";
  }
  if (p === "/custom-jersey/gallery") {
    const c = url.searchParams.get("c");
    return c ? `${p}?c=${encodeURIComponent(c)}` : p;
  }
  return p;
}

const isAdminPage = (pathname) => pathname === "/admin" || pathname.startsWith("/admin/");

/** An address outside every page/route folder of the site (API routes and admin are never judged here). */
function notAPage(pathname) {
  if (pathname === "/" || pathname === "/api" || pathname.startsWith("/api/") || isAdminPage(pathname)) return false;
  return !APP_SEGMENTS.includes(pathname.split("/")[1]);
}

async function serveSaved(request, url, env, isRsc) {
  const m = await loadManifest(env, url.origin);
  if (!m || !m.pages) return null;
  let entry = m.pages[keyFor(url)];
  // Admin pages with an id in the address share one shell (the page reads the id from the address).
  if (!entry && m.shells && isAdminPage(url.pathname)) {
    if (!m._shells) m._shells = Object.entries(m.shells).map(([key, re]) => [new RegExp(re), key]);
    const hit = m._shells.find(([re]) => re.test(url.pathname));
    if (hit) entry = m.pages[hit[1]];
  }
  // A /shop filter set without its own file gets the plain /shop page; the
  // page sees the address differs and loads the list in the browser (ShopLive).
  if (!entry && url.pathname === "/shop") entry = m.pages["/shop"];
  if (!entry && m.pages["__404__"] && (JUNK.test(url.pathname) || notAPage(url.pathname))) {
    const file = await env.ASSETS.fetch(new Request(`${url.origin}/__static/${m.pages["__404__"].f}`));
    if (file.ok) {
      const h = new Headers(m.headers || {});
      h.set("content-type", "text/html; charset=utf-8");
      h.set("cache-control", "public, max-age=3600");
      h.set("x-guard", "static-404");
      return new Response(request.method === "HEAD" || isRsc ? null : file.body, { status: 404, headers: h });
    }
  }
  if (!entry) return null;
  const head = request.method === "HEAD";

  if (entry.l) {
    if (isRsc) return new Response(null, { status: 204, headers: { "x-guard": "static-skip" } });
    return new Response(null, { status: entry.s || 308, headers: { location: entry.l, "cache-control": "public, max-age=300", "x-guard": "static" } });
  }

  const english = /(?:^|;\s*)lang=en(?:;|$)/.test(request.headers.get("cookie") || "") && entry.en;
  const pick = english ? entry.en : entry;

  if (isRsc) {
    // Prefetches are skipped: the click then asks for the page itself (below).
    // No saved payload: a non-RSC answer makes Next.js load the page normally.
    const prefetch = request.headers.has("next-router-prefetch") || request.headers.has("next-router-segment-prefetch");
    if (prefetch || entry.sh || !pick.r) return new Response(null, { status: 204, headers: { "x-guard": "static-skip" } });
    const file = await env.ASSETS.fetch(new Request(`${url.origin}/__static/${pick.r}`));
    if (!file.ok) return null;
    const h = new Headers(m.headers || {});
    for (const [k, v] of Object.entries(entry.rh || {})) h.set(k, v);
    h.set("content-type", "text/x-component");
    h.set("vary", "rsc, next-router-state-tree, next-router-prefetch, next-router-segment-prefetch, cookie");
    h.set("cache-control", "private, no-cache");
    h.set("x-guard", "static");
    return new Response(head ? null : file.body, { status: 200, headers: h });
  }

  const file = await env.ASSETS.fetch(new Request(`${url.origin}/__static/${pick.f}`));
  if (!file.ok) return null;
  const html = (entry.t || "").includes("text/html");
  const h = new Headers(html ? m.headers || {} : {});
  h.set("content-type", entry.t || "application/octet-stream");
  // Browsers check back each time (cheap: the guard answers from files); the
  // files change with every deploy.
  h.set("cache-control", html ? "public, max-age=0, must-revalidate" : "public, max-age=300");
  if (html) h.set("vary", "cookie");
  if (isAdminPage(url.pathname)) {
    h.set("cache-control", "private, no-cache");
    h.set("x-robots-tag", "noindex, nofollow, noarchive");
  }
  h.set("x-guard", "static");
  return new Response(head ? null : file.body, { status: 200, headers: h });
}

function hasAuthCookie(request) {
  const c = request.headers.get("cookie") || "";
  return /(?:^|;\s*)sb-[^=]*auth-token/.test(c);
}

function isPublicHtml(res, shared) {
  const type = res.headers.get("content-type") || "";
  if (!type.includes("text/html") || res.headers.has("set-cookie")) return false;
  if (shared) return true;
  const cc = (res.headers.get("cache-control") || "").toLowerCase();
  return /s-maxage=\d+/.test(cc) && !/private|no-store|no-cache/.test(cc);
}

async function store(cache, freshKey, staleKey, res) {
  // Fresh copy: honour the page's own s-maxage (60 s on ISR pages).
  const cc = res.headers.get("cache-control") || "";
  const sMax = Math.min(Number(/s-maxage=(\d+)/.exec(cc)?.[1] || SHARED_TTL), 300);
  const body = await res.arrayBuffer();
  const base = new Headers(res.headers);
  base.delete("set-cookie");
  const fresh = new Headers(base);
  fresh.set("cache-control", `public, max-age=0, s-maxage=${sMax}`);
  const stale = new Headers(base);
  stale.set("cache-control", `public, max-age=0, s-maxage=${STALE_TTL}`);
  await Promise.all([
    cache.put(freshKey, new Response(body, { status: 200, headers: fresh })),
    cache.put(staleKey, new Response(body, { status: 200, headers: stale })),
  ]);
}

async function storeNotFound(cache, key, res) {
  const h = new Headers(res.headers);
  h.delete("set-cookie");
  h.set("cache-control", `public, max-age=0, s-maxage=${NOT_FOUND_TTL}`);
  await cache.put(key, new Response(await res.arrayBuffer(), { status: 404, headers: h }));
}

function wantsJson(request) {
  const a = request.headers.get("accept") || "";
  return a.includes("application/json") && !a.includes("text/html");
}

function withHeader(res, name, value) {
  const out = new Response(res.body, res);
  out.headers.set(name, value);
  return out;
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

// Shown only when the site Worker failed 3 times and no saved copy exists.
// Reloads itself (3 s, 5 s, 8 s...), then leaves a button. Colours = site tokens.
const BUSY_PAGE = `<!doctype html>
<html lang="bn"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>একটু অপেক্ষা করুন · Arts Sports</title>
<style>
:root{--bg:#fcf9f8;--card:#fff;--ink:#171717;--muted:#6b6b6b;--navy:#1e2a38;--gold:#c89b3c}
@media (prefers-color-scheme:dark){:root{--bg:#0f141a;--card:#18202a;--ink:#f2f2f2;--muted:#a3a3a3}}
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;background:var(--bg);color:var(--ink);
font-family:system-ui,-apple-system,"Segoe UI","Noto Sans Bengali",sans-serif;padding:24px}
.card{max-width:420px;width:100%;background:var(--card);border-radius:16px;padding:32px 28px;text-align:center;box-shadow:0 8px 30px rgba(0,0,0,.08);border-top:4px solid var(--gold)}
.brand{font-weight:800;letter-spacing:.08em;color:var(--navy);font-size:14px;text-transform:uppercase}
@media (prefers-color-scheme:dark){.brand{color:var(--gold)}}
.spin{width:40px;height:40px;margin:22px auto;border:4px solid rgba(200,155,60,.25);border-top-color:var(--gold);border-radius:50%;animation:s 1s linear infinite}
@keyframes s{to{transform:rotate(360deg)}}
h1{font-size:20px;margin:0 0 8px}p{margin:4px 0;color:var(--muted);font-size:15px;line-height:1.5}
button{margin-top:20px;background:var(--navy);color:#fff;border:0;border-radius:10px;padding:12px 22px;font-size:15px;font-weight:600;cursor:pointer}
button:hover{opacity:.9}.en{font-size:13px;margin-top:14px}
</style></head><body><main class="card">
<div class="brand">Arts Sports</div><div class="spin" id="spin"></div>
<h1>একটু অপেক্ষা করুন…</h1>
<p id="msg">পেজটি লোড হচ্ছে, কয়েক সেকেন্ডের মধ্যে আবার চেষ্টা করা হচ্ছে।</p>
<p class="en">Loading is taking a moment. Trying again automatically…</p>
<button onclick="go()">আবার চেষ্টা করুন · Try again</button>
</main><script>
var k="guard-tries:"+location.pathname,n=+(sessionStorage.getItem(k)||0),waits=[3,5,8,13];
function go(){sessionStorage.setItem(k,n+1);location.reload()}
if(n<waits.length){setTimeout(go,waits[n]*1000)}else{sessionStorage.removeItem(k);
document.getElementById("spin").style.display="none";
document.getElementById("msg").textContent="এখনো লোড হয়নি। নিচের বোতামে চাপুন বা একটু পরে আবার আসুন।"}
</script></body></html>`;
