import { getPublicSupabase } from "@/lib/supabase/public";
import { STORE_SPORTS, type SportRow } from "@/lib/sports";

/**
 * The sports shoppers can filter by (table `sports`, the product form's
 * "Sport" list). Read with the public key, so it works on the server and in
 * the browser (ShopLive). Kept for a minute per page load / server instance.
 * Without the table: the three menu sports, matched by words only.
 */
const FALLBACK: SportRow[] = STORE_SPORTS.map((slug) => ({
  id: null,
  slug,
  name_en: slug[0].toUpperCase() + slug.slice(1),
  name_bn: null,
}));

let cached: { at: number; list: Promise<SportRow[]> } | null = null;

export function getStoreSports(): Promise<SportRow[]> {
  if (cached && Date.now() - cached.at < 60_000) return cached.list;
  const list = (async () => {
    const db = getPublicSupabase();
    if (!db) return FALLBACK;
    const { data, error } = await db
      .from("sports")
      .select("id, slug, name_en, name_bn")
      .eq("is_active", true)
      .order("display_order")
      .order("name_en");
    if (error) return FALLBACK;
    return (data ?? []) as SportRow[];
  })().catch(() => FALLBACK);
  cached = { at: Date.now(), list };
  return list;
}

/** The sport a `?sport=` slug means, or null when there is no such sport. */
export async function findSport(slug: string | null): Promise<SportRow | null> {
  if (!slug) return null;
  return (await getStoreSports()).find((s) => s.slug === slug) ?? null;
}
