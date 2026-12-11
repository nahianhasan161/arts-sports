#!/usr/bin/env node
/**
 * Keep the JS/CSS of earlier deploys on the site for a week.
 *
 * Why: every deploy gives all files under /_next/static new names
 * (NEXT_HASH_SALT in deploy.yml) and a deploy replaces the whole set of files.
 * A shopper whose tab was open across a deploy then asked for files that were
 * gone: "Add to cart" opens the cart drawer, its file answered 404, and the
 * whole site became an error page (found 2026-12-11, after 11 deploys in 24 hours).
 *
 * What it does (CI, just before the guard is deployed): reads the list of files
 * the live site has now (/__static/files.json), downloads the ones this build
 * does not have into the assets folder, and writes the new list. The live site
 * is the only store: nothing to set up, and a deploy that failed never counts.
 *
 * Kept: DAYS after a file was replaced, newest first, at most MAX_FILES
 * (Workers Free allows 20,000 files per Worker). Served as static files, so
 * they cost no Worker requests.
 *
 * Usage: node scripts/keep-old-files.mjs --site https://artssportsbd.com [--out .open-next/assets]
 * Always exits 0: without old files the deploy is still right, only open tabs
 * have to reload.
 */
import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";

const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
const OUT = path.resolve(arg("out", ".open-next/assets"));
const SITE = (arg("site", "") || "").replace(/\/$/, "");
const DAYS = 7;
const MAX_FILES = 10_000;
const PARALLEL = 40;
const PREFIX = "/_next/static/";
// Names as they are on disk, e.g. /_next/static/chunks/app/products/[slug]/page-2d85.js
const SAFE = /^\/_next\/static\/(?!.*\.\.)[\w\-.()[\]@~/]+\.[a-z0-9]+$/i;

async function get(urlPath) {
  const url = SITE + urlPath.split("/").map(encodeURIComponent).join("/");
  for (let i = 0; ; i++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(20_000) });
      if (res.ok) return Buffer.from(await res.arrayBuffer());
      if (res.status === 404 || i >= 2) return null;
    } catch (err) {
      if (i >= 2) throw err;
    }
    await new Promise((r) => setTimeout(r, 500 * (i + 1)));
  }
}

/** Run `work` over `list`, PARALLEL at a time. */
async function each(list, work) {
  const queue = [...list];
  await Promise.all(
    Array.from({ length: PARALLEL }, async () => {
      while (queue.length) await work(queue.shift());
    }),
  );
}

/** The files of the build in OUT. */
function ownFiles() {
  const root = path.join(OUT, "_next", "static");
  return readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => PREFIX + path.relative(root, path.join(e.parentPath, e.name)).split(path.sep).join("/"));
}

/** No list on the live site yet: read the names from its saved pages and webpack's own table. */
async function namesFromPages() {
  const manifest = JSON.parse(String((await get("/__static/manifest.json")) ?? "{}"));
  const found = new Set();
  const collect = (text) => {
    for (const m of text.matchAll(/static\/(?:chunks|css|media)\/[^"'\\\s)<>]+\.(?:js|css|woff2?|ttf)/g)) found.add("/_next/" + decodeURIComponent(m[0]));
  };
  const pages = Object.values(manifest.pages ?? {}).filter((p) => p.f && (p.t ?? "").includes("text/html"));
  await each(pages, async (p) => collect(String((await get(`/__static/${p.f}`)) ?? "")));
  for (const file of [...found].filter((f) => /\/webpack-[0-9a-f]+\.js$/.test(f))) {
    const js = String((await get(file)) ?? "");
    collect(js);
    // Parts loaded on demand: "static/chunks/"+(5604===e?"7cb1fa1f":e)+"."+({305:"ee80d51c9184dd07",…})[e]+".js"
    const table = /"static\/chunks\/"\+(.{0,400}?)\+"\."\+\(?\{([^}]+)\}/.exec(js);
    if (!table) continue;
    const renamed = new Map([...table[1].matchAll(/(\d+)===\w+\?"([^"]+)"/g)].map((m) => [m[1], m[2]]));
    for (const m of table[2].matchAll(/(\d+):"([0-9a-f]+)"/g)) found.add(`${PREFIX}chunks/${renamed.get(m[1]) ?? m[1]}.${m[2]}.js`);
  }
  return [...found];
}

async function main() {
  const current = ownFiles();
  const own = new Set(current);
  const now = new Date().toISOString();
  const oldest = new Date(Date.now() - DAYS * 86_400_000).toISOString();
  /** path → when a newer deploy replaced it */
  const old = {};

  try {
    if (!SITE) throw new Error("--site is missing");
    const raw = await get("/__static/files.json");
    const live = raw ? JSON.parse(String(raw)) : { current: await namesFromPages(), old: {} };
    const wanted = [...live.current.map((f) => [f, now]), ...Object.entries(live.old)]
      .filter(([f, at]) => SAFE.test(f) && !own.has(f) && at > oldest)
      .sort((a, b) => (a[1] < b[1] ? 1 : -1))
      .slice(0, Math.max(0, MAX_FILES - current.length));
    let bytes = 0;
    let missing = 0;
    await each(wanted, async ([file, at]) => {
      const body = await get(file).catch(() => null);
      if (!body) {
        missing++;
        return;
      }
      const to = path.join(OUT, file);
      mkdirSync(path.dirname(to), { recursive: true });
      writeFileSync(to, body);
      bytes += body.length;
      old[file] = at;
    });
    console.log(`old files: kept ${Object.keys(old).length} (${(bytes / 1048576).toFixed(1)} MB)${raw ? "" : ", names read from the pages"}, not found ${missing}; this build has ${current.length}`);
  } catch (err) {
    console.log(`::warning::old files not kept (${err.message}); tabs open during this deploy will have to reload`);
  }

  const dir = path.join(OUT, "__static");
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, "files.json"), JSON.stringify({ current, old }));
}

main()
  .catch((err) => console.log(`::warning::old files: ${err.message}`))
  .finally(() => process.exit(0));
