/**
 * What the home page and the sport pages (/sport/<slug>) show first.
 * Pure rules on product rows; no reads here.
 */

interface Row {
  title?: string | null;
  category?: string | null;
  sub_category?: string | null;
  price: number;
  stock: number | null;
}

/** "Big items" (bats, rackets, footballs, gloves) are the ones at or above this price; socks, strings and grips are below it. */
const BIG_ITEM_PRICE = 500;

/** Things to wear, by category (Jersey, Shirt, T-Shirt, Pant...). Everything else is gear. */
export const isClothing = (p: Pick<Row, "category">) => /jersey|shirt|polo|pant|trous|shorts/i.test(p.category ?? "");
export const isJersey = (p: Pick<Row, "category">) => /jersey/i.test(p.category ?? "");

const inStock = (p: Pick<Row, "stock">) => (p.stock ?? 0) > 0;

/** Lower comes first: big items that can be bought, big ones sold out, then the small ones the same way. */
const gearRank = (p: Pick<Row, "price" | "stock">) => (p.price >= BIG_ITEM_PRICE ? 0 : 2) + (inStock(p) ? 0 : 1);

/** Gear in the order to show it; the dearest first inside each group unless `keepOrder`. */
export function sortGear<T extends Pick<Row, "price" | "stock">>(items: T[], keepOrder = false): T[] {
  return [...items].sort((a, b) => gearRank(a) - gearRank(b) || (keepOrder ? 0 : b.price - a.price));
}

/** In stock first, then the dearest. For one kind of thing, where "big" says nothing. */
export function sortByStock<T extends Pick<Row, "price" | "stock">>(items: T[]): T[] {
  return [...items].sort((a, b) => Number(inStock(b)) - Number(inStock(a)) || b.price - a.price);
}

/** "Real Madrid Away Jersey 26/27 - Player Edition" → "real madrid". */
const clubOf = (p: Pick<Row, "title">) =>
  (p.title ?? "").split(/\b(?:home|away|third|3rd|jersey)\b/i)[0].replace(/\(.*?\)/g, "").trim().toLowerCase();

/**
 * Jerseys for a short row: one per club before a second one of any club, the
 * best stocked clubs first. Jerseys without a kit (Home / Away / 3rd Kit
 * sub-category) come after the ones with it, sold-out ones are left out.
 */
export function pickClubJerseys<T extends Row>(items: T[], limit: number): T[] {
  const ready = items.filter((p) => isJersey(p) && inStock(p)).sort((a, b) => (b.stock ?? 0) - (a.stock ?? 0));
  const seen = new Map<string, number>();
  return ready
    .map((item, i) => {
      const club = clubOf(item);
      const turn = seen.get(club) ?? 0;
      seen.set(club, turn + 1);
      return { item, i, turn: item.sub_category ? turn : turn + 1000 };
    })
    .sort((a, b) => a.turn - b.turn || a.i - b.i)
    .slice(0, limit)
    .map((x) => x.item);
}
