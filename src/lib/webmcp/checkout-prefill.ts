/**
 * Hand-over from the WebMCP `fill_checkout` tool to the checkout form.
 *
 * The tool saves the shopper's details here and opens /checkout; the form
 * fills its fields from them. Nothing is ever submitted for the shopper: they
 * check the form and press "Place order" themselves (the order API, its risk
 * score and Turnstile work as for any order).
 *
 * Kept tiny on purpose: the checkout page imports it.
 */

export interface CheckoutPrefill {
  name?: string;
  /** 01XXXXXXXXX */
  phone?: string;
  email?: string;
  /** English names, as in data/bd-geo.json (the address picker's values). */
  division?: string;
  district?: string;
  thana?: string;
  line?: string;
  notes?: string;
}

const KEY = "as_checkout_prefill";
export const PREFILL_EVENT = "as:checkout-prefill";

export function savePrefill(p: CheckoutPrefill): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    // Private mode: the event below still reaches an open checkout.
  }
  window.dispatchEvent(new CustomEvent(PREFILL_EVENT, { detail: p }));
}

/** The saved details, once (they are removed when read). */
export function takePrefill(): CheckoutPrefill | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return null;
    sessionStorage.removeItem(KEY);
    const v = JSON.parse(raw);
    return v && typeof v === "object" ? (v as CheckoutPrefill) : null;
  } catch {
    return null;
  }
}
