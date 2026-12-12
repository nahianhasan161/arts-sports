/**
 * The plain router shared by the shop API Worker and the admin API Worker:
 * finds the route handler for the address, gives it the little request
 * context the shims need (cookies(), after(), getCloudflareContext()) and
 * turns Next.js's notFound()/redirect() throws into responses.
 */
import { requestContext, parseCookies } from "./shims/context";
import { NextRequest } from "./shims/next-server";

export type Handler = (request: Request, ctx: { params: Promise<Record<string, string>> }) => Promise<Response> | Response;
export type RouteModule = Partial<Record<"GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "HEAD" | "OPTIONS", Handler>>;
export interface Route {
  path: string;
  pattern: RegExp;
  mod: RouteModule;
}

export interface Ctx {
  waitUntil(p: Promise<unknown>): void;
}

export const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });

/**
 * Answers the request with the first route whose pattern matches, or 404.
 * `tag` names the Worker in an x-<tag> response header and in its logs.
 */
export async function serveRoute(routes: Route[], request: Request, env: Record<string, unknown>, ctx: Ctx, tag: string): Promise<Response> {
  const url = new URL(request.url);
  for (const route of routes) {
    const m = route.pattern.exec(url.pathname);
    if (!m) continue;
    const method = request.method.toUpperCase();
    const handler = route.mod[method as keyof RouteModule] ?? (method === "HEAD" ? route.mod.GET : undefined);
    if (!handler) return json(405, { error: "Method not allowed" });

    const store = {
      request,
      env,
      jar: parseCookies(request.headers.get("cookie")),
      outgoing: [] as string[],
      waitUntil: (p: Promise<unknown>) => ctx.waitUntil(p),
    };
    const params: Record<string, string> = {};
    for (const [k, v] of Object.entries(m.groups ?? {})) params[k] = decodeURIComponent(v);
    try {
      let res = await requestContext.run(store, () => handler(new NextRequest(request), { params: Promise.resolve(params) }));
      // Fresh headers (a redirect's are read-only); x-<tag> shows who answered.
      res = new Response(res.body, res);
      for (const c of store.outgoing) res.headers.append("set-cookie", c);
      res.headers.set(`x-${tag}`, "1");
      return res;
    } catch (err) {
      const e = err as { message?: string; status?: number; location?: string };
      if (e?.message === "NEXT_NOT_FOUND") return json(404, { error: "Not found" });
      if (e?.message === "NEXT_REDIRECT" && e.location) return Response.redirect(new URL(e.location, url).toString(), e.status ?? 307);
      console.error(`${tag}: route failed`, method, url.pathname, err);
      return json(500, { error: "Internal server error" });
    }
  }
  return json(404, { error: "Not found" });
}
