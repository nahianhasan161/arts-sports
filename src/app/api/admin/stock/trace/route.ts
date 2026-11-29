import { NextResponse } from "next/server";
import { requireAnyPermission, requirePermission } from "@/lib/auth/permissions";
import { AdminAuthError } from "@/lib/admin/auth";
import { getServiceSupabase } from "@/lib/supabase/service";
import { bad, failed } from "@/lib/pos/http";
import { explainPosError } from "@/lib/pos/server";
import { labelNos, rpcLots } from "@/lib/pos/lots";
import { trace } from "@/lib/pos/trace";

/**
 * GET  /api/admin/stock/trace?q=<label number | L12 | P34 | barcode | SKU>
 *      The story of that lot, numbered piece or item (lib/pos/trace.ts).
 *      Buying prices only for staff with a cost permission; a cashier
 *      (pos.use) sees the rest.
 * POST /api/admin/stock/trace  { action: "writeoff", reason: "damaged" | "lost",
 *      showroom_id, variant_id, quantity, lot_no?, unit_no?, note }
 *      Takes the piece(s) out of stock from that exact lot / piece (inventory.manage).
 */
export async function GET(request: Request) {
  try {
    let canSeeCost = true;
    const ctx = await requireAnyPermission("inventory.manage", "pos.manage", "reports.financial", "products.manage").catch(async (error) => {
      if (!(error instanceof AdminAuthError) || error.status !== 403) throw error;
      canSeeCost = false;
      return requirePermission("pos.use");
    });
    const q = (new URL(request.url).searchParams.get("q") ?? "").slice(0, 80);
    if (!q.trim()) return bad("Scan a label or type a code");
    const result = await trace(getServiceSupabase(ctx.user), q, canSeeCost);
    if (!result) return NextResponse.json({ error: "Nothing found for that code" }, { status: 404 });
    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return failed(error);
  }
}

export async function POST(request: Request) {
  try {
    const { user } = await requirePermission("inventory.manage");
    const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    if (b.action !== "writeoff") return bad("Unknown action");
    const reason = b.reason === "lost" ? "lost" : "damaged";
    const quantity = Math.floor(Number(b.quantity) || 0);
    const variantId = typeof b.variant_id === "string" ? b.variant_id : "";
    const showroomId = typeof b.showroom_id === "string" ? b.showroom_id : "";
    const note = typeof b.note === "string" ? b.note.trim().slice(0, 300) : "";
    if (!variantId || !showroomId || quantity < 1) return bad("Choose the shop and how many");
    if (!note) return bad("Write a short note about what happened");

    const { data, error } = await rpcLots(getServiceSupabase(user), "inventory_adjust_lots", "inventory_adjust", {
      actor: user.id,
      showroom_id: showroomId,
      reason,
      note,
      items: [{ variant_id: variantId, delta: -quantity, lot_nos: labelNos([b.lot_no]), unit_nos: labelNos([b.unit_no]) }],
    });
    if (error) return bad(explainPosError(error.message), 400);
    return NextResponse.json({ ok: true, changed: data });
  } catch (error) {
    return failed(error);
  }
}
