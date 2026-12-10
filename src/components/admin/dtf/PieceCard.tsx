"use client";

import { ChevronLeft, ChevronRight, Crop, Download, Loader2, RefreshCw, Sparkles } from "lucide-react";
import { useT } from "@/i18n/client";
import { btnGhost, field } from "@/components/admin/pos/api";
import type { Version } from "./JerseyStudio";
import { MAX_CM, MIN_CM, type SizeText } from "./piece-size";

/** One piece of the jersey: where it comes from, its size, and what the AI drew. */
export function PieceCard(p: {
  name: string;
  on: boolean;
  onToggle: (on: boolean) => void;
  /** match = not in a photo, made up to go with the front. */
  source: "photo" | "match";
  choosing: boolean;
  onBox: () => void;
  onClearBox: () => void;
  size: SizeText;
  onSize: (side: "width" | "height", text: string) => void;
  /** Empty when the size is not usable. */
  sizeLine: string;
  shape: number;
  versions: Version[];
  at: number;
  onVersion: (at: number) => void;
  matched: boolean;
  mirror: boolean;
  error: string;
  working: boolean;
  disabled: boolean;
  canDraw: boolean;
  onDraw: () => void;
  onSave: () => void;
}) {
  const { t, locale } = useT();
  const num = (n: number) => new Intl.NumberFormat(locale === "bn" ? "bn-BD" : "en-US").format(n);
  const v = p.versions[p.at];
  const side = (key: "width" | "height", label: string) => (
    <label className="flex items-center gap-1.5 text-xs text-text-muted">
      {label}
      <input type="number" inputMode="decimal" min={MIN_CM} max={MAX_CM} value={p.size[key]} disabled={p.disabled} onChange={(e) => p.onSize(key, e.target.value)} className={`${field} !w-[4.5rem] !py-1.5 tabular-nums`} />
    </label>
  );
  return (
    <div className={`rounded-lg border border-border-light p-3 space-y-2.5 ${p.on ? "" : "opacity-60"}`}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <label className="mr-auto flex items-center gap-2 text-sm font-semibold text-on-surface">
          <input type="checkbox" checked={p.on} disabled={p.disabled} onChange={(e) => p.onToggle(e.target.checked)} className="h-4 w-4" />
          {p.name}
        </label>
        {side("width", t("admin.dtf.pieceW"))}
        {side("height", t("admin.dtf.pieceH"))}
      </div>
      {p.on && (
        <>
          <p className={`text-xs tabular-nums ${p.sizeLine ? "text-text-muted" : "text-red-600 dark:text-red-400"}`}>{p.sizeLine || t("admin.dtf.pieceBad", { min: num(MIN_CM), max: num(MAX_CM) })}</p>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className={`rounded-full px-2 py-1 font-semibold ${p.source === "photo" ? "bg-sky-500/15 text-sky-800 dark:text-sky-300" : "bg-amber-500/15 text-amber-800 dark:text-amber-300"}`}>
              {t(p.source === "photo" ? "admin.dtf.jersey.fromPhoto" : "admin.dtf.jersey.fromMatch")}
            </span>
            <button type="button" aria-pressed={p.choosing} disabled={p.disabled} onClick={p.onBox} className={`inline-flex items-center gap-1 font-semibold underline disabled:opacity-50 ${p.choosing ? "text-on-surface" : "text-gold-ink"}`}>
              <Crop className="h-3.5 w-3.5" />
              {t(p.source === "photo" ? "admin.dtf.jersey.fixBox" : "admin.dtf.jersey.addBox")}
            </button>
            {p.source === "photo" && (
              <button type="button" disabled={p.disabled} onClick={p.onClearBox} className="font-semibold text-gold-ink underline disabled:opacity-50">
                {t("admin.dtf.jersey.clearBox")}
              </button>
            )}
          </div>
          {p.error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{p.error}</p>}
          {(v || p.working) && (
            <div className="relative flex min-h-[120px] items-center justify-center overflow-hidden rounded-lg bg-surface-subtle p-2">
              {v && (
                // eslint-disable-next-line @next/next/no-img-element -- made just now, not stored
                <img
                  src={p.matched ? v.matchedUrl : v.rawUrl}
                  alt={p.name}
                  className={`block max-w-full object-cover ${p.mirror ? "-scale-x-100" : ""}`}
                  style={{ aspectRatio: `${p.shape}`, width: `min(100%, calc(38vh * ${p.shape}))` }}
                />
              )}
              {p.working && (
                <span role="status" className="absolute inset-0 flex items-center justify-center gap-2 bg-surface-card/60 text-sm font-semibold text-on-surface">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  {t("admin.dtf.drawing")}
                </span>
              )}
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2">
            {p.versions.length > 1 && (
              <span className="inline-flex items-center gap-1 text-xs tabular-nums text-text-muted">
                <button type="button" aria-label={t("admin.dtf.jersey.prev")} className="p-1.5 disabled:opacity-40" disabled={p.at === 0} onClick={() => p.onVersion(p.at - 1)}><ChevronLeft className="h-4 w-4" /></button>
                {num(p.at + 1)} / {num(p.versions.length)}
                <button type="button" aria-label={t("admin.dtf.jersey.next")} className="p-1.5 disabled:opacity-40" disabled={p.at === p.versions.length - 1} onClick={() => p.onVersion(p.at + 1)}><ChevronRight className="h-4 w-4" /></button>
              </span>
            )}
            {v?.from === "flip" && <span className="text-xs text-text-muted">{t("admin.dtf.jersey.flipped")}</span>}
            <span className="ml-auto flex gap-2">
              <button type="button" className={btnGhost} disabled={p.disabled || !p.canDraw} onClick={p.onDraw}>
                {v ? <RefreshCw className="h-4 w-4" /> : <Sparkles className="h-4 w-4" />}
                {t(v ? "admin.dtf.again" : "admin.dtf.jersey.drawOne")}
              </button>
              {v && (
                <button type="button" className={btnGhost} disabled={p.disabled || !p.sizeLine} onClick={p.onSave}>
                  <Download className="h-4 w-4" />
                  PNG
                </button>
              )}
            </span>
          </div>
        </>
      )}
    </div>
  );
}
