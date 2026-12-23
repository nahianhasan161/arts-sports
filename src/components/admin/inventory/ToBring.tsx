"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, PackageCheck, Truck, X } from "lucide-react";
import { useT } from "@/i18n/client";
import { useConfirm } from "@/components/ui/confirm";
import { api, btnGhost, btnPrimary, card, dateTime, field } from "@/components/admin/pos/api";
import { Thumb } from "@/components/admin/list/ViewBits";

interface Line {
  id: string;
  /** Order number, or the bill number of a pre-order from the register. */
  order_id: string;
  shop: boolean;
  supplier_id: string | null;
  supplier: string;
  lead_days: number | null;
  quantity: number;
  unit_cost: number | null;
  title: string;
  label: string;
  image: string | null;
  customer: string;
  phone: string;
  confirmation: string | null;
  ordered_at: string;
}

/** Website orders and the register's pre-orders that wait for a supplier, one card per supplier (SQL 20261210100000). */
export function ToBring({ showroomId, onChanged }: { showroomId: string; onChanged: (message: string) => void }) {
  const { t } = useT();
  const confirm = useConfirm();
  const [lines, setLines] = useState<Line[] | null>(null);
  const [cost, setCost] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await api<{ lines: Line[] }>("/api/admin/stock/to-bring");
    if (!res.ok) return setError(res.error);
    setLines(res.data.lines);
  }, []);
  useEffect(() => {
    const timer = setTimeout(() => void load(), 0);
    return () => clearTimeout(timer);
  }, [load]);

  const groups = useMemo(() => {
    const m = new Map<string, Line[]>();
    for (const l of lines ?? []) m.set(l.supplier_id ?? "", [...(m.get(l.supplier_id ?? "") ?? []), l]);
    return [...m.values()];
  }, [lines]);

  async function act(action: "receive" | "from_stock" | "drop", list: Line[]) {
    const pieces = list.reduce((n, l) => n + l.quantity, 0);
    const ok = await confirm({
      title: t(`shop.toBring.ask.${action}.title`, { n: pieces }),
      description: t(`shop.toBring.ask.${action}.desc`),
      confirmText: t(`shop.toBring.${action}`),
      danger: action === "drop",
    });
    if (!ok) return;
    setBusy(true);
    setError(null);
    const costs = Object.fromEntries(list.map((l) => [l.id, cost[l.id] ?? l.unit_cost ?? ""]));
    const res = await api("/api/admin/stock/to-bring", { action, ids: list.map((l) => l.id), showroom_id: showroomId, costs });
    setBusy(false);
    if (!res.ok) return setError(res.error);
    await load();
    onChanged(t(`shop.toBring.done.${action}`, { n: pieces }));
  }

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-text-muted">{t("shop.toBring.hint")}</p>
      {error && <p className="text-sm text-badge-discount bg-badge-discount/10 rounded p-3">{error}</p>}
      {lines === null && !error && <p className="text-sm text-text-muted">{t("shop.common.loading")}</p>}
      {lines?.length === 0 && <p className={`${card} p-4 text-sm text-text-muted`}>{t("shop.toBring.empty")}</p>}
      {groups.map((list) => (
        <section key={list[0].supplier_id ?? "none"} className={card}>
          <header className="p-3 flex flex-wrap items-center gap-2 border-b border-border-light">
            <Truck className="w-4 h-4 text-amber-600 dark:text-amber-400" />
            <h3 className="font-semibold text-sm">{list[0].supplier || t("shop.toBring.noSupplier")}</h3>
            <span className="text-xs text-text-muted">
              {t("shop.toBring.pieces", { n: list.reduce((n, l) => n + l.quantity, 0) })}
              {list[0].lead_days !== null && ` · ${t("shop.suppliers.days", { n: list[0].lead_days })}`}
            </span>
            {list.length > 1 && list[0].supplier_id && (
              <button className={`${btnPrimary} ml-auto`} disabled={busy} onClick={() => act("receive", list)}>
                <PackageCheck className="w-4 h-4" /> {t("shop.toBring.receiveAll")}
              </button>
            )}
          </header>
          <ul className="divide-y divide-border-light">
            {list.map((l) => (
              <li key={l.id} className="p-3 flex flex-wrap items-center gap-3 text-sm">
                <Thumb src={l.image} className="w-12 h-12 rounded shrink-0" />
                <div className="flex-1 min-w-[180px]">
                  <p className="font-medium">
                    {l.title} <span className="text-text-muted">{l.label}</span> <b className="tabular-nums">× {l.quantity}</b>
                  </p>
                  <p className="text-xs text-text-muted">
                    {l.shop && <b className="text-sky-700 dark:text-sky-400">{t("shop.toBring.shop")} </b>}
                    {l.order_id} · {l.customer} · {l.phone} · {dateTime(l.ordered_at)}
                  </p>
                  {(l.confirmation === "awaiting_payment" || l.confirmation === "needs_call" || l.confirmation === "rejected") && (
                    <p className="text-xs font-semibold text-badge-discount">{t(`shop.toBring.warn.${l.confirmation}`)}</p>
                  )}
                </div>
                <label className="text-xs text-text-muted w-24">
                  {t("shop.stock.cost")}
                  <input value={cost[l.id] ?? l.unit_cost ?? ""} onChange={(e) => setCost((c) => ({ ...c, [l.id]: e.target.value.replace(/[^\d.]/g, "") }))} className={field} inputMode="decimal" />
                </label>
                <div className="flex flex-wrap gap-2">
                  {l.supplier_id && (
                    <button className={btnPrimary} disabled={busy} onClick={() => act("receive", [l])}>
                      <PackageCheck className="w-4 h-4" /> {t("shop.toBring.receive")}
                    </button>
                  )}
                  <button className={btnGhost} disabled={busy} onClick={() => act("from_stock", [l])}>
                    <Check className="w-4 h-4" /> {t("shop.toBring.from_stock")}
                  </button>
                  {/* A pre-order is cancelled by refunding its bill, so the advance goes back too. */}
                  {!l.shop && (
                    <button className={btnGhost} disabled={busy} onClick={() => act("drop", [l])} title={t("shop.toBring.drop")} aria-label={t("shop.toBring.drop")}>
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
