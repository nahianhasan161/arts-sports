import { NextRequest, NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { legacyAdminPath } from "@/lib/admin/paths";

/**
 * Auth runs only for the pages that need a signed-in person (/account, /admin).
 *
 * It used to call Supabase Auth on every request, public pages and every /api
 * call included: one network round trip before anything rendered, and it made
 * every page uncacheable. Public pages don't need it (the browser client keeps
 * the session fresh) and API routes check the session themselves, which also
 * refreshes the cookie when needed.
 */
/**
 * People who passed the staff check recently, per user id, kept in this Worker
 * instance's memory. Every admin click (and every prefetch of an admin page)
 * used to run the is_staff() query: one database round trip before the page
 * could start. Only a yes is remembered; the JWT is still checked on every
 * request, and every admin API checks permissions itself, so a removed staff
 * account only keeps seeing empty page shells for at most STAFF_OK_MS.
 */
const STAFF_OK_MS = 60_000;
const staffOk = new Map<string, number>();

/**
 * The real address (NEXT_PUBLIC_SITE_URL), when it is a public domain. Pages
 * opened on the Worker's *.workers.dev address are sent there: that address
 * skips the guard Worker (workers/guard/), so on the free plan it shows
 * Cloudflare's raw Error 1102 instead of retrying. The dev site (its own
 * workers.dev address, or localhost as SITE_URL) is left alone. API routes are
 * not matched, so /api/auth/callback still finishes a sign-in there.
 */
const SITE = (() => {
  try {
    const u = new URL(process.env.NEXT_PUBLIC_SITE_URL || "");
    return /localhost|workers\.dev$/.test(u.hostname) ? null : u;
  } catch {
    return null;
  }
})();

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  const host = request.headers.get("host") ?? request.nextUrl.host;
  if (SITE && host.endsWith(".workers.dev") && host !== SITE.host) {
    const url = new URL(pathname + request.nextUrl.search, SITE.origin);
    return NextResponse.redirect(url, 308);
  }

  // The admin is two apps now: /admin/online and /admin/offline.
  const moved = legacyAdminPath(pathname);
  if (moved) {
    const url = request.nextUrl.clone();
    url.pathname = moved;
    return NextResponse.redirect(url);
  }

  const isAdminRoute = pathname === "/admin" || pathname.startsWith("/admin/");
  // /account is guarded in the browser (components/account/AccountGate.tsx): its pages are
  // saved files served by the guard Worker, so shoppers never reach this middleware.
  const isProtectedRoute = isAdminRoute;
  if (!isProtectedRoute) return NextResponse.next();

  const toSignIn = () => {
    const url = request.nextUrl.clone();
    url.pathname = "/sign-in";
    url.search = "";
    url.searchParams.set("next", pathname);
    return NextResponse.redirect(url);
  };

  // No Supabase session cookie at all: no need to ask the auth server.
  const hasSession = request.cookies.getAll().some((c) => c.name.startsWith("sb-") && c.name.includes("-auth-token"));
  if (!hasSession) return toSignIn();

  const response = NextResponse.next({ request: { headers: request.headers } });
  const supabase = createSupabaseServerClient({
    getAll: () => request.cookies.getAll(),
    setAll: (cookiesToSet, headers) => {
      cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      Object.entries(headers ?? {}).forEach(([key, value]) => response.headers.set(key, value));
    },
  });
  if (!supabase) return response;

  // getClaims() checks the JWT locally when the project uses asymmetric
  // signing keys (no network call), and refreshes an expired session.
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims?.sub) return toSignIn();

  if (isAdminRoute) {
    // Staff accounts (cashier, inventory...) get in too; each page and API
    // then checks the permission it needs. is_staff() covers admins as well.
    const sub = String(data.claims.sub);
    const now = Date.now();
    if ((staffOk.get(sub) ?? 0) < now) {
      const { data: isStaff, error } = await supabase.rpc("is_staff");
      if (error || !isStaff) {
        staffOk.delete(sub);
        const url = request.nextUrl.clone();
        url.pathname = "/";
        url.search = "";
        return NextResponse.redirect(url);
      }
      if (staffOk.size > 500) staffOk.clear();
      staffOk.set(sub, now + STAFF_OK_MS);
    }
  }

  return response;
}

export const config = {
  // Static files never reach the middleware; API routes don't either (they
  // check auth themselves).
  matcher: ["/((?!api/|_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|txt|xml|json|woff2?)$).*)"],
};
