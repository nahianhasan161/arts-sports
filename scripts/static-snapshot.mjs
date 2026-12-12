#!/usr/bin/env node
/**
 * Save the public site as files, so shoppers never wake the Next.js Worker.
 *
 * Why: on Cloudflare Workers Free a request may use 10 ms CPU. Any request that
 * reaches the OpenNext Worker costs 10-14 ms warm and 54-218 ms cold, and a page
 * render 28-60 ms (measured 2026-12-04), so shoppers kept hitting the limit.
 * Static files are free and unlimited and use no Worker CPU.
 *
 * What it does (CI, after `opennextjs-cloudflare build`, before deploy):
 *   1. Starts the built site (.next/standalone/server.js) on this machine:
 *      the renders happen here, with no CPU limit.
 *   2. Crawls every public page: seeds + sitemap.xml + links found on pages.
 *      For each page it saves the HTML, the RSC payload Next.js fetches when
 *      a visitor clicks to that page, and an English copy when the `lang=en`
 *      cookie changes the HTML. Redirects are recorded, not followed.
 *   3. Saves bot files (sitemaps, feeds, robots, llms) and a few public JSON
 *      answers (custom-jersey prices).
 *   4. Saves every admin page (each page.tsx under src/app/admin). They are empty
 *      shells: the admin gate and all data load in the browser. A page with an
 *      id in its address gets one shell for every id (manifest "shells":
 *      key → address pattern), and the page reads the id from the address.
 *   5. Writes <out>/__static/<hash>.* and <out>/__static/manifest.json.
 * The guard Worker (workers/guard/index.js) reads the manifest and serves these
 * files; anything not in it goes to the Next.js Worker as before.
 *
 * Content changes reach the site with the next deploy ("Publish site" in admin
 * starts one). Price and stock on product pages are refreshed in the browser.
 *
 * Usage: node scripts/static-snapshot.mjs [--out .open-next/assets] [--port 3199] [--max 1500] [--running]
 * --running: crawl a site already started on --port (e.g. `next start -p 3199`)
 * instead of starting .next/standalone/server.js (local testing).
 * Reads env the way `next start` does (.env.production.local, .env.local, ...).
 * Exits 0 without writing a manifest when the site cannot be crawled, so the
 * deploy still goes ahead (the guard then forwards everything, as before).
 */
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import nextEnv from "@next/env";

const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
const OUT = path.resolve(arg("out", ".open-next/assets"));
const PORT = Number(arg("port", "3199"));
const BASE = `http://127.0.0.1:${PORT}`;
const MAX_PAGES = Number(arg("max", "1500"));
const STATIC_DIR = path.join(OUT, "__static");
const RUNNING = args.includes("--running");

nextEnv.loadEnvConfig(process.cwd(), false, { info() {}, error: console.error });
const SITE = (process.env.NEXT_PUBLIC_SITE_URL || "").trim().replace(/\/$/, "");
const siteHost = (() => {
  try {
    const u = new URL(SITE);
    return /localhost|127\.0\.0\.1/.test(u.hostname) ? null : u.host;
  } catch {
    return null;
  }
})();

// Never saved: signed-in, per-customer or staff pages, and Next internals.
const SKIP = ["/admin", "/api", "/preview", "/order/", "/custom-jersey/order/", "/_next", "/cdn-cgi", "/sign-out"];
// Pages that are the same for every order: one shell each, the browser reads
// the order's id/token from the address. Same keys as shellKey() in the guard.
const SHELLS = [
  { key: "/order/*/confirmed", path: "/order/00000000-0000-0000-0000-000000000000/confirmed" },
  { key: "/custom-jersey/order/*", path: `/custom-jersey/order/${"0".repeat(64)}` },
];
// Query keys that change what /shop shows (same list as SHOP_QUERY_KEYS in
// lib/services/shop-page.ts and SHOP_KEYS in the guard).
const SHOP_KEYS = ["sport", "category", "sub", "q", "search", "sort", "stock", "deals", "price_min", "price_max", "sizes", "team", "league", "player", "season", "brand", "edition", "sleeve"];
// /shop filter sets worth a file of their own (menu and category links). Others
// get the plain /shop file and are rebuilt in the browser (ShopLive).
const SHOP_CRAWL_KEYS = new Set(["sport", "category", "sub", "deals", "team", "league", "brand", "edition", "season", "player", "sleeve"]);
const SHOP_MAX_KEYS = 2;
// Pages whose server code reads the `lang` cookie (server-side text). Others
// render the same HTML for both languages and switch text in the browser.
// Grep for `cookies()` under src/app when adding one.
const COOKIE_LANG_PAGES = ["/custom-jersey/gallery"];

