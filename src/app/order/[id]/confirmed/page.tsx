import { notFound } from "next/navigation";
import { OrderPixel } from "@/components/seo/OrderPixel";
import Link from "next/link";
import type { Metadata } from "next";
import { CheckCircle2, Package, CreditCard, Truck, Phone, Clock, XCircle } from "lucide-react";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { formatTaka } from "@/lib/pricing";
import { TrustBadges } from "@/components/seo/TrustBadges";
import { syncPaymentById } from "@/lib/payments/online";
import { FinishPaymentButton } from "@/components/payments/FinishPaymentButton";
import { getServiceSupabase, isServiceSupabaseConfigured } from "@/lib/supabase/service";

/**
 * Order confirmation.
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

interface ConfirmedItem {
  title: string;
  size: string | null;
  color: string | null;
  quantity: number;
  unit_price: number;
  base_price: number;
  image: string | null;
}

interface OrderConfirmation {
  order_id: string;
  status: string;
  created_at: string;
  payment_method: string;
  city: string;
  subtotal: number;
  discount_total: number;
  coupon_code: string | null;
  coupon_discount_total: number;
  shipping_fee: number;
  total_amount: number;
  items: ConfirmedItem[];
}

/** A confirmation has never been indexed, and never should be. */
export const metadata: Metadata = {
  title: "Your Order",
  robots: { index: false, follow: false },
};

const PAYMENT_LABELS: Record<string, string> = {
  cod: "Cash on Delivery",
  bkash: "bKash",
  nagad: "Nagad",
  univapayment: "bKash / Nagad (online)",
};

interface ReturnedPayment {
  status: string;
  gateway_status: string | null;
  amount: number;
  checkout_url: string | null;
}

/**
 * The customer lands here from the payment page with ?payment=<id>. Refresh
 * that payment from the gateway first, so the order shows as confirmed
 * straight away instead of waiting for the webhook.
 */
