"use client";

import { useState } from "react";
import { FileText, Loader2, ZoomIn } from "lucide-react";
import { useT } from "@/i18n/client";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";

export interface PreviewItem {
  /** Stays the same while a file uploads and after, so the one being looked at does not change. */
  key: string;
  /** null = no picture to show (PDF, AI, EPS): its name is shown. */
  src: string | null;
  name: string;
  uploading?: boolean;
}

/** The customer's design in the order summary: the whole picture, the others as small ones under it, tap to enlarge. */
export function DesignPreview({ items, selected, onSelect }: { items: PreviewItem[]; selected: string | null; onSelect: (key: string) => void }) {
  const { t } = useT();
  const [open, setOpen] = useState(false);
  const current = items.find((i) => i.key === selected) ?? items[0];
  if (!current) return null;

  return (
    <div className="w-full flex flex-col gap-2.5">
      <div className="relative h-72 rounded-xl overflow-hidden bg-white/10 ring-1 ring-white/20">
        {current.src ? (
          <button type="button" onClick={() => setOpen(true)} aria-label={t("home.cj.summary.zoom")} className="absolute inset-0 w-full h-full cursor-zoom-in">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={current.src} alt={current.name} className="w-full h-full object-contain" />
            <span className="absolute bottom-2 right-2 w-9 h-9 rounded-full bg-black/65 text-white flex items-center justify-center">
              <ZoomIn className="w-4 h-4" />
            </span>
          </button>
        ) : (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-4 text-white/80">
            <FileText className="w-12 h-12" />
            <span className="max-w-full truncate text-sm">{current.name}</span>
          </div>
        )}
        {current.uploading && (
          <span className="absolute top-2 left-2 inline-flex items-center gap-1.5 rounded-full bg-black/65 text-white px-2.5 py-1 text-xs font-semibold">
            <Loader2 className="w-3.5 h-3.5 animate-spin" /> {t("customJersey.upload.uploading")}
          </span>
        )}
      </div>

      {items.length > 1 && (
        <div className="flex gap-2 overflow-x-auto no-scrollbar p-0.5">
          {items.map((i) => (
            <button
              key={i.key}
              type="button"
              onClick={() => onSelect(i.key)}
              aria-label={i.name}
              aria-pressed={i.key === current.key}
              className={`shrink-0 w-12 h-12 rounded-lg overflow-hidden bg-white/10 flex items-center justify-center ring-2 transition ${i.key === current.key ? "ring-accent-gold" : "ring-white/20 hover:ring-white/50"}`}
            >
              {i.src ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={i.src} alt="" className="w-full h-full object-cover" />
              ) : (
                <FileText className="w-5 h-5 text-white/80" />
              )}
            </button>
          ))}
        </div>
      )}

      <Dialog open={open && Boolean(current.src)} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-3xl max-h-[92dvh]">
          <DialogTitle className="font-display font-bold text-lg text-on-surface pr-8 truncate">{current.name}</DialogTitle>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {current.src && <img src={current.src} alt={current.name} className="w-full max-h-[75dvh] object-contain" />}
        </DialogContent>
      </Dialog>
    </div>
  );
}
