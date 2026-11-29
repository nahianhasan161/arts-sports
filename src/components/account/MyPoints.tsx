"use client";

import { useEffect, useState } from "react";
import { Coins } from "lucide-react";
import { useAuth } from "@/components/auth/AuthProvider";
import { useT } from "@/i18n/client";
import { pointsValue, type LoyaltyRules } from "@/lib/loyalty";
import type { MessageKey } from "@/i18n";

interface Move {
  id: string;
  points: number;
  kind: string;
  source: string;
  source_id: string | null;
  note: string | null;
  created_at: string;
}

interface PointsData {
  rules: LoyaltyRules | null;
  balance: number;
  moves: Move[];
}

const taka = (n: number) => `৳${Math.round(n).toLocaleString("en-IN")}`;

/** Account card: points balance, how they work, and the latest moves. Hidden when points are off. */
export function MyPoints() {
  const { user } = useAuth();
  const { t, locale } = useT();
  const [data, setData] = useState<PointsData | null>(null);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    fetch("/api/account/points")
      .then((r) => (r.ok ? r.json() : null))
      .then((d: PointsData | null) => !cancelled && setData(d))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [user]);

  if (!data?.rules?.enabled) return null;
  const { rules, balance, moves } = data;
  const date = (iso: string) => new Date(iso).toLocaleDateString(locale === "bn" ? "bn-BD" : "en-GB", { day: "numeric", month: "short", year: "numeric" });
  const ref = (m: Move) => {
    const id = m.source === "pos_sale" || m.source === "custom_order" ? m.note?.split(" ")[0] ?? "" : m.source_id ?? "";
    return t(`buy.points.src_${m.source}` as MessageKey, { id });
  };

  return (
    <div className="bg-surface-card border border-border-light rounded-xl p-space-lg shadow-sm">
      <div className="flex items-center gap-3 mb-space-base pb-space-base border-b border-border-light">
        <span className="w-10 h-10 rounded-full bg-accent-gold/15 text-gold-ink flex items-center justify-center flex-shrink-0">
          <Coins className="w-5 h-5" />
        </span>
        <div className="flex-1 min-w-0">
          <h2 className="font-display text-lg uppercase tracking-wider font-bold text-primary">{t("buy.points.title")}</h2>
          <p className="text-xs text-text-muted">{t("buy.points.worth", { amount: taka(pointsValue(balance, rules)) })}</p>
        </div>
        <p className="text-2xl font-bold text-on-surface tabular-nums">{t("buy.points.balance", { points: balance })}</p>
      </div>
      <p className="text-sm text-text-muted mb-space-base">
        {t("buy.points.howEarn", { per: rules.points_per_100, min: rules.min_redeem, percent: rules.max_redeem_percent })}
      </p>
      {moves.length === 0 ? (
        <p className="text-sm text-text-muted">{t("buy.points.empty")}</p>
      ) : (
        <>
          <h3 className="text-sm font-semibold text-on-surface mb-2">{t("buy.points.history")}</h3>
          <ul className="divide-y divide-border-light">
            {moves.map((m) => (
              <li key={m.id} className="py-2 flex items-center gap-3 text-sm">
                <div className="flex-1 min-w-0">
                  <p className="font-medium text-on-surface">{t(`buy.points.kind_${m.kind}` as MessageKey)}</p>
                  <p className="text-xs text-text-muted truncate">
                    {[ref(m), date(m.created_at)].filter(Boolean).join(" · ")}
                  </p>
                </div>
                <span className={`font-bold tabular-nums ${m.points > 0 ? "text-emerald-700 dark:text-emerald-400" : "text-badge-discount"}`}>
                  {m.points > 0 ? `+${m.points}` : m.points}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
