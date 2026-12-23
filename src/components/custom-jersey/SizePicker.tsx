"use client";

import { useState } from "react";
import { Minus, Ruler } from "lucide-react";
import { useT } from "@/i18n/client";
import { BOYS_CHART_SIZES, MEN_CHART } from "@/lib/custom-jersey/size-chart";
import { CUSTOM_SIZE, type Fit, type RosterRow, type Sleeve } from "@/lib/custom-jersey/types";

/** How many of each size, keyed "men|M" / "boys|5-6". */
export type SizeCounts = Record<string, number>;

export const sizedPieces = (counts: SizeCounts) => Object.values(counts).reduce((s, n) => s + n, 0);

/** Fewer pieces than sizes picked: takes the last picked sizes off again. */
export function trimSizes(counts: SizeCounts, pieces: number): SizeCounts {
  let over = sizedPieces(counts) - pieces;
  if (over <= 0) return counts;
  const next = { ...counts };
  for (const key of Object.keys(next).reverse()) {
    const take = Math.min(over, next[key]);
    next[key] -= take;
    over -= take;
    if (next[key] === 0) delete next[key];
    if (over === 0) break;
  }
  return next;
}

/** One team-list row per jersey, without name or number. `own` more rows ask for the customer's own measurements. */
export function sizeRows(counts: SizeCounts, sleeve: Sleeve, own = 0): RosterRow[] {
  const row = (size: string, fit: Fit): RosterRow => ({ player_name: "", player_number: "", size, sleeve, fit });
  return [
    ...Object.entries(counts).flatMap(([key, n]) => {
      const [fit, size] = key.split("|");
      return Array.from({ length: n }, () => row(size, fit === "boys" ? "boys" : "men"));
    }),
    ...Array.from({ length: own }, () => row(CUSTOM_SIZE, "men")),
  ];
}

/** "M × 2, Boys 5-6 × 1" */
export const sizeText = (counts: SizeCounts) =>
  Object.entries(counts).map(([key, n]) => `${key.replace("men|", "").replace("boys|", "Boys ")} × ${n}`).join(", ");

/** The size of every jersey, by tapping: one tap = one piece. For one jersey a tap changes the size. */
export function SizePicker({
  counts,
  pieces,
  later,
  onChange,
  onLater,
  onOwnSize,
}: {
  counts: SizeCounts;
  pieces: number;
  /** "I will tell the size later" is ticked. */
  later: boolean;
  onChange: (counts: SizeCounts, pieces: number) => void;
  onLater: (v: boolean) => void;
  onOwnSize: () => void;
}) {
  const { t, locale } = useT();
  const num = (n: number) => new Intl.NumberFormat(locale === "bn" ? "bn-BD" : "en-IN").format(n);
  const [boys, setBoys] = useState(() => Object.keys(counts).some((k) => k.startsWith("boys|")));
  const sized = sizedPieces(counts);
  const left = Math.max(0, pieces - sized);

  const add = (key: string) => {
    if (later) onLater(false);
    if (pieces === 1) return onChange({ [key]: 1 }, 1);
    onChange({ ...counts, [key]: (counts[key] ?? 0) + 1 }, Math.max(pieces, sized + 1));
  };
  const remove = (key: string) => {
    const next = { ...counts, [key]: (counts[key] ?? 0) - 1 };
    if (next[key] <= 0) delete next[key];
    onChange(next, pieces);
  };

  const chips = (fit: Fit, sizes: readonly string[]) => (
    <div className="flex flex-wrap gap-2">
      {sizes.map((size) => {
        const key = `${fit}|${size}`;
        const n = counts[key] ?? 0;
        return (
          <span key={key} className="inline-flex items-center gap-1">
            <button
              type="button"
              onClick={() => add(key)}
              aria-pressed={n > 0}
              className={`sp-chip ${n > 0 ? "sp-on" : ""} h-11 min-w-12 justify-center text-sm font-bold inline-flex items-center gap-1.5`}
            >
              {size}
              {n > 0 && pieces > 1 && <span className="tabular-nums">× {num(n)}</span>}
            </button>
            {n > 0 && pieces > 1 && (
              <button
                type="button"
                onClick={() => remove(key)}
                aria-label={t("customJersey.sizes.less", { size })}
                className="h-11 w-9 inline-flex items-center justify-center rounded-full border border-border-light bg-surface-card text-on-surface-variant"
              >
                <Minus className="w-4 h-4" />
              </button>
            )}
          </span>
        );
      })}
    </div>
  );

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h3 className="text-sm font-bold text-on-surface">{t(pieces === 1 ? "customJersey.sizes.titleOne" : "customJersey.sizes.title")}</h3>
        {pieces > 1 && !later && (
          <span className={`text-xs font-semibold ${left > 0 ? "text-amber-700 dark:text-amber-400" : "text-emerald-700 dark:text-emerald-400"}`} aria-live="polite">
            {left > 0 ? t("customJersey.sizes.left", { n: num(left) }) : t("customJersey.sizes.allSet")}
          </span>
        )}
      </div>
      {pieces > 1 && <p className="-mt-2 text-xs text-text-muted">{t("customJersey.sizes.tap")}</p>}
      {chips("men", MEN_CHART.map((s) => s.label))}
      {boys && (
        <div className="flex flex-col gap-2">
          <p className="text-xs text-text-muted">{t("customJersey.sizes.boysHint")}</p>
          {chips("boys", BOYS_CHART_SIZES)}
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {!boys && (
          <button type="button" onClick={() => setBoys(true)} className="sp-chip h-10 text-sm font-semibold inline-flex items-center gap-1.5">
            {t("customJersey.sizes.boys")}
          </button>
        )}
        <button type="button" onClick={onOwnSize} className="sp-chip h-10 text-sm font-semibold inline-flex items-center gap-1.5">
          <Ruler className="w-4 h-4" /> {t("customJersey.sizes.own")}
        </button>
      </div>
      <label className="flex min-h-11 items-center gap-2.5 text-sm text-on-surface-variant cursor-pointer">
        <input type="checkbox" className="w-5 h-5 shrink-0 accent-[rgb(var(--c-accent-gold))]" checked={later} onChange={(e) => onLater(e.target.checked)} />
        <span>{t("customJersey.sizes.later")}</span>
      </label>
    </div>
  );
}
