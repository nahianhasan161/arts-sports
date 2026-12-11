"use client";

import { CONTENT_TYPE, GOOGLE_ADS_ID, GOOGLE_ADS_LABELS, GTM_ID, RELAYED_EVENTS, TIKTOK_NAME, type ShopEvent } from "./config";
import { ensureFbp, getDeviceId } from "./attribution";
import { normalizeBdPhone } from "@/lib/phone";

export type { ShopEvent };

/**
 * One call per shop event, sent to every tag that is set up:
 *   Meta Pixel (fbq), GA4 + Google Ads (gtag), TikTok Pixel (ttq), Pinterest
 *   Tag (pintrk), Microsoft Clarity, and Google Tag Manager when it is loaded
 *   (dataLayer, GA4 ecommerce format).
 *
 * The same event id goes to every tag and to our server: Lead / Purchase from
 * the order and payment code, the rest through POST /api/e (lib/tracking/
 * server.ts). Meta, TikTok and Pinterest count each one once even when both
 * halves arrive. GA4 dedupes purchases by transaction_id. A tag that is not
 * loaded is skipped; a broken one never breaks the shop.
 */

export interface EventItem {
  id: string;
  name: string;
  price: number;
  quantity: number;
  variant?: string;
  category?: string;
}

export interface EventData {
  value: number;
  currency?: string;
  /** Empty for what is not in the catalogue: a custom jersey, a call. */
  items: EventItem[];
  /** What it was about when there are no items, e.g. "Custom jersey". */
  contentName?: string;
  /** Search only: the words, and how many products they found. */
  searchTerm?: string;
  results?: number;
  /** Contact: how (phone, whatsapp, messenger). CompleteRegistration: google or email. */
  method?: string;
  orderId?: string;
  paymentType?: string;
}

type Fn = (...args: unknown[]) => void;
type TagWindow = Window & {
  fbq?: Fn;
  gtag?: Fn;
  dataLayer?: unknown[];
  ttq?: { track: Fn; page: Fn; identify: Fn };
  pintrk?: Fn;
  clarity?: Fn;
};

const GA4_NAME: Record<ShopEvent, string> = {
  ViewContent: "view_item",
  CustomizeProduct: "customize_product",
  Search: "search",
  AddToWishlist: "add_to_wishlist",
  AddToCart: "add_to_cart",
  InitiateCheckout: "begin_checkout",
  AddPaymentInfo: "add_payment_info",
  Purchase: "purchase",
  Lead: "generate_lead",
  Contact: "contact",
  CompleteRegistration: "sign_up",
};

/** Pinterest's standard events; it has none for checkout steps. */
export const PINTEREST_NAME: Record<ShopEvent, string | null> = {
  ViewContent: "pagevisit",
  CustomizeProduct: null,
  Search: "search",
  AddToWishlist: null,
  AddToCart: "addtocart",
  InitiateCheckout: null,
  AddPaymentInfo: null,
  Purchase: "checkout",
  Lead: "lead",
  Contact: null,
  CompleteRegistration: "signup",
};

export function newEventId(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function attempt(fn: () => void) {
  try {
    fn();
  } catch {
    // A broken tag never breaks the shop.
  }
}

/** The shopper's own phone / email once typed at checkout, in memory only: better matching for the events after it. */
let known: { phone?: string; email?: string } = {};

/**
 * Tells the tags who is buying (they hash it before sending). Call when a
 * valid phone has been typed.
 */
export function identifyShopper(input: { phone?: string; email?: string }) {
  const who = { phone: normalizeBdPhone(input.phone) ?? undefined, email: input.email?.trim() || undefined };
  if (typeof window === "undefined" || (who.phone === known.phone && who.email === known.email)) return;
  known = who;
  const w = window as TagWindow;
  const phone = who.phone ? `+88${who.phone}` : undefined;
  attempt(() => w.ttq?.identify({ ...(phone ? { phone_number: phone } : {}), ...(who.email ? { email: who.email } : {}) }));
  // Google Ads "enhanced conversions".
  if (GOOGLE_ADS_ID) attempt(() => w.gtag?.("set", "user_data", { ...(phone ? { phone_number: phone } : {}), ...(who.email ? { email: who.email } : {}) }));
}

/** The server half for events no order or payment stands behind. */
function relay(event: ShopEvent, data: EventData, eventId: string) {
  if (!(RELAYED_EVENTS as readonly string[]).includes(event)) return;
  const w = window as TagWindow;
  if (!w.fbq && !w.ttq) return;
  ensureFbp();
  void fetch("/api/e", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    keepalive: true,
    body: JSON.stringify({
      event,
      id: eventId,
      value: data.value,
      items: data.items.map((i) => ({ id: i.id, quantity: i.quantity, price: i.price })),
      name: data.contentName,
      search: data.searchTerm,
      url: window.location.href.slice(0, 500),
      device: getDeviceId(),
      ...known,
    }),
  }).catch(() => {});
}

