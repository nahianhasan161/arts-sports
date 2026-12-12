import "server-only";
import { getServiceSupabase } from "@/lib/supabase/service";
import { syncGatewayPayment } from "@/lib/payments/online";

/**
 * Hourly (shop API Worker cron, workers/shop-api/index.ts): puts back on sale
 * the stock held by "pay online first" orders whose payment never came.
 *
 *   1. Asks the gateway about online payments of orders still waiting for
 *      them, started over an hour ago: one that expired, was rejected or was
 *      paid is settled by apply_gateway_payment_update() as the webhook would
 *      (cancel + free stock, or confirm the order). A lost webhook is caught here.
 *   2. expire_stock_reservations(p_grace) (SQL 20261213100000): orders still
 *      unpaid after 24 h are cancelled and their stock freed; stock still held
 *      by already-cancelled orders is freed. Confirmed orders are never touched.
 *
 * The SQL function is called with its named argument on purpose: before that
 * migration the database has the old no-argument version, which freed the
 * stock of every order (confirmed cash-on-delivery too). The call then fails
 * with "function not found" instead of running it.
 */
const GATEWAY_CHECKS = 5; // per run: each is a gateway call + an RPC (Workers Free: 10 ms CPU)

export async function expireUnpaidOrders(): Promise<void> {
  let db;
  try {
    db = getServiceSupabase();
  } catch {
    return; // not configured
  }

  const hourAgo = new Date(Date.now() - 3600_000).toISOString();
  const { data: open, error: openError } = await db
    .from("payments")
    .select("gateway, gateway_payment_id, orders!inner(status, confirmation_status)")
    .eq("type", "charge")
    .eq("status", "initiated")
    .not("gateway", "is", null)
    .not("gateway_payment_id", "is", null)
    .lt("created_at", hourAgo)
    .eq("orders.status", "pending")
    .eq("orders.confirmation_status", "awaiting_payment")
    .order("created_at", { ascending: true })
    .limit(GATEWAY_CHECKS);
  if (openError) console.error("expire-unpaid: open payments not read:", openError.message);
  for (const p of (open ?? []) as { gateway: string; gateway_payment_id: string }[]) {
    await syncGatewayPayment(p.gateway, p.gateway_payment_id).catch((err) =>
      console.error("expire-unpaid: gateway check failed", p.gateway, String(err)),
    );
  }

  const { data, error } = await db.rpc("expire_stock_reservations", { p_grace: "24 hours" });
  if (error) {
    console.error("expire-unpaid: expire_stock_reservations failed (migration 20261213100000 applied?):", error.message);
    return;
  }
  const result = data as { orders_cancelled?: number; released?: number; order_ids?: string[] } | null;
  if (result?.orders_cancelled || result?.released) console.log("expire-unpaid:", JSON.stringify(result));
}
