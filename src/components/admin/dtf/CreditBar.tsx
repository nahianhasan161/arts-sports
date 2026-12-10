"use client";

import { Coins } from "lucide-react";
import { useT } from "@/i18n/client";
import { creditsLeft } from "@/lib/ai/credits";
import type { ImageAiInfo } from "@/lib/ai/image-models";

/** Today's free AI credits: how many are left, out of how many, and when they come back. */
export function CreditBar({ info }: { info: ImageAiInfo | null }) {
  const { t, locale } = useT();
  if (!info || info.free.total <= 0) return null;
  const num = (n: number) => new Intl.NumberFormat(locale === "bn" ? "bn-BD" : "en-US", { maximumFractionDigits: 2 }).format(n);
  const left = creditsLeft(info.free.left);
  const total = creditsLeft(info.free.total);
  const share = Math.min(100, (left / total) * 100);
  const tone = share <= 10 ? "bg-red-500" : share <= 30 ? "bg-amber-500" : "bg-primary";
  return (
    <div className="max-w-xl rounded-lg border border-border-light bg-surface-card px-3 py-2.5">
      <div className="flex flex-wrap items-baseline gap-x-2">
        <Coins className="h-4 w-4 self-center text-gold-ink" />
        <span className="text-sm font-semibold text-on-surface">{t("admin.dtf.ai.credits")}</span>
        <span className="ml-auto text-sm tabular-nums text-on-surface">{t("admin.dtf.ai.creditsLeft", { n: num(left), total: num(total) })}</span>
      </div>
      <div className="mt-2 h-2 overflow-hidden rounded-full bg-surface-subtle" role="meter" aria-label={t("admin.dtf.ai.credits")} aria-valuenow={left} aria-valuemin={0} aria-valuemax={total}>
        <div className={`h-full rounded-full ${tone}`} style={{ width: `${share}%` }} />
      </div>
      <p className="mt-1.5 text-xs text-text-muted">
        {t("admin.dtf.ai.creditsHint")}
        {info.spentUsd > 0 && <> {t("admin.usage.paidToday", { usd: num(info.spentUsd) })}</>}
      </p>
    </div>
  );
}
