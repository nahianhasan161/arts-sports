import { AsyncLocalStorage } from "node:async_hooks";

/**
 * Per-request state for the shims (cookies() / after()). The shop API Worker
 * runs Next.js route handlers without Next.js, so it provides the little of
 * the request context they use.
 */
export interface RequestContext {
  request: Request;
  /** The Worker's bindings (R2, Workers AI...), for getCloudflareContext(). */
  env?: Record<string, unknown>;
  /** Cookies the browser sent, updated by cookies().set/delete during the request. */
  jar: Map<string, string>;
  /** Set-Cookie headers to add to the response. */
  outgoing: string[];
  waitUntil: (p: Promise<unknown>) => void;
}

export const requestContext = new AsyncLocalStorage<RequestContext>();

export function current(): RequestContext {
  const ctx = requestContext.getStore();
  if (!ctx) throw new Error("No request context (shop-api shim used outside a request)");
  return ctx;
}

export function parseCookies(header: string | null): Map<string, string> {
  const jar = new Map<string, string>();
  for (const part of (header ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i <= 0) continue;
    const name = part.slice(0, i).trim();
    const raw = part.slice(i + 1).trim();
    let value = raw;
    try {
      value = decodeURIComponent(raw);
    } catch {
      /* keep raw */
    }
    if (name && !jar.has(name)) jar.set(name, value);
  }
  return jar;
}

export interface CookieOptions {
  path?: string;
  domain?: string;
  maxAge?: number;
  expires?: Date | number | string;
  httpOnly?: boolean;
  secure?: boolean;
  sameSite?: "lax" | "strict" | "none" | boolean | "Lax" | "Strict" | "None";
  priority?: string;
  partitioned?: boolean;
}

export function serializeCookie(name: string, value: string, o: CookieOptions = {}): string {
  let s = `${name}=${encodeURIComponent(value)}`;
  s += `; Path=${o.path ?? "/"}`;
  if (o.domain) s += `; Domain=${o.domain}`;
  if (typeof o.maxAge === "number") s += `; Max-Age=${Math.floor(o.maxAge)}`;
  if (o.expires !== undefined) s += `; Expires=${new Date(o.expires).toUTCString()}`;
  if (o.httpOnly) s += "; HttpOnly";
  if (o.secure) s += "; Secure";
  if (o.sameSite) {
    const v = o.sameSite === true ? "Strict" : String(o.sameSite);
    s += `; SameSite=${v.charAt(0).toUpperCase()}${v.slice(1).toLowerCase()}`;
  }
  if (o.partitioned) s += "; Partitioned";
  return s;
}

type SetArgs = [string, string, CookieOptions?] | [({ name: string; value: string } & CookieOptions)];

export function readSetArgs(args: SetArgs): { name: string; value: string; options: CookieOptions } {
  if (typeof args[0] === "string") return { name: args[0], value: String(args[1] ?? ""), options: (args[2] as CookieOptions) ?? {} };
  const { name, value, ...options } = args[0];
  return { name, value: String(value ?? ""), options };
}
