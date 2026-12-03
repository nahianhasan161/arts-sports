import "server-only";
import { getPublicSupabase } from "@/lib/supabase/public";
import { syncPaymentById } from "@/lib/payments/online";
import { getServiceSupabase, isServiceSupabaseConfigured } from "@/lib/supabase/service";
import type { OrderConfirmation, OrderExtras, ReturnedPayment } from "./confirmation-types";
/**
 * Order confirmation data (page: app/order/[id]/confirmed, API: /api/orders/[id]/confirmation).
 *
 * This page exists because the confirmation used to be a boolean inside the
 * checkout component. A customer who reloaded after paying emptied their
 * cart, landed on "Your Bag is Empty", and had no way back to the order
 * reference they had just been shown — no bookmarkable link, no email, no
 * tracking.
 *
 * The order is read through get_order_confirmation(), a SECURITY DEFINER
 * function that returns a PII-free projection: the reference, its state, the
 * money and what was bought. No name, phone, email, street address or
 * customer notes. That matters because the URL is shareable and the lookup
 * is public, so the page must be safe to view by anyone holding the link.
 */

/**
 * The customer lands here from the payment page with ?payment=<id>. Refresh
 * that payment from the gateway first, so the order shows as confirmed
 * straight away instead of waiting for the webhook.
 */
export async function loadReturnedPayment(orderId: string, requestedId: string | undefined): Promise<ReturnedPayment | null> {
  if (!isServiceSupabaseConfigured()) return null;
  let paymentId = requestedId && /^[0-9a-f-]{36}$/i.test(requestedId) ? requestedId : null;
  if (!paymentId) {
    // Opened without ?payment (a bookmark, the track page): use the order's
    // latest online payment, so an unpaid order can still be paid from here.
    const { data: latest } = await getServiceSupabase()
      .from("payments")
      .select("id")
      .eq("order_id", orderId)
      .eq("type", "charge")
      .not("gateway", "is", null)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    paymentId = latest?.id ?? null;
  }
  if (!paymentId) return null;
  try {
    await syncPaymentById(paymentId);
  } catch (err) {
    console.error("Payment sync on return failed:", err);
  }
  const { data } = await getServiceSupabase()
    .from("payments")
    .select("status, gateway_status, amount, checkout_url, order_id")
    .eq("id", paymentId)
    .maybeSingle();
  if (!data || data.order_id !== orderId) return null;
  return {
    status: data.status,
    gateway_status: data.gateway_status,
    amount: Number(data.amount),
    checkout_url: data.status === "initiated" ? data.checkout_url : null,
  };
}

/** Phase 1 fields the confirmation RPC does not return. */
export async function loadExtras(orderId: string): Promise<OrderExtras | null> {
  if (!isServiceSupabaseConfigured()) return null;
  const { data } = await getServiceSupabase()
    .from("orders")
    .select("confirmation_status, payment_plan, advance_amount, order_items(product_id, title, quantity, unit_price)")
    .eq("id", orderId)
    .maybeSingle();
  if (!data) return null;
  // Separate read: before the points migration these columns are missing, and that must not lose the rest.
  const { data: pts } = await getServiceSupabase().from("orders").select("points_used, points_discount").eq("id", orderId).maybeSingle();
  return {
    points_used: Number(pts?.points_used ?? 0),
    points_discount: Number(pts?.points_discount ?? 0),
    confirmation_status: data.confirmation_status,
    payment_plan: data.payment_plan,
    advance_amount: Number(data.advance_amount ?? 0),
    items: (data.order_items ?? []) as OrderExtras["items"],
  };
}

export async function loadOrder(orderId: string): Promise<OrderConfirmation | null> {
  // Public lookup by design (PII-free, SECURITY DEFINER): the cached session-less
  // client is enough and saves building a cookie client per request (CPU budget).
  const supabase = getPublicSupabase();
  if (!supabase) return null;

  const { data, error } = await supabase.rpc("get_order_confirmation", {
    p_order_id: orderId,
  });

  if (error || !data) return null;
  return data as OrderConfirmation;
}


/**
 * Everything the confirmation page shows. The payment is synced with the
 * gateway first, so a just-completed payment shows its effect. null = no such order.
 */
export async function loadConfirmation(orderId: string, paymentId: string | undefined) {
  const payment = await loadReturnedPayment(orderId, paymentId);
  const order = await loadOrder(orderId);
  if (!order) return null;
  const extras = await loadExtras(orderId);
  return { order, extras, payment };
}
