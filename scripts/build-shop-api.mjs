#!/usr/bin/env node
/**
 * Build the shop API Worker (workers/shop-api/) into .shop-api/worker.js.
 *
 * The Worker runs the shopper API route handlers from src/app/api without
 * Next.js: esbuild bundles them with small stand-ins for next/server,
 * next/headers, next/cache and server-only (workers/shop-api/shims/).
 *
 * Env: the same files Next.js reads (.env.production.local, .env.local, ...;
 * in CI that is the APP_ENV secret) are baked in as the virtual module
 * "shop-api-env", the same way OpenNext bakes them into the site Worker.
 * Only keys from those files are used, never the machine's whole environment.
 *
 * Also checks that the guard's SHOP_API_ROUTES list matches the route table,
 * so the guard never sends a path here that this Worker does not serve.
 *
 * Usage: node scripts/build-shop-api.mjs
 */
import { mkdirSync, readFileSync, readdirSync, writeFileSync, statSync } from "node:fs";
import path from "node:path";
import { builtinModules } from "node:module";
import esbuild from "esbuild";
import nextEnv from "@next/env";

const root = process.cwd();
const shims = path.join(root, "workers/shop-api/shims");
const outfile = path.join(root, ".shop-api/worker.js");

// 1. Route lists must match.
const routesSrc = readFileSync(path.join(root, "workers/shop-api/routes.ts"), "utf8");
const table = [...routesSrc.matchAll(/path: "([^"]+)"/g)].map((m) => m[1]).sort();
const guardSrc = readFileSync(path.join(root, "workers/guard/index.js"), "utf8");
const guardList = guardSrc.match(/const SHOP_API_ROUTES = (\[[\s\S]*?\]);/);
const guard = guardList ? [...guardList[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]).sort() : [];
const missing = table.filter((r) => !guard.includes(r));
const extra = guard.filter((r) => !table.includes(r));
if (missing.length || extra.length) {
  console.error("build-shop-api: SHOP_API_ROUTES in workers/guard/index.js does not match workers/shop-api/routes.ts");
  if (missing.length) console.error("  not in guard:", missing.join(", "));
  if (extra.length) console.error("  not in routes.ts:", extra.join(", "));
  process.exit(1);
}

// 1b. The guard's APP_SEGMENTS (addresses the site has; others get the saved
// 404) must list every top-level page/route folder and metadata file in src/app.
{
  const appDir = path.join(root, "src/app");
  const hasRoute = (dir) =>
    readdirSync(dir, { withFileTypes: true }).some((e) =>
      e.isDirectory() ? hasRoute(path.join(dir, e.name)) : /^(page|route)\.(t|j)sx?$/.test(e.name),
    );
  const META = { "robots.ts": "robots.txt", "sitemap.ts": "sitemap.xml", "favicon.ico": "favicon.ico", "manifest.ts": "manifest.webmanifest" };
  const want = [];
  for (const e of readdirSync(appDir, { withFileTypes: true })) {
    if (e.isDirectory()) {
      if (["admin", "api"].includes(e.name) || /^[_(@]/.test(e.name)) continue;
      if (hasRoute(path.join(appDir, e.name))) want.push(e.name);
    } else if (META[e.name]) want.push(META[e.name]);
  }
  const seg = guardSrc.match(/const APP_SEGMENTS = (\[[\s\S]*?\]);/);
  const have = seg ? [...seg[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]) : [];
  const absent = want.filter((s) => !have.includes(s));
  if (!seg || absent.length) {
    console.error("build-shop-api: APP_SEGMENTS in workers/guard/index.js is missing", absent.join(", ") || "(list not found)");
    console.error("  The guard would answer these addresses with the saved 404 page. Add them to the list.");
    process.exit(1);
  }
}

// 2. Env from the env files only.
const { combinedEnv, loadedEnvFiles } = nextEnv.loadEnvConfig(root, false, { info() {}, error: console.error });
const fileKeys = new Set(loadedEnvFiles.flatMap((f) => Object.keys(f.env ?? {})));
const env = {};
for (const k of fileKeys) if (combinedEnv[k] !== undefined) env[k] = combinedEnv[k];
// The deploy's commit (lets logs say which build answered).
if (process.env.GITHUB_SHA) env.BUILD_SHA = process.env.GITHUB_SHA;

const envPlugin = {
  name: "shop-api-env",
  setup(build) {
    build.onResolve({ filter: /^shop-api-env$/ }, () => ({ path: "shop-api-env", namespace: "shop-api-env" }));
    build.onLoad({ filter: /.*/, namespace: "shop-api-env" }, () => ({ contents: `export default ${JSON.stringify(env)};`, loader: "js" }));
  },
};

// NEXT_PUBLIC_* are inlined by Next.js in the site; do the same here.
const define = { "process.env.NODE_ENV": '"production"' };
for (const [k, v] of Object.entries(env)) if (k.startsWith("NEXT_PUBLIC_")) define[`process.env.${k}`] = JSON.stringify(v);

mkdirSync(path.dirname(outfile), { recursive: true });
const result = await esbuild.build({
  entryPoints: [path.join(root, "workers/shop-api/index.ts")],
  outfile,
  bundle: true,
  format: "esm",
  platform: "browser",
  target: "es2022",
  conditions: ["workerd", "worker", "browser", "import", "default"],
  mainFields: ["module", "main"],
  minify: true,
  sourcemap: false,
  metafile: true,
  legalComments: "none",
  tsconfig: path.join(root, "tsconfig.json"),
  alias: {
    "next/server": path.join(shims, "next-server.ts"),
    "next/headers": path.join(shims, "next-headers.ts"),
    "next/cache": path.join(shims, "next-cache.ts"),
    "next/navigation": path.join(shims, "next-navigation.ts"),
    "server-only": path.join(shims, "empty.ts"),
  },
  // Node built-ins come from the Workers runtime (nodejs_compat).
  external: ["node:*", "cloudflare:*", ...builtinModules],
  define,
  plugins: [envPlugin],
  logLevel: "warning",
});

const size = statSync(outfile).size;
writeFileSync(path.join(root, ".shop-api/meta.json"), JSON.stringify(result.metafile));
console.log(`build-shop-api: ${table.length} routes, ${Object.keys(env).length} env keys, ${(size / 1024).toFixed(0)} KB → ${path.relative(root, outfile)}`);
