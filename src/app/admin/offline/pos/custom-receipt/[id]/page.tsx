"use client";

import { useEffect, useRef, useState } from "react";
import { Printer } from "lucide-react";
import { useT } from "@/i18n/client";
import { useAddressId } from "@/lib/admin/use-address-id";
import PageSkeleton from "@/components/ui/PageSkeleton";
import { taka } from "@/lib/pos/types";
import { STATUS_LABEL } from "@/components/admin/custom-orders/labels";
import { api, btnGhost, btnPrimary, dateTime } from "@/components/admin/pos/api";
import { QrCode } from "@/components/admin/pos/Codes";
import { Lines, ReceiptShop } from "@/components/admin/pos/ReceiptShop";
import { useReceiptSettings } from "@/components/admin/pos/useReceiptSettings";
import { CopyImageButton } from "@/components/admin/pos/CopyImageButton";
import { CopiesPicker, type Copies } from "@/components/admin/pos/CopiesPicker";
import type { CounterOrder } from "@/components/admin/pos/CustomTab";

/**
 * Receipt for a custom jersey order taken at the counter (roadmap 4.3):
 * order number, expected date, what is paid and what is left, and a QR.
 * The QR is the customer's own order page, so they can follow the order on
 * their phone, and the POS finds the order when staff scan it.
 */
export default function CustomReceiptPage() {
  const id = useAddressId();
  const imgRef = useRef<HTMLDivElement>(null);
  const { t } = useT();
  const [order, setOrder] = useState<CounterOrder | null>(null);
  const [error, setError] = useState<string | null>(null);
  const rs = useReceiptSettings();
  const [copies, setCopies] = useState<Copies>("both");

  useEffect(() => {
    void api<{ orders: CounterOrder[] }>(`/api/admin/pos/custom?id=${encodeURIComponent(id)}`).then((res) => {
      if (!res.ok) return setError(res.error);
      if (!res.data.orders[0]) return setError("Order not found");
      setOrder(res.data.orders[0]);
    });
  }, [id]);

  if (error) return <p className="text-sm text-badge-discount">{error}</p>;
  if (!order || !rs) return <PageSkeleton variant="receipt" label={t("shop.common.loading")} />;

  const due = Math.max(0, order.total - order.paid);
  const date = order.due_date ?? order.needed_by;

  const copy = (title: string) => (
    <div className="text-black text-[12px]">
      <div className="flex justify-between items-start gap-3">
        <ReceiptShop s={rs}>
          <p className="mt-2 font-semibold">{t("shop.receipt.customTitle")}</p>
        </ReceiptShop>
        <div className="text-right">
          <p className="uppercase tracking-wide text-[10px] border border-black px-1.5 py-0.5 inline-block">{title}</p>
          <p className="font-bold text-lg mt-1">{order.order_number}</p>
          <p>{dateTime(order.created_at)}</p>
        </div>
      </div>
      <div className="flex justify-between gap-4 mt-3 border-t border-black pt-2">
        <dl className="flex-1">
          {[
            [t("shop.common.name"), `${order.customer_name} · ${order.customer_phone}`],
            ...(order.designs?.length
              ? order.designs.map((x) => [x.title, [t("shop.customReg.pcs", { n: x.pieces }), x.jersey ? x.fabric : t("shop.customReg.pantOnly"), x.jersey && x.pants ? t("shop.customReg.pants", { n: x.pants }) : ""].filter(Boolean).join(" · ")])
              : [[t("shop.receipt.item"), `${order.quantity}× ${order.sport} ${order.fabric_name ?? ""}`]]),
            [t("shop.common.status"), STATUS_LABEL[order.status]],
            [t("shop.receipt.expected"), date ?? t("shop.receipt.dateLater")],
            [t("shop.common.total"), order.total ? taka(order.total) : t("shop.receipt.priceLater")],
            [t("shop.custom.paid"), taka(order.paid)],
          ].map(([label, value]) => (
            <div key={label} className="flex justify-between gap-3">
              <dt>{label}</dt>
              <dd className="text-right">{value}</dd>
            </div>
          ))}
          <div className="flex justify-between gap-3 font-bold text-[14px] border-t border-black mt-1 pt-1">
            <dt>{t("shop.receipt.due")}</dt>
            <dd>{order.total ? taka(due) : "—"}</dd>
          </div>
        </dl>
        <div className="text-center">
          <QrCode value={order.link} size={96} />
          <p className="text-[10px] max-w-[110px]">{t("shop.receipt.scanToTrack")}</p>
        </div>
      </div>
      <Lines className="mt-2 text-[10px]" text={rs.custom_terms || t("shop.receipt.customTerms")} />
      {rs.footer && <Lines className="text-center mt-1" text={rs.footer} />}
    </div>
  );

  return (
    <div>
      <div className="print:hidden flex gap-2 mb-4">
        <button className={btnPrimary} onClick={() => window.print()}>
          <Printer className="w-4 h-4" /> {t("shop.common.print")}
        </button>
        <CopiesPicker value={copies} onChange={setCopies} />
        <CopyImageButton target={imgRef} fileName={`custom-receipt-${id}`} className={btnGhost} />
        <CopyImageButton mode="download" target={imgRef} fileName={`custom-receipt-${id}`} className={btnGhost} />
      </div>
      <style>{`@media print { @page { size: A4; margin: 10mm; } body { background: #fff !important; } }`}</style>
      <div className="bg-white w-full max-w-[190mm] p-4 print:p-0 mx-auto print:mx-0">
        {copies !== "shop" && <div ref={imgRef} className="bg-white">{copy(t("shop.receipt.customerCopy"))}</div>}
        {copies === "both" && (
          <div className="my-5 border-t border-dashed border-black relative">
            <span className="absolute -top-2 left-4 bg-white px-1 text-[10px] text-black">✂ {t("shop.receipt.cut")}</span>
          </div>
        )}
        {copies !== "customer" && (
          <div ref={copies === "shop" ? imgRef : undefined} className="bg-white">{copy(t("shop.receipt.shopCopy"))}</div>
        )}
      </div>
    </div>
  );
}
