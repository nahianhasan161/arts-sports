"use client";

import { useEffect, useRef, useState, type ComponentType } from "react";
import { useCartStore } from "@/lib/store/cart-store";
import { useWishlistStore } from "@/lib/store/wishlist-store";
import { loadChunk } from "@/lib/load-chunk";
import { useT } from "@/i18n/client";

/**
 * The bag and wishlist drawers, downloaded the first time one is opened.
 *
 * Not next/dynamic: when the download failed (weak connection, or a tab from
 * before a deploy) that threw inside the root layout, and "Add to cart" turned
 * the whole site into an error page that "Try again" could not leave.
 */

const loadCart = () => import("@/components/cart/CartDrawer").then((m) => m.CartDrawer);
const loadWishlist = () => import("@/components/wishlist/WishlistDrawer").then((m) => m.WishlistDrawer);

function LazyDrawer({ load, close, checkout }: { load: () => Promise<ComponentType>; close: () => void; checkout?: boolean }) {
  const { t } = useT();
  const [Drawer, setDrawer] = useState<ComponentType | null>(null);
  const [failed, setFailed] = useState(false);
  const [round, setRound] = useState(0);
  const loadRef = useRef(load);

  useEffect(() => {
    let active = true;
    loadChunk(loadRef.current).then(
      (C) => active && setDrawer(() => C),
      () => {
        if (!active) return;
        // Asked again by hand and still missing: only a fresh page has it.
        if (round > 0 && navigator.onLine !== false) window.location.reload();
        else setFailed(true);
      },
    );
    return () => {
      active = false;
    };
  }, [round]);

  if (Drawer) return <Drawer />;
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4" onClick={close}>
      {failed ? (
        <div role="alertdialog" aria-label={t("site.crash.partTitle")} onClick={(e) => e.stopPropagation()} className="w-full max-w-sm rounded-xl bg-surface-card p-6 text-center text-on-surface shadow-xl">
          <p className="mb-1 text-lg font-bold">{t("site.crash.partTitle")}</p>
          <p className="mb-5 text-sm text-on-surface-variant">{t(checkout ? "site.crash.cartText" : "site.crash.partText")}</p>
          <div className="flex flex-col gap-2">
            <button
              onClick={() => {
                setFailed(false);
                setRound((r) => r + 1);
              }}
              className="rounded-lg bg-primary px-4 py-3 text-sm font-semibold text-primary-foreground hover:opacity-90"
            >
              {t("site.crash.retry")}
            </button>
            {/* A plain <a>: a full page load fetches the newest files. */}
            {checkout && (
              <a href="/checkout" className="rounded-lg border border-border-light px-4 py-3 text-sm font-semibold hover:bg-surface-subtle">
                {t("site.crash.checkout")}
              </a>
            )}
            <button onClick={close} className="px-4 py-2 text-sm text-on-surface-variant hover:underline">
              {t("site.crash.close")}
            </button>
          </div>
        </div>
      ) : (
        <div role="status" aria-label={t("site.crash.waiting")} className="h-10 w-10 animate-spin rounded-full border-4 border-white/30 border-t-white" />
      )}
    </div>
  );
}

export function Drawers() {
  const cartOpen = useCartStore((s) => s.isOpen);
  const closeCart = useCartStore((s) => s.closeCart);
  const wishlistOpen = useWishlistStore((s) => s.isOpen);
  const closeWishlist = useWishlistStore((s) => s.closeWishlist);
  return (
    <>
      {cartOpen && <LazyDrawer load={loadCart} close={closeCart} checkout />}
      {wishlistOpen && <LazyDrawer load={loadWishlist} close={closeWishlist} />}
    </>
  );
}