const SEEDS = [
  "/", "/shop", "/shop?deals=true", "/custom-jersey", "/custom-jersey/gallery", "/track", "/checkout", "/returns",
  "/sign-in", "/sign-up", "/reset-password", "/privacy-policy", "/refund-policy", "/shipping-policy", "/terms",
  "/account", "/account/returns", "/auth/callback",
];
// Saved as-is (bots and a few public JSON answers). Not crawled for links.
const FILES = [
  "/robots.txt", "/sitemap.xml", "/sitemap_index.xml", "/sitemap-index.xml", "/llms.txt", "/llms-full.txt",
  "/feeds/google.xml", "/feeds/meta.xml", "/api/feeds/meta", "/api/custom-jersey/config", "/indexnow.txt",
];

/** The key a URL is saved under; null = not saved. Same rule as keyFor() in the guard. */
function keyFor(u) {
  const p = u.pathname;
  if (SKIP.some((s) => p === s.replace(/\/$/, "") || p.startsWith(s.endsWith("/") ? s : s + "/"))) return null;
  if (/\.[a-z0-9]{2,5}$/i.test(p)) return null;
  if (p === "/shop") {
    const keep = SHOP_KEYS.filter((k) => u.searchParams.get(k)).map((k) => [k, u.searchParams.get(k)]);
    keep.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
    return keep.length ? `/shop?${new URLSearchParams(keep)}` : "/shop";
  }
  if (p === "/custom-jersey/gallery") {
    const c = u.searchParams.get("c");
    return c ? `${p}?c=${encodeURIComponent(c)}` : p;
  }
  return p;
}

/** Whether a found link is worth crawling (keeps /shop combinations bounded). */
function crawlable(u) {
  if (u.pathname !== "/shop") return true;
  const keys = [...u.searchParams.keys()].filter((k) => SHOP_KEYS.includes(k));
  return keys.length <= SHOP_MAX_KEYS && keys.every((k) => SHOP_CRAWL_KEYS.has(k));
}

/**
 * Every admin page address, from the folders under src/app/admin: fixed ones
 * as they are, ones with a [param] as { key: "/admin/x/*", path (placeholder
 * id "__shell__"), re (what the guard matches) }.
 */
function adminRoutes() {
  const appDir = path.join(process.cwd(), "src/app");
  const fixed = [];
  const shells = [];
  (function walk(dir) {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (/^page\.(t|j)sx?$/.test(e.name)) {
        const segs = path.relative(appDir, dir).split(path.sep).filter((x) => !/^\(.*\)$/.test(x));
        const route = "/" + segs.join("/");
        if (!segs.some((x) => x.startsWith("["))) fixed.push(route);
        else
          shells.push({
            key: "/" + segs.map((x) => (x.startsWith("[") ? "*" : x)).join("/"),
            path: "/" + segs.map((x) => (x.startsWith("[") ? "__shell__" : x)).join("/"),
            re: "^/" + segs.map((x) => (x.startsWith("[") ? "[^/]+" : x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))).join("/") + "/?$",
          });
      }
    }
  })(path.join(appDir, "admin"));
  return { fixed: fixed.sort(), shells };
}

const hash = (s) => createHash("sha1").update(s).digest("hex").slice(0, 20);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function fwdHeaders(extra = {}) {
  const h = { "user-agent": "arts-sports-snapshot", ...extra };
  if (siteHost) {
    h["x-forwarded-host"] = siteHost;
    h["x-forwarded-proto"] = "https";
  }
  return h;
}

async function get(pathAndQuery, extra = {}, redirect = "manual") {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(BASE + pathAndQuery, { headers: fwdHeaders(extra), redirect });
      const body = Buffer.from(await res.arrayBuffer());
      return { res, body };
    } catch (err) {
      if (attempt === 2) throw err;
      await sleep(500 * (attempt + 1));
    }
  }
}

