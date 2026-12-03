import type { Metadata } from "next";
import { OrderConfirmedLoader } from "./OrderConfirmedLoader";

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

/** A confirmation has never been indexed, and never should be. */
export const metadata: Metadata = {
  title: "Your Order",
  robots: { index: false, follow: false },
};

/**
 * One saved shell serves every order (the guard maps /order/<id>/confirmed to
 * it): the order is loaded in the browser from /api/orders/[id]/confirmation,
 * which runs in the shop API Worker. No Next.js Worker run for the shopper.
 */
export default function OrderConfirmedPage() {
  return <OrderConfirmedLoader />;
}
