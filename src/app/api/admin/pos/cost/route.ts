import { NextResponse } from "next/server";
import { bad, failed } from "@/lib/pos/http";
import { requireAnyPermission } from "@/lib/auth/permissions";
import { getServiceSupabase } from "@/lib/supabase/service";

/**
 * GET /api/admin/pos/cost?items=<product_id>:<variant_id|>,...
 *
 * Buying price per bill line for the register's "buying price" peek. Kept out
 * of the device catalogue on purpose: cashiers without a cost permission never
 * get it, and it is only read when someone taps to see it.
 * Same rule as pos_create_sale: variant cost, else the product's cost.
 * Answer: { costs: { "<product_id>:<variant_id|>": number | null } }
 */
export async function GET(request: Request) {
  try {
    const { user } = await requireAnyPermission("reports.financial", "products.manage", "inventory.manage", "pos.manage");
    const raw = (new URL(request.url).searchParams.get("items") ?? "").split(",").filter(Boolean).slice(0, 200);
    // Ids are uuids, but demo rows use "demo-…" text ids: allow any plain id.
    const uuid = /^[A-Za-z0-9_-]{1,80}$/;
    const items = raw.map((s) => {
      const [p, v] = s.split(":");
      return { p, v: v || null };
    });
    if (!items.length || items.some((i) => !uuid.test(i.p) || (i.v && !uuid.test(i.v)))) return bad("Bad items");

    const db = getServiceSupabase(user);
    const productIds = [...new Set(items.map((i) => i.p))];
    const variantIds = [...new Set(items.flatMap((i) => (i.v ? [i.v] : [])))];
    const [products, variants] = await Promise.all([
      db.from("products").select("id, cost_price").in("id", productIds),
      variantIds.length ? db.from("product_variants").select("id, cost_price").in("id", variantIds) : Promise.resolve({ data: [], error: null }),
    ]);
    if (products.error) throw new Error(products.error.message);
    if (variants.error) throw new Error(variants.error.message);

    const num = (x: unknown) => (x === null || x === undefined || x === "" ? null : Number(x));
    const pCost = new Map((products.data ?? []).map((r) => [r.id as string, num(r.cost_price)]));
    const vCost = new Map((variants.data ?? []).map((r) => [r.id as string, num(r.cost_price)]));
    const costs: Record<string, number | null> = {};
    for (const i of items) costs[`${i.p}:${i.v ?? ""}`] = (i.v ? vCost.get(i.v) : null) ?? pCost.get(i.p) ?? null;
    return NextResponse.json({ costs }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return failed(error);
  }
}
