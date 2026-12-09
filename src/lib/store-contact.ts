/**
 * The shop's public contact details: phone, email, address, map link.
 * Staff change them on Admin → Settings (app_settings keys `store_*`); these
 * defaults are used until then, or when the database can't be reached.
 * Server pages read them with getStoreContact() (store-contact-server.ts),
 * client components with useStoreContact() (components/contact/StoreContact.tsx).
 * The static storefront shows new values after "Publish site".
 */
export interface StoreContact {
  /** Dialled form, +8801XXXXXXXXX. */
  phone: string;
  /** Shown form, 01XXX-XXXXXX. */
  phoneShown: string;
  /** WhatsApp number, digits only (8801XXXXXXXXX). */
  whatsapp: string;
  /** WhatsApp number as shown, 01XXX-XXXXXX. */
  whatsappShown: string;
  email: string;
  /** Bulk / corporate orders. Same as email unless staff set another. */
  corporateEmail: string;
  address: string;
  addressBn: string;
  mapUrl: string;
  /** Facebook page link, "" = not set (no button). */
  facebook: string;
  /** Instagram profile link, "" = not set (no button). */
  instagram: string;
}

export const CONTACT_KEYS = [
  "store_phone",
  "store_whatsapp",
  "store_email",
  "store_corporate_email",
  "store_address",
  "store_address_bn",
  "store_map_url",
  "store_facebook",
  "store_instagram",
] as const;
export type ContactKey = (typeof CONTACT_KEYS)[number];

export const CONTACT_DEFAULTS: Record<ContactKey, string> = {
  store_phone: "01911904618",
  store_whatsapp: "",
  store_email: "artssportsbd@gmail.com",
  store_corporate_email: "",
  store_address: "Bahrain Shopping Center, Holding - 03, Safiuddin Sarkar Academy Road, College Rd, Tongi 1710",
  store_address_bn: "",
  store_map_url: "https://maps.app.goo.gl/42yon83REsu1dhoT7",
  store_facebook: "",
  store_instagram: "",
};

/** 01XXXXXXXXX (any common spelling) → its 11 local digits, or null. */
export function localBdPhone(raw: string): string | null {
  const d = raw.replace(/\D/g, "").replace(/^(?:00)?880/, "0");
  return /^01[3-9]\d{8}$/.test(d) ? d : null;
}

export function buildContact(values: Partial<Record<ContactKey, string | null>>): StoreContact {
  const v = (k: ContactKey) => (values[k] ?? "").trim() || CONTACT_DEFAULTS[k];
  const local = localBdPhone(v("store_phone")) ?? CONTACT_DEFAULTS.store_phone;
  const wa = localBdPhone(v("store_whatsapp") || local) ?? local;
  const email = v("store_email");
  return {
    phone: `+88${local}`,
    phoneShown: `${local.slice(0, 5)}-${local.slice(5)}`,
    whatsapp: `88${wa}`,
    whatsappShown: `${wa.slice(0, 5)}-${wa.slice(5)}`,
    email,
    corporateEmail: v("store_corporate_email") || email,
    address: v("store_address"),
    addressBn: v("store_address_bn") || v("store_address"),
    mapUrl: v("store_map_url"),
    facebook: v("store_facebook"),
    instagram: v("store_instagram"),
  };
}

export const DEFAULT_CONTACT: StoreContact = buildContact({});
