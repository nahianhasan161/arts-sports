"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Ban, Check, History as HistoryIcon, MessageCircle, Package, PackageCheck, Phone, RotateCcw, ShoppingCart, Truck, Undo2, XCircle } from "lucide-react";
import { useT } from "@/i18n/client";
import { api, dateTime } from "@/components/admin/pos/api";
import { ONLINE } from "@/components/admin/nav";
import { EmptyState } from "@/components/admin/shell/EmptyState";
import {
  ActionBar, Field, FieldGrid, RecordLayout, Sheet, SheetTitle, SmartButton, SmartButtons, StatusBar, StatusPill, Timeline, Totals,
  kitSecondary, type TimelineEntry,
} from "@/components/admin/shell/Record";
import { OrderOpsPanel, CONFIRMATION_LABEL, RISK_STYLE, type OrderOps } from "@/components/admin/OrderOpsPanel";
import { PaymentTransactionsTable } from "@/components/admin/payments/PaymentTransactionsTable";
import { useOrderActions } from "./OrderActions";
import { OrderFixDialog, isSent, type FixMode } from "./CancelReturn";

interface Item {
  id: string;
  title: string;
  size: string;
  color: string;
  quantity: number;
  unit_price: number;
  image: string | null;
}

interface Supply {
  id: string;
  order_item_id: string;
  supplier: string;
  quantity: number;
  status: string;
}

type Order = OrderOps & {
  status: string;
  customer_email: string | null;
  delivery_address: string;
  city: string;
  notes: string | null;
  payment_method: string;
  subtotal: number;
  discount_total: number | null;
  coupon_code: string | null;
  coupon_discount_total: number | null;
  points_discount: number | null;
  points_used: number | null;
  shipping_fee: number;
  total_amount: number;
  created_at: string;
  order_items: Item[];
  supply: Supply[];
};

interface HistoryRow {
  id: string;
  at: string;
  who: string | null;
  kind: string;
  action: "insert" | "update" | "delete";
  changes: Record<string, unknown>;
  reason: string | null;
}

interface Message {
  id: string;
  channel: string;
  template: string;
  status: string;
  action_url: string | null;
  created_at: string;
}

interface Detail {
  order: Order;
  history: HistoryRow[];
  messages: Message[];
  phone: { orders: number; delivered: number; rejected: number };
}

const STEPS = ["pending", "processing", "shipped", "delivered"] as const;
type Step = (typeof STEPS)[number];
const isStep = (s: string): s is Step => (STEPS as readonly string[]).includes(s);
const money = (n: unknown) => `৳${new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 }).format(Number(n) || 0)}`;
/** Columns worth a line in the history when staff change them by hand. */
const SHOWN = ["customer_name", "customer_phone", "customer_email", "delivery_address", "city", "notes", "shipping_fee", "total_amount"];