function linksIn(html) {
  const out = new Set();
  for (const m of html.matchAll(/href="([^"#]+)/g)) {
    const raw = m[1].replace(/&amp;/g, "&");
    let u;
    try {
      u = new URL(raw, BASE);
    } catch {
      continue;
    }
    const sameSite = u.origin === BASE || (siteHost && u.host === siteHost);
    if (!sameSite) continue;
    out.add(u.pathname + u.search);
  }
  return out;
}

// Response headers copied onto every saved page (security headers from
// next.config.mjs); taken from the home page's answer.
const DROP_HEADERS = new Set([
  "date", "content-length", "content-encoding", "transfer-encoding", "connection", "keep-alive", "etag", "last-modified",
  "cache-control", "set-cookie", "vary", "content-type", "x-powered-by", "age", "link", "location", "accept-ranges",
]);

async function main() {
  const server = path.join(".next", "standalone", "server.js");
  if (!RUNNING && !existsSync(server)) {
    console.log(`snapshot: ${server} not found; skipped (guard will forward everything)`);
    return;
  }
  const child = RUNNING
    ? null
    : spawn(process.execPath, [server], {
        env: { ...process.env, PORT: String(PORT), HOSTNAME: "127.0.0.1", NODE_ENV: "production" },
        stdio: ["ignore", "inherit", "inherit"],
      });
  const stop = () => child?.kill("SIGTERM");
  process.on("exit", stop);

  let ready = false;
  for (let i = 0; i < 60 && !ready; i++) {
    await sleep(500);
    try {
      ready = (await fetch(BASE + "/robots.txt")).ok;
    } catch {
      /* not up yet */
    }
  }
  if (!ready) {
    console.log("snapshot: site did not start; skipped");
    stop();
    return;
  }

  rmSync(STATIC_DIR, { recursive: true, force: true });
  mkdirSync(STATIC_DIR, { recursive: true });
  const pages = {};
  let headers = {};
  let bytes = 0;
  const save = (name, body) => {
    writeFileSync(path.join(STATIC_DIR, name), body);
    bytes += body.length;
    return name;
  };

  // Seeds + every page in the sitemap.
  const queue = [...SEEDS];
  try {
    const { body } = await get("/sitemap.xml");
    for (const m of body.toString("utf8").matchAll(/<loc>([^<]+)<\/loc>/g)) {
      try {
        const u = new URL(m[1].replace(/&amp;/g, "&"));
        queue.push(u.pathname + u.search);
      } catch {
        /* skip */
      }
    }
  } catch (err) {
    console.log("snapshot: sitemap not read:", err.message);
  }

  const seen = new Set();
  let failures = 0;
  while (queue.length && Object.keys(pages).length < MAX_PAGES) {
    const raw = queue.shift();
    const u = new URL(raw, BASE);
    const key = keyFor(u);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    // Fetch exactly the key (normalised address), so the file matches what the guard looks up.
    let html;
    try {
      html = await get(key, { accept: "text/html" });
    } catch (err) {
      failures++;
      console.log("snapshot: failed", key, err.message);
      continue;
    }
    const { res, body } = html;
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
      const loc = new URL(res.headers.get("location"), BASE);
      const local = loc.origin === BASE || (siteHost && loc.host === siteHost);
      pages[key] = { s: res.status, l: local ? loc.pathname + loc.search : loc.href };
      if (local) queue.push(loc.pathname + loc.search);
      continue;
    }
    if (res.status !== 200 || !(res.headers.get("content-type") || "").includes("text/html")) continue;
    if (key === "/") {
      for (const [k, v] of res.headers) if (!DROP_HEADERS.has(k) && !k.startsWith("x-nextjs")) headers[k] = v;
    }
    const entry = { f: save(`${hash(key)}.html`, body), t: "text/html; charset=utf-8" };

    // The payload a client-side navigation to this page fetches. Asked
    // without a router-state header, so it carries the whole tree and fits any
    // page the visitor comes from (as a prerendered page's .rsc does).
    try {
      const rsc = await get(key, { rsc: "1" }, "follow");
      const type = rsc.res.headers.get("content-type") || "";
      if (rsc.res.status === 200 && type.startsWith("text/x-component")) {
        entry.r = save(`${hash(key)}.rsc`, rsc.body);
        const rh = {};
        for (const [k, v] of rsc.res.headers) if (k.startsWith("x-nextjs-")) rh[k] = v;
        if (Object.keys(rh).length) entry.rh = rh;
      }
    } catch {
      /* no payload: the guard makes the browser load the page normally */
    }

    // English copy for pages with server-side text in the visitor's language.
    if (COOKIE_LANG_PAGES.includes(u.pathname)) try {
      const en = await get(key, { accept: "text/html", cookie: "lang=en" });
      if (en.res.status === 200 && !en.body.equals(body)) {
        entry.en = { f: save(`${hash(key)}.en.html`, en.body) };
        const enRsc = await get(key, { rsc: "1", cookie: "lang=en" }, "follow");
        if (enRsc.res.status === 200 && (enRsc.res.headers.get("content-type") || "").startsWith("text/x-component")) {
          entry.en.r = save(`${hash(key)}.en.rsc`, enRsc.body);
        }
      }
    } catch {
      /* Bangla only */
    }

    pages[key] = entry;
    for (const link of linksIn(body.toString("utf8"))) {
      const lu = new URL(link, BASE);
      if (keyFor(lu) && crawlable(lu) && !seen.has(keyFor(lu))) queue.push(link);
    }
  }

  // Admin pages: empty shells (see 4. in the header). Not counted as failures
  // of the public crawl: without them the guard sends admin pages to the site Worker.
  const shellRes = {};
  const admin = adminRoutes();
  let adminSaved = 0;
  for (const route of admin.fixed) {
    try {
      const { res, body } = await get(route, { accept: "text/html" });
      if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
        const loc = new URL(res.headers.get("location"), BASE);
        pages[route] = { s: res.status, l: loc.origin === BASE || (siteHost && loc.host === siteHost) ? loc.pathname + loc.search : loc.href };
        adminSaved++;
        continue;
      }
      if (res.status !== 200 || !(res.headers.get("content-type") || "").includes("text/html")) {
        console.log("snapshot: admin page not saved", route, res.status);
        continue;
      }
      const entry = { f: save(`${hash(route)}.html`, body), t: "text/html; charset=utf-8" };
      const rsc = await get(route, { rsc: "1" }, "follow");
      if (rsc.res.status === 200 && (rsc.res.headers.get("content-type") || "").startsWith("text/x-component")) {
        entry.r = save(`${hash(route)}.rsc`, rsc.body);
        const rh = {};
        for (const [k, v] of rsc.res.headers) if (k.startsWith("x-nextjs-")) rh[k] = v;
        if (Object.keys(rh).length) entry.rh = rh;
      }
      pages[route] = entry;
      adminSaved++;
    } catch (err) {
      console.log("snapshot: admin page failed", route, err.message);
    }
  }
  for (const shell of admin.shells) {
    try {
      const { res, body } = await get(shell.path, { accept: "text/html" });
      if (res.status !== 200) {
        console.log("snapshot: admin shell not saved", shell.key, res.status);
        continue;
      }
      // sh: a client-side navigation gets 204, so the browser loads the page in full.
      pages[shell.key] = { f: save(`${hash(shell.key)}.html`, body), t: "text/html; charset=utf-8", sh: 1 };
      shellRes[shell.key] = shell.re;
      adminSaved++;
    } catch (err) {
      console.log("snapshot: admin shell failed", shell.key, err.message);
    }
  }
  console.log(`snapshot: admin ${adminSaved}/${admin.fixed.length + admin.shells.length} pages saved`);

  for (const shell of SHELLS) {
    try {
      const { res, body } = await get(shell.path, { accept: "text/html" });
      if (res.status !== 200) {
        console.log("snapshot: shell not saved", shell.key, res.status);
        continue;
      }
      // sh: the guard answers a client-side navigation with 204, so the browser
      // loads the page fully and the page reads the id from the address bar.
      pages[shell.key] = { f: save(`${hash(shell.key)}.html`, body), t: "text/html; charset=utf-8", sh: 1 };
    } catch (err) {
      console.log("snapshot: shell failed", shell.key, err.message);
    }
  }

  // The site's 404 page, for junk addresses bots probe (see JUNK in the guard).
  try {
    const { res, body } = await get("/__snapshot-not-found__", { accept: "text/html" });
    if (res.status === 404 && (res.headers.get("content-type") || "").includes("text/html")) {
      pages["__404__"] = { f: save(`${hash("__404__")}.html`, body), t: "text/html; charset=utf-8" };
    }
  } catch {
    /* no saved 404 */
  }

  for (const file of FILES) {
    try {
      const { res, body } = await get(file);
      if (res.status !== 200) {
        console.log("snapshot: file not saved", file, res.status);
        continue;
      }
      const type = res.headers.get("content-type") || "application/octet-stream";
      const ext = type.includes("json") ? "json" : type.includes("xml") ? "xml" : "txt";
      pages[file] = { f: save(`${hash(file)}.${ext}`, body), t: type };
    } catch (err) {
      console.log("snapshot: file failed", file, err.message);
    }
  }

  stop();
  const count = Object.keys(pages).length;
  if (!pages["/"] || failures > count / 4) {
    console.log(`snapshot: too many failures (${failures}) or no home page; no manifest written`);
    rmSync(STATIC_DIR, { recursive: true, force: true });
    return;
  }
  const manifest = { v: 1, build: process.env.GITHUB_SHA || "local", created: new Date().toISOString(), headers, pages, shells: shellRes };
  writeFileSync(path.join(STATIC_DIR, "manifest.json"), JSON.stringify(manifest));
  const shops = Object.keys(pages).filter((k) => k.startsWith("/shop")).length;
  const en = Object.values(pages).filter((p) => p.en).length;
  console.log(`snapshot: ${count} entries (${shops} /shop, ${en} with English copy), ${(bytes / 1048576).toFixed(1)} MB → ${STATIC_DIR}`);
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("snapshot: error", err);
    rmSync(STATIC_DIR, { recursive: true, force: true });
    process.exit(0);
  });
