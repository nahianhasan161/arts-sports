import "server-only";
import { getPublicSupabase } from "@/lib/supabase/public";
import { getCategories, getProducts } from "@/lib/services/products";
import { isJersey, pickClubJerseys } from "@/lib/products/picks";
import type { Product } from "@/types";

/** Reads for the home page. Cookie-free, so it stays cacheable. */

export interface HomeReview {
  id: string;
  author_name: string;
  rating: number;
  body: string;
  product: { slug: string; title: string; title_bn: string | null } | null;
}

/** Approved reviews of 4 stars and up. Demo data is never shown as a customer's words. */
export async function getHomeReviews(limit = 3): Promise<HomeReview[]> {
  const db = getPublicSupabase();
  if (!db) return [];
  let query = db
    .from("product_reviews")
    .select("id, author_name, rating, body, products(slug, title, title_bn)")
    .eq("status", "approved")
    .gte("rating", 4);
  // SHOW_DEMO_REVIEWS=1 previews the made-up demo reviews (alpha only).
  if (process.env.SHOW_DEMO_REVIEWS !== "1") query = query.not("id", "like", "demo-%");
  const { data, error } = await query.order("created_at", { ascending: false }).limit(limit);
  return error ? [] : ((data ?? []).map((r) => ({ ...r, product: (Array.isArray(r.products) ? r.products[0] : r.products) ?? null })) as unknown as HomeReview[]);
}

/** Link to a shop category by name, or to the whole shop while that category has nothing to sell. */
export async function categoryHref(name: string): Promise<string> {
  const matches = (await getCategories()).filter((c) => [c.name, c.slug].some((x) => x?.toLowerCase().startsWith(name)));
  for (const c of matches) {
    if ((await getProducts({ category: c.name, limit: 1 })).length > 0) return `/shop?category=${encodeURIComponent(c.slug || c.id)}`;
  }
  return "/shop";
}

/** Club jerseys that can be bought, one per club first (pickClubJerseys). */
export async function getClubJerseys(limit: number): Promise<Product[]> {
  const names = (await getCategories()).filter((c) => isJersey({ category: c.name })).map((c) => c.name);
  const lists = await Promise.all(names.map((category) => getProducts({ category, limit: 500 })));
  return pickClubJerseys(lists.flat(), limit).map(cardOnly);
}

/** Cards are client components: what they are given is also sent as data. Leaves out what a card does not show. */
export const cardOnly = (p: Product): Product => ({ ...p, description: "", description_bn: null, short_description: null, specs: undefined, cost_price: undefined });