export function trackEvent(event: ShopEvent, data: EventData, eventId = newEventId()): string {
  if (typeof window === "undefined") return eventId;
  // Staff previewing a product are not customers.
  if (window.location.pathname.startsWith("/preview/")) return eventId;
  const w = window as TagWindow;
  const currency = data.currency ?? "BDT";
  const hasItems = data.items.length > 0;
  const worth = data.value > 0 ? { value: data.value, currency } : {};
  const numItems = data.items.reduce((s, i) => s + i.quantity, 0);
  const gaItems = data.items.map((i) => ({
    item_id: i.id,
    item_name: i.name,
    price: i.price,
    quantity: i.quantity,
    item_variant: i.variant,
    item_category: i.category,
  }));

  attempt(() =>
    w.fbq?.(
      "track",
      event,
      {
        ...worth,
        ...(hasItems
          ? {
              content_type: CONTENT_TYPE,
              content_ids: data.items.map((i) => i.id),
              contents: data.items.map((i) => ({ id: i.id, quantity: i.quantity, item_price: i.price })),
              num_items: numItems,
            }
          : {}),
        ...(data.contentName ? { content_name: data.contentName } : {}),
        ...(data.searchTerm ? { search_string: data.searchTerm } : {}),
        ...(data.orderId ? { order_id: data.orderId } : {}),
      },
      { eventID: eventId }
    )
  );

  attempt(() =>
    w.gtag?.("event", GA4_NAME[event], {
      ...worth,
      ...(data.orderId ? { transaction_id: data.orderId } : {}),
      ...(data.paymentType ? { payment_type: data.paymentType } : {}),
      ...(data.contentName ? { content_name: data.contentName } : {}),
      ...(data.method ? { method: data.method } : {}),
      ...(data.searchTerm ? { search_term: data.searchTerm, results: data.results } : {}),
      ...(hasItems ? { items: gaItems } : {}),
    })
  );

  const label = event === "Purchase" || event === "Lead" ? GOOGLE_ADS_LABELS[event] : "";
  if (GOOGLE_ADS_ID && label) {
    attempt(() =>
      w.gtag?.("event", "conversion", {
        send_to: `${GOOGLE_ADS_ID}/${label}`,
        ...worth,
        ...(data.orderId ? { transaction_id: data.orderId } : {}),
      })
    );
  }

  // Recordings and heatmaps can then be filtered by what the shopper did.
  attempt(() => w.clarity?.("event", event));

  // Tag Manager: GA4 ecommerce shape, plus the shared id for tags that dedupe.
  attempt(() => {
    // gtag shares this array; without Tag Manager nobody reads these.
    if (!GTM_ID || !w.dataLayer) return;
    w.dataLayer.push({ ecommerce: null });
    w.dataLayer.push({
      event: GA4_NAME[event],
      event_id: eventId,
      shop_event: event,
      ecommerce: {
        currency,
        value: data.value,
        ...(data.orderId ? { transaction_id: data.orderId } : {}),
        ...(data.paymentType ? { payment_type: data.paymentType } : {}),
        items: gaItems,
      },
    });
  });

  attempt(() =>
    w.ttq?.track(
      TIKTOK_NAME[event],
      {
        ...worth,
        ...(hasItems
          ? {
              content_type: CONTENT_TYPE,
              contents: data.items.map((i) => ({ content_id: i.id, content_name: i.name, quantity: i.quantity, price: i.price })),
            }
          : {}),
        ...(data.contentName ? { description: data.contentName } : {}),
        ...(data.searchTerm ? { search_string: data.searchTerm } : {}),
        ...(data.orderId ? { order_id: data.orderId } : {}),
      },
      { event_id: eventId }
    )
  );

  const pin = PINTEREST_NAME[event];
  if (pin) {
    attempt(() =>
      w.pintrk?.("track", pin, {
        event_id: eventId,
        value: data.value,
        currency,
        order_quantity: numItems,
        ...(data.orderId ? { order_id: data.orderId } : {}),
        line_items: data.items.map((i) => ({
          product_id: i.id,
          product_name: i.name,
          product_price: i.price,
          product_quantity: i.quantity,
          ...(i.category ? { product_category: i.category } : {}),
        })),
      })
    );
  }

  relay(event, data, eventId);
  return eventId;
}

/**
 * The small steps between the shop events (a list was shown, the bag was
 * opened, the address was filled in, an order was refused): GA4 and Clarity
 * only. The ad platforms have no use for them, and each would cost a request.
 */
export type FlowStep =
  | "view_item_list"
  | "select_item"
  | "view_cart"
  | "remove_from_cart"
  | "add_shipping_info"
  | "checkout_error"
  | "payment_result"
  | "custom_jersey_contact"
  | "custom_jersey_error";

export function trackStep(
  step: FlowStep,
  params: Record<string, string | number> = {},
  items: (EventItem & { index?: number })[] = []
) {
  if (typeof window === "undefined") return;
  if (/^\/(admin|preview)(\/|$)/.test(window.location.pathname)) return;
  const w = window as TagWindow;
  attempt(() =>
    w.gtag?.("event", step, {
      ...params,
      ...(items.length
        ? {
            currency: "BDT",
            items: items.map((i) => ({ item_id: i.id, item_name: i.name, price: i.price, quantity: i.quantity, item_variant: i.variant, item_category: i.category, index: i.index })),
          }
        : {}),
    })
  );
  attempt(() => w.clarity?.("event", step));
}

/** Which list a product was picked from, as a name GA4 can group by. */
export function listName(path = window.location.pathname): string {
  if (path === "/") return "home";
  if (path.startsWith("/products/")) return "related";
  return path.split("/").filter(Boolean).slice(0, 2).join("/") || "home";
}

/**
 * A page view after moving inside the site (the tags count the first page
 * themselves when they load). GA4 counts these by itself (enhanced
 * measurement); GTM gets `virtual_page_view` for a History Change-free setup.
 * Product pages leave Pinterest to ViewContent, which carries the product.
 */
export function trackPageView(path: string) {
  if (typeof window === "undefined") return;
  const w = window as TagWindow;
  attempt(() => w.fbq?.("track", "PageView"));
  attempt(() => w.ttq?.page());
  if (!path.startsWith("/products/")) attempt(() => w.pintrk?.("track", "pagevisit"));
  if (GTM_ID) attempt(() => w.dataLayer?.push({ event: "virtual_page_view", page_path: path, page_location: window.location.href, page_title: document.title }));
}
