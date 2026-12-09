"use client";

import React from "react";
import Image from "next/image";
import { HoverLink as Link } from "@/components/ui/HoverLink";
import { 
  ShieldCheck, 
  Truck, 
  RotateCcw, 
  Headphones,
  MapPin,
} from "lucide-react";
import { useT } from "@/i18n/client";
import { MAIN_NAV } from "@/lib/nav";
import { BRAND_ICONS, socialLinks } from "@/components/contact/SocialIcon";
import { ContactAddress, useStoreContact } from "@/components/contact/StoreContact";


export function Footer() {
  const contact = useStoreContact();
  const { t } = useT();
  return (
    <footer className="relative w-full bg-primary-container text-white/75">
      <div className="as-touchline" aria-hidden />
      <div className="absolute inset-0 as-pitch-lines opacity-40 pointer-events-none" aria-hidden />
      <div className="relative pt-space-2xl">
      {/* 1. Value Proposition Strip */}
      <div className="max-w-container-max mx-auto px-space-base pb-space-2xl border-b border-white/15">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-space-lg">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-lg bg-white/5 flex items-center justify-center text-gold-ink shrink-0">
              <Truck className="w-5 h-5" />
            </div>
            <div>
              <h4 className="text-white font-display uppercase tracking-wider text-sm font-semibold">
                {t("site.footer.deliveryTitle")}
              </h4>
              <p className="text-xs text-on-primary-container mt-1">
                {t("site.footer.deliveryText")}
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-lg bg-white/5 flex items-center justify-center text-gold-ink shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h4 className="text-white font-display uppercase tracking-wider text-sm font-semibold">
                {t("site.footer.fabricTitle")}
              </h4>
              <p className="text-xs text-on-primary-container mt-1">
                {t("site.footer.fabricText")}
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-lg bg-white/5 flex items-center justify-center text-gold-ink shrink-0">
              <RotateCcw className="w-5 h-5" />
            </div>
            <div>
              <h4 className="text-white font-display uppercase tracking-wider text-sm font-semibold">
                {t("site.footer.returnTitle")}
              </h4>
              {/* Was "Hassle-free doorstep size exchange & return policy".
                  The promise now names the window and points at the page
                  that spells it out, instead of a claim with no terms
                  behind it. The badge strip elsewhere on the site said
                  "14-Day Returns" for the same policy — that is fixed too,
                  and this link is the one number that governs. */}
              <p className="text-xs text-on-primary-container mt-1">
                <Link href="/returns" className="hover:text-white underline">
                  {t("site.footer.returnDays")}
                </Link>{" "}
                {t("site.footer.returnText")}
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-lg bg-white/5 flex items-center justify-center text-gold-ink shrink-0">
              <Headphones className="w-5 h-5" />
            </div>
            <div>
              <h4 className="text-white font-display uppercase tracking-wider text-sm font-semibold">
                {t("site.footer.supportTitle")}
              </h4>
              <p className="text-xs text-on-primary-container mt-1">
                {t("site.footer.supportText", { phone: contact.phoneShown })}
              </p>
              <p className="text-xs text-on-primary-container mt-1 flex items-start gap-1">
                <MapPin className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                <ContactAddress className="hover:text-white underline-offset-2 hover:underline" />
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* 2. Main Footer Links */}
      <div className="max-w-container-max mx-auto px-space-base py-space-2xl">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-space-xl">
          {/* Brand Info */}
          <div className="lg:col-span-2 flex flex-col gap-space-sm">
            <Link href="/" className="inline-flex min-h-11 items-center">
              {/* The logo is dark ink: a light chip in light mode, inverted to white in dark mode (as in the header). */}
              <div className="bg-surface-card dark:bg-transparent dark:shadow-none dark:px-0 px-3 py-1.5 rounded-md inline-flex items-center shadow-sm">
                 <Image
                   src="/main-logo-arts-sports.webp"
                   alt="arts sports"
                   width={160}
                   height={30}
                   className="h-6 w-auto object-contain dark:brightness-0 dark:invert"
                 />
              </div>
            </Link>
            <p className="text-xs leading-relaxed max-w-sm text-on-primary-container">
              {t("site.footer.about")}
            </p>
            {socialLinks(contact).length > 0 && (
              <div className="flex items-center gap-3 pt-2">
                {socialLinks(contact).map(({ name, href }) => (
                  <a key={name} href={href} target="_blank" rel="noopener" className="sp-ico sp-football sp-lg" aria-label={name}>
                    <svg className="w-4 h-4 fill-current" viewBox="0 0 24 24">
                      <path d={BRAND_ICONS[name]} />
                    </svg>
                  </a>
                ))}
              </div>
            )}
          </div>

          {/* Quick Links */}
          <div className="flex flex-col gap-1 lg:gap-2">
            <h5 className="font-display uppercase tracking-wider text-white text-xs font-bold mb-2">
              {t("site.footer.shopCollections")}
            </h5>
            {MAIN_NAV.map((item) => (
              <Link key={item.href} href={item.href} className="py-3 lg:py-1 text-sm hover:text-white transition-colors">
                {t(item.key)}
              </Link>
            ))}
            <Link href="/shop" className="py-3 lg:py-1 text-sm hover:text-white transition-colors">
              {t("site.nav.shopAll")}
            </Link>
          </div>

          {/* Customer Care */}
          <div className="flex flex-col gap-1 lg:gap-2">
            <h5 className="font-display uppercase tracking-wider text-white text-xs font-bold mb-2">
              {t("site.footer.customerCare")}
            </h5>
            <Link href="/returns" className="py-3 lg:py-1 text-sm hover:text-white transition-colors">
              {t("site.footer.returnPolicy")}
            </Link>
            <Link href="/refund-policy" className="py-3 lg:py-1 text-sm hover:text-white transition-colors">
              {t("site.footer.refundPolicy")}
            </Link>
            <Link href="/shipping-policy" className="py-3 lg:py-1 text-sm hover:text-white transition-colors">
              {t("site.footer.shippingPolicy")}
            </Link>
            <Link href="/track" className="py-3 lg:py-1 text-sm hover:text-white transition-colors">
              {t("site.footer.trackOrder")}
            </Link>
            <Link href={`mailto:${contact.email}`} className="py-3 lg:py-1 text-sm hover:text-white transition-colors">
              {t("site.footer.contact")}
            </Link>
          </div>

          {/* Company */}
          <div className="flex flex-col gap-1 lg:gap-2">
            <h5 className="font-display uppercase tracking-wider text-white text-xs font-bold mb-2">
              {t("site.footer.company")}
            </h5>
            <Link href="/privacy-policy" className="py-3 lg:py-1 text-sm hover:text-white transition-colors">
              {t("site.footer.privacy")}
            </Link>
            <Link href="/terms" className="py-3 lg:py-1 text-sm hover:text-white transition-colors">
              {t("site.footer.terms")}
            </Link>
            <Link href={`mailto:${contact.corporateEmail}`} className="py-3 lg:py-1 text-sm hover:text-white transition-colors">
              {t("site.footer.bulk")}
            </Link>
            <a href={`tel:${contact.phone}`} className="py-3 lg:py-1 text-sm hover:text-white transition-colors">
              {contact.phoneShown}
            </a>
            <span className="text-xs text-on-primary-container">{t("site.footer.hours")}</span>
          </div>

          {/* Payment & Security */}
          <div className="flex flex-col gap-3">
            <h5 className="font-display uppercase tracking-wider text-white text-xs font-bold">
              {t("site.footer.weAccept")}
            </h5>
            <div className="flex flex-wrap gap-2">
              <span className="px-2.5 py-1 bg-white/5 border border-white/10 rounded text-xs font-bold text-white">
                {t("site.footer.cod")}
              </span>
              <span className="px-2.5 py-1 bg-[#E2136E]/20 text-white border border-[#E2136E]/30 rounded text-xs font-bold">
                {t("site.footer.bkash")}
              </span>
              <span className="px-2.5 py-1 bg-[#F7941D]/20 text-white border border-[#F7941D]/30 rounded text-xs font-bold">
                {t("site.footer.nagad")}
              </span>
            </div>
            {/* Only what the checkout actually accepts. This strip used to
                list Visa / Mastercard, which the payment step cannot process,
                so it promised a method every customer would have been turned
                away from. */}
            <p className="text-xs text-on-primary-container mt-2">
              {t("site.footer.safe")}
            </p>
          </div>
        </div>
      </div>

      {/* 3. Copyright Strip */}
      <div className="bg-black/30 py-4 border-t border-white/5">
        <div className="max-w-container-max mx-auto px-space-base flex flex-col sm:flex-row items-center justify-between text-xs text-on-primary-container gap-2">
          <span>
            © {new Date().getFullYear()} {t("site.footer.rights")}
          </span>
          <div className="flex flex-wrap items-center justify-center gap-x-3 sm:gap-x-4 gap-y-1">
            <Link href="/privacy-policy" className="inline-flex min-h-11 min-w-11 items-center justify-center lg:min-h-0 hover:text-white transition-colors">
              {t("site.footer.privacy")}
            </Link>
            <span>•</span>
            <Link href="/terms" className="inline-flex min-h-11 min-w-11 items-center justify-center lg:min-h-0 hover:text-white transition-colors">
              {t("site.footer.terms")}
            </Link>
            <span>•</span>
            <Link href="/returns" className="inline-flex min-h-11 min-w-11 items-center justify-center lg:min-h-0 hover:text-white transition-colors">
              {t("site.footer.returns")}
            </Link>
            <span>•</span>
            <Link href="/shipping-policy" className="inline-flex min-h-11 min-w-11 items-center justify-center lg:min-h-0 hover:text-white transition-colors">
              {t("site.footer.shipping")}
            </Link>
          </div>
        </div>
      </div>
      </div>
    </footer>
  );
}
