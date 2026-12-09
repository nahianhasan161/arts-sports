"use client";

import { Mail, Phone } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useStoreContact } from "@/components/contact/StoreContact";
import { BrandIcon, socialLinks } from "@/components/contact/SocialIcon";
import { useT } from "@/i18n/client";

const BRAND_BG: Record<string, string> = {
  WhatsApp: "bg-[#25D366]",
  Facebook: "bg-[#1877F2]",
  Instagram: "bg-gradient-to-br from-[#F58529] via-[#DD2A7B] to-[#8134AF]",
  YouTube: "bg-[#FF0000]",
};

/**
 * Shown when the customer picks a logo type staff marked "talk to us first"
 * (pricing.ask_first, set on the Jersey prices page). The choice stays on the
 * form; this only points them to call / WhatsApp / Facebook / Instagram / email
 * to settle the details. Contact details + social links: Admin → Settings.
 */
export function AskFirstDialog({ item, onClose }: { item: string | null; onClose: () => void }) {
  const { t } = useT();
  const c = useStoreContact();
  const wa = item ? `https://wa.me/${c.whatsapp}?text=${encodeURIComponent(t("customJersey.askFirst.waText", { item }))}` : "";

  const tile = "min-h-14 px-3 py-2 rounded-xl text-white inline-flex items-center gap-2.5 hover:opacity-90 transition-opacity";
  const ring = "w-8 h-8 shrink-0 rounded-full bg-white/20 inline-flex items-center justify-center";
  const label = (name: string, sub?: string) => (
    <span className="flex flex-col leading-tight min-w-0 text-left">
      <span className="text-sm font-bold">{name}</span>
      {sub && <span className="text-xs opacity-90 truncate">{sub}</span>}
    </span>
  );

  return (
    <Dialog open={item !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md gap-3">
        <DialogTitle className="font-display uppercase font-bold text-lg text-on-surface pr-8">{t("customJersey.askFirst.title", { item: item ?? "" })}</DialogTitle>
        <DialogDescription className="text-sm text-on-surface-variant">{t("customJersey.askFirst.text", { item: item ?? "" })}</DialogDescription>
        <div className="grid grid-cols-2 gap-2 pt-1">
          <a href={`tel:${c.phone}`} className={`${tile} bg-primary`}>
            <span className={ring}><Phone className="w-4 h-4" /></span>
            {label(t("customJersey.askFirst.call"), c.phoneShown)}
          </a>
          <a href={wa} target="_blank" rel="noopener noreferrer" className={`${tile} ${BRAND_BG.WhatsApp}`}>
            <span className={ring}><BrandIcon name="WhatsApp" /></span>
            {label("WhatsApp", c.whatsappShown)}
          </a>
          {socialLinks(c).map((s) => (
            <a key={s.name} href={s.href} target="_blank" rel="noopener noreferrer" className={`${tile} ${BRAND_BG[s.name]}`}>
              <span className={ring}><BrandIcon name={s.name} /></span>
              {label(s.name, t("customJersey.askFirst.message"))}
            </a>
          ))}
        </div>
        <a href={`mailto:${c.email}`} className="inline-flex items-center gap-2 text-sm text-on-surface-variant hover:text-on-surface">
          <Mail className="w-4 h-4" />
          {t("customJersey.askFirst.email")} · <span className="truncate">{c.email}</span>
        </a>
        <button type="button" onClick={onClose} className="sp-btn sp-bat h-11 mt-1 font-display uppercase tracking-wider text-sm font-bold">
          {t("customJersey.askFirst.ok")}
        </button>
      </DialogContent>
    </Dialog>
  );
}
