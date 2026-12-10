import "server-only";
import { getPublicSupabase } from "@/lib/supabase/public";
import { withOnlineStock } from "@/lib/services/online-stock";
import { getStoreSports } from "@/lib/services/sports";
import { productInSport } from "@/lib/sports";
import { isClothing, sortGear } from "@/lib/products/picks";

/**
 * Sports gear for the home page: every published product that is not clothing
 * (club jerseys have their own section), with a tab for each sport that has
 * some. A product's sport is the "Sport" picked on the product form, by the
 * same rule as /shop?sport= (lib/sports.ts). Big items (bats, rackets, balls)
 * come first. Cookie-free, so the home page stays cacheable.
 */

export interface ShowcaseSport {
  slug: string;
  name: string;
  name_bn: string | null;
}

export interface ShowcaseItem {
  id: string;
  slug: string;
  title: string;
  title_bn: string | null;
  price: number;
  original_price: number | null;
  images: string[];
  stock: number;
  /** Slugs of the sports it is listed under; empty = only in the "all" tab. */
  sports: string[];
}

export interface SportShowcaseData {
  /** Only sports that have gear. */
  sports: ShowcaseSport[];
  /** Big items first, in stock before sold out (`sortGear`). */
  items: ShowcaseItem[];
}

/** Cards shown per tab (and in the "all" tab). */
const PER_TAB = 8;
/** Newest products looked at (PostgREST's own limit for one read). */
const MAX_ROWS = 1000;

interface LightRow {
  id: string;
  category: string | null;
  sub_category: string | null;
  title: string | null;
  tags: string[] | null;
  sport_id?: string | null;
  price: number;
  stock: number | null;
}

export async function getSportShowcase(): Promise<SportShowcaseData | null> {
  const db = getPublicSupabase();
  if (!db) return null;

  // First a light read of everything to choose from, then the cards' data for the chosen few.
  const read = (columns: string) =>
    db
      .from("products")
      .select(columns)
      .is("deleted_at", null)
      .eq("status", "published")
      .order("published_at", { ascending: false, nullsFirst: false })
      .order("id")
      .limit(MAX_ROWS);
  const base = "id, category, sub_category, title, tags, sport_id, price, stock";
  const [allSports, rows] = await Promise.all([
    getStoreSports(),
    (async () => {
      let { data, error } = await read(`${base}, online_stock`);
      // Before SQL 20261210100000 there is no online_stock: our own stock only.
      if (error) ({ data, error } = await read(base));
      return error ? [] : ((data ?? []) as unknown as LightRow[]).map((r) => withOnlineStock(r));
    })(),
  ]);

  const listed = sortGear(rows.filter((r) => !isClothing(r))).map((row) => ({
    row,
    sports: allSports.filter((s) => productInSport(row, s)).map((s) => s.slug),
  }));
  const sports = allSports.filter((s) => listed.some((l) => l.sports.includes(s.slug)));

  // Up to PER_TAB from each sport, so a sport with many products cannot push out the others.
  const groups = [...sports.map((s) => listed.filter((l) => l.sports.includes(s.slug))), listed.filter((l) => l.sports.length === 0)];
  const chosen = new Set(groups.flatMap((g) => g.slice(0, PER_TAB)));
  if (chosen.size === 0) return null;

  const { data: cards } = await db
    .from("products")
    .select("id, slug, title, title_bn, price, original_price, images")
    .in("id", [...chosen].map((l) => l.row.id));
  const byId = new Map(((cards ?? []) as Omit<ShowcaseItem, "stock" | "sports">[]).map((c) => [c.id, c]));
  const items = listed.flatMap((l) => {
    const card = chosen.has(l) ? byId.get(l.row.id) : undefined;
    return card ? [{ ...card, stock: l.row.stock ?? 0, sports: l.sports }] : [];
  });
  if (items.length === 0) return null;
  return { sports: sports.map((s) => ({ slug: s.slug, name: s.name_en, name_bn: s.name_bn })), items };
}
