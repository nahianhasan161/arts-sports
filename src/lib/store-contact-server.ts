import "server-only";
import { cache } from "react";
import { getPublicSupabase } from "@/lib/supabase/public";
import { buildContact, CONTACT_KEYS, DEFAULT_CONTACT, type StoreContact } from "@/lib/store-contact";

/** The contact details staff set on Admin → Settings (no cookies: public pages stay cacheable). */
export const getStoreContact = cache(async (): Promise<StoreContact> => {
  const db = getPublicSupabase();
  if (!db) return DEFAULT_CONTACT;
  try {
    const { data, error } = await db.from("app_settings").select("key, value").in("key", [...CONTACT_KEYS]);
    if (error || !data) return DEFAULT_CONTACT;
    return buildContact(Object.fromEntries(data.map((r) => [r.key, r.value as string | null])));
  } catch {
    return DEFAULT_CONTACT;
  }
});
