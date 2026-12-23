import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Supplier stock and order lines that wait for it (SQL 20261210100000).
 * Staff only: the website never says where a piece comes from.
 */

/** What one supplier can still give of one variant. */
export interface SupplierOpen {
  variant_id: string;
  supplier_id: string;
  /** Free to sell: their list minus what open orders wait for. */
  available: number;
  held: number;
  lead_days: number | null;
}

/** Supplier stock of these variants. Before the SQL: the plain supplier list. */
export async function supplierStockOf(db: SupabaseClient, variantIds: string[]): Promise<SupplierOpen[]> {
  if (!variantIds.length) return [];
  // The ids travel in the URL, so a long list goes in parts.
  if (variantIds.length > 150) {
    const parts: string[][] = [];
    for (let i = 0; i < variantIds.length; i += 150) parts.push(variantIds.slice(i, i + 150));
    return (await Promise.all(parts.map((p) => supplierStockOf(db, p)))).flat();
  }
  const open = await db.from("supplier_stock_open").select("variant_id, supplier_id, available, held, lead_days").in("variant_id", variantIds);
  if (!open.error) return ((open.data ?? []) as SupplierOpen[]).filter((r) => r.available > 0 || r.held > 0);
  const { data, error } = await db.from("supplier_stock").select("variant_id, supplier_id, quantity").in("variant_id", variantIds).gt("quantity", 0);
  if (error) throw new Error(error.message);
  return (data ?? []).map((r) => ({ variant_id: r.variant_id, supplier_id: r.supplier_id, available: Number(r.quantity) || 0, held: 0, lead_days: null }));
}

/** "Bring this from that supplier", one row per supplier of an order line. */
export interface OrderSupply {
  id: string;
  /** Website order; null on a pre-order made at the register. */
  order_id: string | null;
  order_item_id: string | null;
  /** The register's bill (20261224100000), only on the "open" list. */
  pos_sale_id?: string | null;
  variant_id: string | null;
  supplier_id: string | null;
  supplier: string;
  lead_days: number | null;
  quantity: number;
  unit_cost: number | null;
  status: "to_bring" | "received" | "cancelled";
  created_at: string;
}

/** The supplier lines of these orders, or every open one. Empty before the SQL. */
export async function orderSupply(db: SupabaseClient, by: { orderIds: string[] } | "open"): Promise<OrderSupply[]> {
  if (by !== "open" && !by.orderIds.length) return [];
  const read = (more: string) => {
    const query = db
      .from("order_supply")
      .select(`id, order_id, order_item_id, variant_id, supplier_id, quantity, unit_cost, status, created_at, suppliers(name, lead_days)${more}`)
      .order("created_at")
      .limit(1000);
    return by === "open" ? query.eq("status", "to_bring") : query.in("order_id", by.orderIds);
  };
  let { data, error } = await read(by === "open" ? ", pos_sale_id" : "");
  // Before 20261224100000: website orders only.
  if (error && /pos_sale_id/.test(error.message)) ({ data, error } = await read(""));
  if (error) {
    if (/order_supply/.test(error.message) && /does not exist|schema cache|Could not find/i.test(error.message)) return [];
    throw new Error(error.message);
  }
  type Raw = Omit<OrderSupply, "supplier" | "lead_days"> & { suppliers: { name: string; lead_days: number } | null };
  return ((data ?? []) as unknown as Raw[]).map(({ suppliers: s, ...r }) => ({
    ...r,
    unit_cost: r.unit_cost === null ? null : Number(r.unit_cost),
    supplier: s?.name ?? "",
    lead_days: s?.lead_days ?? null,
  }));
}
