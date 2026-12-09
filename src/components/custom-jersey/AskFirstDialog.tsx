"use client";

import { ExternalLink, Mail, MessageCircle, Phone } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useStoreContact } from "@/components/contact/StoreContact";
import { SOCIAL_LINKS } from "@/lib/nav";
import { useT } from "@/i18n/client";

/**
 * Shown when the customer picks a logo type staff marked "talk to us first"
 * (pricing.ask_first, set on the Jersey prices page). The choice stays on the
 * form; this only points them to WhatsApp / phone / email / social pages to
 * settle the details. Contact details: Admin → Settings (useStoreContact).
 */
export function AskFirstDialog({ item, onClose }: { item: string | null; onClose: () => void }) {
  const { t } = useT();
  const c = useStoreContact();
  const wa = item ? `https://wa.me/${c.whatsapp}?text=${encodeURIComponent(t("customJersey.askFirst.waText", { item }))}` : "";
  const link = "h-11 px-4 rounded-xl border border-border-light bg-surface-card text-on-surface text-sm font-semibold inline-flex items-center gap-2 hover:bg-surface-subtle";

  return (
    <Dialog open={item !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md gap-3">
        <DialogTitle className="font-display uppercase font-bold text-lg text-on-surface pr-8">{t("customJersey.askFirst.title", { item: item ?? "" })}</DialogTitle>
        <DialogDescription className="text-sm text-on-surface-variant">{t("customJersey.askFirst.text", { item: item ?? "" })}</DialogDescription>
        <div className="flex flex-col gap-2 pt-1">
          <a href={wa} target="_blank" rel="noopener noreferrer" className="h-11 px-4 rounded-xl bg-[#25D366] text-white text-sm font-semibold inline-flex items-center gap-2 hover:opacity-90">
            <MessageCircle className="w-4 h-4" />
            {t("customJersey.askFirst.whatsapp")}
          </a>
          <a href={`tel:${c.phone}`} className={link}>
            <Phone className="w-4 h-4" />
            {t("customJersey.askFirst.call", { phone: c.phoneShown })}
          </a>
          <a href={`mailto:${c.email}`} className={link}>
            <Mail className="w-4 h-4" />
            {t("customJersey.askFirst.email")} · <span className="font-normal truncate">{c.email}</span>
          </a>
          {SOCIAL_LINKS.map((s) => (
            <a key={s.name} href={s.href} target="_blank" rel="noopener noreferrer" className={link}>
              <ExternalLink className="w-4 h-4" />
              {s.name}
            </a>
          ))}
        </div>
        <button type="button" onClick={onClose} className="sp-btn sp-bat h-11 mt-1 font-display uppercase tracking-wider text-sm font-bold">
          {t("customJersey.askFirst.ok")}
        </button>
      </DialogContent>
    </Dialog>
  );
}
