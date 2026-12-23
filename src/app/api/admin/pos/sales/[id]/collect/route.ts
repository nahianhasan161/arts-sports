import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth/permissions";
import { getServiceSupabase } from "@/lib/supabase/service";
import { POS_METHODS, explainPosError } from "@/lib/pos/server";
import { bad, failed } from "@/lib/pos/http";

/**
 * POST /api/admin/pos/sales/<id>/collect   { method, amount, reference, handed_over }
 *      Take money still due on a bill and/or hand over goods kept for the customer.
 *      The money goes into the caller's own open drawer (SQL pos_sale_collect, 20261223100000).
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { user } = await requirePermission("pos.use");
    const { id } = await params;
    const db = getServiceSupabase(user);
    const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;

    const amount = Math.round((Number(b.amount) || 0) * 100) / 100;
    if (amount < 0) return bad("Enter the amount");
    const method = String(b.method ?? "cash");
    if (!(POS_METHODS as readonly string[]).includes(method)) return bad("Choose how it was paid");

    const { data: session } = await db.from("pos_sessions").select("id").eq("opened_by", user.id).eq("status", "open").maybeSingle();
    if (amount > 0 && !session) return bad("Open the register first (count the cash drawer)");

    const { data, error } = await db.rpc("pos_sale_collect", {
      p: {
        actor: user.id,
        sale_id: id,
        session_id: session?.id ?? "",
        payments: amount > 0 ? [{ method, amount, reference: typeof b.reference === "string" ? b.reference.trim().slice(0, 60) : "" }] : [],
        handed_over: b.handed_over === true,
      },
    });
    if (error) return bad(explainPosError(error.message), 400);
    return NextResponse.json(data);
  } catch (error) {
    return failed(error);
  }
}
