import type { SupabaseClient } from "@supabase/supabase-js";
import type { ProductSize } from "@/types";

/**
 * What the website can sell = our own free stock + what suppliers can send
 * (`online_stock` / `online_sizes`, kept by triggers in SQL 20261210100000).
 * The shopper sees one number; which part is ours is only shown in the admin.
 * Before that SQL is applied the columns are missing and `stock` is used.
 */
interface OnlineColumns {
  stock?: number | null;
  sizes?: ProductSize[] | null;
  online_stock?: number | null;
  online_sizes?: Record<string, number> | null;
}

/** A product row for the storefront: `stock` and `sizes[].stock` become what can be ordered. */
export function withOnlineStock<T extends object>(row: T): T {
  const { online_stock: total, online_sizes: bySize, ...rest } = row as T & OnlineColumns;
  const out = rest as OnlineColumns;
  if (typeof total === "number") out.stock = total;
  if (bySize && Array.isArray(out.sizes)) out.sizes = out.sizes.map((s) => ({ ...s, stock: bySize[s.size] ?? s.stock }));
  return out as T;
}

/** Product id → what can be ordered. Empty before the SQL: callers keep their `stock`. */
export async function onlineStockOf(db: SupabaseClient, ids: string[]): Promise<Map<string, number>> {
  if (ids.length === 0) return new Map();
  const { data, error } = await db.from("products").select("id, online_stock").in("id", ids);
  if (error) return new Map();
  return new Map((data ?? []).filter((r) => r.online_stock !== null).map((r) => [r.id as string, Number(r.online_stock)]));
}
