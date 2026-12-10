import { sizeKey, type SheetRow } from "./supplier-sheet";

/** Sheet rows → stock per variant. Shared by the screen's button and the automatic check. */

export interface SheetProduct {
  id: string;
  title: string;
  status: string;
  variants: { id: string; active: boolean; size: string }[];
}
export interface SheetLink {
  product_id: string;
  cost: number | null;
}
export interface SheetStock {
  variant_id: string;
  quantity: number;
  unit_cost: number | null;
}

/** Sizes of a product → variant id; null when a size comes in several colours (the sheet can't tell which). */
export function bySize(p: SheetProduct): Map<string, string> | null {
  const out = new Map<string, string>();
  for (const v of p.variants) {
    const key = sizeKey(v.size);
    if (!key) continue;
    if (out.has(key)) return null;
    out.set(key, v.id);
  }
  return out.size ? out : null;
}

/** Every variant of every linked product: the sheet's number, or 0 when the sheet has none. `lost` = pieces in a size the product does not have. */
export function stockOf(rows: SheetRow[], links: Record<string, SheetLink>, products: SheetProduct[]) {
  const byId = new Map(products.map((p) => [p.id, p]));
  const byKey = new Map(rows.map((r) => [r.key, r]));
  const stock = new Map<string, SheetStock>();
  const lost: { title: string; size: string; n: number }[] = [];
  for (const [key, link] of Object.entries(links)) {
    const p = byId.get(link.product_id);
    const map = p && bySize(p);
    if (!p || !map) continue;
    const row = byKey.get(key);
    for (const [size, variant] of map) {
      const prev = stock.get(variant);
      stock.set(variant, { variant_id: variant, quantity: (prev?.quantity ?? 0) + (row?.qty[size] ?? 0), unit_cost: link.cost ?? prev?.unit_cost ?? null });
    }
    for (const [size, n] of Object.entries(row?.qty ?? {})) if (n > 0 && !map.has(size)) lost.push({ title: p.title, size, n });
  }
  return { stock: [...stock.values()], lost };
}
