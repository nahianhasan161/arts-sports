import { current, parseCookies, readSetArgs, serializeCookie, type CookieOptions } from "./context";

/**
 * Stand-in for `next/server` in the shop API Worker: NextResponse,
 * NextRequest and after(), as far as the route handlers use them.
 */
type SetArgs = [string, string, CookieOptions?] | [({ name: string; value: string } & CookieOptions)];

class ResponseCookies {
  constructor(private headers: Headers) {}
  set(...args: SetArgs) {
    const { name, value, options } = readSetArgs(args);
    this.headers.append("set-cookie", serializeCookie(name, value, options));
    return this;
  }
  delete(name: string) {
    this.headers.append("set-cookie", serializeCookie(name, "", { maxAge: 0, expires: 0 }));
    return this;
  }
  get() {
    return undefined;
  }
  getAll() {
    return [];
  }
}

export class NextResponse<Body = unknown> extends Response {
  readonly cookies: ResponseCookies;
  declare readonly __body?: Body;

  constructor(body?: BodyInit | null, init?: ResponseInit) {
    super(body, init);
    this.cookies = new ResponseCookies(this.headers);
  }

  static json<T>(data: T, init?: ResponseInit | number): NextResponse<T> {
    const opts: ResponseInit = typeof init === "number" ? { status: init } : (init ?? {});
    const headers = new Headers(opts.headers);
    if (!headers.has("content-type")) headers.set("content-type", "application/json");
    return new NextResponse<T>(JSON.stringify(data), { ...opts, headers });
  }

  static redirect(url: string | URL, init?: number | ResponseInit): NextResponse {
    const opts: ResponseInit = typeof init === "number" ? { status: init } : (init ?? {});
    const headers = new Headers(opts.headers);
    headers.set("location", String(url));
    return new NextResponse(null, { ...opts, status: opts.status ?? 307, headers });
  }

  static next(init?: ResponseInit): NextResponse {
    return new NextResponse(null, init);
  }

  static rewrite(): NextResponse {
    throw new Error("NextResponse.rewrite is not available in the shop API Worker");
  }
}

class RequestCookies {
  private jar: Map<string, string>;
  constructor(header: string | null) {
    this.jar = parseCookies(header);
  }
  get(name: string) {
    const value = this.jar.get(name);
    return value === undefined ? undefined : { name, value };
  }
  getAll(name?: string) {
    const all = [...this.jar.entries()].map(([n, value]) => ({ name: n, value }));
    return name ? all.filter((c) => c.name === name) : all;
  }
  has(name: string) {
    return this.jar.has(name);
  }
  set(name: string, value: string) {
    this.jar.set(name, value);
    return this;
  }
  delete(name: string) {
    this.jar.delete(name);
    return true;
  }
}

class NextURL extends URL {
  clone(): NextURL {
    return new NextURL(this.href);
  }
}

export class NextRequest extends Request {
  readonly nextUrl: NextURL;
  readonly cookies: RequestCookies;

  constructor(input: RequestInfo | URL, init?: RequestInit) {
    super(input as RequestInfo, init);
    this.nextUrl = new NextURL(this.url);
    this.cookies = new RequestCookies(this.headers.get("cookie"));
  }
}

/** Runs after the response is sent (Workers waitUntil). */
export function after(task: Promise<unknown> | (() => unknown)): void {
  const ctx = current();
  const p = typeof task === "function" ? Promise.resolve().then(task) : task;
  ctx.waitUntil(p.catch((err) => console.error("after() task failed:", err)));
}

export function userAgent(request: Request) {
  return { ua: request.headers.get("user-agent") ?? "", isBot: false, browser: {}, device: {}, engine: {}, os: {}, cpu: {} };
}

export function connection() {
  return Promise.resolve();
}
