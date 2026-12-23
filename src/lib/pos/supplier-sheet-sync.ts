import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { parseDelimited } from "@/lib/custom-jersey/roster";
import { sheetCsvUrl } from "@/lib/google-sheet";
import { getServiceSupabase } from "@/lib/supabase/service";
import { parseSupplierSheet } from "./supplier-sheet";
import { stockOf, type SheetLink, type SheetProduct } from "./supplier-sheet-stock";

/**
 * Reads every active supplier's Google Sheet and saves what changed. Runs on
 * the shop API Worker's 5-minute cron (workers/shop-api/index.ts).
 *
 * Only rows staff linked to a product count; new jerseys still wait for
 * staff. When the sheet cannot be read, or looks broken, the old stock stays
 * and the reason is kept in `supplier_sheet_checks` for the supplier's page.
 */

const MAX_CHARS = 3 * 1024 * 1024;
const PAGE = 1000;

interface Supplier {
  id: string;
  stock_sheet: { url?: string; links?: Record<string, SheetLink> } | null;
}

async function readSheet(link: string): Promise<string> {
  const url = sheetCsvUrl(link);
  if (!url) throw new Error("The saved link is not a Google Sheets link.");
  const res = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(20_000) });
  // A private sheet answers with a sign-in page (HTML), not CSV.
  if (!res.ok || (res.headers.get("content-type") ?? "").includes("text/html")) throw new Error(`The sheet could not be opened (${res.status}). Is it still shared with "Anyone with the link"?`);
  const text = await res.text();
  if (text.length > MAX_CHARS) throw new Error("The sheet is over 3 MB.");
  return text;
}

async function linkedProducts(db: SupabaseClient, ids: string[]): Promise<SheetProduct[]> {
  const out: SheetProduct[] = [];
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await db
      .from("products")
      .select("id, title, status, product_variants(id, is_active, sizes(name, display_name))")
      .in("id", ids.slice(i, i + 100))
      .is("deleted_at", null);
    if (error) throw new Error(error.message);
    type Raw = { id: string; title: string; status: string; product_variants: { id: string; is_active: boolean; sizes: { name: string; display_name: string | null } | null }[] };
    for (const p of (data ?? []) as unknown as Raw[]) {
      out.push({ id: p.id, title: p.title, status: p.status, variants: p.product_variants.map((v) => ({ id: v.id, active: v.is_active, size: v.sizes ? v.sizes.display_name || v.sizes.name : "" })) });
    }
  }
  return out;
}

async function storedStock(db: SupabaseClient, supplierId: string) {
  const out = new Map<string, { quantity: number; unit_cost: number | null }>();
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await db.from("supplier_stock").select("variant_id, quantity, unit_cost").eq("supplier_id", supplierId).order("variant_id").range(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    for (const r of data ?? []) out.set(r.variant_id, { quantity: r.quantity, unit_cost: r.unit_cost === null ? null : Number(r.unit_cost) });
    if ((data ?? []).length < PAGE) return out;
  }
}

/** One supplier; returns how many numbers changed and how many linked rows the sheet no longer has. */
async function syncOne(db: SupabaseClient, supplier: Supplier): Promise<{ changed: number; missing: number }> {
  const links = supplier.stock_sheet?.links ?? {};
  const { rows } = parseSupplierSheet(parseDelimited(await readSheet(supplier.stock_sheet?.url ?? "")));
  const products = await linkedProducts(db, [...new Set(Object.values(links).map((l) => l.product_id))]);

  const alive = new Set(products.map((p) => p.id));
  const keys = Object.keys(links).filter((k) => alive.has(links[k].product_id));
  const inSheet = new Set(rows.map((r) => r.key));
  const missing = keys.filter((k) => !inSheet.has(k)).length;
  // A sold-out jersey leaves the sheet one at a time. Most of them at once is a
  // rewritten sheet or another tab: do not empty the shop over that.
  if (missing === keys.length ? missing > 0 : missing >= 5 && missing > keys.length / 2) {
    throw new Error(`${missing} of ${keys.length} linked jerseys are not in the sheet any more. If that is right, press "Update stock".`);
  }

  const before = await storedStock(db, supplier.id);
  const now = new Date().toISOString();
  // Unchanged rows are left alone: every write is logged and recounts the product.
  const changed = stockOf(rows, links, products).stock.filter((s) => {
    const old = before.get(s.variant_id);
    return (old?.quantity ?? 0) !== s.quantity || (s.unit_cost !== null && old !== undefined && old.unit_cost !== s.unit_cost);
  });
  const base = changed.map((s) => ({ variant_id: s.variant_id, supplier_id: supplier.id, quantity: s.quantity, updated_at: now }));
  // Without a price the stored buying price is left alone.
  const priced = base.flatMap((r, i) => (changed[i].unit_cost === null ? [] : [{ ...r, unit_cost: changed[i].unit_cost }]));
  const plain = base.filter((_, i) => changed[i].unit_cost === null);
  for (const list of [priced, plain]) {
    if (!list.length) continue;
    const { error } = await db.from("supplier_stock").upsert(list, { onConflict: "variant_id,supplier_id" });
    if (error) throw new Error(error.message);
  }
  return { changed: changed.length, missing };
}

export async function syncSupplierSheets(db: SupabaseClient = getServiceSupabase()): Promise<void> {
  const { data, error } = await db.from("suppliers").select("id, stock_sheet").eq("is_active", true).not("stock_sheet", "is", null).limit(20);
  if (error) {
    // Before migration 20261210100000 there is no such column: nothing to do.
    console.warn("supplier sheets: not checked:", error.message);
    return;
  }
  for (const supplier of (data ?? []) as Supplier[]) {
    if (!supplier.stock_sheet?.url || !Object.keys(supplier.stock_sheet.links ?? {}).length) continue;
    let failure: string | null = null;
    let missing = 0;
    try {
      const done = await syncOne(db, supplier);
      missing = done.missing;
      console.log(`supplier sheets: ${supplier.id}: ${done.changed} changed, ${missing} missing`);
    } catch (e) {
      failure = (e instanceof Error ? e.message : String(e)).slice(0, 500);
      console.error(`supplier sheets: ${supplier.id}: ${failure}`);
    }
    const saved = await db.from("supplier_sheet_checks").upsert({ supplier_id: supplier.id, checked_at: new Date().toISOString(), error: failure, missing });
    if (saved.error) console.error(`supplier sheets: ${supplier.id}: check not saved: ${saved.error.message}`);
  }
}
