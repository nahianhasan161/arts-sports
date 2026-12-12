"use client";

import { useEffect, useState } from "react";
import { Printer } from "lucide-react";
import { useT } from "@/i18n/client";
import { useAddressId } from "@/lib/admin/use-address-id";
import PageSkeleton from "@/components/ui/PageSkeleton";
import { api, btnPrimary } from "@/components/admin/pos/api";
import type { LabelRef } from "@/lib/pos/label-code";
import { LabelSettings, LabelSheet, useLabelOptions, type LabelItem } from "@/components/admin/inventory/LabelSheet";

/**
 * Labels for one supplier purchase: one per piece that came in, each carrying
 * that purchase's lot number (or, for a numbered product, the piece's own
 * number). Same sheets and settings as Stock → Labels (LabelSheet.tsx).
 * Opened from the purchase screen after saving.
 */
interface LotLabel {
  lot_no: number;
  qty: number;
  cost: number | null;
  title: string;
  label: string;
  code: string | null;
  price?: number | null;
  units: number[];
}

export default function PurchaseLabelsPage() {
  const id = useAddressId();
  const { t } = useT();
  const [data, setData] = useState<{ receipt_no: number | null; lots: LotLabel[]; ready: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [options, setOptions] = useLabelOptions();

  useEffect(() => {
    void api<{ receipt_no: number | null; lots: LotLabel[]; ready: boolean }>(`/api/admin/stock/lots?receipt_id=${encodeURIComponent(id)}`).then((res) =>
      res.ok ? setData(res.data) : setError(res.error)
    );
  }, [id]);

  if (error) return <p className="p-6 text-badge-discount">{error}</p>;
  if (!data) return <PageSkeleton />;
  if (!data.ready) return <p className="p-6 text-text-muted">{t("shop.trace.notReady")}</p>;

  const labels: { key: string; lot: LotLabel; ref: LabelRef | null }[] = [];
  for (const lot of data.lots) {
    if (!lot.code) continue;
    if (lot.units.length) lot.units.forEach((no) => labels.push({ key: `u${no}`, lot, ref: { kind: "unit", no } }));
    else if (lot.lot_no > 0) for (let i = 0; i < Math.min(lot.qty, 500); i++) labels.push({ key: `l${lot.lot_no}:${i}`, lot, ref: { kind: "lot", no: lot.lot_no } });
    // No lot (product without colour/size, or bought before lots): plain item labels.
    else for (let i = 0; i < Math.min(lot.qty, 500); i++) labels.push({ key: `p${lot.code}:${i}`, lot, ref: null });
  }
  const noCode = data.lots.filter((l) => !l.code).length;
  const items: LabelItem[] = labels.map(({ key, lot, ref }) => ({ key, title: lot.title, label: lot.label, code: lot.code ?? "", cost: lot.cost, price: lot.price ?? null, ref }));

  return (
    <div className="p-4 flex flex-col gap-3 bg-white min-h-screen text-black">
      <div className="print:hidden flex flex-col gap-2 max-w-3xl">
        <h1 className="text-lg font-bold">{t("shop.purchaseLabels.title", { no: data.receipt_no ?? "" })}</h1>
        <p className="text-sm text-gray-600">{t("shop.purchaseLabels.hint")}</p>
        {noCode > 0 && <p className="text-sm text-amber-700">{t("shop.labels.noCode", { n: noCode })}</p>}
        <button className={`${btnPrimary} self-start`} disabled={!labels.length} onClick={() => window.print()}>
          <Printer className="w-4 h-4" /> {t("shop.labels.print", { n: labels.length })}
        </button>
      </div>
      <div className="max-w-5xl">
        <LabelSettings options={options} onChange={setOptions} />
      </div>
      <LabelSheet items={items} options={options} />
    </div>
  );
}