/** One website order as its own page: where it stands, everything about it, and what happened to it. */
export function OrderRecord({ id }: { id: string }) {
  const { t } = useT();
  const [data, setData] = useState<Detail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const res = await api<Detail>(`/api/admin/orders/${encodeURIComponent(id)}`);
    if (!res.ok) return setError(res.error);
    setError(null);
    setData(res.data);
  }, [id]);

  useEffect(() => {
    const timer = setTimeout(() => void load(), 0);
    return () => clearTimeout(timer);
  }, [load]);

  const { reject, reopen, dialog } = useOrderActions(load);
  const [fix, setFix] = useState<FixMode | null>(null);
  const listHref = `${ONLINE}/orders`;

  if (error)
    return (
      <EmptyState icon={Package} title={t("admin.orders.page.notFound")} text={error} action={<Link href={listHref} className={kitSecondary}>{t("admin.orders.page.backToList")}</Link>} />
    );
  if (!data)
    return (
      <div className="grid xl:grid-cols-[minmax(0,1fr)_24rem] gap-4">
        <div className="h-[28rem] rounded-lg border border-border-light bg-surface-card animate-pulse" />
        <div className="h-64 rounded-lg border border-border-light bg-surface-card animate-pulse" />
      </div>
    );

  const o = data.order;
  const rejected = o.confirmation_status === "rejected";
  const cancelled = o.status === "cancelled";
  const statusName = (s: unknown) =>
    typeof s === "string" ? (isStep(s) ? t(`admin.orders.page.steps.${s}`) : s === "cancelled" ? t("admin.orders.page.cancelled") : s) : "—";

  async function setStatus(status: string) {
    setSaving(true);
    const res = await api("/api/admin/orders", { id: o.id, status }, "PUT");
    setSaving(false);
    if (!res.ok) return setError(res.error);
    void load();
  }

  const timeline: TimelineEntry[] = [];
  for (const h of data.history) {
    const who = h.action === "insert" && h.kind === "anon" ? t("admin.orders.history.customer") : h.who ?? (h.kind === "user" ? undefined : t("admin.orders.history.system"));
    const c = h.changes as Record<string, { from?: unknown; to?: unknown } & Record<string, unknown>>;
    if (h.action === "insert") {
      timeline.push({ id: h.id, at: h.at, who, icon: ShoppingCart, tone: "info", title: t("admin.orders.history.placed", { total: money((h.changes as Record<string, unknown>).total_amount) }) });
      continue;
    }
    const titles: string[] = [];
    let tone: TimelineEntry["tone"];
    let icon: TimelineEntry["icon"] = HistoryIcon;
    const to = (k: string) => (c[k] && typeof c[k] === "object" ? c[k].to : undefined);
    const from = (k: string) => (c[k] && typeof c[k] === "object" ? c[k].from : undefined);
    if (from("status") === "cancelled" && to("status") !== "cancelled") {
      titles.push(t("admin.orders.reopen.button"));
      icon = Undo2;
    } else if (to("confirmation_status") === "rejected") {
      titles.push(t("admin.orders.history.rejected"));
      tone = "bad";
      icon = Ban;
    } else {
      const conf = to("confirmation_status");
      if (conf === "confirmed") {
        titles.push(t("admin.orders.history.confirmed", { via: String(to("confirmed_via") ?? o.confirmed_via ?? "") }));
        tone = "good";
        icon = Check;
      } else if (conf === "needs_call") titles.push(t("admin.orders.history.needsCall"));
      else if (conf === "awaiting_payment") titles.push(t("admin.orders.history.awaiting"));
      else if (conf === "unconfirmed") titles.push(t("admin.orders.history.unconfirmed"));
      if (c.status && to("status") !== "processing") {
        titles.push(t("admin.orders.history.status", { from: statusName(from("status")), to: statusName(to("status")) }));
        if (to("status") === "delivered") {
          tone = "good";
          icon = PackageCheck;
        } else if (to("status") === "shipped") {
          icon = Truck;
        } else if (to("status") === "cancelled") {
          tone = "bad";
          icon = XCircle;
        }
      }
    }
    if (to("courier_consignment_id")) {
      titles.push(t("admin.orders.history.booked", { courier: String(to("courier") ?? o.courier ?? "") }));
      icon = Truck;
    } else if (c.courier_status) titles.push(t("admin.orders.history.courier", { status: String(to("courier_status") ?? "—") }));
    if (to("cod_settled_at")) titles.push(t("admin.orders.history.paid"));
    const other = SHOWN.filter((k) => k in c);
    if (other.length) titles.push(t("admin.orders.history.changed", { fields: other.map((k) => k.replace(/_/g, " ")).join(", ") }));
    if (!titles.length) continue;
    timeline.push({
      id: h.id,
      at: h.at,
      who,
      icon,
      tone,
      title: titles[0],
      lines: [...titles.slice(1), h.reason ? t("admin.orders.history.why", { reason: h.reason }) : null].filter(Boolean),
    });
  }
  for (const m of data.messages) {
    timeline.push({
      id: `m-${m.id}`,
      at: m.created_at,
      icon: MessageCircle,
      title: t("admin.orders.history.message", { channel: m.channel, status: m.status }),
      lines: [m.template.replace(/_/g, " ")],
    });
  }

  const supplyFor = (itemId: string) => o.supply.filter((s) => s.order_item_id === itemId && s.status === "to_bring");

  return (
    <>
      <RecordLayout aside={<Timeline entries={timeline} title={t("admin.orders.history.title")} />}>
        <ActionBar
          status={
            cancelled ? (
              <StatusPill tone="bad">{rejected ? t("admin.orders.page.rejected") : t("admin.orders.page.cancelled")}</StatusPill>
            ) : isStep(o.status) ? (
              <StatusBar steps={STEPS.map((s) => ({ id: s, label: t(`admin.orders.page.steps.${s}`) }))} current={o.status} />
            ) : (
              <StatusPill tone="muted">{o.status}</StatusPill>
            )
          }
        >
          <Link href={listHref} className={kitSecondary}>
            ← {t("admin.orders.page.backToList")}
          </Link>
          <a href={`tel:${o.customer_phone}`} className={kitSecondary}>
            <Phone className="w-4 h-4" /> {o.customer_phone}
          </a>
          {!cancelled && (
            <label className="inline-flex items-center gap-2 text-sm text-text-muted">
              {t("admin.orders.page.changeStatus")}
              <select value={o.status} disabled={saving} onChange={(e) => void setStatus(e.target.value)} className="h-9 rounded-lg border border-border-light bg-surface-card px-2 text-sm text-on-surface">
                {STEPS.map((s) => (
                  <option key={s} value={s}>
                    {t(`admin.orders.page.steps.${s}`)}
                  </option>
                ))}
              </select>
            </label>
          )}
          {!cancelled && (
            <button type="button" onClick={() => reject(o)} className={`${kitSecondary} text-badge-discount`}>
              <Ban className="w-4 h-4" /> {t("admin.orders.reject.button")}
            </button>
          )}
          {!cancelled && !isSent(o) && (
            <button type="button" onClick={() => setFix("cancel")} className={`${kitSecondary} text-badge-discount`}>
              <XCircle className="w-4 h-4" /> {t("admin.orderFix.cancelButton")}
            </button>
          )}
          {!cancelled && isSent(o) && (
            <button type="button" onClick={() => setFix("return")} className={kitSecondary}>
              <Undo2 className="w-4 h-4" /> {t("admin.orderFix.returnButton")}
            </button>
          )}
          {cancelled && rejected && (
            <button type="button" onClick={() => void reopen(o)} className={kitSecondary}>
              <RotateCcw className="w-4 h-4" /> {t("admin.orders.reopen.button")}
            </button>
          )}
        </ActionBar>

        <Sheet ribbon={cancelled ? (rejected ? t("admin.orders.page.rejected") : t("admin.orders.page.cancelled")) : undefined} ribbonTone="bad">
          <SheetTitle kind={t("admin.orders.page.kind")} title={o.id} sub={t("admin.orders.page.placed", { date: dateTime(o.created_at) })} />

          <SmartButtons>
            <SmartButton icon={ShoppingCart} label={t("admin.orders.page.phoneOrders")} value={data.phone.orders} />
            <SmartButton icon={PackageCheck} label={t("admin.orders.page.phoneDelivered")} value={data.phone.delivered} />
            <SmartButton icon={Ban} label={t("admin.orders.page.phoneRejected")} value={data.phone.rejected} tone={data.phone.rejected > 0 ? "bad" : undefined} />
          </SmartButtons>

          <div className="mt-5">
            <FieldGrid>
              <Field label={t("admin.orders.page.customer")}>{o.customer_name}</Field>
              <Field label={t("admin.orders.page.phone")}>
                <a href={`tel:${o.customer_phone}`} className="text-primary underline">
                  {o.customer_phone}
                </a>
              </Field>
              <Field label={t("admin.orders.page.email")}>{o.customer_email || null}</Field>
              <Field label={t("admin.orders.page.area")}>{[o.thana, o.district].filter(Boolean).join(", ") || o.city}</Field>
              <Field label={t("admin.orders.page.address")}>{o.delivery_address}</Field>
              <Field label={t("admin.orders.page.payment")}>
                <span className="uppercase">{o.payment_method}</span>
                {o.payment_plan && o.payment_plan !== "cod" ? ` · ${o.payment_plan}` : ""}
              </Field>
              <Field label={t("admin.orders.page.confirmation")}>
                {CONFIRMATION_LABEL[o.confirmation_status ?? "unconfirmed"] ?? o.confirmation_status}
                {o.risk_level && <span className={`ml-2 px-1.5 py-0.5 rounded text-[10px] font-bold uppercase ${RISK_STYLE[o.risk_level]}`}>{o.risk_level} risk</span>}
              </Field>
              <Field label={t("admin.orders.page.source")}>{o.utm_source ?? (o.fbclid ? "facebook" : null)}</Field>
              {o.notes && <Field label={t("admin.orders.page.note")}>{o.notes}</Field>}
            </FieldGrid>
          </div>

          <h3 className="mt-6 mb-2 text-xs font-semibold uppercase tracking-wider text-text-muted">{t("admin.orders.page.items")}</h3>
          <ul className="divide-y divide-border-light rounded-lg border border-border-light">
            {o.order_items.map((item) => (
              <li key={item.id} className="flex items-center gap-3 p-2.5">
                {item.image ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={item.image} alt="" className="w-12 h-12 rounded object-cover" />
                ) : (
                  <span className="w-12 h-12 rounded bg-surface-subtle flex items-center justify-center">
                    <Package className="w-5 h-5 text-text-muted" />
                  </span>
                )}
                <div className="min-w-0 flex-1 text-sm">
                  <p className="font-medium text-on-surface">{item.title}</p>
                  <p className="text-xs text-text-muted">
                    {[item.size, item.color].filter(Boolean).join(" · ")} · {t("admin.orders.page.qty", { n: item.quantity })}
                  </p>
                  {supplyFor(item.id).map((s) => (
                    <p key={s.id} className="mt-1 inline-flex items-center gap-1 rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-semibold text-amber-800">
                      <Truck className="w-3 h-3" /> {s.supplier} · {s.quantity}
                    </p>
                  ))}
                </div>
                <p className="text-sm font-semibold tabular-nums text-on-surface">{money(item.unit_price * item.quantity)}</p>
              </li>
            ))}
          </ul>

          <Totals
            rows={[
              { label: t("admin.orders.page.subtotal"), value: money(o.subtotal) },
              { label: t("admin.orders.page.coupon", { code: o.coupon_code ?? "" }), value: `−${money(o.coupon_discount_total)}`, hidden: !Number(o.coupon_discount_total) },
              { label: t("admin.orders.page.points"), value: `−${money(o.points_discount)}`, hidden: !Number(o.points_discount) },
              { label: t("admin.orders.page.delivery"), value: money(o.shipping_fee) },
              { label: t("admin.orders.page.total"), value: money(o.total_amount), strong: true },
            ]}
          />
        </Sheet>

        <section className="rounded-lg border border-border-light bg-surface-card p-4">
          <h3 className="mb-3 text-sm font-bold text-on-surface">{t("admin.orders.page.handle")}</h3>
          <OrderOpsPanel order={o} onChanged={load} onReject={() => reject(o)} />
        </section>

        <section className="rounded-lg border border-border-light bg-surface-card p-4">
          <h3 className="mb-3 text-sm font-bold text-on-surface">{t("admin.orders.page.money")}</h3>
          <PaymentTransactionsTable orderId={o.id} />
        </section>

        <section className="rounded-lg border border-border-light bg-surface-card p-4">
          <h3 className="mb-3 text-sm font-bold text-on-surface">{t("admin.orders.page.messages")}</h3>
          {data.messages.length === 0 ? (
            <p className="text-sm text-text-muted">{t("admin.orders.page.noMessages")}</p>
          ) : (
            <ul className="flex flex-col gap-1.5 text-sm">
              {data.messages.map((m) => (
                <li key={m.id} className="flex flex-wrap items-center gap-2">
                  <span className="text-text-muted tabular-nums text-xs">{dateTime(m.created_at)}</span>
                  <span className="font-medium">{m.template.replace(/_/g, " ")}</span>
                  <StatusPill tone={m.status === "sent" ? "good" : m.status === "failed" ? "bad" : "muted"}>
                    {m.channel} · {m.status}
                  </StatusPill>
                  {m.action_url && (
                    <a href={m.action_url} target="_blank" rel="noopener noreferrer" className="text-primary underline text-xs">
                      WhatsApp
                    </a>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      </RecordLayout>
      {dialog}
      {fix && (
        <OrderFixDialog
          mode={fix}
          order={o}
          onClose={() => setFix(null)}
          onDone={() => {
            setFix(null);
            void load();
          }}
        />
      )}
    </>
  );
}

