/**
 * Arts Sports shop API Worker (`arts-sports-shop-api`).
 *
 * Why it exists: on Workers Free a request may use 10 ms CPU. The Next.js
 * (OpenNext) Worker spends 10-14 ms on any request before the route code even
 * runs (54-218 ms when cold), so shoppers placing orders, paying, tracking or
 * signing in kept hitting the limit. This Worker runs those same route
 * handlers with a plain router (./serve.ts) and tiny stand-ins for next/server
 * and next/headers (./shims), which costs a few ms.
 *
 * Reached only through the guard's service binding (SHOP_API); no public URL.
 * Built by scripts/build-shop-api.mjs (esbuild, env from the deploy's env file)
 * and deployed by .github/workflows/deploy.yml before the guard.
 */
import "./env-init"; // first: route modules read process.env when they load
import { serveRoute, type Ctx } from "./serve";
import { ROUTES } from "./routes";
import { syncSupplierSheets } from "@/lib/pos/supplier-sheet-sync";
import { expireUnpaidOrders } from "@/lib/orders/expire-unpaid";
import { setR2Binding, type R2BucketLike } from "@/lib/media/r2-binding";

/** Must match the hourly entry in wrangler.jsonc "triggers". */
const EXPIRE_CRON = "15 * * * *";

interface Env {
  /** R2 bucket (wrangler.jsonc); uploads skip the S3 API through it. */
  MEDIA?: R2BucketLike;
  MEDIA_BUCKET?: string;
}

export default {
  async fetch(request: Request, env: Env, ctx: Ctx): Promise<Response> {
    setR2Binding(env?.MEDIA, env?.MEDIA_BUCKET);
    return serveRoute(ROUTES, request, (env ?? {}) as Record<string, unknown>, ctx, "shop-api");
  },

  /**
   * Timers (wrangler.jsonc "triggers"), each its own run (Workers Free: 10 ms CPU per run):
   *   every 5 minutes: suppliers' Google Sheets → their stock here (only changed numbers are written);
   *   hourly at minute 15 (EXPIRE_CRON): unpaid "pay online first" orders → stock back on sale.
   */
  async scheduled(event: { cron?: string }): Promise<void> {
    if (event?.cron === EXPIRE_CRON) await expireUnpaidOrders();
    else await syncSupplierSheets();
  },
};
