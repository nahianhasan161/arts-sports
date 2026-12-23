"use client";

import { Banknote, CreditCard, Plus, Smartphone, Wallet, X } from "lucide-react";
import { useT } from "@/i18n/client";
import { PAY_METHODS, payNow, taka, type PayMethod, type PayRow } from "@/lib/pos/types";
import { cleanAmount } from "./parts";

export const ONE_CASH: PayRow[] = [{ method: "cash", amount: "", reference: "" }];

const ICONS: Record<PayMethod, React.ComponentType<{ className?: string }>> = { cash: Banknote, card: CreditCard, bkash: Smartphone, nagad: Smartphone, other: Wallet };

/**
 * Payment on the bill itself (owner, 2026-12-23: no second page). How the customer
 * pays, how much they give now, and what stays due or goes back as change.
 * An empty amount means "all of it", so a normal cash sale needs no typing.
 * "Split" adds a second way of paying for the rest.
 */
export function PayBox({
  total,
  rows,
  setRows,
  active,
  onFocus,
  onDone,
}: {
  total: number;
  rows: PayRow[];
  setRows: (next: PayRow[]) => void;
  /** The row the number pad types into. */
  active: number | null;
  onFocus: (row: number) => void;
  onDone: () => void;
}) {
  const { t } = useT();
  const { amounts, due, change, over } = payNow(total, rows);
  const patch = (i: number, p: Partial<PayRow>) => setRows(rows.map((r, n) => (n === i ? { ...r, ...p } : r)));
  const free = PAY_METHODS.filter((m) => !rows.some((r) => r.method === m));

  return (
    <div className="mt-2 border-t border-dashed border-border-light pt-2 flex flex-col gap-1.5 text-sm">
      {rows.map((r, i) => (
        <div key={i} className="flex flex-col gap-1.5">
          <div role="group" aria-label={t("shop.register.payWith")} className="grid grid-cols-5 gap-1">
            {PAY_METHODS.map((m) => {
              const Icon = ICONS[m];
              const on = r.method === m;
              return (
                <button
                  key={m}
                  type="button"
                  aria-pressed={on}
                  disabled={!on && rows.some((x) => x.method === m)}
                  onClick={() => patch(i, { method: m, reference: "" })}
                  className={`h-9 min-w-0 rounded-md border px-1 flex items-center justify-center gap-1 text-xs font-semibold disabled:opacity-30 ${on ? "border-accent-gold bg-accent-gold/20 text-on-surface" : "border-border-light bg-surface-subtle text-on-surface-variant hover:bg-surface-container"}`}
                >
                  <Icon className="w-3.5 h-3.5 flex-shrink-0" />
                  <span className="truncate">{t(`shop.method.${m}`)}</span>
                </button>
              );
            })}
          </div>
          <div className="flex items-center gap-2">
            {r.method === "cash" ? (
              <label htmlFor={`pos-pay-${i}`} className="flex-1 min-w-0 font-semibold text-on-surface">{t("shop.register.payingNow")}</label>
            ) : (
              <input value={r.reference} onChange={(e) => patch(i, { reference: e.target.value.slice(0, 60) })} placeholder={t("shop.pos.reference")} aria-label={t("shop.pos.reference")} className="flex-1 min-w-0 h-10 rounded-md border border-border-light bg-surface-card px-2 text-sm text-on-surface placeholder:text-text-muted focus:outline-none focus:border-primary" />
            )}
            {rows.length < 2 && (
              <button type="button" onClick={() => setRows([...rows, { method: free.includes("bkash") ? "bkash" : free[0], amount: "", reference: "" }])} title={t("shop.pos.addPayment")} aria-label={t("shop.pos.addPayment")} className="h-10 px-2 flex-shrink-0 rounded-md border border-dashed border-border-light inline-flex items-center gap-1 text-xs font-semibold text-on-surface-variant hover:bg-surface-subtle">
                <Plus className="w-3.5 h-3.5" /> {t("shop.register.split")}
              </button>
            )}
            <div className={`flex items-center h-10 w-36 flex-shrink-0 rounded-md border bg-surface-card ${active === i ? "border-primary ring-1 ring-primary" : r.amount !== "" ? "border-primary" : "border-border-light"}`}>
              <span className="pl-2 text-text-muted">৳</span>
              <input
                id={`pos-pay-${i}`}
                type="text"
                inputMode="decimal"
                autoComplete="off"
                aria-label={t("shop.register.payingNow")}
                value={r.amount}
                placeholder={String(amounts[i])}
                onFocus={(e) => {
                  onFocus(i);
                  e.currentTarget.select();
                }}
                onChange={(e) => patch(i, { amount: cleanAmount(e.target.value) })}
                onKeyDown={(e) => {
                  if (e.key !== "Enter" && e.key !== "Escape") return;
                  e.currentTarget.blur();
                  onDone();
                }}
                className="w-full min-w-0 h-full bg-transparent px-1.5 text-right text-base font-bold tabular-nums text-on-surface placeholder:font-normal placeholder:text-text-muted focus:outline-none"
              />
              {(r.amount !== "" || i > 0) && (
                <button
                  type="button"
                  onClick={() => {
                    if (r.amount !== "") return patch(i, { amount: "" });
                    setRows(rows.filter((_, n) => n !== i));
                    onDone();
                  }}
                  className="h-full px-2 text-text-muted hover:text-badge-discount"
                  aria-label={t("shop.common.remove")}
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>
        </div>
      ))}
      <PayStatus due={due} change={change} over={over} />
    </div>
  );
}

/** What stays due, goes back as change, or is wrong. Nothing when the bill is paid exactly. */
function PayStatus({ due, change, over }: { due: number; change: number; over: boolean }) {
  const { t } = useT();
  if (!over && due <= 0 && change <= 0) return null;
  return (
    <p role="status" className={`text-right font-bold tabular-nums ${over || due > 0 ? "text-badge-discount" : "text-emerald-600 dark:text-emerald-400"}`}>
      {over ? t("shop.register.overNoCash") : due > 0 ? t("shop.register.dueLeft", { amount: taka(due) }) : t("shop.pos.changeToGive", { amount: taka(change) })}
    </p>
  );
}

/** The payment in one line, for when the payment part is folded away. */
export function PaySummary({ total, rows }: { total: number; rows: PayRow[] }) {
  const { t } = useT();
  const { amounts, due, change, over } = payNow(total, rows);
  return (
    <div className="text-xs">
      <p className="text-on-surface-variant tabular-nums">{rows.map((r, i) => `${t(`shop.method.${r.method}`)} ${taka(amounts[i])}`).join(" + ")}</p>
      <PayStatus due={due} change={change} over={over} />
    </div>
  );
}
