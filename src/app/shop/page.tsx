import { Suspense } from "react";
import type { Metadata } from "next";
import { permanentRedirect } from "next/navigation";
import { unstable_cache } from "next/cache";
import { parseShopFilters, findCategory, findSub } from "@/lib/services/shop-query";
import { getCategories } from "@/lib/services/products";
import { findSport } from "@/lib/services/sports";
import { buildShop, shopQueryKey, shopViewProps, SHOP_PAGE_SIZE } from "@/lib/services/shop-page";
import { ShopLive } from "./ShopLive";

/**
 * The catalogue page. The URL is the filter state. The first screenful of
 * products is rendered on the server; the rest load straight from Supabase in
 * the browser as the shopper scrolls (InfiniteProductGrid → loadShopProducts).
 */

/** Links of the old menu. There are no such categories any more, so they open the whole shop. */
const OLD_CATEGORIES = new Set(["men", "women", "kids", "sports"]);

type SearchParams = { [key: string]: string | string[] | undefined };

/** The published catalogue is public, so this page is indexed. */
export async function generateMetadata({ searchParams }: ShopPageProps): Promise<Metadata> {
  const { sport, dealsOnly, category, subCategory } = parseShopFilters(await searchParams);
  // A category page (Badminton, Badminton › Racket) has its own title and address.
  if (category !== "all") {
    const found = findCategory(await getCategories(), category);
    if (found) {
      const child = findSub(found.parent, subCategory) ?? found.child;
      const name = child ? `${child.name} – ${found.parent.name}` : found.parent.name;
      const slug = found.parent.slug || found.parent.id;
      const qs = child ? `category=${slug}&sub=${encodeURIComponent(child.slug || child.id)}` : `category=${slug}`;
      return {
        title: name,
        description: `${name} from Arts Sports. Delivery all over Bangladesh, cash on delivery.`,
        alternates: { canonical: `/shop?${qs}` },
      };
    }
  }
  const sportRow = await findSport(sport);
  const title = sportRow ? `${sportRow.name_en} gear and jerseys` : dealsOnly ? "Offers" : "All products";
  return {
    title,
    description: sportRow
      ? `${sportRow.name_en} jerseys and gear from Arts Sports. Delivery all over Bangladesh, cash on delivery.`
      : "Jerseys, sportswear and gear for football, cricket and badminton. Delivery all over Bangladesh, cash on delivery.",
    alternates: { canonical: sportRow ? `/shop?sport=${sportRow.slug}` : dealsOnly ? "/shop?deals=true" : "/shop" },
  };
}

interface ShopPageProps {
  searchParams: Promise<SearchParams>;
}

/** Keyed by the filters (the arguments). Bump the version when the shape changes. */
const cachedShop = unstable_cache((f: Parameters<typeof buildShop>[0]) => buildShop(f, SHOP_PAGE_SIZE), ["shop-page-v3"], { revalidate: 60 });

export default async function ShopPage(props: ShopPageProps) {
  const params = await props.searchParams;
  const filters = parseShopFilters(params);
  // Typed searches are nearly all different, so caching them would only fill the cache.
  const built = filters.query.trim() ? await buildShop(filters, SHOP_PAGE_SIZE) : await cachedShop(filters);

  if (!built.category && OLD_CATEGORIES.has(filters.category.toLowerCase())) {
    const keep = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (typeof v === "string" && k !== "category" && k !== "sub") keep.set(k, v);
    permanentRedirect(keep.size ? `/shop?${keep}` : "/shop");
  }

  // renderedFor: which filters this HTML was made for. The guard serves this
  // page's saved file for other filter sets too; ShopLive then reloads in the browser.
  return (
    <Suspense fallback={null}>
      <ShopLive renderedFor={shopQueryKey(params)} initial={shopViewProps(built, filters, SHOP_PAGE_SIZE)} />
    </Suspense>
  );
}
