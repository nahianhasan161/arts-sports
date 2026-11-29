"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ScanSearch } from "lucide-react";
import { useT } from "@/i18n/client";
import { api } from "@/components/admin/pos/api";

/**
 * Product form: how this product's stock is tracked (20261129100000).
 * Lots are always on (every supplier purchase = a lot); "number every piece"
 * gives each piece its own number and label. Saved straight away (not with
 * the form), so it only shows for a saved product.
 */
export function StockTracking({ productId }: { productId?: string | null }) {
  const { t } = useT();
  const pathname = usePathname();
  const base = pathname.startsWith("/admin/offline") ? "/admin/offline" : "/admin/online";
  const [on, setOn] = useState<boolean | null>(null);
  const [ready, setReady] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (!productId) return;
    void api<{ track_units: boolean; ready: boolean }>(`/api/admin/products/${productId}/track-units`).then((res) => {
      if (!res.ok) return;
      setOn(res.data.track_units);
      setReady(res.data.ready);
    });
  }, [productId]);

  const choose = async (next: boolean) => {
    if (!productId || next === on) return;
    setBusy(true);
    const res = await api<{ made: number }>(`/api/admin/products/${productId}/track-units`, { on: next });
    setBusy(false);
    if (!res.ok) return setMessage({ ok: false, text: res.error });
    setOn(next);
    setMessage({ ok: true, text: next ? t("shop.trace.trackMade", { n: res.data.made }) : t("shop.trace.trackOff") });
  };

  const option = (value: boolean, title: string, hint: string) => (
    <label className={`flex items-start gap-2 rounded-lg border p-2.5 cursor-pointer ${on === value ? "border-primary bg-primary/5" : "border-border-light"}`}>
      <input type="radio" className="mt-1" checked={on === value} disabled={busy || !productId || !ready} onChange={() => void choose(value)} />
      <span>
        <span className="block text-sm font-medium text-on-surface">{title}</span>
        <span className="block text-[11px] text-text-muted">{hint}</span>
      </span>
    </label>
  );

  return (
    <div className="sm:col-span-2 rounded-lg border border-border-light p-3 flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-semibold text-on-surface">{t("shop.tracking.title")}</p>
        {productId && (
          <Link href={`${base}/trace?q=${encodeURIComponent(`product:${productId}`)}`} className="text-xs text-primary underline inline-flex items-center gap-1">
            <ScanSearch className="w-3.5 h-3.5" /> {t("shop.tracking.open")}
          </Link>
        )}
      </div>
      {!productId ? (
        <p className="text-[11px] text-text-muted">{t("shop.tracking.saveFirst")}</p>
      ) : !ready ? (
        <p className="text-[11px] text-text-muted">{t("shop.trace.notReady")}</p>
      ) : (
        <div className="grid sm:grid-cols-2 gap-2">
          {option(false, t("shop.tracking.lots"), t("shop.tracking.lotsHint"))}
          {option(true, t("shop.trace.trackOn"), t("shop.trace.trackHint"))}
        </div>
      )}
      {message && <p className={`text-xs ${message.ok ? "text-emerald-600" : "text-badge-discount"}`}>{message.text}</p>}
    </div>
  );
}
