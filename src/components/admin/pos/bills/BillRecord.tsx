"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Banknote, Check, CircleDollarSign, Link2, Minus, Plus, Printer, Receipt, RotateCcw, ShoppingCart, Undo2, UserRound, Wallet, X } from "lucide-react";
import { useT } from "@/i18n/client";
import { PAY_METHODS, taka, type PayMethod, type SaleDetail } from "@/lib/pos/types";
import { api, dateTime } from "@/components/admin/pos/api";
import { OFFLINE } from "@/components/admin/nav";
import { PageBar } from "@/components/admin/shell/ControlPanel";
import { EmptyState } from "@/components/admin/shell/EmptyState";
import {
  ActionBar, Field, FieldGrid, Notebook, RecordLayout, RecordPager, Sheet, SheetTitle, SmartButton, SmartButtons, StatusBar, StatusPill, Timeline, Totals,
  kitPrimary, kitSecondary, type TimelineEntry,
} from "@/components/admin/shell/Record";
import { DueBox, isOpenBill } from "@/components/admin/pos/DueBox";
import { BILLS, readBillList } from "./bill-utils";

type Item = SaleDetail["items"][number];

/**
 * One shop bill as a record page (Odoo style): reprint / copy link / take back on the
 * left, the status bar on the right, the bill as a sheet (lines, payments, returns,
 * totals), smart buttons for the customer, and the bill's history beside it.
 */
