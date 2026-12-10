/**
 * The sports the store is organised by (header, home page, /shop?sport=).
 * A product belongs to a sport when staff picked that Sport on the product form
 * (`products.sport_id`). A product with no sport picked belongs to one when its
 * category, sub-category or title has one of the words, or when staff gave it
 * the sport's key as a tag (e.g. "football" on a club jersey).
 * /shop?sport= takes any sport in the `sports` table (lib/services/sports.ts).
 */
export const STORE_SPORTS = ["football", "cricket", "badminton"] as const;
export type StoreSport = (typeof STORE_SPORTS)[number];

const WORDS: Record<StoreSport, string[]> = {
  football: ["football", "futsal", "soccer", "goalkeeper"],
  cricket: ["cricket", "batting", "bowling"],
  badminton: ["badminton", "shuttle", "racket"],
};

export function parseSport(value: unknown): StoreSport | null {
  return STORE_SPORTS.find((s) => s === value) ?? null;
}

/** A row of the `sports` table (the "Sport" picked on the product form). */
export interface SportRow {
  /** null = the table is not there; only the words below are used. */
  id: string | null;
  slug: string;
  name_en: string;
  name_bn: string | null;
}

/** A `?sport=` value: any sport slug staff made (table `sports`), not only the three in the menu. */
export function parseSportSlug(value: unknown): string | null {
  return typeof value === "string" && /^[a-z0-9][a-z0-9-]{0,80}$/.test(value) ? value : null;
}

/** Words that mark an older product (no sport picked yet) as this sport. */
function sportWords(sport: SportRow): string[] {
  const known = WORDS[sport.slug as StoreSport];
  if (known) return known;
  const name = sport.name_en.toLowerCase().replace(/[^a-z0-9 &-]/g, " ").trim();
  return name ? [name] : [];
}

/**
 * The products of a sport, as a PostgREST `or` filter: the products whose
 * Sport (product form) is this one; products with no sport picked still match
 * by their category, sub-category, title or a tag with the sport's key.
 * Same rule as productInSport().
 */
export function sportFilter(sport: SportRow): string {
  const words = [
    ...sportWords(sport).flatMap((w) => ["sub_category", "category", "title"].map((col) => `${col}.ilike.%${w}%`)),
    `tags.cs.{${sport.slug}}`,
  ].join(",");
  return sport.id ? `sport_id.eq.${sport.id},and(sport_id.is.null,or(${words}))` : words;
}

/** The same test as sportFilter(), on a product row already read. */
export function productInSport(
  p: { sport_id?: string | null; category?: string | null; sub_category?: string | null; title?: string | null; tags?: string[] | null },
  sport: SportRow
): boolean {
  if (sport.id && p.sport_id) return p.sport_id === sport.id;
  if (p.tags?.includes(sport.slug)) return true;
  const text = [p.sub_category, p.category, p.title].map((x) => (x ?? "").toLowerCase());
  return sportWords(sport).some((w) => text.some((x) => x.includes(w)));
}

export const sportHref = (sport: StoreSport) => `/shop?sport=${sport}`;
/** The sport's own page (hero, gear, team jerseys), the one ads and the menu open. */
export const sportPageHref = (sport: StoreSport) => `/sport/${sport}`;
/** Opens the jersey builder with the sport already chosen. */
export const sportJerseyHref = (sport: StoreSport) => `/custom-jersey?sport=${sport}#order`;
