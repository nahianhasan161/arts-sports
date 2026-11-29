"use client";

import { Coins } from "lucide-react";
import { useT } from "@/i18n/client";
import { taka } from "@/lib/pos/types";
import { pointsValue, type LoyaltyRules } from "@/lib/loyalty";

/**
 * Loyalty points on the payment screen: the customer's balance and one tap to
 * spend as many as the bill allows (or none). The sale function checks it again.
 */
export function PointsPanel({
  balance,
  max,
  used,
  off,
  rules,
  onUse,
}: {
  balance: number;
  /** Most points usable on this bill (0 when below the minimum). */
  max: number;
  used: number;
  off: number;
  rules: LoyaltyRules;
  onUse: (points: number) => void;
}) {
  const { t } = useT();
  return (
    <div className="rounded-xl border border-border-light bg-surface-card p-3 flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <Coins className="w-4 h-4 text-accent-gold flex-shrink-0" />
        <span className="text-xs font-semibold text-text-muted">{t("shop.points.title")}</span>
        <span className="ml-auto text-sm font-bold text-on-surface tabular-nums">{t("shop.points.balance", { points: balance })}</span>
      </div>
      {used > 0 ? (
        <>
          <p className="text-sm font-semibold text-emerald-700 dark:text-emerald-400">{t("shop.points.used", { points: used, amount: taka(off) })}</p>
          <button type="button" onClick={() => onUse(0)} className="h-9 rounded-lg border border-border-light text-sm font-semibold text-on-surface hover:border-accent-gold">
            {t("shop.points.useNone")}
          </button>
        </>
      ) : max > 0 ? (
        <button type="button" onClick={() => onUse(max)} className="h-10 rounded-lg bg-accent-gold/15 border border-accent-gold text-sm font-bold text-primary hover:bg-accent-gold/25">
          {t("shop.points.useMax", { points: max, amount: taka(pointsValue(max, rules)) })}
        </button>
      ) : (
        <p className="text-xs text-text-muted">
          {balance < rules.min_redeem ? t("shop.points.notEnough", { min: rules.min_redeem }) : t("shop.points.overBill", { percent: rules.max_redeem_percent })}
        </p>
      )}
    </div>
  );
}
