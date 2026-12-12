import { NextRequest, NextResponse } from "next/server";
import { legacyAdminPath } from "@/lib/admin/paths";

/**
 * Two small jobs, no auth:
 *   - pages opened on the Worker's *.workers.dev address go to the real domain;
 *   - admin addresses from before the online/offline split are redirected.
 *
 * No sign-in check here any more (2026-12-13). Admin pages are saved as empty
 * shells at deploy and the guard Worker serves them (scripts/static-snapshot.mjs),
 * so most admin page loads never reach this code; the gate is the browser
 * (app/admin/layout.tsx: signed out → /sign-in, not staff → "no access"), and
 * the data is behind the admin APIs, which check the session and permissions
 * themselves. /account is guarded in the browser too (AccountGate.tsx).
 */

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

export function middleware(request: NextRequest) {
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

  return NextResponse.next();
}

export const config = {
  // Static files never reach the middleware; API routes don't either (they
  // check auth themselves).
  matcher: ["/((?!api/|_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|txt|xml|json|woff2?)$).*)"],
};
