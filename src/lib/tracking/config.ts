/**
 * Ids of the ad and analytics tags, for the browser tags (components/seo/Pixels.tsx,
 * lib/tracking/events.ts) and the server events (lib/tracking/server.ts).
 * All of these ids are public; tokens stay in lib/tracking/{capi,server}.ts.
 * Each NEXT_PUBLIC_* name is written out in full: the build replaces it in place.
 */
const safe = (v: string | undefined) => (v ?? "").trim().replace(/[^A-Za-z0-9_-]/g, "");

export const GA_ID = safe(process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID);
export const META_PIXEL_ID = safe(process.env.NEXT_PUBLIC_META_PIXEL_ID);
export const TIKTOK_PIXEL_ID = safe(process.env.NEXT_PUBLIC_TIKTOK_PIXEL_ID);
export const PINTEREST_TAG_ID = safe(process.env.NEXT_PUBLIC_PINTEREST_TAG_ID);
/** Microsoft Clarity: heatmaps and session recordings. */
export const CLARITY_ID = safe(process.env.NEXT_PUBLIC_CLARITY_ID);
/** Google Ads account tag (AW-...) and the labels of its two conversion actions. */
export const GOOGLE_ADS_ID = safe(process.env.NEXT_PUBLIC_GOOGLE_ADS_ID);
export const GOOGLE_ADS_LABELS = {
  Purchase: safe(process.env.NEXT_PUBLIC_GOOGLE_ADS_PURCHASE_LABEL),
  Lead: safe(process.env.NEXT_PUBLIC_GOOGLE_ADS_LEAD_LABEL),
};

/**
 * Google Tag Manager loads only when this site does not already send to GA4 or
 * Meta itself. In December 2026 both did: the container held the same pixel and
 * the same GA4 id, and one product view was counted six times on each. Set
 * NEXT_PUBLIC_GTM_ALONGSIDE=1 only for a container with other tags in it.
 */
const gtm = safe(process.env.NEXT_PUBLIC_GTM_ID);
export const GTM_ID = gtm && (!(GA_ID || META_PIXEL_ID) || process.env.NEXT_PUBLIC_GTM_ALONGSIDE === "1") ? gtm : "";

export type ShopEvent =
  | "ViewContent"
  | "CustomizeProduct"
  | "Search"
  | "AddToWishlist"
  | "AddToCart"
  | "InitiateCheckout"
  | "AddPaymentInfo"
  | "Purchase"
  | "Lead"
  | "Contact"
  | "CompleteRegistration";

/**
 * Events the browser also hands to our own server (POST /api/e), which sends
 * the second half to Meta and TikTok. Lead and Purchase are not here: the
 * order and payment code send those.
 */
export const RELAYED_EVENTS = ["ViewContent", "CustomizeProduct", "Search", "AddToWishlist", "AddToCart", "InitiateCheckout", "AddPaymentInfo", "Contact", "CompleteRegistration"] as const;
export type RelayedEvent = (typeof RELAYED_EVENTS)[number];

/**
 * Both platforms are told product ids, which are the catalogue's
 * item_group_id (an item there is one colour + size), so the ids are of type
 * "product_group". As "product" they matched no catalogue item.
 */
export const CONTENT_TYPE = "product_group";

/** TikTok's current names: CompletePayment is now Purchase; PlaceAnOrder (our COD orders) ends in 2027, so those are Lead. */
export const TIKTOK_NAME: Record<ShopEvent, string> = {
  ViewContent: "ViewContent",
  CustomizeProduct: "CustomizeProduct",
  Search: "Search",
  AddToWishlist: "AddToWishlist",
  AddToCart: "AddToCart",
  InitiateCheckout: "InitiateCheckout",
  AddPaymentInfo: "AddPaymentInfo",
  Purchase: "Purchase",
  Lead: "Lead",
  Contact: "Contact",
  CompleteRegistration: "CompleteRegistration",
};
