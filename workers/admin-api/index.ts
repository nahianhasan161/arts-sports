/**
 * Arts Sports admin API Worker (`arts-sports-admin-api`).
 *
 * Why it exists: on Workers Free a request may use 10 ms CPU, and the Next.js
 * (OpenNext) Worker spends 10-14 ms on any request before the route code runs
 * (54-218 ms when cold), so admin and shop screens kept getting "server busy".
 * This Worker runs the same /api/admin/* route handlers with the shop API
 * Worker's plain router and shims (../shop-api/serve.ts, ../shop-api/shims),
 * which costs a few ms.
 *
 * The route table is made at build time from the folders under
 * src/app/api/admin (scripts/build-shop-api.mjs, virtual module
 * "admin-api-routes"), minus ADMIN_API_SKIP in workers/guard/index.js: routes
 * listed there stay on the Next.js Worker. A new admin route needs nothing.
 *
 * Reached only through the guard's service binding (ADMIN_API); no public URL.
 * Deployed by .github/workflows/deploy.yml before the guard.
 */
import "../shop-api/env-init"; // first: route modules read process.env when they load
import { serveRoute, type Ctx } from "../shop-api/serve";
import { ROUTES } from "admin-api-routes";
import { setR2Binding, type R2BucketLike } from "@/lib/media/r2-binding";

interface Env {
  /** R2 bucket (wrangler.jsonc); uploads skip the S3 API through it. */
  MEDIA?: R2BucketLike;
  MEDIA_BUCKET?: string;
  /** Workers AI (wrangler.jsonc "ai"), found through getCloudflareContext() by lib/ai/cloudflare.ts. */
  AI?: unknown;
}

export default {
  async fetch(request: Request, env: Env, ctx: Ctx): Promise<Response> {
    setR2Binding(env?.MEDIA, env?.MEDIA_BUCKET);
    return serveRoute(ROUTES, request, (env ?? {}) as Record<string, unknown>, ctx, "admin-api");
  },
};
