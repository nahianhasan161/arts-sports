import { Suspense } from "react";
import type { Metadata } from "next";
import { permanentRedirect } from "next/navigation";
import { getTerms } from "@/lib/services/catalog";
import { unstable_cache } from "next/cache";
import { parseShopFilters, loadShop, termCounts, findCategory, findSub, type ShopFilters } from "@/lib/services/shop-query";
import { getCategories } from "@/lib/services/products";
import { ShopContent } from "./ShopContent";

/**
 * The catalogue page. The URL is the filter state. The first screenful of
 * products is rendered on the server; the rest load from /api/shop/products
 * as the shopper scrolls.
 */

/** About one screen: 4 columns x 3 rows on desktop, 2 x 6 on a phone. */
const PAGE_SIZE = 12;

/** Links of the old menu. There are no such categories any more, so they open the whole shop. */
const OLD_CATEGORIES = new Set(["men", "women", "kids", "sports"]);

type SearchParams = { [key: string]: string | string[] | undefined };

const SPORT_NAMES = { football: "Football", cricket: "Cricket", badminton: "Badminton" };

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
  const title = sport ? `${SPORT_NAMES[sport]} gear and jerseys` : dealsOnly ? "Offers" : "All products";
  return {
    title,
    description: sport
      ? `${SPORT_NAMES[sport]} jerseys and gear from Arts Sports. Delivery all over Bangladesh, cash on delivery.`
      : "Jerseys, sportswear and gear for football, cricket and badminton. Delivery all over Bangladesh, cash on delivery.",
    alternates: { canonical: sport ? `/shop?sport=${sport}` : dealsOnly ? "/shop?deals=true" : "/shop" },
  };
}

interface ShopPageProps {
  searchParams: Promise<SearchParams>;
}

/**
 * Everything the page shows for one set of filters. It takes four database
 * round trips one after another (categories/terms, the filter rows, products +
 * count, term counts), so it is cached for 60 s per filter set, like the
 * product pages: the next shopper with the same filters gets it at once.
 * Price and stock may be up to a minute old; checkout re-checks both.
 */
async function buildShop(filters: ShopFilters) {
  const [shop, allTerms] = await Promise.all([loadShop(filters, PAGE_SIZE), getTerms()]);
  const [here, brandHere] = await termCounts(shop.facets.productIds, shop.brandScope);
  const chosen = new Set(Object.values(filters.termSelection).flat());
  const terms = allTerms.filter((x) => x.type !== "brand" && (here.has(x.id) || chosen.has(x.slug)));
  // Brands go in the sidebar with how many products each has here.
  const picked = new Set(filters.termSelection.brand ?? []);
  const brands = allTerms
    .filter((x) => x.type === "brand" && (brandHere.has(x.id) || picked.has(x.slug)))
    .map((x) => ({ slug: x.slug, name: x.name_en, name_bn: x.name_bn, count: brandHere.get(x.id) ?? 0 }));
  // The id list is only needed for the counts above; it is large, so it is not kept.
  return { ...shop, facets: { ...shop.facets, productIds: [] as string[] }, brandScope: [] as string[], terms, brands };
}

/** Keyed by the filters (the arguments). Bump the version when the shape changes. */
const cachedShop = unstable_cache(buildShop, ["shop-page-v1"], { revalidate: 60 });

export default async function ShopPage(props: ShopPageProps) {
  const params = await props.searchParams;
  const filters = parseShopFilters(params);
  // Typed searches are nearly all different, so caching them would only fill the cache.
  const { terms, brands, ...shop } = filters.query.trim() ? await buildShop(filters) : await cachedShop(filters);

  if (!shop.category && OLD_CATEGORIES.has(filters.category.toLowerCase())) {
    const keep = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (typeof v === "string" && k !== "category" && k !== "sub") keep.set(k, v);
    permanentRedirect(keep.size ? `/shop?${keep}` : "/shop");
  }

  return (
    <Suspense fallback={null}>
      <ShopContent
        products={shop.products}
        total={shop.total}
        facets={shop.facets}
        terms={terms}
        brands={brands}
        termSelection={filters.termSelection}
        parent={shop.category ? { name: shop.category.name, name_bn: shop.category.name_bn } : null}
        category={shop.category ? shop.category.slug || shop.category.id : filters.category}
        subCategory={shop.sub?.slug ?? ""}
        sub={shop.sub}
        sport={filters.sport}
        query={filters.query}
        sortBy={filters.sortBy}
        inStockOnly={filters.inStockOnly}
        dealsOnly={filters.dealsOnly}
        sizes={filters.sizes}
        priceMin={filters.priceMin}
        priceMax={filters.priceMax}
        pageSize={PAGE_SIZE}
      />
    </Suspense>
  );
}
