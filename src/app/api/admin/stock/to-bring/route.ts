import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth/permissions";
import { getServiceSupabase } from "@/lib/supabase/service";
import { explainPosError, listShowrooms, loadVariants } from "@/lib/pos/server";
import { orderSupply } from "@/lib/pos/supplier-stock";
import { bad, failed } from "@/lib/pos/http";

/**
 * What must be brought from a supplier: website order lines and the register's pre-orders.
 *
 * GET  /api/admin/stock/to-bring
 * POST /api/admin/stock/to-bring
 *   { action: "receive", ids, showroom_id, costs: { id: price } }  goods came: purchase bill + hold for the order
 *   { action: "from_stock", ids, showroom_id }                     already on our shelf: only hold it
 *   { action: "drop", ids }                                        not needed any more (website lines; a pre-order is cancelled on its bill)
 */
export async function GET() {
  try {
    const { user } = await requirePermission("inventory.manage");
    const db = getServiceSupabase(user);
    const [lines, showrooms] = await Promise.all([orderSupply(db, "open"), listShowrooms(db)]);
    const known = (ids: (string | null | undefined)[]) => [...new Set(ids.filter((id): id is string => Boolean(id)))];
    const orderIds = known(lines.map((l) => l.order_id));
    const saleIds = known(lines.map((l) => l.pos_sale_id));
    const [variants, orders, sales] = await Promise.all([
      loadVariants(db, { variantIds: known(lines.map((l) => l.variant_id)) }),
      orderIds.length ? db.from("orders").select("id, customer_name, customer_phone, status, confirmation_status, created_at").in("id", orderIds) : Promise.resolve({ data: [], error: null }),
      saleIds.length ? db.from("pos_sales").select("id, receipt_no, customer_name, customer_phone, created_at").in("id", saleIds) : Promise.resolve({ data: [], error: null }),
    ]);
    if (orders.error) return bad(explainPosError(orders.error.message), 500);
    if (sales.error) return bad(explainPosError(sales.error.message), 500);
    const variant = new Map(variants.map((v) => [v.variant_id, v]));
    const order = new Map((orders.data ?? []).map((o) => [o.id as string, o]));
    const sale = new Map((sales.data ?? []).map((s) => [s.id as string, s]));
    return NextResponse.json({
      showrooms,
      lines: lines.map((l) => {
        const v = l.variant_id ? variant.get(l.variant_id) : undefined;
        const o = order.get(l.order_id ?? "");
        const s = sale.get(l.pos_sale_id ?? "");
        return {
          ...l,
          title: v?.title ?? "(deleted)",
          label: v?.label ?? "",
          image: v?.image ?? null,
          order_id: l.order_id ?? s?.receipt_no ?? "",
          shop: Boolean(l.pos_sale_id),
          customer: (o ?? s)?.customer_name ?? "",
          phone: (o ?? s)?.customer_phone ?? "",
          confirmation: o?.confirmation_status ?? null,
          ordered_at: (o ?? s)?.created_at ?? l.created_at,
        };
      }),
    });
  } catch (error) {
    return failed(error);
  }
}

export async function POST(request: Request) {
  try {
    const { user } = await requirePermission("inventory.manage");
    const db = getServiceSupabase(user);
    const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const ids = Array.isArray(b.ids) ? [...new Set(b.ids.map(String))].slice(0, 300) : [];
    if (!ids.length) return bad("Choose at least one item");

    if (b.action === "drop") {
      const { data, error } = await db.from("order_supply").update({ status: "cancelled" }).in("id", ids).eq("status", "to_bring").not("order_id", "is", null).select("id");
      if (error) return bad(explainPosError(error.message), 500);
      return NextResponse.json({ ok: true, count: data?.length ?? 0 });
    }

    if (b.action === "receive" || b.action === "from_stock") {
      const costs: Record<string, string> = {};
      for (const [id, raw] of Object.entries((b.costs ?? {}) as Record<string, unknown>)) {
        const text = String(raw ?? "").trim();
        if (!text) continue;
        const n = Number(text);
        if (!Number.isFinite(n) || n < 0) return bad("A buying price is not valid");
        costs[id] = String(n);
      }
      const showrooms = await listShowrooms(db);
      const showroomId = showrooms.find((s) => s.id === b.showroom_id)?.id ?? showrooms[0]?.id;
      const { error } = await db.rpc("order_supply_receive", {
        p: { actor: user.id, ids, showroom_id: showroomId, mode: b.action === "receive" ? "purchase" : "stock", costs },
      });
      if (error) return bad(error.message.startsWith("insufficient_stock") ? "It is not on your shelf: no free piece in stock. Use \"Goods came\" instead." : explainPosError(error.message), 400);
      return NextResponse.json({ ok: true, count: ids.length });
    }

    return bad("Unknown action");
  } catch (error) {
    return failed(error);
  }
}
