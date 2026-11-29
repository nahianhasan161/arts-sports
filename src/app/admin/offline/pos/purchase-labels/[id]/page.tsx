"use client";

import { use, useEffect, useState } from "react";
import { Printer } from "lucide-react";
import { useT } from "@/i18n/client";
import PageSkeleton from "@/components/ui/PageSkeleton";
import { api, btnPrimary } from "@/components/admin/pos/api";
import { QrCode } from "@/components/admin/pos/Codes";
import { labelNumber, type LabelRef } from "@/lib/pos/label-code";

/**
 * Labels for one supplier purchase: one per piece that came in, each carrying
 * that purchase's lot number (or, for a numbered product, the piece's own
 * number). A4 sticker sheet, 3 across and 8 down, same as Stock → Labels.
 * Opened from the purchase screen after saving.
 */
interface LotLabel {
  lot_no: number;
  qty: number;
  cost: number | null;
  title: string;
  label: string;
  code: string | null;
  units: number[];
}

export default function PurchaseLabelsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { t } = useT();
  const [data, setData] = useState<{ receipt_no: number | null; lots: LotLabel[]; ready: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);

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
      <style>{`@media print { @page { size: A4; margin: 8mm; } body { background: #fff !important; } }`}</style>
      <div className="grid grid-cols-3 gap-x-[3mm] gap-y-0 bg-white max-w-[194mm]">
        {labels.map(({ key, lot, ref }) => {
          const n = labelNumber(lot.code ?? "", lot.cost, ref);
          return (
            <div key={key} className="h-[35mm] px-[3mm] py-[2mm] flex flex-col items-center justify-center text-black text-center overflow-hidden break-inside-avoid border border-dashed border-gray-200 print:border-0">
              <p className="text-[9px] font-semibold leading-tight line-clamp-2 w-full">
                {lot.title} {lot.label && `· ${lot.label}`}
              </p>
              <QrCode value={n.bars} size={96} className="w-[20mm] h-[20mm] my-[0.8mm]" />
              <p className="text-[9px] font-mono leading-none whitespace-nowrap">{n.text}</p>
              {ref && <p className="text-[8px] font-semibold leading-none mt-[0.6mm]">{ref.kind === "lot" ? `L${ref.no}` : `#${ref.no}`}</p>}
            </div>
          );
        })}
      </div>
    </div>
  );
}
