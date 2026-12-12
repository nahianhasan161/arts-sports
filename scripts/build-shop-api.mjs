#!/usr/bin/env node
/**
 * Build the two API Workers that run Next.js route handlers without Next.js:
 *   - shop API Worker  (workers/shop-api/)  → .shop-api/worker.js
 *     shopper routes listed by hand in workers/shop-api/routes.ts
 *   - admin API Worker (workers/admin-api/) → .admin-api/worker.js
 *     every src/app/api/admin/** route, found here, plus the guard's
 *     ADMIN_API_EXTRA, minus its ADMIN_API_SKIP (those stay on Next.js)
 *
 * esbuild bundles the handlers with small stand-ins for next/server,
 * next/headers, next/cache, @opennextjs/cloudflare and server-only
 * (workers/shop-api/shims/).
 *
 * Env: the same files Next.js reads (.env.production.local, .env.local, ...;
 * in CI that is the APP_ENV secret) are baked in as the virtual module
 * "shop-api-env", the same way OpenNext bakes them into the site Worker.
 * Only keys from those files are used, never the machine's whole environment.
 *
 * Also checks that the guard's SHOP_API_ROUTES list matches the route table,
 * so the guard never sends a path to a Worker that does not serve it.
 *
 * Usage: node scripts/build-shop-api.mjs
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync, statSync } from "node:fs";
import path from "node:path";
import { builtinModules } from "node:module";
import { gzipSync } from "node:zlib";
import esbuild from "esbuild";
import nextEnv from "@next/env";

const root = process.cwd();
const shims = path.join(root, "workers/shop-api/shims");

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

// 3. Admin route table: every route.ts under src/app/api/admin, minus the
// guard's ADMIN_API_SKIP. More specific first (a fixed segment before a
// [param] at the same place), the way Next.js picks.
const adminDir = path.join(root, "src/app/api/admin");
const adminFiles = [];
(function walk(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (/^route\.(t|j)s$/.test(e.name)) adminFiles.push(p);
  }
})(adminDir);
const skipList = guardSrc.match(/const ADMIN_API_SKIP = (\[[\s\S]*?\]);/);
if (!skipList) {
  console.error("build-shop-api: ADMIN_API_SKIP not found in workers/guard/index.js");
  process.exit(1);
}
const adminSkip = [...skipList[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
// Staff routes outside /api/admin (guard ADMIN_API_EXTRA), e.g. the storefront's edit mode.
const extraList = guardSrc.match(/const ADMIN_API_EXTRA = (\[[\s\S]*?\]);/);
const adminExtra = extraList ? [...extraList[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]) : [];
for (const route of adminExtra) {
  const file = ["ts", "js"].map((x) => path.join(root, "src/app", route, `route.${x}`)).find((f) => existsSync(f));
  if (!file) {
    console.error("build-shop-api: ADMIN_API_EXTRA names a route that does not exist:", route);
    process.exit(1);
  }
  adminFiles.push(file);
}
const adminRoutes = adminFiles
  .map((file) => {
    const rel = path.relative(path.join(root, "src/app"), path.dirname(file)).split(path.sep).join("/");
    return { file, path: "/" + rel };
  })
  .filter((r) => !adminSkip.includes(r.path));
const unknownSkip = adminSkip.filter((p) => !adminFiles.some((f) => "/" + path.relative(path.join(root, "src/app"), path.dirname(f)).split(path.sep).join("/") === p));
if (unknownSkip.length) {
  console.error("build-shop-api: ADMIN_API_SKIP names routes that do not exist:", unknownSkip.join(", "));
  process.exit(1);
}
for (const r of adminRoutes) {
  if (/\[\.\.\./.test(r.path)) {
    console.error("build-shop-api: catch-all admin route not supported, add it to ADMIN_API_SKIP:", r.path);
    process.exit(1);
  }
}
const segRank = (a, b) => {
  const x = a.path.split("/");
  const y = b.path.split("/");
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    const dx = x[i].startsWith("[");
    const dy = y[i].startsWith("[");
    if (dx !== dy) return dx ? 1 : -1;
  }
  return y.length - x.length || (a.path < b.path ? -1 : 1);
};
adminRoutes.sort(segRank);
const toPattern = (p) =>
  "^" +
  p
    .split("/")
    .map((s) => (s.startsWith("[") ? `(?<${s.slice(1, -1)}>[^/]+)` : s.replace(/[.*+?^${}()|\\]/g, "\\$&")))
    .join("\\/") +
  "$";
const adminRoutesModule = [
  ...adminRoutes.map((r, i) => `import * as r${i} from ${JSON.stringify(r.file)};`),
  "export const ROUTES = [",
  ...adminRoutes.map((r, i) => `  { path: ${JSON.stringify(r.path)}, pattern: new RegExp(${JSON.stringify(toPattern(r.path))}), mod: r${i} },`),
  "];",
].join("\n");
const adminRoutesPlugin = {
  name: "admin-api-routes",
  setup(build) {
    build.onResolve({ filter: /^admin-api-routes$/ }, () => ({ path: "admin-api-routes", namespace: "admin-api-routes" }));
    build.onLoad({ filter: /.*/, namespace: "admin-api-routes" }, () => ({ contents: adminRoutesModule, loader: "js", resolveDir: root }));
  },
};

// 4. Bundle both Workers.
async function bundle(name, entry, outfile, plugins) {
  mkdirSync(path.dirname(outfile), { recursive: true });
  const result = await esbuild.build({
    entryPoints: [path.join(root, entry)],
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
      "@opennextjs/cloudflare": path.join(shims, "opennext-cloudflare.ts"),
      "server-only": path.join(shims, "empty.ts"),
    },
    // Node built-ins come from the Workers runtime (nodejs_compat).
    external: ["node:*", "cloudflare:*", ...builtinModules],
    define,
    plugins: [envPlugin, ...plugins],
    logLevel: "warning",
  });
  const size = statSync(outfile).size;
  const gz = gzipSync(readFileSync(outfile)).length;
  writeFileSync(path.join(path.dirname(outfile), "meta.json"), JSON.stringify(result.metafile));
  // Workers Free refuses a Worker over 3 MB gzipped.
  if (gz > 3 * 1024 * 1024) {
    console.error(`build-shop-api: ${name} is ${(gz / 1048576).toFixed(2)} MB gzipped, over the free plan's 3 MB`);
    process.exit(1);
  }
  return `${(size / 1024).toFixed(0)} KB (${(gz / 1024).toFixed(0)} KB gzipped) → ${path.relative(root, outfile)}`;
}

const shopOut = await bundle("shop API Worker", "workers/shop-api/index.ts", path.join(root, ".shop-api/worker.js"), []);
console.log(`build-shop-api: shop API ${table.length} routes, ${Object.keys(env).length} env keys, ${shopOut}`);
const adminOut = await bundle("admin API Worker", "workers/admin-api/index.ts", path.join(root, ".admin-api/worker.js"), [adminRoutesPlugin]);
console.log(`build-shop-api: admin API ${adminRoutes.length} routes (${adminSkip.length} left on the site), ${adminOut}`);
