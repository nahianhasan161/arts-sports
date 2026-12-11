import { NextResponse, after } from "next/server";
import { handleAdminError } from "@/lib/admin/auth";
import { requirePermission } from "@/lib/auth/permissions";
import { notifyOrderEvent } from "@/lib/notifications";
import { isServiceSupabaseConfigured } from "@/lib/supabase/service";

/**
 * POST /api/admin/order-confirmation { order_id, decision, via?, reason? }
 *   decision: confirmed | needs_call | rejected | reopen
 *
 * Staff confirm an order after a call or a WhatsApp message, reject it (fake,
 * test, customer said no) or undo a reject. A confirmed pending order moves to
 * processing. A rejected order is cancelled and its stock goes back
 * (SQL 20261212100000); `reason` is kept in the audit log.
 */
const ERRORS: Record<string, [number, string]> = {
  forbidden: [403, "You may not change orders."],
  order_not_found: [404, "Order not found."],
  invalid_decision: [400, "Unknown action."],
  order_sent: [409, "This order is already sent. Use Returns instead of Reject."],
  courier_booked: [409, "A parcel is booked for this order. Cancel the parcel with the courier first."],
  order_paid: [409, "Money is paid on this order. Cancel it from Cancellations so the money is refunded."],
  order_cancelled: [409, "This order is cancelled. Bring it back first."],
  not_rejected: [409, "Only a rejected order can be brought back."],
  insufficient_stock: [409, "Not enough stock left to bring this order back (it was sold meanwhile)."],
};

export async function POST(request: Request) {
  try {
    const { supabase } = await requirePermission("orders.manage");
    const body = (await request.json()) as { order_id?: string; decision?: string; via?: string; reason?: string };
    if (!body.order_id || !body.decision) {
      return NextResponse.json({ error: "order_id and decision are required" }, { status: 400 });
    }
    const via = body.via === "whatsapp" ? "whatsapp" : "call";
    const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, 300) : "";

    let { data, error } = await supabase.rpc("admin_set_order_confirmation", {
      p_order_id: body.order_id,
      p_decision: body.decision,
      p_via: via,
      p_reason: reason || null,
    });
    // Before migration 20261212100000 the function has no p_reason (and no reopen).
    if (error && /p_reason|Could not find the function/i.test(error.message) && body.decision !== "reopen") {
      ({ data, error } = await supabase.rpc("admin_set_order_confirmation", { p_order_id: body.order_id, p_decision: body.decision, p_via: via }));
    }
    if (error) {
      const code = Object.keys(ERRORS).find((k) => error.message.includes(k));
      if (code) return NextResponse.json({ error: ERRORS[code][1], code }, { status: ERRORS[code][0] });
      if (/Could not find the function/i.test(error.message)) {
        return NextResponse.json({ error: "This needs the database update 20261212100000 first.", code: "migration" }, { status: 503 });
      }
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    if (body.decision === "confirmed" && isServiceSupabaseConfigured()) {
      const notice = notifyOrderEvent(body.order_id, "order_confirmed").catch((err) =>
        console.error("order_confirmed notification failed:", err)
      );
      // The Worker stops what is still running once the answer is sent.
      after(() => notice);
    }
    return NextResponse.json(data);
  } catch (error) {
    return handleAdminError(error);
  }
}
