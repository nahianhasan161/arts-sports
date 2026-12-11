import { NextResponse } from "next/server";
import { handleAdminError, requireAdmin } from "@/lib/admin/auth";
import { getServiceSupabase } from "@/lib/supabase/service";
import { orderSupply } from "@/lib/pos/supplier-stock";

/**
 * GET /api/admin/orders/<id> — one website order for its own page: the order
 * with its lines, supplier lines, what happened to it (audit log: placed,
 * confirmed, rejected and why, status, courier), the messages sent to the
 * customer, and how this phone number has ordered before.
 */
export async function GET(_request: Request, props: { params: Promise<{ id: string }> }) {
  try {
    const { user } = await requireAdmin();
    const { id: raw } = await props.params;
    const id = decodeURIComponent(raw).slice(0, 80);
    const db = getServiceSupabase(user);

    const { data: order, error } = await db.from("orders").select("*, order_items(*)").eq("id", id).maybeSingle();
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    if (!order) return NextResponse.json({ error: "Order not found." }, { status: 404 });

    const [history, messages, samePhone, supply] = await Promise.all([
      db
        .from("audit_log")
        .select("*")
        .eq("entity_type", "orders")
        .eq("entity_id", id)
        .order("id", { ascending: true })
        .limit(200),
      db
        .from("notifications")
        .select("id, channel, template, status, action_url, error, created_at")
        .eq("order_id", id)
        .order("created_at", { ascending: true })
        .limit(50),
      db.from("orders").select("id, status, confirmation_status").eq("customer_phone", order.customer_phone).neq("id", id).limit(500),
      orderSupply(db, { orderIds: [id] }).catch(() => []),
    ]);

    const others = samePhone.data ?? [];
    return NextResponse.json({
      order: { ...order, supply: supply.filter((s) => s.status !== "cancelled") },
      history: (history.data ?? []).map((h) => ({
        id: String(h.id),
        at: h.occurred_at,
        who: h.actor_email ?? null,
        kind: h.actor_kind,
        action: h.action,
        changes: h.changes ?? {},
        reason: h.reason ?? null,
      })),
      messages: messages.data ?? [],
      phone: {
        orders: others.length,
        delivered: others.filter((o) => o.status === "delivered").length,
        rejected: others.filter((o) => o.status === "cancelled" || o.confirmation_status === "rejected").length,
      },
    });
  } catch (error) {
    return handleAdminError(error);
  }
}
