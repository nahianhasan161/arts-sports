"use client";

import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { useNavPreview } from "@/lib/store/nav-preview";
import { ProductPreview } from "@/components/product/ProductPreview";

/**
 * Links like /custom-jersey#order: sections above the target can still grow
 * after the first scroll (phone layouts, pictures), which pushed the order form
 * off the screen and made the button look dead. Keeps the target in place while
 * the page settles; stops at once when the shopper scrolls, taps or types.
 */
function holdHashTarget(): (() => void) | undefined {
  const id = decodeHash(window.location.hash);
  if (!id) return;
  const align = () => document.getElementById(id)?.scrollIntoView({ block: "start", behavior: "instant" });
  const watcher = new ResizeObserver(align);
  watcher.observe(document.body);
  const userMoves = ["wheel", "touchstart", "pointerdown", "keydown", "popstate"];
  const stop = () => {
    watcher.disconnect();
    clearTimeout(timer);
    userMoves.forEach((e) => window.removeEventListener(e, stop));
  };
  const timer = setTimeout(stop, 3000);
  userMoves.forEach((e) => window.addEventListener(e, stop, { passive: true }));
  return stop;
}

function decodeHash(hash: string): string {
  try {
    return decodeURIComponent(hash.slice(1));
  } catch {
    return "";
  }
}

/**
 * The customer site's header, footer and drawers. The admin panel has its
 * own full-screen layout (sidebar + top bar), so none of this is shown
 * under /admin — before, the site header sat on top of the admin screens.
 *
 * While a tapped product page loads, its preview (lib/store/nav-preview.ts)
 * takes the page's place, so the tap shows the product at once.
 */
export function SiteChrome({ header, footer, overlays, children }: { header: ReactNode; footer: ReactNode; overlays: ReactNode; children: ReactNode }) {
  const pathname = usePathname();
  const admin = pathname === "/admin" || pathname.startsWith("/admin/");
  const preview = useNavPreview((s) => s.preview);
  const clearPreview = useNavPreview((s) => s.clear);
  // The head script sets this on load; this keeps it right on client navigation.
  useLayoutEffect(() => {
    document.documentElement.classList.toggle("pitch", !admin);
  }, [admin]);

  // Back/forward keeps the browser's own scroll spot; every other move to a
  // new page starts at the top (Next's own scroll can miss here, because the
  // page sits in a display:contents wrapper with no box to scroll to).
  useEffect(() => {
    const onPop = () => {
      poppedRef.current = true;
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  const poppedRef = useRef(false);
  const firstRef = useRef(true);
  useLayoutEffect(() => {
    if (firstRef.current) {
      firstRef.current = false;
      return holdHashTarget();
    }
    if (poppedRef.current) {
      poppedRef.current = false;
      return;
    }
    if (window.location.hash) return holdHashTarget();
    window.scrollTo(0, 0);
  }, [pathname]);

  // The new page is here.
  useEffect(() => {
    clearPreview();
  }, [pathname, clearPreview]);

  // Back/forward while the page was still loading: show where they are again.
  useEffect(() => {
    if (!preview) return;
    window.scrollTo(0, 0);
    window.addEventListener("popstate", clearPreview);
    return () => window.removeEventListener("popstate", clearPreview);
  }, [preview, clearPreview]);

  if (admin) return <>{children}</>;
  const showPreview = preview && preview.href !== pathname;
  return (
    <>
      {header}
      {overlays}
      {/* pb-16 clears the mobile bottom navigation bar; it is hidden from lg up. */}
      <main className="site-main flex-1 pt-[104px] md:pt-[120px] lg:pt-[164px] pb-16 lg:pb-0">
        {showPreview && <ProductPreview data={preview} />}
        {/* Always the same wrapper (display: contents), so the page is never remounted. */}
        <div className={showPreview ? "hidden" : "contents"}>{children}</div>
      </main>
      {footer}
    </>
  );
}
