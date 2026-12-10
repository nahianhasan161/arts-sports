import { getTerms, TERM_TYPES, type CatalogTerm } from "@/lib/services/catalog";
import { loadShop, termCounts, type ShopFacets, type ShopFilters } from "@/lib/services/shop-query";
import type { ShopBrand } from "@/components/shop/CategoryTree";
import type { Product, Category } from "@/types";

/**
 * Everything the catalogue page shows for one set of filters, used by the
 * server page and by the browser.
 *
 * The site's public pages are saved as files at deploy (scripts/static-snapshot.mjs)
 * and served by the guard Worker, so shoppers never wake the Next.js Worker
 * (Workers Free, 10 ms CPU). Only the common /shop filter sets are saved; for
 * any other set the guard serves the plain /shop file and ShopLive rebuilds the
 * page in the browser with this same function, straight from Supabase.
 */

/** About one screen: 4 columns x 3 rows on desktop, 2 x 6 on a phone. */
export const SHOP_PAGE_SIZE = 12;

/** Query keys that change what /shop shows. Same list in workers/guard/index.js (SHOP_KEYS). */
export const SHOP_QUERY_KEYS = [
  "sport", "category", "sub", "q", "search", "sort", "stock", "deals", "price_min", "price_max", "sizes",
  ...TERM_TYPES,
] as const;

/**
 * The filter part of a /shop query, normalised (known keys only, sorted), so
 * the server page and the browser can tell whether the page on screen was
 * made for the address in the bar. Same rule as the guard's shopKey().
 */
export function shopQueryKey(params: URLSearchParams | Record<string, string | string[] | undefined>): string {
  const get = (k: string): string | undefined => {
    if (params instanceof URLSearchParams) return params.get(k) ?? undefined;
    const v = params[k];
    return typeof v === "string" ? v : Array.isArray(v) ? v[0] : undefined;
  };
  const keep: [string, string][] = [];
  for (const k of SHOP_QUERY_KEYS) {
    const v = get(k);
    if (v !== undefined && v !== "") keep.push([k, v]);
  }
  keep.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  return new URLSearchParams(keep).toString();
}

export async function buildShop(filters: ShopFilters, limit = SHOP_PAGE_SIZE) {
  const [shop, allTerms] = await Promise.all([loadShop(filters, limit), getTerms()]);
  const [here, brandHere, sleeveHere] = await termCounts(shop.facets.productIds, shop.brandScope, shop.sleeveScope);
  const chosen = new Set(Object.values(filters.termSelection).flat());
  const terms = allTerms.filter(
    (x) => x.type !== "brand" && ((x.type === "sleeve" ? sleeveHere : here).has(x.id) || chosen.has(x.slug))
  );
  // Half / full sleeve, in the sidebar with counts like the brands.
  const sleeves = terms
    .filter((x) => x.type === "sleeve")
    .map((x) => ({ slug: x.slug, name: x.name_en, name_bn: x.name_bn, count: sleeveHere.get(x.id) ?? 0 }));
  // Brands go in the sidebar with how many products each has here.
  const picked = new Set(filters.termSelection.brand ?? []);
  const brands = allTerms
    .filter((x) => x.type === "brand" && (brandHere.has(x.id) || picked.has(x.slug)))
    .map((x) => ({ slug: x.slug, name: x.name_en, name_bn: x.name_bn, count: brandHere.get(x.id) ?? 0 }));
  // The id list is only needed for the counts above; it is large, so it is not kept.
  return { ...shop, facets: { ...shop.facets, productIds: [] as string[] }, brandScope: [] as string[], sleeveScope: [] as string[], terms, brands, sleeves };
}

export type BuiltShop = Awaited<ReturnType<typeof buildShop>>;

type Named = { name: string; name_bn?: string | null };

export interface ShopViewProps {
  products: Product[];
  total: number;
  facets: ShopFacets;
  terms: CatalogTerm[];
  brands: ShopBrand[];
  sleeves: ShopBrand[];
  termSelection: ShopFilters["termSelection"];
  parent: Named | null;
  category: string;
  subCategory: string;
  sub: Named | null;
  /** The sport picked (?sport=), with its name. */
  sport: Named & { slug: string } | null;
  query: string;
  sortBy: string;
  inStockOnly: boolean;
  dealsOnly: boolean;
  sizes: string[];
  priceMin?: number;
  priceMax?: number;
  pageSize: number;
}

/** The props ShopContent takes, from a built shop and its filters. */
export function shopViewProps(built: BuiltShop, filters: ShopFilters, pageSize = SHOP_PAGE_SIZE): ShopViewProps {
  const { terms, brands, sleeves, ...shop } = built;
  const category = shop.category as (Category & { slug?: string }) | null | undefined;
  return {
    products: shop.products,
    total: shop.total,
    facets: shop.facets,
    terms,
    brands,
    sleeves,
    termSelection: filters.termSelection,
    parent: category ? { name: category.name, name_bn: category.name_bn } : null,
    category: category ? category.slug || category.id : filters.category,
    subCategory: shop.sub?.slug ?? "",
    sub: shop.sub ?? null,
    sport: shop.sport,
    query: filters.query,
    sortBy: filters.sortBy,
    inStockOnly: filters.inStockOnly,
    dealsOnly: filters.dealsOnly,
    sizes: filters.sizes,
    priceMin: filters.priceMin,
    priceMax: filters.priceMax,
    pageSize,
  };
}
