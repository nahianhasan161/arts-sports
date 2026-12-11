/**
 * Arts Sports shop API Worker (`arts-sports-shop-api`).
 *
 * Why it exists: on Workers Free a request may use 10 ms CPU. The Next.js
 * (OpenNext) Worker spends 10-14 ms on any request before the route code even
 * runs (54-218 ms when cold), so shoppers placing orders, paying, tracking or
 * signing in kept hitting the limit. This Worker runs those same route
 * handlers with a plain router and tiny stand-ins for next/server and
 * next/headers (./shims), which costs a few ms.
 *
 * Reached only through the guard's service binding (SHOP_API); no public URL.
 * Built by scripts/build-shop-api.mjs (esbuild, env from the deploy's env file)
 * and deployed by .github/workflows/deploy.yml before the guard.
 */
import "./env-init"; // first: route modules read process.env when they load
import { requestContext, parseCookies } from "./shims/context";
import { NextRequest } from "./shims/next-server";
import { ROUTES } from "./routes";
import { syncSupplierSheets } from "@/lib/pos/supplier-sheet-sync";
import { setR2Binding, type R2BucketLike } from "@/lib/media/r2-binding";

interface Ctx {
  waitUntil(p: Promise<unknown>): void;
}

interface Env {
  /** R2 bucket (wrangler.jsonc); uploads skip the S3 API through it. */
  MEDIA?: R2BucketLike;
  MEDIA_BUCKET?: string;
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });

export default {
  async fetch(request: Request, env: Env, ctx: Ctx): Promise<Response> {
    setR2Binding(env?.MEDIA, env?.MEDIA_BUCKET);
    const url = new URL(request.url);
    for (const route of ROUTES) {
      const m = route.pattern.exec(url.pathname);
      if (!m) continue;
      const method = request.method.toUpperCase();
      const handler = route.mod[method as keyof typeof route.mod] ?? (method === "HEAD" ? route.mod.GET : undefined);
      if (!handler) return json(405, { error: "Method not allowed" });

      const store = {
        request,
        jar: parseCookies(request.headers.get("cookie")),
        outgoing: [] as string[],
        waitUntil: (p: Promise<unknown>) => ctx.waitUntil(p),
      };
      const params: Record<string, string> = {};
      for (const [k, v] of Object.entries(m.groups ?? {})) params[k] = decodeURIComponent(v);
      try {
        let res = await requestContext.run(store, () => handler(new NextRequest(request), { params: Promise.resolve(params) }));
        // Fresh headers (a redirect's are read-only); x-shop-api shows who answered.
        res = new Response(res.body, res);
        for (const c of store.outgoing) res.headers.append("set-cookie", c);
        res.headers.set("x-shop-api", "1");
        return res;
      } catch (err) {
        const e = err as { message?: string; status?: number; location?: string };
        if (e?.message === "NEXT_NOT_FOUND") return json(404, { error: "Not found" });
        if (e?.message === "NEXT_REDIRECT" && e.location) return Response.redirect(new URL(e.location, url).toString(), e.status ?? 307);
        console.error("shop-api: route failed", method, url.pathname, err);
        return json(500, { error: "Internal server error" });
      }
    }
    return json(404, { error: "Not found" });
  },

  /** Every 6 hours (wrangler.jsonc "triggers"): suppliers' Google Sheets → their stock here. */
  async scheduled(): Promise<void> {
    await syncSupplierSheets();
  },
};
