import { current, readSetArgs, serializeCookie, type CookieOptions } from "./context";

/**
 * Stand-in for `next/headers` in the shop API Worker (no Next.js there).
 * cookies() reads the request's cookies; set/delete add Set-Cookie headers to
 * the response (the Supabase session refresh uses this).
 */
type SetArgs = [string, string, CookieOptions?] | [({ name: string; value: string } & CookieOptions)];

function cookieStore() {
  const ctx = current();
  return {
    get(name: string | { name: string }) {
      const key = typeof name === "string" ? name : name.name;
      const value = ctx.jar.get(key);
      return value === undefined ? undefined : { name: key, value };
    },
    getAll(name?: string) {
      const all = [...ctx.jar.entries()].map(([n, value]) => ({ name: n, value }));
      return name ? all.filter((c) => c.name === name) : all;
    },
    has(name: string) {
      return ctx.jar.has(name);
    },
    set(...args: SetArgs) {
      const { name, value, options } = readSetArgs(args);
      ctx.jar.set(name, value);
      ctx.outgoing.push(serializeCookie(name, value, options));
      return this;
    },
    delete(name: string | ({ name: string } & CookieOptions)) {
      const key = typeof name === "string" ? name : name.name;
      const opts = typeof name === "string" ? {} : name;
      ctx.jar.delete(key);
      ctx.outgoing.push(serializeCookie(key, "", { ...opts, maxAge: 0, expires: 0 }));
      return this;
    },
    toString() {
      return [...ctx.jar.entries()].map(([n, v]) => `${n}=${encodeURIComponent(v)}`).join("; ");
    },
  };
}

type Store = ReturnType<typeof cookieStore>;

/** Works both awaited (Next 15+) and used directly (older code). */
export function cookies(): Promise<Store> & Store {
  const store = cookieStore();
  return Object.assign(Promise.resolve(store), store);
}

export function headers(): Promise<Headers> & Headers {
  const h = current().request.headers;
  return Object.assign(Promise.resolve(h), h) as Promise<Headers> & Headers;
}

export function draftMode() {
  return Promise.resolve({ isEnabled: false, enable() {}, disable() {} });
}
