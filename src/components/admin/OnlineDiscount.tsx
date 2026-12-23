"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, Check, Loader2, Percent } from "lucide-react";
import { useT } from "@/i18n/client";
import { formatMoney } from "@/i18n";
import { api } from "@/components/admin/pos/api";

const EXAMPLE = 1000;
const QUICK = [0, 5, 10, 15, 20];

/**
 * "Website discount" card: one % off the shop price on the whole website
 * (SQL 20261224120000). The register keeps the shop price. Hidden for staff
 * who cannot change settings. API: /api/admin/settings.
 */
export function OnlineDiscount() {
  const { t, locale } = useT();
  const [saved, setSaved] = useState<number | null>(null);
  const [text, setText] = useState("");
  const [limits, setLimits] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const load = useCallback(async () => {
    const res = await api<{ settings: Record<string, string>; cost_limits?: number[] }>("/api/admin/settings");
    if (!res.ok) return;
    const now = Number(res.data.settings.online_discount_percent ?? 0) || 0;
    setSaved(now);
    setText(String(now));
    setLimits(res.data.cost_limits ?? []);
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- first load
    void load();
  }, [load]);

  if (saved === null) return null;

  const value = text.trim() === "" ? NaN : Number(text);
  const valid = Number.isFinite(value) && value >= 0 && value <= 90;
  const belowCost = valid && value > 0 ? limits.filter((x) => value > x).length : 0;

  const save = async () => {
    setBusy(true);
    setError(null);
    setDone(false);
    const res = await api("/api/admin/settings", { online_discount_percent: value }, "PUT");
    setBusy(false);
    if (!res.ok) return setError(res.error);
    setSaved(value);
    setDone(true);
  };

  return (
    <div className="rounded-2xl border border-border-light bg-surface-card p-4 flex flex-col gap-3">
      <div className="flex items-start gap-3">
        <Percent className="h-5 w-5 text-primary shrink-0 mt-0.5" />
        <div className="min-w-0">
          <p className="text-sm font-bold text-on-surface">
            {t("admin.onlineDiscount.title")}
            <span className={`ml-2 rounded-full px-2 py-0.5 text-xs font-semibold ${saved > 0 ? "bg-green-600/15 text-green-700 dark:text-green-400" : "bg-surface-subtle text-text-muted"}`}>
              {saved > 0 ? t("admin.onlineDiscount.on", { n: saved }) : t("admin.onlineDiscount.off")}
            </span>
          </p>
          <p className="text-xs text-text-muted mt-0.5">{t("admin.onlineDiscount.desc")}</p>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {QUICK.map((n) => (
          <button
            key={n}
            type="button"
            aria-pressed={value === n}
            onClick={() => { setText(String(n)); setDone(false); }}
            className={`h-10 min-w-12 px-3 rounded-lg border text-sm font-semibold ${value === n ? "border-primary bg-primary text-primary-foreground" : "border-border-light text-on-surface hover:bg-surface-subtle"}`}
          >
            {n === 0 ? t("admin.onlineDiscount.none") : `${n}%`}
          </button>
        ))}
        <label className="relative">
          <input
            type="number"
            inputMode="decimal"
            min={0}
            max={90}
            value={text}
            onChange={(e) => { setText(e.target.value); setDone(false); }}
            aria-label={t("admin.onlineDiscount.title")}
            className="h-10 w-24 pl-3 pr-7 rounded-lg border border-border-light bg-surface-card text-sm text-on-surface"
          />
          <span className="absolute right-3 top-1/2 -translate-y-1/2 text-sm text-text-muted pointer-events-none">%</span>
        </label>
        <button
          type="button"
          onClick={() => void save()}
          disabled={busy || !valid || value === saved}
          className="h-10 px-4 rounded-lg bg-primary text-primary-foreground text-sm font-semibold inline-flex items-center gap-2 disabled:opacity-60"
        >
          {busy && <Loader2 className="h-4 w-4 animate-spin" />}
          {t("admin.onlineDiscount.save")}
        </button>
      </div>
      {valid && value > 0 && (
        <p className="text-xs text-on-surface">
          {t("admin.onlineDiscount.example", { shop: formatMoney(EXAMPLE, locale), site: formatMoney(Math.round(EXAMPLE * (1 - value / 100)), locale) })}
        </p>
      )}
      {!valid && <p className="text-xs text-badge-discount">{t("admin.onlineDiscount.range")}</p>}
      {belowCost > 0 && (
        <p className="text-xs text-badge-discount flex items-center gap-1.5">
          <AlertTriangle className="h-4 w-4 shrink-0" /> {t("admin.onlineDiscount.belowCost", { n: belowCost })}
        </p>
      )}
      {done && (
        <p className="text-xs text-green-700 dark:text-green-400 flex items-center gap-1.5">
          <Check className="h-4 w-4 shrink-0" /> {t("admin.onlineDiscount.done")}
        </p>
      )}
      {error && <p className="text-xs text-badge-discount">{error}</p>}
    </div>
  );
}
