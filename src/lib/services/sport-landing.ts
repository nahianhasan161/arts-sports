import "server-only";
import { getProducts } from "@/lib/services/products";
import { cardOnly } from "@/lib/services/home";
import { findSport } from "@/lib/services/sports";
import { isClothing, isJersey, pickClubJerseys, sortByStock, sortGear } from "@/lib/products/picks";
import type { StoreSport } from "@/lib/sports";
import type { GearItem } from "@/components/product/GearCard";
import type { Product } from "@/types";

/**
 * Products for a sport's own page (/sport/badminton): the thing the sport is
 * played with first (rackets, bats, footballs), then the rest of its gear,
 * and jerseys when the sport has some. A product's sport follows the same rule
 * as /shop?sport= (lib/sports.ts). Cookie-free, so the page stays cacheable.
 */

/** The main thing of each sport, by the words of the category, sub-category and title. */
const MAIN: Record<StoreSport, (p: Product) => boolean> = {
  badminton: (p) => /racket/i.test(words(p)) && !/string|grip|net\b/i.test(words(p)),
  cricket: (p) => /\bbat\b/i.test(words(p)),
  // The "Football" sub-category also holds whistles and cards.
  football: (p) => p.sub_category?.toLowerCase() === "football" && !/flute|whistle|card|pump/i.test(p.title),
};
const words = (p: Product) => [p.category, p.sub_category, p.title].filter(Boolean).join(" ");

const JERSEYS = 10;
const PER_SECTION = 8;
const FEATURED = 3;

export interface SportLandingData {
  sport: StoreSport;
  /** Up to three things for the top of the page, in stock when there are any. */
  featured: GearItem[];
  jerseys: Product[];
  main: GearItem[];
  /** Other gear and sports clothing. */
  more: GearItem[];
}

const toItem = (p: Product): GearItem => ({
  id: p.id,
  slug: p.slug,
  title: p.title,
  title_bn: p.title_bn ?? null,
  price: p.price,
  original_price: p.original_price ?? null,
  images: p.images ?? [],
  stock: p.stock ?? 0,
});

export async function getSportLanding(sport: StoreSport): Promise<SportLandingData> {
  const row = await findSport(sport);
  const all = row ? await getProducts({ sport: row, limit: 500 }) : [];

  const jerseys = pickClubJerseys(all, JERSEYS);
  const main = sortByStock(all.filter((p) => !isClothing(p) && MAIN[sport](p)));
  const rest = all.filter((p) => !isJersey(p) && !main.includes(p));
  const more = [...sortGear(rest.filter((p) => !isClothing(p))), ...sortByStock(rest.filter(isClothing))].sort(
    (a, b) => Number((b.stock ?? 0) > 0) - Number((a.stock ?? 0) > 0)
  );

  // Two jerseys and a piece of gear where there are jerseys, else gear only.
  const ready = [...main, ...more].filter((p) => (p.stock ?? 0) > 0);
  const top = [...jerseys.slice(0, FEATURED - 1), ...ready, ...main].filter((p, i, list) => p.images?.length && list.indexOf(p) === i);

  return {
    sport,
    featured: top.slice(0, FEATURED).map(toItem),
    jerseys: jerseys.map(cardOnly),
    main: main.slice(0, PER_SECTION).map(toItem),
    more: more.slice(0, PER_SECTION).map(toItem),
  };
}
