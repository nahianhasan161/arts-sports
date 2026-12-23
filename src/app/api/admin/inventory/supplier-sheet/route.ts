import { NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requirePermission } from "@/lib/auth/permissions";
import { getServiceSupabase } from "@/lib/supabase/service";
import { explainPosError } from "@/lib/pos/server";
import { bad, failed } from "@/lib/pos/http";

/**
 * A supplier's Google Sheet and which product each of its rows is
 * (`suppliers.stock_sheet`, SQL 20261210100000). The browser reads the sheet
 * (components/admin/inventory/SupplierSheet.tsx); this keeps the links and the stock.
 *
 * Between visits the shop API Worker does the same every 5 minutes (lib/pos/supplier-sheet-sync.ts).
 *
 * GET  ?supplier_id=   { sheet: { url, links: { rowKey: { product_id, cost } }, synced_at }, auto, products }
 * POST { supplier_id, url, links, stock?: [{ variant_id, quantity, unit_cost? }] }
 */
export async function GET(request: Request) {
  try {
    const { user } = await requirePermission("inventory.manage");
    const db = getServiceSupabase(user);
    const id = new URL(request.url).searchParams.get("supplier_id") ?? "";
    const [supplier, auto, products] = await Promise.all([
      db.from("suppliers").select("stock_sheet").eq("id", id).maybeSingle(),
      db.from("supplier_sheet_checks").select("checked_at, error, missing").eq("supplier_id", id).maybeSingle(),
      db.from("products").select("id, title, status, product_variants(id, is_active, sizes(name, display_name))").is("deleted_at", null).order("title").limit(1000),
    ]);
    if (supplier.error) return bad(explainPosError(supplier.error.message), 500);
    if (!supplier.data) return bad("Supplier not found", 404);
    if (products.error) return bad(explainPosError(products.error.message), 500);
    type Raw = { id: string; title: string; status: string; product_variants: { id: string; is_active: boolean; sizes: { name: string; display_name: string | null } | null }[] };
    return NextResponse.json({
      sheet: supplier.data.stock_sheet ?? { url: "", links: {} },
      auto: auto.data ?? null,
      products: ((products.data ?? []) as unknown as Raw[]).map((p) => ({
        id: p.id,
        title: p.title,
        status: p.status,
        variants: p.product_variants.map((v) => ({ id: v.id, active: v.is_active, size: v.sizes ? v.sizes.display_name || v.sizes.name : "" })),
      })),
    });
  } catch (error) {
    return failed(error);
  }
}

/** The shop's sleeve filter: each linked product gets its row's sleeve (last part of the row key), unless staff picked one. */
async function tagSleeves(db: SupabaseClient, links: Record<string, { product_id: string }>) {
  const { data: terms } = await db.from("catalog_terms").select("id, slug").eq("type", "sleeve");
  if (!terms?.length) return;
  const { data: have } = await db.from("product_terms").select("product_id").in("term_id", terms.map((x) => x.id)).limit(5000);
  const done = new Set((have ?? []).map((x) => x.product_id));
  const rows = new Map<string, { product_id: string; term_id: string }>();
  for (const [key, link] of Object.entries(links)) {
    const term = terms.find((x) => x.slug === key.split("|").pop());
    if (term && !done.has(link.product_id)) rows.set(link.product_id, { product_id: link.product_id, term_id: term.id });
  }
  if (!rows.size) return;
  // Only a filter label: the stock is already saved, so a failure here is not the request's.
  const { error } = await db.from("product_terms").upsert([...rows.values()], { onConflict: "product_id,term_id", ignoreDuplicates: true });
  if (error) console.error("supplier sheet: sleeves not saved:", error.message);
}

export async function POST(request: Request) {
  try {
    const { user } = await requirePermission("inventory.manage");
    const db = getServiceSupabase(user);
    const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const supplierId = String(b.supplier_id ?? "");

    const links: Record<string, { product_id: string; cost: number | null }> = {};
    for (const [key, raw] of Object.entries((b.links ?? {}) as Record<string, { product_id?: unknown; cost?: unknown }>).slice(0, 1000)) {
      if (typeof raw?.product_id !== "string" || !raw.product_id) continue;
      const cost = Number(raw.cost);
      links[key.slice(0, 300)] = { product_id: raw.product_id, cost: raw.cost !== null && raw.cost !== "" && Number.isFinite(cost) && cost >= 0 ? cost : null };
    }

    // One row per variant, and one request for all of them (a Worker may only make 50).
    const stock = new Map<string, { quantity: number; unit_cost: number | null }>();
    for (const r of (Array.isArray(b.stock) ? b.stock.slice(0, 5000) : []) as Record<string, unknown>[]) {
      const quantity = Math.floor(Number(r.quantity));
      const id = String(r.variant_id ?? "");
      if (!id || !Number.isFinite(quantity) || quantity < 0) return bad("A quantity is not valid");
      const cost = r.unit_cost === null || r.unit_cost === undefined || r.unit_cost === "" ? null : Number(r.unit_cost);
      if (cost !== null && (!Number.isFinite(cost) || cost < 0)) return bad("A buying price is not valid");
      stock.set(id, { quantity, unit_cost: cost });
    }

    const now = new Date().toISOString();
    const before = await db.from("suppliers").select("stock_sheet").eq("id", supplierId).maybeSingle();
    if (before.error) return bad(explainPosError(before.error.message), 500);
    const syncedAt = stock.size ? now : (before.data?.stock_sheet as { synced_at?: string } | null)?.synced_at;
    const sheet = { url: String(b.url ?? "").trim().slice(0, 500), links, ...(syncedAt ? { synced_at: syncedAt } : {}) };
    const saved = await db.from("suppliers").update({ stock_sheet: sheet }).eq("id", supplierId).select("id").maybeSingle();
    if (saved.error) return bad(explainPosError(saved.error.message), 500);
    if (!saved.data) return bad("Supplier not found", 404);

    const base = [...stock].map(([variant_id, s]) => ({ variant_id, supplier_id: supplierId, quantity: s.quantity, updated_at: now, unit_cost: s.unit_cost }));
    // Without a price in the sheet the stored buying price is left alone.
    const priced = base.filter((r) => r.unit_cost !== null);
    const plain = base.filter((r) => r.unit_cost === null).map(({ variant_id, supplier_id, quantity, updated_at }) => ({ variant_id, supplier_id, quantity, updated_at }));
    for (const rows of [priced, plain]) {
      if (!rows.length) continue;
      const { error } = await db.from("supplier_stock").upsert(rows, { onConflict: "variant_id,supplier_id" });
      if (error) return bad(explainPosError(error.message), 500);
    }
    if (stock.size) await tagSleeves(db, links);
    return NextResponse.json({ ok: true, saved: base.length });
  } catch (error) {
    return failed(error);
  }
}
