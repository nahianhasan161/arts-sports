"use client";

import { createContext, useContext } from "react";
import { DEFAULT_CONTACT, type StoreContact } from "@/lib/store-contact";
import { useT } from "@/i18n/client";

const Ctx = createContext<StoreContact>(DEFAULT_CONTACT);

/** Filled once in the root layout from getStoreContact(). */
export function StoreContactProvider({ value, children }: { value: StoreContact; children: React.ReactNode }) {
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useStoreContact(): StoreContact {
  return useContext(Ctx);
}

/** The shop phone as a tel: link. For server pages that can't use the hook. */
export function ContactPhone({ className, strong }: { className?: string; strong?: boolean }) {
  const c = useStoreContact();
  const text = strong ? <strong>{c.phoneShown}</strong> : c.phoneShown;
  return <a href={`tel:${c.phone}`} className={className}>{text}</a>;
}

/** The shop email as a mailto: link. */
export function ContactEmail({ className, strong, corporate }: { className?: string; strong?: boolean; corporate?: boolean }) {
  const c = useStoreContact();
  const email = corporate ? c.corporateEmail : c.email;
  return <a href={`mailto:${email}`} className={className}>{strong ? <strong>{email}</strong> : email}</a>;
}

/** The shop address in the visitor's language, linked to the map when one is set. */
export function ContactAddress({ className }: { className?: string }) {
  const c = useStoreContact();
  const { locale } = useT();
  const text = locale === "en" ? c.address : c.addressBn;
  if (!text) return null;
  return c.mapUrl ? (
    <a href={c.mapUrl} target="_blank" rel="noopener noreferrer" className={className}>{text}</a>
  ) : (
    <span className={className}>{text}</span>
  );
}
