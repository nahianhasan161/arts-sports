"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { useSearchParams } from "next/navigation";
import { ShopContent } from "./ShopContent";
import { parseShopFilters } from "@/lib/services/shop-query";
import { buildShop, shopQueryKey, shopViewProps, type ShopViewProps } from "@/lib/services/shop-page";

/**
 * The catalogue as rendered on the server, or rebuilt in the browser when the
 * page on screen was made for other filters.
 *
 * Shoppers get /shop from files saved at deploy (the guard Worker serves them;
 * no Next.js Worker run). Only common filter sets have their own file; any
 * other address gets the plain /shop file, whose `renderedFor` then differs
 * from the address bar, and this loads the right list straight from Supabase.
 *
 * A saved file is as old as the last deploy, so a page that does match its
 * address is also read again once it is open, and replaced when something
 * changed (47 new jerseys once stayed hidden behind a file listing one).
 */
export function ShopLive({ renderedFor, initial }: { renderedFor: string; initial: ShopViewProps }) {
  const searchParams = useSearchParams();
  const want = shopQueryKey(new URLSearchParams(searchParams?.toString() ?? ""));
  const [live, setLive] = useState<{ key: string; props: ShopViewProps } | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  // First paint must match the saved HTML (made for `renderedFor`), or React
  // throws away the server HTML (error #418). Switch only after hydration.
  const hydrated = useSyncExternalStore(subscribeNever, () => true, () => false);

  useEffect(() => {
    const saved = want === renderedFor;
    let cancelled = false;
    const filters = parseShopFilters(new URLSearchParams(want));
    buildShop(filters)
      .then((built) => {
        if (cancelled) return;
        const props = shopViewProps(built, filters);
        if (saved) {
          // Nothing new: leave the page alone. A failed read comes back as an
          // empty list, so an empty answer never replaces saved products.
          const empty = props.products.length === 0 || props.facets.all === 0;
          if ((empty && initial.products.length > 0) || JSON.stringify(props) === JSON.stringify(initial)) return;
        }
        setLive({ key: want, props });
      })
      .catch(() => {
        if (!cancelled && !saved) setFailed(want);
      });
    return () => {
      cancelled = true;
    };
  }, [want, renderedFor, initial]);

  if (!hydrated) return <ShopContent {...initial} />;
  if (want === renderedFor) {
    // Same element either way, so an open filter drawer stays open; only the grid starts over.
    return live?.key === want ? <ShopContent {...live.props} refreshed /> : <ShopContent {...initial} />;
  }
  if (live?.key === want) return <ShopContent key={want} {...live.props} />;
  // Still loading (or failed): keep the last list on screen, faded, as a filter tap does.
  const shown = live?.props ?? initial;
  return (
    <div aria-busy={failed !== want} className={failed === want ? "" : "pointer-events-none opacity-60 transition-opacity"}>
      <ShopContent key={live?.key ?? renderedFor} {...shown} />
    </div>
  );
}

const subscribeNever = () => () => {};
