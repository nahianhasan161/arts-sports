"use client";

import { TrendingDown, Trophy } from "lucide-react";
import { formatMoney } from "@/i18n";
import { useT } from "@/i18n/client";

/** What an order of `pieces` costs with the picks made so far. */
export interface LadderStep {
  pieces: number;
  perPiece: number;
  total: number;
}

/** The step an order of this many pieces is on, and the next cheaper one. */
export function ladderAt(steps: LadderStep[], pieces: number): { current: number; next: LadderStep | null; lowest: LadderStep | null } {
  const current = steps.reduce((at, s, i) => (pieces >= s.pieces ? i : at), 0);
  const now = steps[current]?.perPiece ?? 0;
  const next = steps.slice(current + 1).find((s) => s.perPiece < now) ?? null;
  const last = steps.at(-1) ?? null;
  return { current, next, lowest: last && next ? last : null };
}

/**
 * The price per piece at every quantity, so customers see what ordering more
 * saves them. `onPick` sets the quantity; without it (a team list counts the
 * pieces) the steps are only shown. `now` is the order as it stands.
 */
export function PriceLadder({ steps, now, onPick }: { steps: LadderStep[]; now: LadderStep; onPick?: (pieces: number) => void }) {
  const { t, locale } = useT();
  const money = (n: number) => formatMoney(n, locale);
  const num = (n: number) => new Intl.NumberFormat(locale === "bn" ? "bn-BD" : "en-IN").format(n);
  const { current, next, lowest } = ladderAt(steps, now.pieces);
  const saved = steps[0].perPiece * now.pieces - now.total;
  const extra = lowest ? lowest.total - now.total : 0;

  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-border-light bg-surface-subtle p-3.5 sm:p-4">
      <div className="flex items-start gap-2.5">
        <TrendingDown className="w-5 h-5 shrink-0 text-emerald-700 dark:text-emerald-400" aria-hidden />
        <div className="min-w-0">
          <h3 className="text-sm font-bold text-on-surface">{t("customJersey.quantity.ladderTitle")}</h3>
          <p className="text-xs text-text-muted">{t("customJersey.quantity.ladderHint")}</p>
        </div>
      </div>

      <ol className="grid grid-cols-5 xl:grid-cols-10 gap-1.5">
        {steps.map((s, i) => {
          const on = i === current;
          const last = i === steps.length - 1;
          const Tag = onPick ? "button" : "div";
          return (
            <li key={s.pieces}>
              <Tag
                {...(onPick ? { type: "button" as const, onClick: () => onPick(s.pieces), "aria-pressed": on } : { "aria-current": on || undefined })}
                className={`w-full h-full min-h-14 flex flex-col items-center justify-center rounded-xl border px-0.5 py-1.5 text-center transition-colors ${
                  on
                    ? "border-accent-gold bg-accent-gold-soft ring-2 ring-accent-gold/30"
                    : last
                      ? "border-emerald-600/50 bg-emerald-600/10"
                      : "border-border-light bg-surface-card"
                } ${onPick && !on ? "hover:border-on-surface-variant/40" : ""}`}
              >
                <span className="text-xs text-text-muted whitespace-nowrap">{t("customJersey.quantity.piecesShort", { n: `${num(s.pieces)}${last ? "+" : ""}` })}</span>
                <span className={`text-sm font-bold tabular-nums ${last ? "text-emerald-700 dark:text-emerald-400" : "text-on-surface"}`}>{money(s.perPiece)}</span>
              </Tag>
            </li>
          );
        })}
      </ol>

      <div aria-live="polite" className="text-sm text-on-surface">
        {next && lowest ? (
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2.5">
            <p className="min-w-0 flex-1 basis-60">
              <strong className="block">{t("customJersey.quantity.nextStep", { more: num(next.pieces - now.pieces), price: money(next.perPiece), now: money(now.perPiece) })}</strong>
              {lowest.pieces > next.pieces && extra > 0 && (
                <span className="block text-on-surface-variant mt-0.5">
                  {t("customJersey.quantity.lowestDeal", { n: num(lowest.pieces), price: money(lowest.perPiece), more: num(lowest.pieces - now.pieces), extra: money(extra) })}
                </span>
              )}
            </p>
            {onPick && (
              <button type="button" onClick={() => onPick(lowest.pieces)} className="sp-btn sp-racket shrink-0 h-10 text-xs font-bold">
                {t("customJersey.quantity.makeIt", { n: num(lowest.pieces) })}
              </button>
            )}
          </div>
        ) : (
          <p className="flex items-start gap-2">
            <Trophy className="w-4 h-4 shrink-0 mt-0.5 text-gold-ink" aria-hidden />
            <span>
              <strong className="block">{t("customJersey.quantity.atLowest", { price: money(now.perPiece) })}</strong>
              {saved > 0 && <span className="block text-on-surface-variant mt-0.5">{t("customJersey.quantity.saved", { amount: money(saved) })}</span>}
            </span>
          </p>
        )}
      </div>
    </div>
  );
}
