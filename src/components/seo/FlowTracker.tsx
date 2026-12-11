"use client";

import { useEffect } from "react";
import { useAuth } from "@/components/auth/AuthProvider";
import { useCartStore } from "@/lib/store/cart-store";
import { useWishlistStore } from "@/lib/store/wishlist-store";
import { trackEvent, trackStep, type EventItem } from "@/lib/tracking/events";
import type { CartItem } from "@/types";

const line = (i: CartItem, quantity = i.quantity): EventItem => ({
  id: i.productId,
  name: i.title,
  price: i.price,
  quantity,
  variant: [i.size, i.color].filter(Boolean).join(" / "),
});
const worth = (items: EventItem[]) => items.reduce((n, i) => n + i.price * i.quantity, 0);
const onAdmin = () => window.location.pathname.startsWith("/admin");

/**
 * Steps that can happen on any page, read from the stores so no button can
 * forget one: the bag opened, something taken out of it, a product saved, an
 * account made. Adding to the bag is reported by each button itself (it knows
 * the price shown).
 */
export function FlowTracker() {
  const { user } = useAuth();

  useEffect(() => {
    const cart = useCartStore.subscribe((now, before) => {
      if (onAdmin()) return;
      if (now.isOpen && !before.isOpen && now.items.length > 0) {
        const items = now.items.map((i) => line(i));
        trackStep("view_cart", { value: worth(items) }, items);
      }
      // Only while the bag is on screen: a placed order empties it too.
      if (now.isOpen && before.isOpen && now.items !== before.items) {
        const left = new Map(now.items.map((i) => [i.id, i.quantity]));
        const gone = before.items.flatMap((i) => {
          const less = i.quantity - (left.get(i.id) ?? 0);
          return less > 0 ? [line(i, less)] : [];
        });
        if (gone.length) trackStep("remove_from_cart", { value: worth(gone) }, gone);
      }
    });
    const wishlist = useWishlistStore.subscribe((now, before) => {
      if (now.items === before.items || onAdmin()) return;
      const had = new Set(before.items.map((p) => p.id));
      for (const p of now.items) {
        if (had.has(p.id)) continue;
        trackEvent("AddToWishlist", { value: p.price, items: [{ id: p.id, name: p.title, price: p.price, quantity: 1, category: p.category }] });
      }
    });
    return () => {
      cart();
      wishlist();
    };
  }, []);

  // A new account: made in the last day and not yet told from this browser.
  // The id is fixed per account, so a second browser is not a second sign-up.
  useEffect(() => {
    if (!user || onAdmin() || Date.now() - Date.parse(user.created_at) > 86_400_000) return;
    const key = `as_signup_${user.id}`;
    try {
      if (localStorage.getItem(key)) return;
      localStorage.setItem(key, "1");
    } catch {
      return;
    }
    trackEvent("CompleteRegistration", { value: 0, items: [], method: user.app_metadata?.provider ?? "email" }, `signup-${user.id}`);
  }, [user]);

  return null;
}