export function BillRecord({ id }: { id: string }) {
  const { t } = useT();
  const [detail, setDetail] = useState<SaleDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [canManage, setCanManage] = useState(false);
  const [returning, setReturning] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [nav, setNav] = useState<{ ids: string[]; search: string } | null>(null);

  const load = useCallback(async () => {
    const [res, me] = await Promise.all([api<SaleDetail>(`/api/admin/pos/sales/${encodeURIComponent(id)}`), api<{ can_manage?: boolean }>("/api/admin/pos/session?lite=1")]);
    if (!res.ok) return setError(res.error);
    setError(null);
    setDetail(res.data);
    if (me.ok) setCanManage(me.data.can_manage === true);
  }, [id]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void load();
      setNav(readBillList());
    }, 0);
    return () => clearTimeout(timer);
  }, [load]);

  const listHref = `${BILLS}${nav?.search ?? ""}`;
  const crumbs = [{ label: t("admin.nav.shopOrders.name"), href: listHref }];

  if (error)
    return (
      <>
        <PageBar crumbs={crumbs} title={id} />
        <EmptyState icon={Receipt} title={t("shop.bills.notFound")} text={error} action={<Link href={listHref} className={kitSecondary}>{t("shop.bills.backToList")}</Link>} />
      </>
    );
  if (!detail)
    return (
      <>
        <PageBar crumbs={crumbs} title={<span className="inline-block h-5 w-24 rounded bg-surface-subtle animate-pulse" />} />
        <div className="grid xl:grid-cols-[minmax(0,1fr)_24rem] gap-4">
          <div className="h-[28rem] rounded-lg border border-border-light bg-surface-card animate-pulse" />
          <div className="h-64 rounded-lg border border-border-light bg-surface-card animate-pulse" />
        </div>
      </>
    );

  const s = detail.sale;
  const at = nav ? nav.ids.indexOf(s.id) : -1;
  const net = Number(s.total) - Number(s.refunded_total || 0);
  const paid = detail.payments.filter((p) => p.type === "charge").reduce((a, p) => a + Number(p.amount || 0), 0);
  const refunded = detail.payments.filter((p) => p.type === "refund").reduce((a, p) => a + Number(p.amount || 0), 0);
  const pieces = detail.items.reduce((a, i) => a + i.quantity, 0);
  const due = s.status === "refunded" ? 0 : Number(s.due_amount ?? 0);
  const canReturn = canManage && s.status !== "refunded";

  async function copyLink() {
    const url = `${window.location.origin}${BILLS}/${s.id}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      /* clipboard blocked */
    }
  }

  return (
    <>
      <PageBar
        crumbs={crumbs}
        title={s.receipt_no}
        menu={[{ label: copied ? t("shop.sales.copied") : t("shop.sales.copyLink"), icon: copied ? Check : Link2, onClick: copyLink }]}
        right={at >= 0 && nav ? <RecordPager index={at} total={nav.ids.length} prevHref={at > 0 ? `${BILLS}/${nav.ids[at - 1]}` : undefined} nextHref={at < nav.ids.length - 1 ? `${BILLS}/${nav.ids[at + 1]}` : undefined} /> : undefined}
      />

      <RecordLayout aside={<BillHistory detail={detail} />}>
        <ActionBar
          status={
            <StatusBar
              tone={s.status === "refunded" ? "bad" : "default"}
              current={s.status}
              steps={[
                { id: "completed", label: t("shop.sales.status.completed") },
                { id: "partially_refunded", label: t("shop.sales.status.partially_refunded") },
                { id: "refunded", label: t("shop.sales.status.refunded") },
              ]}
            />
          }
        >
          <a className={kitSecondary} href={`${OFFLINE}/pos/receipt/${s.id}`} target="_blank" rel="noreferrer">
            <Printer className="w-4 h-4" /> {t("shop.sales.reprint")}
          </a>
          {canReturn && (
            <button type="button" className={kitSecondary} onClick={() => setReturning(true)}>
              <Undo2 className="w-4 h-4" /> {t("shop.bills.takeBack")}
            </button>
          )}
        </ActionBar>

        {notice && (
          <p role="status" className="flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-800 dark:text-emerald-300">
            <Check className="w-4 h-4" /> {notice}
          </p>
        )}
        {isOpenBill(s) && (
          <div className="max-w-md">
            <DueBox
              key={`${s.due_amount}:${s.pickup_status}`}
              sale={s}
              detail={detail}
              onDone={(text) => {
                setNotice(text);
                void load();
              }}
            />
          </div>
        )}
        {!canManage && s.status !== "refunded" && <p className="text-xs text-text-muted">{t("shop.sales.needManager")}</p>}

        <SmartButtons>
          {s.customer_phone && <SmartButton icon={UserRound} label={t("shop.bills.customerBills")} value={s.customer_name || s.customer_phone} href={`${BILLS}?q=${s.customer_phone}&from=all`} />}
          <SmartButton icon={ShoppingCart} label={t("shop.bills.pieces")} value={pieces} />
          <SmartButton icon={Wallet} label={t("shop.bills.paidTab")} value={taka(paid)} />
          {due > 0 && <SmartButton icon={Wallet} label={t("shop.receipt.due")} value={taka(due)} tone="bad" />}
          {refunded > 0 && <SmartButton icon={RotateCcw} label={t("shop.bills.returnsTab")} value={`−${taka(refunded)}`} tone="bad" />}
        </SmartButtons>

        <Sheet ribbon={due > 0 ? t("shop.receipt.due") : s.status === "completed" ? t("shop.bills.ribbonPaid") : t(`shop.sales.status.${s.status as "refunded"}`)} ribbonTone={due > 0 ? "warn" : s.status === "completed" ? "good" : s.status === "refunded" ? "bad" : "warn"}>
          <SheetTitle kind={t("shop.bills.kind")} title={s.receipt_no} />
          <FieldGrid>
            <Field label={t("shop.bills.f.date")}>{dateTime(s.created_at)}</Field>
            <Field label={t("shop.bills.f.staff")}>{s.staff || null}</Field>
            <Field label={t("shop.bills.f.customer")}>
              {s.customer_name || s.customer_phone ? (
                <span>
                  {s.customer_phone ? (
                    <Link href={`${OFFLINE}/customers?q=${s.customer_phone}`} className="font-semibold text-gold-ink hover:underline">
                      {s.customer_name || s.customer_phone}
                    </Link>
                  ) : (
                    s.customer_name
                  )}
                  {s.customer_name && s.customer_phone && <span className="text-text-muted font-mono text-xs"> · {s.customer_phone}</span>}
                </span>
              ) : (
                <span className="text-text-muted">{t("shop.sales.walkIn")}</span>
              )}
            </Field>
            <Field label={t("shop.bills.f.branch")}>{detail.showroom?.name ?? null}</Field>
            {s.customer_address && <Field label={t("shop.bills.f.address")}>{s.customer_address}</Field>}
            <Field label={t("shop.bills.f.drawer")}>
              {detail.session ? (
                <span className="inline-flex flex-wrap items-center gap-1.5">
                  {detail.session.staff} · {dateTime(detail.session.opened_at)}
                  <StatusPill tone={detail.session.status === "open" ? "info" : "muted"}>{detail.session.status === "open" ? t("shop.bills.drawerOpen") : t("shop.bills.drawerClosed")}</StatusPill>
                </span>
              ) : null}
            </Field>
          </FieldGrid>

          <Notebook
            tabs={[
              { id: "lines", label: `${t("shop.bills.linesTab")} (${detail.items.length})`, content: <Lines items={detail.items} /> },
              { id: "pay", label: `${t("shop.bills.paidTab")} (${detail.payments.length})`, content: <Payments detail={detail} /> },
              { id: "returns", label: `${t("shop.bills.returnsTab")} (${detail.returns.length})`, content: <Returns detail={detail} />, hidden: !detail.returns.length },
              { id: "note", label: t("shop.common.note"), content: <p className="text-sm whitespace-pre-wrap">{s.note}</p>, hidden: !s.note },
            ]}
          />

          <Totals
            rows={[
              { label: t("shop.sales.subtotal"), value: taka(s.subtotal), hidden: Number(s.subtotal) === Number(s.total) },
              { label: t("shop.sales.discount"), value: `−${taka(s.discount_total)}`, hidden: !Number(s.discount_total) },
              { label: t("shop.sales.coupon", { code: s.coupon_code ?? "" }), value: `−${taka(s.coupon_discount)}`, hidden: !Number(s.coupon_discount) },
              { label: t("shop.pos.extraCharge"), value: `+${taka(s.extra_charge ?? 0)}`, hidden: !Number(s.extra_charge ?? 0) },
              { label: t("shop.bills.pointsOff", { n: s.points_used ?? 0 }), value: `−${taka(s.points_discount ?? 0)}`, hidden: !Number(s.points_discount ?? 0) },
              { label: t("shop.common.total"), value: taka(s.total), strong: true },
              { label: t("shop.bills.tendered"), value: taka(s.cash_tendered), tone: "muted", hidden: !Number(s.cash_tendered) },
              { label: t("shop.bills.change"), value: taka(s.change_due), tone: "muted", hidden: !Number(s.change_due) },
              { label: t("shop.bills.paidTab"), value: taka(paid), hidden: due <= 0 },
              { label: t("shop.receipt.due"), value: taka(due), strong: true, tone: "bad", hidden: due <= 0 },
              { label: t("shop.sales.summary.returns"), value: `−${taka(s.refunded_total)}`, tone: "bad", hidden: !Number(s.refunded_total) },
              { label: t("shop.sales.net"), value: taka(net), strong: true, hidden: !Number(s.refunded_total) },
            ]}
          />
        </Sheet>
      </RecordLayout>

      {returning && (
        <ReturnDialog
          detail={detail}
          onClose={() => setReturning(false)}
          onDone={(amount) => {
            setReturning(false);
            setNotice(t("shop.sales.returned", { amount: taka(amount) }));
            void load();
          }}
        />
      )}
    </>
  );
}

function Lines({ items }: { items: Item[] }) {
  const { t } = useT();
  return (
    <div className="overflow-x-auto -mx-1">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-xs text-on-surface-variant">
            <th className="text-left font-semibold px-1 py-1.5">{t("shop.bills.col.product")}</th>
            <th className="text-right font-semibold px-1 py-1.5">{t("shop.bills.col.qty")}</th>
            <th className="text-right font-semibold px-1 py-1.5 hidden sm:table-cell">{t("shop.bills.col.price")}</th>
            <th className="text-right font-semibold px-1 py-1.5 hidden sm:table-cell">{t("shop.sales.discount")}</th>
            <th className="text-right font-semibold px-1 py-1.5">{t("shop.bills.col.amount")}</th>
          </tr>
        </thead>
        <tbody>
          {items.map((i) => (
            <tr key={i.id} className="border-t border-border-light align-top">
              <td className="px-1 py-2">
                <span className="font-medium text-on-surface">{i.title}</span>
                {i.variant_label && <span className="text-text-muted"> · {i.variant_label}</span>}
                {i.sku && <span className="block text-[11px] text-text-muted font-mono">{i.sku}</span>}
                {i.returned_quantity > 0 && <span className="mt-0.5 inline-block"><StatusPill tone="bad">{t("shop.sales.returnedQty", { n: i.returned_quantity })}</StatusPill></span>}
              </td>
              <td className="px-1 py-2 text-right tabular-nums">{i.quantity}</td>
              <td className="px-1 py-2 text-right tabular-nums hidden sm:table-cell">{taka(i.unit_price)}</td>
              <td className="px-1 py-2 text-right tabular-nums hidden sm:table-cell text-text-muted">{Number(i.discount) ? `−${taka(i.discount)}` : "—"}</td>
              <td className="px-1 py-2 text-right tabular-nums font-semibold">{taka(i.line_total)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Payments({ detail }: { detail: SaleDetail }) {
  const { t } = useT();
  if (!detail.payments.length) return <p className="text-sm text-text-muted">{t("shop.bills.noPayments")}</p>;
  return (
    <table className="w-full text-sm">
      <tbody>
        {detail.payments.map((p) => (
          <tr key={p.id} className="border-t border-border-light first:border-t-0">
            <td className="py-2 pr-2 whitespace-nowrap text-text-muted tabular-nums">{dateTime(p.created_at)}</td>
            <td className="py-2 pr-2">
              <StatusPill tone={p.type === "refund" ? "bad" : "good"}>{p.type === "refund" ? t("shop.sales.refund") : t("shop.sales.paidBy")}</StatusPill>{" "}
              {t(`shop.method.${p.method as PayMethod}`)}
              {p.reference && <span className="text-text-muted text-xs"> ({p.reference})</span>}
            </td>
            <td className={`py-2 text-right tabular-nums font-semibold ${p.type === "refund" ? "text-badge-discount" : ""}`}>
              {p.type === "refund" ? "−" : ""}
              {taka(p.amount)}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Returns({ detail }: { detail: SaleDetail }) {
  const { t } = useT();
  const title = (id: string) => detail.items.find((i) => i.id === id)?.title ?? "—";
  return (
    <ul className="flex flex-col gap-3">
      {detail.returns.map((r) => (
        <li key={r.id} className="rounded-lg border border-border-light p-3 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-text-muted text-xs">
              {dateTime(r.created_at)}
              {r.staff && ` · ${r.staff}`}
            </span>
            <b className="text-badge-discount tabular-nums">
              −{taka(r.refund_amount)} · {t(`shop.method.${r.refund_method as PayMethod}`)}
            </b>
          </div>
          {r.items?.length ? <p className="mt-1">{r.items.map((i) => `${i.quantity}× ${title(i.sale_item_id)}`).join(", ")}</p> : null}
          {Number(r.due_cancelled ?? 0) > 0 && <p className="text-xs text-text-muted">{t("shop.due.cancelled", { amount: taka(r.due_cancelled) })}</p>}
          {r.full_amount != null && Number(r.full_amount) - Number(r.due_cancelled ?? 0) > Number(r.refund_amount) && (
            <p className="text-xs text-text-muted">{t("shop.sales.kept", { full: taka(r.full_amount), kept: taka(Number(r.full_amount) - Number(r.due_cancelled ?? 0) - Number(r.refund_amount)) })}</p>
          )}
          {r.reason && <p className="text-xs text-text-muted">{t("shop.bills.reasonLine", { reason: r.reason })}</p>}
          {r.restocked === false && <p className="text-xs text-amber-700 dark:text-amber-400">{t("shop.bills.notRestocked")}</p>}
        </li>
      ))}
    </ul>
  );
}

/** What happened to this bill, built from its own rows: sold, paid, returned, points. */
function BillHistory({ detail }: { detail: SaleDetail }) {
  const { t } = useT();
  const s = detail.sale;
  const entries = useMemo<TimelineEntry[]>(() => {
    const out: TimelineEntry[] = [];
    const pieces = detail.items.reduce((a, i) => a + i.quantity, 0);
    out.push({
      id: "created",
      at: s.created_at,
      who: s.staff || undefined,
      icon: Receipt,
      tone: "info",
      title: t("shop.bills.h.created", { n: pieces, total: taka(s.total) }),
      lines: [
        s.customer_name || s.customer_phone ? t("shop.bills.h.forCustomer", { name: s.customer_name || s.customer_phone || "" }) : null,
        Number(s.discount_total) ? t("shop.bills.h.discount", { amount: taka(s.discount_total) }) : null,
        Number(s.coupon_discount) ? t("shop.sales.coupon", { code: s.coupon_code ?? "" }) + ` −${taka(s.coupon_discount)}` : null,
        Number(s.extra_charge ?? 0) ? `${t("shop.pos.extraCharge")} +${taka(s.extra_charge)}` : null,
        s.points_used ? t("shop.bills.h.pointsUsed", { n: s.points_used, amount: taka(s.points_discount ?? 0) }) : null,
        s.points_earned ? t("shop.bills.h.pointsEarned", { n: s.points_earned }) : null,
      ],
    });
    for (const p of detail.payments) {
      out.push({
        id: `p-${p.id}`,
        at: p.created_at,
        icon: p.type === "refund" ? RotateCcw : p.method === "cash" ? Banknote : CircleDollarSign,
        tone: p.type === "refund" ? "bad" : "good",
        title: t(p.type === "refund" ? "shop.bills.h.refunded" : "shop.bills.h.paid", { amount: taka(p.amount), method: t(`shop.method.${p.method as PayMethod}`) }),
        lines: [p.reference ? `${t("shop.bills.h.ref")}: ${p.reference}` : null],
      });
    }
    if (s.picked_up_at) out.push({ id: "picked", at: s.picked_up_at, icon: ShoppingCart, tone: "good", title: t("shop.due.handed"), lines: [] });
    const title = (id: string) => detail.items.find((i) => i.id === id)?.title ?? "—";
    for (const r of detail.returns) {
      out.push({
        id: `r-${r.id}`,
        at: r.created_at,
        who: r.staff || undefined,
        icon: Undo2,
        tone: "bad",
        title: t("shop.bills.h.returned", { n: (r.items ?? []).reduce((a, i) => a + i.quantity, 0) }),
        lines: [
          ...(r.items ?? []).map((i) => `${i.quantity}× ${title(i.sale_item_id)}`),
          r.reason ? t("shop.bills.reasonLine", { reason: r.reason }) : null,
          r.restocked === false ? t("shop.bills.notRestocked") : r.restocked ? t("shop.bills.restocked") : null,
        ],
      });
    }
    return out;
  }, [detail, s, t]);
  return <Timeline entries={entries} />;
}

/** Take goods back: how many of each line, how the money goes back, and (optionally) a smaller amount with a reason. */
function ReturnDialog({ detail, onClose, onDone }: { detail: SaleDetail; onClose: () => void; onDone: (amount: number) => void }) {
  const { t } = useT();
  const [qty, setQty] = useState<Record<string, number>>({});
  const [method, setMethod] = useState<PayMethod>("cash");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [restock, setRestock] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !busy && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  const left = (i: Item) => i.quantity - (i.returned_quantity ?? 0);
  const unit = (i: Item) => (i.quantity ? Number(i.line_total) / i.quantity : 0);
  // Same sum as pos_return_sale (and the register): each line's price less its share of the bill discount,
  // less what was never paid (that comes off the due).
  const full = useMemo(() => {
    const lines = detail.items.reduce((sum, i) => sum + Number(i.line_total || 0), 0);
    const factor = lines > 0 ? Number(detail.sale.total) / lines : 0;
    const sum = detail.items.reduce((acc, i) => acc + Math.round(unit(i) * (qty[i.id] ?? 0) * factor * 100) / 100, 0);
    return Math.max(0, Math.min(sum, Number(detail.sale.total) - Number(detail.sale.refunded_total || 0)) - Number(detail.sale.due_amount || 0));
  }, [detail, qty]);
  const picked = Object.values(qty).some((n) => n > 0);
  const asked = amount.trim() === "" ? null : Number(amount);
  const amountBad = asked !== null && (!Number.isFinite(asked) || asked < 0 || asked > full + 0.001);
  const part = asked !== null && !amountBad && asked < full;
  const needReason = part && !reason.trim();

  async function submit() {
    if (!picked || amountBad || needReason) return;
    setBusy(true);
    setError(null);
    const body: Record<string, unknown> = {
      items: Object.entries(qty)
        .filter(([, n]) => n > 0)
        .map(([sale_item_id, quantity]) => ({ sale_item_id, quantity })),
      refund_method: method,
      reason: reason.trim(),
      restock,
    };
    if (part) body.refund_amount = asked;
    const res = await api<{ refund_amount?: number }>(`/api/admin/pos/sales/${detail.sale.id}`, body);
    setBusy(false);
    if (!res.ok) return setError(res.error);
    onDone(res.data.refund_amount ?? (part ? (asked as number) : full));
  }

  return (
    <div className="fixed inset-0 z-[60] bg-black/40 flex items-end sm:items-center justify-center sm:p-4" onMouseDown={() => !busy && onClose()}>
      <div role="dialog" aria-modal aria-labelledby="return-title" className="w-full sm:max-w-xl max-h-[92vh] overflow-y-auto rounded-t-2xl sm:rounded-xl border border-border-light bg-surface-card shadow-2xl" onMouseDown={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between gap-2 px-5 pt-4">
          <h2 id="return-title" className="text-lg font-bold text-on-surface">
            {t("shop.bills.takeBack")} · {detail.sale.receipt_no}
          </h2>
          <button type="button" onClick={onClose} disabled={busy} aria-label={t("shop.common.close")} className="h-8 w-8 inline-flex items-center justify-center rounded-lg text-text-muted hover:bg-surface-subtle">
            <X className="w-4 h-4" />
          </button>
        </div>
        <p className="px-5 text-xs text-text-muted">{t("shop.sales.exchangeHint")}</p>

        <ul className="px-5 mt-3 divide-y divide-border-light border-y border-border-light">
          {detail.items.map((i) => {
            const max = left(i);
            const n = qty[i.id] ?? 0;
            const setN = (v: number) => setQty((c) => ({ ...c, [i.id]: Math.max(0, Math.min(max, v)) }));
            return (
              <li key={i.id} className={`flex items-center gap-3 py-2.5 ${max <= 0 ? "opacity-50" : ""}`}>
                <span className="min-w-0 flex-1 text-sm">
                  <span className="block truncate font-medium text-on-surface">
                    {i.title}
                    {i.variant_label && <span className="text-text-muted font-normal"> · {i.variant_label}</span>}
                  </span>
                  <span className="text-xs text-text-muted">
                    {taka(unit(i))} · {max > 0 ? t("shop.bills.canReturn", { n: max }) : t("shop.bills.allReturned")}
                  </span>
                </span>
                {max > 0 && (
                  <span className="inline-flex items-center rounded-lg border border-border-light">
                    <button type="button" onClick={() => setN(n - 1)} disabled={n <= 0} aria-label="−" className="h-9 w-9 inline-flex items-center justify-center disabled:opacity-30">
                      <Minus className="w-4 h-4" />
                    </button>
                    <span className="w-8 text-center text-sm font-bold tabular-nums">{n}</span>
                    <button type="button" onClick={() => setN(n + 1)} disabled={n >= max} aria-label="+" className="h-9 w-9 inline-flex items-center justify-center disabled:opacity-30">
                      <Plus className="w-4 h-4" />
                    </button>
                  </span>
                )}
              </li>
            );
          })}
        </ul>

        <div className="px-5 py-4 flex flex-col gap-3">
          <div>
            <p className="text-xs font-semibold text-text-muted mb-1.5">{t("shop.bills.moneyBackBy")}</p>
            <div className="flex flex-wrap gap-1.5">
              {PAY_METHODS.map((m) => (
                <button key={m} type="button" onClick={() => setMethod(m)} aria-pressed={method === m} className={`px-3 h-8 rounded-full border text-sm font-semibold ${method === m ? "bg-primary text-primary-foreground border-primary" : "border-border-light hover:bg-surface-subtle"}`}>
                  {t(`shop.method.${m}`)}
                </button>
              ))}
            </div>
          </div>
          <label className="flex flex-col gap-1">
            <span className="text-xs font-semibold text-text-muted">{t("shop.sales.giveBack")}</span>
            <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ""))} placeholder={taka(full)} disabled={!picked} className="h-10 rounded-lg border border-border-light bg-surface-subtle px-3 text-sm tabular-nums disabled:opacity-50" />
            <span className={`text-xs ${amountBad ? "text-badge-discount" : "text-text-muted"}`}>
              {amountBad ? t("shop.sales.giveBackTooMuch", { amount: taka(full) }) : part ? t("shop.sales.kept", { full: taka(full), kept: taka(full - (asked as number)) }) : t("shop.sales.giveBackHint", { amount: taka(full) })}
            </span>
          </label>
          <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder={part ? t("shop.sales.partReason") : t("shop.sales.reason")} className={`h-10 rounded-lg border bg-surface-subtle px-3 text-sm ${needReason ? "border-badge-discount" : "border-border-light"}`} />
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={restock} onChange={(e) => setRestock(e.target.checked)} />
            {t("shop.sales.restock")}
          </label>
          {error && <p className="text-sm text-badge-discount">{error}</p>}
        </div>

        <div className="flex items-center gap-2 px-5 pb-5">
          <button type="button" className={kitPrimary} disabled={!picked || amountBad || needReason || busy} onClick={submit}>
            {t("shop.bills.confirmReturn", { amount: taka(part ? (asked as number) : full) })}
          </button>
          <button type="button" className={kitSecondary} disabled={busy} onClick={onClose}>
            {t("shop.bills.cancel")}
          </button>
        </div>
      </div>
    </div>
  );
}