async function loadReturnedPayment(orderId: string, requestedId: string | undefined): Promise<ReturnedPayment | null> {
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

interface OrderExtras {
  confirmation_status: string;
  payment_plan: string;
  advance_amount: number;
  items: { product_id: string; title: string; quantity: number; unit_price: number }[];
  /** Loyalty points spent on the order (20261129120000; 0 before it). */
  points_used: number;
  points_discount: number;
}

/** Phase 1 fields the confirmation RPC does not return. */
async function loadExtras(orderId: string): Promise<OrderExtras | null> {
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

function storeWhatsApp(text: string): string | null {
  const raw = (process.env.NEXT_PUBLIC_STORE_WHATSAPP ?? "").replace(/\D/g, "");
  const number = raw.startsWith("880") ? raw : raw.startsWith("01") ? `88${raw}` : "";
  return number ? `https://wa.me/${number}?text=${encodeURIComponent(text)}` : null;
}

async function loadOrder(orderId: string): Promise<OrderConfirmation | null> {
  const supabase = await getSupabaseServerClient();
  if (!supabase) return null;

  const { data, error } = await supabase.rpc("get_order_confirmation", {
    p_order_id: orderId,
  });

  if (error || !data) return null;
  return data as OrderConfirmation;
}

export default async function OrderConfirmedPage(
  props: {
    params: Promise<{ id: string }>;
    searchParams: Promise<{ payment?: string }>;
  }
) {
  const params = await props.params;
  const { payment: paymentId } = await props.searchParams;
  // Sync before reading the order, so a just-completed payment shows its effect.
  const payment = await loadReturnedPayment(params.id, paymentId);
  const order = await loadOrder(params.id);
  const extras = await loadExtras(params.id);

  // An unknown or mistyped reference is a 404, not an empty screen.
  if (!order) notFound();

  const paymentLabel = PAYMENT_LABELS[order.payment_method] ?? order.payment_method;
  // An order that must be paid online first is not placed until it is paid.
  const onlineFirst = Boolean(extras && extras.payment_plan !== "cod");
  const awaitingPayment = onlineFirst && extras?.confirmation_status === "awaiting_payment" && order.status === "pending";
  const beingVerified = awaitingPayment && payment?.status === "initiated" && payment.gateway_status === "review";
  const cancelledUnpaid = onlineFirst && order.status === "cancelled" && extras?.confirmation_status !== "confirmed";
  const amountDue = payment?.amount ?? extras?.advance_amount ?? 0;
  const placedOn = order.created_at
    ? new Date(order.created_at).toLocaleDateString("en-GB", {
        day: "numeric",
        month: "long",
        year: "numeric",
      })
    : null;

  return (
    <div className="w-full bg-surface">
      <div className="max-w-3xl mx-auto px-space-base py-space-2xl">
        {/* Header: placed, waiting for payment, or cancelled unpaid */}
        <div className="text-center mb-space-xl">
          {beingVerified ? (
            <>
              <div className="w-16 h-16 rounded-full bg-amber-100 text-amber-600 flex items-center justify-center mx-auto mb-4">
                <Clock className="w-10 h-10" />
              </div>
              <h1 className="font-display text-2xl sm:text-3xl uppercase font-bold text-primary mb-2">
                Checking your payment
              </h1>
              <p className="text-sm text-text-muted max-w-lg mx-auto">
                We could not match your payment automatically. Our team will check it
                shortly, and your order is placed as soon as it is confirmed.
              </p>
            </>
          ) : awaitingPayment ? (
            <>
              <div className="w-16 h-16 rounded-full bg-amber-100 text-amber-600 flex items-center justify-center mx-auto mb-4">
                <Clock className="w-10 h-10" />
              </div>
              <h1 className="font-display text-2xl sm:text-3xl uppercase font-bold text-primary mb-2">
                Your order is not placed yet
              </h1>
              <p className="text-sm text-text-muted max-w-lg mx-auto">
                Pay {formatTaka(amountDue)} with bKash or Nagad to place it. We hold your
                items for a short while; if the payment does not come through, the
                order is cancelled by itself.
              </p>
              {payment?.checkout_url && (
                <FinishPaymentButton
                  checkoutUrl={payment.checkout_url}
                  label={`Pay ${formatTaka(amountDue)} now`}
                  className="sp-btn sp-goal inline-block mt-4 py-3 text-sm font-bold font-display uppercase tracking-wider"
                />
              )}
              <p className="text-xs text-text-muted mt-3">
                Already sent the money? This page updates within a minute.
              </p>
            </>
          ) : cancelledUnpaid ? (
            <>
              <div className="w-16 h-16 rounded-full bg-red-100 text-red-600 flex items-center justify-center mx-auto mb-4">
                <XCircle className="w-10 h-10" />
              </div>
              <h1 className="font-display text-2xl sm:text-3xl uppercase font-bold text-primary mb-2">
                Order cancelled: payment not received
              </h1>
              <p className="text-sm text-text-muted max-w-lg mx-auto">
                The payment was not completed, so this order was not placed. You can
                order again any time.
              </p>
            </>
          ) : (
            <>
              <div className="w-16 h-16 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center mx-auto mb-4">
                <CheckCircle2 className="w-10 h-10" />
              </div>
              <h1 className="font-display text-2xl sm:text-3xl uppercase font-bold text-primary mb-2">
                Thank you — your order is placed
              </h1>
              <p className="text-sm text-text-muted max-w-lg mx-auto">
                We have received your order and reserved your items. Keep this
                reference to quote if you need to contact us.
              </p>
            </>
          )}

          <div className="mt-5 inline-flex flex-col items-center gap-1 px-6 py-4 bg-surface-card border border-border-light rounded-xl">
            <span className="text-xs font-display uppercase tracking-wider text-text-muted font-bold">
              Order Reference
            </span>
            <span className="font-display text-xl sm:text-2xl font-bold text-primary tracking-wide">
              {order.order_id}
            </span>
            {placedOn && (
              <span className="text-xs text-text-muted">Placed on {placedOn}</span>
            )}
          </div>
        </div>

        {extras && (extras.payment_plan === "cod" || extras.confirmation_status === "confirmed") && (
          <OrderPixel
            event={extras.payment_plan === "cod" ? "Lead" : "Purchase"}
            orderId={order.order_id}
            value={Number(order.total_amount)}
            items={extras.items.map((i) => ({ id: i.product_id, name: i.title, price: Number(i.unit_price), quantity: i.quantity }))}
          />
        )}

        {extras && extras.confirmation_status === "needs_call" && order.status !== "cancelled" && (() => {
          const wa = storeWhatsApp(`Order #${order.order_id} confirm korchi / I confirm order #${order.order_id}`);
          return (
            <div className="rounded-xl border border-amber-300 bg-amber-50 p-space-base mb-space-base text-sm text-amber-900">
              <p className="font-bold">One more step: confirm your order</p>
              <p className="text-xs mt-1">
                We will call you shortly to confirm. To confirm right now, send us the ready-made message on WhatsApp. It is free.
              </p>
              {wa && (
                <a
                  href={wa}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="sp-btn sp-tennis sp-wa mt-3 inline-flex items-center gap-2 py-2.5 text-xs font-bold uppercase tracking-wider"
                >
                  Confirm on WhatsApp
                </a>
              )}
            </div>
          );
        })()}

        <p className="text-center text-xs text-text-muted mb-space-base">
          Track this order any time at{" "}
          <Link href={`/track?order=${encodeURIComponent(order.order_id)}`} className="underline font-semibold text-primary">
            Track order
          </Link>
          .
        </p>

        {payment && !awaitingPayment && !cancelledUnpaid && (
          <div
            className={`rounded-xl border p-space-base mb-space-base text-sm ${
              payment.status === "successful"
                ? "bg-emerald-50 border-emerald-200 text-emerald-900"
                : payment.status === "initiated"
                  ? "bg-amber-50 border-amber-200 text-amber-900"
                  : "bg-red-50 border-red-200 text-red-900"
            }`}
          >
            <div className="flex items-center gap-2 font-bold mb-1">
              <CreditCard className="w-4 h-4" />
              {payment.status === "successful" && <>Payment of {formatTaka(payment.amount)} received</>}
              {payment.status === "initiated" && payment.gateway_status === "review" && <>Payment is being verified</>}
              {payment.status === "initiated" && payment.gateway_status !== "review" && <>Payment not completed yet</>}
              {(payment.status === "failed" || payment.status === "cancelled") && <>Payment was not completed</>}
            </div>
            <p className="text-xs">
              {payment.status === "successful" && "Your order is confirmed."}
              {payment.status === "initiated" && payment.gateway_status === "review" &&
                "We could not match your payment automatically. Our team will check it shortly and confirm your order."}
              {payment.status === "initiated" && payment.gateway_status !== "review" &&
                "If you have already sent the money, this page will update in a minute. Otherwise you can finish paying now."}
              {(payment.status === "failed" || payment.status === "cancelled") &&
                "Your order is saved. Contact us, or place it again with another payment method."}
            </p>
            {payment.checkout_url && payment.gateway_status !== "review" && (
              <FinishPaymentButton
                checkoutUrl={payment.checkout_url}
                className="sp-btn sp-goal inline-block mt-2 py-2 text-xs font-bold"
              />
            )}
          </div>
        )}

        {/* Status */}
        <div className="bg-surface-card rounded-xl border border-border-light shadow-sm p-space-base mb-space-base">
          <div className="flex items-center gap-2 mb-3">
            <Package className="w-4 h-4 text-primary" />
            <h2 className="font-display text-sm uppercase tracking-wider font-bold text-primary">
              Order Status
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <span className="px-3 py-1 rounded-full bg-amber-100 text-amber-800 text-xs font-bold uppercase">
              {order.status || "pending"}
            </span>
            {!awaitingPayment && !cancelledUnpaid && (
              <p className="text-xs text-text-muted">
                {extras?.confirmation_status === "confirmed"
                  ? "Your order is confirmed and will be packed for dispatch."
                  : "Our team will call you to confirm the order before dispatch."}
              </p>
            )}
          </div>
        </div>

        {/* Items */}
        <div className="bg-surface-card rounded-xl border border-border-light shadow-sm p-space-base mb-space-base">
          <h2 className="font-display text-sm uppercase tracking-wider font-bold text-primary mb-3">
            Your Items ({order.items?.length ?? 0})
          </h2>
          <div className="divide-y divide-border-light">
            {(order.items ?? []).map((item, i) => (
              <div key={`${item.title}-${i}`} className="py-2.5 flex items-center gap-3">
                {item.image && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={item.image}
                    alt={item.title}
                    className="w-12 h-14 rounded object-cover border border-border-light shrink-0"
                  />
                )}
                <div className="min-w-0 flex-1">
                  <h3 className="text-xs font-semibold text-on-surface line-clamp-1">{item.title}</h3>
                  <p className="text-xs text-text-muted">
                    {[item.size, item.color].filter(Boolean).join(" • ")} · Qty {item.quantity}
                  </p>
                </div>
                <span className="text-xs font-bold text-primary shrink-0">
                  {formatTaka((item.unit_price ?? 0) * item.quantity)}
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* Payment summary */}
        <div className="bg-surface-card rounded-xl border border-border-light shadow-sm p-space-base mb-space-base">
          <h2 className="font-display text-sm uppercase tracking-wider font-bold text-primary mb-3">
            Payment Summary
          </h2>
          <div className="flex flex-col gap-2 text-xs">
            <div className="flex justify-between text-text-muted">
              <span>Merchandise subtotal</span>
              <span className="text-on-surface font-semibold">{formatTaka(order.subtotal ?? 0)}</span>
            </div>
            {order.coupon_discount_total > 0 && (
              <div className="flex justify-between text-emerald-700 font-semibold">
                <span>Coupon{order.coupon_code ? ` (${order.coupon_code})` : ""} discount</span>
                <span>-{formatTaka(order.coupon_discount_total)}</span>
              </div>
            )}
            {(extras?.points_discount ?? 0) > 0 && (
              <div className="flex justify-between text-emerald-700 font-semibold">
                <span>Points ({extras?.points_used})</span>
                <span>-{formatTaka(extras?.points_discount ?? 0)}</span>
              </div>
            )}
            <div className="flex justify-between text-text-muted">
              <span>
                Delivery charge{order.city ? ` · ${order.city}` : ""}
              </span>
              <span className={order.shipping_fee === 0 ? "text-emerald-700 font-bold" : "text-on-surface font-semibold"}>
                {order.shipping_fee === 0 ? "FREE" : formatTaka(order.shipping_fee)}
              </span>
            </div>
            <div className="border-t border-border-light pt-2 flex justify-between text-base font-bold text-primary">
              <span>Total payable</span>
              <span className="font-display text-lg">{formatTaka(order.total_amount ?? 0)}</span>
            </div>
          </div>

          <div className="mt-4 flex flex-col gap-1.5 text-xs text-text-muted">
            <span className="flex items-center gap-1.5">
              <CreditCard className="w-3.5 h-3.5" />
              Payment method: <strong className="text-on-surface">{paymentLabel}</strong>
            </span>
            <span className="flex items-center gap-1.5">
              <Truck className="w-3.5 h-3.5" />
              Dhaka metro in 24–48 hrs, all 64 districts within 3–5 days.
            </span>
          </div>
        </div>

        {/* Support. A phone number that answers questions about this order,
            since we have not yet built an order-tracking page. */}
        <div className="rounded-xl border border-border-light bg-surface-card p-space-base mb-space-base">
          <h2 className="font-display text-sm uppercase tracking-wider font-bold text-primary mb-2">
            Need anything changed?
          </h2>
          <p className="text-xs text-text-muted mb-3">
            To change your address, cancel, or ask about delivery, quote your
            order reference when you contact us.
          </p>
          <a
            href="tel:+8801911904618"
            className="sp-btn sp-whistle inline-flex items-center gap-2 py-2.5 text-xs font-bold font-display uppercase tracking-wider"
          >
            <Phone className="w-4 h-4" />
            +880 1911-904618
          </a>
        </div>

        <div className="flex flex-col sm:flex-row gap-3 justify-center">
          <Link
            href="/shop"
            className="sp-btn sp-pitch inline-flex items-center justify-center gap-2 py-3 font-display uppercase tracking-wider text-xs font-bold"
          >
            Continue Shopping
          </Link>
          <Link
            href="/returns"
            className="sp-btn sp-yellow inline-flex items-center justify-center gap-2 py-3 font-display uppercase tracking-wider text-xs font-bold"
          >
            Return &amp; Exchange Policy
          </Link>
        </div>
      </div>

      <TrustBadges />
    </div>
  );
}
