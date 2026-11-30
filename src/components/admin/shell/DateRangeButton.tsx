"use client";

import { useState } from "react";
import { CalendarDays, Check, ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { useT } from "@/i18n/client";
import { dhakaDay, periodDays, shiftDays } from "@/components/admin/filters/period";
import { usePopover } from "./Menu";

/**
 * One button for the date window (Odoo style): "📅 Last 30 days ▾" with ‹ › to step
 * a window of the same length. Days are Dhaka calendar days, both ends included;
 * "" on both ends = any date.
 */
export type RangePreset = "today" | "yesterday" | "7d" | "30d" | "90d" | "month" | "lastMonth" | "year" | "all";
const GROUPS: RangePreset[][] = [["today", "yesterday"], ["7d", "30d", "90d"], ["month", "lastMonth"], ["year"], ["all"]];

export function presetDays(p: RangePreset): { from: string; to: string } {
  const today = dhakaDay();
  switch (p) {
    case "90d":
      return { from: dhakaDay(-89), to: today };
    case "lastMonth": {
      const y = Number(today.slice(0, 4));
      const m = Number(today.slice(5, 7)); // 1..12, this month
      const first = new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 10);
      const last = new Date(Date.UTC(y, m - 1, 0)).toISOString().slice(0, 10);
      return { from: first, to: last };
    }
    case "year":
      return { from: `${today.slice(0, 4)}-01-01`, to: today };
    default:
      return periodDays(p);
  }
}

export function matchPreset(from: string, to: string): RangePreset | null {
  for (const g of GROUPS) for (const p of g) {
    const d = presetDays(p);
    if (d.from === from && d.to === to) return p;
  }
  return null;
}

export function useDayLabel() {
  const { locale } = useT();
  return (d: string, withYear = false) =>
    new Date(`${d}T00:00:00Z`).toLocaleDateString(locale === "bn" ? "bn-BD" : "en-GB", { day: "numeric", month: "short", ...(withYear ? { year: "numeric" } : {}), timeZone: "UTC" });
}

export function DateRangeButton({ from, to, onChange }: { from: string; to: string; onChange: (from: string, to: string) => void }) {
  const { t } = useT();
  const { open: popOpen, ref: popRef, toggle: popToggle, close: popClose } = usePopover();
  const day = useDayLabel();
  const [custom, setCustom] = useState({ from, to });
  const active = matchPreset(from, to);
  const today = dhakaDay();
  const canShift = Boolean(from && to);
  const laterBlocked = !canShift || to >= today;

  const span = (d: { from: string; to: string }) => (!d.from ? "" : d.from === d.to ? day(d.from) : `${day(d.from)} – ${day(d.to)}`);
  const label = active ? t(`admin.kit.range.${active}`) : from || to ? span({ from: from || to, to: to || from }) : t("admin.kit.range.all");

  return (
    <div ref={popRef} className="relative inline-flex items-center rounded-lg border border-border-light bg-surface-card">
      <button type="button" disabled={!canShift} onClick={() => { const r = shiftDays(from, to, -1); onChange(r.from, r.to); }} aria-label={t("admin.kit.earlier")} title={t("admin.kit.earlier")} className="h-9 w-8 inline-flex items-center justify-center text-on-surface-variant hover:bg-surface-subtle rounded-l-lg disabled:opacity-30">
        <ChevronLeft className="w-4 h-4" />
      </button>
      <button
        type="button"
        onClick={() => {
          setCustom({ from, to });
          popToggle();
        }}
        aria-expanded={popOpen}
        className="h-9 px-2.5 inline-flex items-center gap-1.5 text-sm font-semibold text-on-surface border-x border-border-light hover:bg-surface-subtle whitespace-nowrap"
      >
        <CalendarDays className="w-4 h-4 text-text-muted" />
        {label}
        <ChevronDown className={`w-3.5 h-3.5 text-text-muted transition-transform ${popOpen ? "rotate-180" : ""}`} />
      </button>
      <button type="button" disabled={laterBlocked} onClick={() => { const r = shiftDays(from, to, 1); onChange(r.from, r.to); }} aria-label={t("admin.kit.later")} title={t("admin.kit.later")} className="h-9 w-8 inline-flex items-center justify-center text-on-surface-variant hover:bg-surface-subtle rounded-r-lg disabled:opacity-30">
        <ChevronRight className="w-4 h-4" />
      </button>

      {popOpen && (
        <div className="absolute right-0 top-full mt-1 z-50 w-[18rem] rounded-xl border border-border-light bg-surface-card shadow-xl p-1">
          {GROUPS.map((g, gi) => (
            <div key={gi} className={gi ? "border-t border-border-light mt-1 pt-1" : ""}>
              {g.map((p) => {
                const d = presetDays(p);
                return (
                  <button
                    key={p}
                    type="button"
                    onClick={() => {
                      onChange(d.from, d.to);
                      popClose();
                    }}
                    className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-md text-sm hover:bg-surface-subtle"
                  >
                    <span className="w-4 shrink-0">{active === p && <Check className="w-4 h-4 text-gold-ink" />}</span>
                    <span className={`flex-1 text-left ${active === p ? "font-semibold text-on-surface" : "text-on-surface-variant"}`}>{t(`admin.kit.range.${p}`)}</span>
                    <span className="text-[11px] text-text-muted tabular-nums">{span(d)}</span>
                  </button>
                );
              })}
            </div>
          ))}
          <form
            className="border-t border-border-light mt-1 p-2 flex flex-col gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              const f = custom.from || custom.to;
              const tt = custom.to || custom.from;
              onChange(f && tt && f > tt ? tt : f, f && tt && f > tt ? f : tt);
              popClose();
            }}
          >
            <p className="text-xs font-semibold text-text-muted">{t("admin.kit.range.custom")}</p>
            <div className="flex items-center gap-1.5">
              <input type="date" value={custom.from} max={today} onChange={(e) => setCustom((c) => ({ ...c, from: e.target.value }))} aria-label={t("shop.filters.from")} className="flex-1 min-w-0 px-2 py-1.5 text-sm bg-surface-subtle rounded border border-border-light" />
              <span className="text-text-muted text-xs">–</span>
              <input type="date" value={custom.to} max={today} onChange={(e) => setCustom((c) => ({ ...c, to: e.target.value }))} aria-label={t("shop.filters.to")} className="flex-1 min-w-0 px-2 py-1.5 text-sm bg-surface-subtle rounded border border-border-light" />
            </div>
            <button type="submit" disabled={!custom.from && !custom.to} className="h-8 rounded-lg bg-primary text-primary-foreground text-sm font-semibold disabled:opacity-40">
              {t("admin.kit.apply")}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
