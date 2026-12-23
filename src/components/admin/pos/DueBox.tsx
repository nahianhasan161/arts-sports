"use client";

import { useState } from "react";
import { PackageCheck } from "lucide-react";
import { useT } from "@/i18n/client";
import { PAY_METHODS, payNow, taka, type PayMethod, type SaleDetail } from "@/lib/pos/types";
import { api } from "./api";
import { cleanAmount } from "./register/parts";

/** True when the bill still has money to come or goods to hand over. */
export const isOpenBill = (s: { status: string; due_amount?: number; pickup_status?: string }) => s.status !== "refunded" && (Number(s.due_amount ?? 0) > 0 || s.pickup_status === "waiting");

/**
 * The rest of a bill: take what is due and hand over goods kept for the
 * customer (reserved, racket being strung). Shown on the register's Orders
 * screen and on the bill page.
 */
export function DueBox({ sale, onDone }: { sale: SaleDetail["sale"]; onDone: (message: string) => void }) {
  const { t } = useT();
  const due = Number(sale.due_amount ?? 0);
  const waiting = sale.pickup_status === "waiting";
  const [method, setMethod] = useState<PayMethod>("cash");
  const [amount, setAmount] = useState("");
  const [reference, setReference] = useState("");
  const [hand, setHand] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!isOpenBill(sale)) return null;

  const pay = payNow(due, [{ method, amount, reference }]);
  const handing = waiting && hand;
  const nothing = pay.paid <= 0 && !handing;

  async function submit() {
    if (busy || nothing || pay.over) return;
    setBusy(true);
    setError(null);
    const res = await api<{ taken: number; change_due: number; due_amount: number }>(`/api/admin/pos/sales/${sale.id}/collect`, { method, amount: pay.paid, reference, handed_over: handing });
    setBusy(false);
    if (!res.ok) return setError(res.error);
    setAmount("");
    setReference("");
    onDone(
      [
        res.data.taken > 0 ? t("shop.due.took", { amount: taka(res.data.taken) }) : "",
        res.data.change_due > 0 ? t("shop.pos.changeToGive", { amount: taka(res.data.change_due) }) : "",
        handing ? t("shop.due.handed") : "",
        res.data.due_amount > 0 ? t("shop.register.dueLeft", { amount: taka(res.data.due_amount) }) : "",
      ]
        .filter(Boolean)
        .join(" · "),
    );
  }

  return (
    <div className="rounded-lg border border-accent-gold bg-accent-gold/10 p-3 flex flex-col gap-2 text-sm">
      <p className="flex items-baseline justify-between gap-2 font-bold text-on-surface">
        <span>{due > 0 ? t("shop.due.left") : t("shop.due.waiting")}</span>
        {due > 0 && <span className="text-lg tabular-nums text-badge-discount">{taka(due)}</span>}
      </p>
      {due > 0 && (
        <>
          <div role="group" aria-label={t("shop.register.payWith")} className="grid grid-cols-5 gap-1">
            {PAY_METHODS.map((m) => (
              <button key={m} type="button" aria-pressed={method === m} onClick={() => setMethod(m)} className={`h-9 min-w-0 px-1 truncate rounded-md border text-xs font-semibold ${method === m ? "border-accent-gold bg-accent-gold/25 text-on-surface" : "border-border-light bg-surface-card text-on-surface-variant hover:bg-surface-subtle"}`}>
                {t(`shop.method.${m}`)}
              </button>
            ))}
          </div>
          <div className="flex gap-2">
            <input inputMode="decimal" value={amount} onChange={(e) => setAmount(cleanAmount(e.target.value))} placeholder={`৳ ${due}`} aria-label={t("shop.register.payingNow")} className="flex-1 min-w-0 h-10 rounded-md border border-border-light bg-surface-card px-2 text-right text-base font-bold tabular-nums text-on-surface placeholder:font-normal placeholder:text-text-muted focus:outline-none focus:border-primary" />
            {method !== "cash" && <input value={reference} onChange={(e) => setReference(e.target.value.slice(0, 60))} placeholder={t("shop.pos.reference")} aria-label={t("shop.pos.reference")} className="flex-1 min-w-0 h-10 rounded-md border border-border-light bg-surface-card px-2 text-sm text-on-surface placeholder:text-text-muted focus:outline-none focus:border-primary" />}
          </div>
        </>
      )}
      {waiting && (
        <label className="flex items-center gap-2 text-on-surface">
          <input type="checkbox" checked={hand} onChange={(e) => setHand(e.target.checked)} className="w-4 h-4" />
          {t("shop.due.handNow")}
        </label>
      )}
      {pay.over && <p className="text-badge-discount">{t("shop.register.overNoCash")}</p>}
      {pay.change > 0 && !pay.over && <p className="font-semibold text-emerald-600 dark:text-emerald-400">{t("shop.pos.changeToGive", { amount: taka(pay.change) })}</p>}
      {pay.due > 0 && pay.paid < due && amount !== "" && <p className="font-semibold text-badge-discount">{t("shop.register.dueLeft", { amount: taka(pay.due) })}</p>}
      {error && <p className="text-badge-discount">{error}</p>}
      <button type="button" onClick={() => void submit()} disabled={busy || nothing || pay.over} className="h-11 rounded-md bg-primary text-primary-foreground font-semibold flex items-center justify-center gap-2 disabled:opacity-40">
        <PackageCheck className="w-4 h-4" />
        {busy ? t("shop.common.saving") : pay.paid > 0 ? t(handing ? "shop.due.takeAndHand" : "shop.due.take", { amount: taka(Math.min(pay.paid, due)) }) : t("shop.due.hand")}
      </button>
    </div>
  );
}
