"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Ban, ChevronLeft, ChevronRight, Loader2, Package, Search, Undo2, X } from "lucide-react";
import { useT } from "@/i18n/client";
import { useToast } from "@/components/ui/toast";
import { api, dateTime } from "@/components/admin/pos/api";
import { formatTaka } from "@/lib/pricing";

/**
 * Cancel a website order or take items back, from anywhere:
 * the order page (order already known) or the Cancellations / Returns lists
 * (staff browse or search the orders first). One dialog, two modes.
 *
 * Cancel = POST /api/admin/cancellations, then (by default) approve + execute,
 * which refunds what was paid and frees the held stock.
 * Return = POST /api/admin/returns (a request; approve / receive / refund in
 * the Returns list).
 */

export type FixMode = "cancel" | "return";

export interface FixOrderLine {
  id: string;
  title: string;
  size: string | null;
  color: string | null;
  quantity: number;
  unit_price: number;
  image: string | null;
}

export interface FixOrder {
  id: string;
  created_at: string;
  customer_name: string;
  customer_phone: string;
  total_amount: number;
  status: string;
  confirmation_status?: string | null;
  courier?: string | null;
  courier_consignment_id?: string | null;
  order_items?: FixOrderLine[];
}

const SENT = ["shipped", "delivered", "returned"];
export const isSent = (o: { status: string }) => SENT.includes(o.status);

const REASONS = ["changed_mind", "wrong_item", "damaged_item", "not_as_described", "delivery_delay", "duplicate", "billing_error", "other"] as const;
type Reason = (typeof REASONS)[number];
/** Stored in English, so the list and the history read the same for everyone. */
const REASON_WORDS: Record<Reason, string> = {
  changed_mind: "Customer changed mind",
  wrong_item: "Wrong item",
  damaged_item: "Damaged item",
  not_as_described: "Not as described",
  delivery_delay: "Delivery too late",
  duplicate: "Duplicate order",
  billing_error: "Billing error",
  other: "Other",
};

const input = "block w-full rounded-lg border border-border-light bg-surface-subtle px-3 py-2 text-sm text-on-surface focus:outline-none focus:ring-1 focus:ring-primary";
const ghost = "inline-flex items-center justify-center gap-1.5 h-10 px-4 rounded-lg border border-border-light text-sm font-semibold text-on-surface hover:bg-surface-subtle disabled:opacity-50";

/** The dialog. Without `order`, staff pick one first. */
export function OrderFixDialog({ mode, order, onClose, onDone }: { mode: FixMode; order?: FixOrder | null; onClose: () => void; onDone: () => void }) {
  const { t } = useT();
  const [picked, setPicked] = useState<FixOrder | null>(order ?? null);
  const [busy, setBusy] = useState(false);
  const preset = Boolean(order);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !busy && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  const title = picked
    ? t(mode === "cancel" ? "admin.orderFix.cancelTitle" : "admin.orderFix.returnTitle", { id: picked.id })
    : t(mode === "cancel" ? "admin.orderFix.pickCancel" : "admin.orderFix.pickReturn");

  return (
    <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-black/40 p-0 sm:p-4" onClick={() => !busy && onClose()}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="order-fix-title"
        className="flex max-h-[92vh] w-full sm:max-w-2xl flex-col rounded-t-2xl sm:rounded-2xl border border-border-light bg-surface-card shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start gap-3 border-b border-border-light p-5">
          <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${mode === "cancel" ? "bg-badge-discount/10 text-badge-discount" : "bg-primary/10 text-primary"}`}>
            {mode === "cancel" ? <Ban className="w-5 h-5" /> : <Undo2 className="w-5 h-5" />}
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="order-fix-title" className="text-base font-bold text-on-surface">
              {title}
            </h2>
            {picked && (
              <p className="mt-0.5 text-sm text-text-muted">
                {picked.customer_name} · {picked.customer_phone} · {formatTaka(Number(picked.total_amount))}
              </p>
            )}
            {picked && !preset && (
              <button type="button" onClick={() => setPicked(null)} disabled={busy} className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline">
                <ChevronLeft className="w-3.5 h-3.5" /> {t("admin.orderFix.change")}
              </button>
            )}
          </div>
          <button type="button" onClick={onClose} disabled={busy} className="p-1 rounded-lg text-text-muted hover:bg-surface-subtle" aria-label={t("admin.orderFix.close")}>
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-5">
          {!picked ? (
            <OrderPicker mode={mode} onPick={setPicked} />
          ) : mode === "cancel" ? (
            <CancelForm order={picked} onBusy={setBusy} onClose={onClose} onDone={onDone} />
          ) : (
            <ReturnForm order={picked} onBusy={setBusy} onClose={onClose} onDone={onDone} />
          )}
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ picker */

const FILTERS: Record<FixMode, string[]> = {
  cancel: ["", "pending", "processing"],
  return: ["delivered", "shipped", ""],
};
const PAGE = 10;

/** Browse the latest orders (newest first), narrow by status, or search. */
export function OrderPicker({ mode, onPick }: { mode: FixMode; onPick: (o: FixOrder) => void }) {
  const { t } = useT();
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState(FILTERS[mode][0]);
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState<FixOrder[] | null>(null);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState<string | null>(null);

  // Typing waits a moment before asking the server.
  useEffect(() => {
    const timer = setTimeout(() => {
      setQuery(q.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [q]);

  useEffect(() => {
    let live = true;
    const params = new URLSearchParams({ page: String(page), limit: String(PAGE), scope: "active" });
    if (status) params.set("status", status);
    if (query) params.set("q", query);
    void api<{ data: FixOrder[]; pagination: { total: number } }>(`/api/admin/orders?${params}`).then((res) => {
      if (!live) return;
      if (!res.ok) {
        setError(res.error);
        setRows([]);
        return;
      }
      setError(null);
      setRows(res.data.data ?? []);
      setTotal(res.data.pagination?.total ?? 0);
    });
    return () => {
      live = false;
    };
  }, [page, status, query]);

  const pages = Math.max(1, Math.ceil(total / PAGE));

  return (
    <div className="flex flex-col gap-3">
      <div className="relative">
        <Search className="absolute left-3 top-2.5 w-4 h-4 text-text-muted" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("admin.orderFix.search")} className={`${input} pl-9`} autoFocus />
      </div>
      <div className="flex flex-wrap gap-2">
        {FILTERS[mode].map((s) => (
          <button
            key={s || "all"}
            type="button"
            onClick={() => {
              setStatus(s);
              setPage(1);
            }}
            aria-pressed={status === s}
            className={`rounded-full border px-3 py-1 text-xs font-semibold ${status === s ? "border-primary bg-primary/10 text-primary" : "border-border-light text-on-surface hover:bg-surface-subtle"}`}
          >
            {t(`admin.orderFix.filters.${(s || "all") as "all"}`)}
          </button>
        ))}
      </div>

      {error && <p className="text-sm text-badge-discount">{error}</p>}

      <ul className="flex flex-col divide-y divide-border-light rounded-lg border border-border-light">
        {rows === null ? (
          Array.from({ length: 4 }).map((_, i) => <li key={i} className="h-14 animate-pulse bg-surface-subtle/50" />)
        ) : rows.length === 0 ? (
          <li className="px-4 py-8 text-center text-sm text-text-muted">{t("admin.orderFix.none")}</li>
        ) : (
          rows.map((o) => {
            const sent = isSent(o);
            const blocked = mode === "cancel" && sent;
            const hint = blocked ? t("admin.orderFix.sentUseReturn") : mode === "return" && !sent ? t("admin.orderFix.notSentHint") : null;
            const pieces = (o.order_items ?? []).reduce((n, i) => n + Number(i.quantity), 0);
            return (
              <li key={o.id}>
                <button
                  type="button"
                  disabled={blocked}
                  onClick={() => onPick(o)}
                  className="flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-surface-subtle disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-x-2 text-sm">
                      <span className="font-mono font-semibold text-primary">{o.id}</span>
                      <StatusTag status={o.status} />
                    </p>
                    <p className="truncate text-xs text-text-muted">
                      {o.customer_name} · {o.customer_phone} · {dateTime(o.created_at)}
                    </p>
                    {hint && <p className="text-[11px] font-semibold text-on-surface-variant">{hint}</p>}
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="text-sm font-bold text-on-surface">{formatTaka(Number(o.total_amount))}</p>
                    <p className="text-[11px] text-text-muted">{t("admin.orderFix.pieces", { n: pieces })}</p>
                  </div>
                  <ChevronRight className="w-4 h-4 shrink-0 text-text-muted" />
                </button>
              </li>
            );
          })
        )}
      </ul>

      {total > PAGE && (
        <div className="flex items-center justify-between text-xs text-text-muted">
          <button type="button" onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page <= 1} className="inline-flex items-center gap-1 rounded-lg px-2 py-1 hover:bg-surface-subtle disabled:opacity-40">
            <ChevronLeft className="w-4 h-4" /> {t("admin.orderFix.prev")}
          </button>
          <span>{t("admin.orderFix.page", { page, pages })}</span>
          <button type="button" onClick={() => setPage((p) => Math.min(pages, p + 1))} disabled={page >= pages} className="inline-flex items-center gap-1 rounded-lg px-2 py-1 hover:bg-surface-subtle disabled:opacity-40">
            {t("admin.orderFix.next")} <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      )}
    </div>
  );
}

function StatusTag({ status }: { status: string }) {
  const { t } = useT();
  const known = ["pending", "processing", "shipped", "delivered"].includes(status);
  return (
    <span className="rounded-full bg-surface-subtle px-2 py-0.5 text-[11px] font-semibold text-on-surface-variant">
      {known ? t(`admin.orderFix.filters.${status as "pending"}`) : status}
    </span>
  );
}

/* ------------------------------------------------------------------ cancel */

function CancelForm({ order, onBusy, onClose, onDone }: { order: FixOrder; onBusy: (b: boolean) => void; onClose: () => void; onDone: () => void }) {
  const { t } = useT();
  const { toast } = useToast();
  const [reason, setReason] = useState<Reason>("changed_mind");
  const [details, setDetails] = useState("");
  const [note, setNote] = useState("");
  const [now, setNow] = useState(true);
  const [paid, setPaid] = useState<number | null>(null);
  const [refund, setRefund] = useState("0");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // What can be given back (the order's settled payments minus refunds).
  useEffect(() => {
    let live = true;
    void api<{ data: { refundable_now: number } }>(`/api/orders/${encodeURIComponent(order.id)}/financials`).then((res) => {
      if (!live) return;
      const n = res.ok ? Number(res.data.data?.refundable_now ?? 0) : 0;
      setPaid(n);
      setRefund(String(n));
    });
    return () => {
      live = false;
    };
  }, [order.id]);

  const sent = isSent(order);

  async function submit() {
    const amount = Number(refund || 0);
    if (!Number.isFinite(amount) || amount < 0 || (paid !== null && amount > paid)) return setError(t("admin.orderFix.badRefund", { max: formatTaka(paid ?? 0) }));
    setBusy(true);
    onBusy(true);
    setError(null);
    const text = [REASON_WORDS[reason], details.trim()].filter(Boolean).join(": ");
    const created = await api<{ data: { id: string } }>("/api/admin/cancellations", {
      order_id: order.id,
      type: "order",
      reason: text,
      reason_category: reason,
      refund_amount: amount,
      notes: note.trim() || null,
    });
    if (!created.ok) {
      setBusy(false);
      onBusy(false);
      return setError(created.error);
    }
    if (!now) {
      toast(t("admin.orderFix.doneRequest"), "success");
      return onDone();
    }
    const id = created.data.data.id;
    const approved = await api("/api/admin/cancellations", { id, action: "approve" }, "PATCH");
    const executed = approved.ok ? await api<{ note?: string }>("/api/admin/cancellations", { id, action: "execute", refund_amount: amount }, "PATCH") : approved;
    setBusy(false);
    onBusy(false);
    if (!executed.ok) {
      // Saved, not applied: say so and let the list finish it.
      toast(t("admin.orderFix.halfDone", { error: executed.error }), "error");
      return onDone();
    }
    toast(t("admin.orderFix.doneNow"), "success");
    if (executed.data.note) toast(executed.data.note, "warning");
    onDone();
  }

  if (sent) {
    return (
      <div className="flex flex-col gap-4">
        <p className="rounded-lg bg-badge-discount/10 px-3 py-2 text-sm text-badge-discount">{t("admin.orderFix.sentUseReturn")}</p>
        <div className="flex justify-end">
          <button type="button" onClick={onClose} className={ghost}>
            {t("admin.orderFix.close")}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-text-muted">{t("admin.orderFix.cancelText")}</p>
      <ItemsPreview lines={order.order_items ?? []} />

      <div>
        <p className="mb-2 text-xs font-semibold text-on-surface-variant">{t("admin.orderFix.why")}</p>
        <div className="flex flex-wrap gap-2">
          {REASONS.map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setReason(r)}
              aria-pressed={reason === r}
              className={`rounded-full border px-3 py-1.5 text-sm font-semibold ${reason === r ? "border-badge-discount bg-badge-discount/10 text-badge-discount" : "border-border-light text-on-surface hover:bg-surface-subtle"}`}
            >
              {t(`admin.orderFix.reasons.${r}`)}
            </button>
          ))}
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-xs font-semibold text-on-surface-variant">
          {t("admin.orderFix.details")}
          <input value={details} onChange={(e) => setDetails(e.target.value)} maxLength={200} className={`mt-1 ${input}`} />
        </label>
        <label className="text-xs font-semibold text-on-surface-variant">
          {t("admin.orderFix.note")}
          <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} className={`mt-1 ${input}`} />
        </label>
      </div>

      {paid === null ? (
        <p className="text-sm text-text-muted">
          <Loader2 className="mr-1 inline w-4 h-4 animate-spin" />
          {t("admin.orderFix.loading")}
        </p>
      ) : paid > 0 ? (
        <label className="text-xs font-semibold text-on-surface-variant">
          {t("admin.orderFix.refund", { paid: formatTaka(paid) })}
          <input type="number" min={0} max={paid} step="1" value={refund} onChange={(e) => setRefund(e.target.value)} className={`mt-1 ${input} sm:max-w-[12rem]`} />
        </label>
      ) : (
        <p className="text-sm text-text-muted">{t("admin.orderFix.noRefund")}</p>
      )}

      {order.courier_consignment_id && (
        <p className="rounded-lg bg-amber-500/10 px-3 py-2 text-sm text-on-surface">{t("admin.orderFix.courierBooked", { courier: order.courier ?? "courier" })}</p>
      )}

      <label className="flex items-start gap-2 text-sm text-on-surface">
        <input type="checkbox" checked={now} onChange={(e) => setNow(e.target.checked)} className="mt-0.5" />
        <span>
          {t("admin.orderFix.now")}
          {!now && <span className="block text-xs text-text-muted">{t("admin.orderFix.nowOff")}</span>}
        </span>
      </label>

      {error && <p className="text-sm text-badge-discount">{error}</p>}

      <div className="flex justify-end gap-2">
        <button type="button" onClick={onClose} disabled={busy} className={ghost}>
          {t("admin.orderFix.keep")}
        </button>
        <button type="button" onClick={() => void submit()} disabled={busy || paid === null} className="inline-flex items-center gap-2 h-10 px-4 rounded-lg bg-badge-discount text-sm font-bold text-white hover:opacity-90 disabled:opacity-60">
          {busy && <Loader2 className="w-4 h-4 animate-spin" />}
          {now ? t("admin.orderFix.confirmCancel") : t("admin.orderFix.saveRequest")}
        </button>
      </div>
    </div>
  );
}

function ItemsPreview({ lines }: { lines: FixOrderLine[] }) {
  const { t } = useT();
  if (!lines.length) return null;
  return (
    <ul className="flex flex-col gap-1.5">
      {lines.map((l) => (
        <li key={l.id} className="flex items-center gap-3 rounded-lg border border-border-light p-2">
          <Thumb line={l} />
          <p className="min-w-0 flex-1 truncate text-xs font-semibold text-on-surface">{l.title}</p>
          <span className="text-xs text-text-muted">{t("admin.orderFix.qty", { n: l.quantity })}</span>
        </li>
      ))}
    </ul>
  );
}

function Thumb({ line }: { line: FixOrderLine }): ReactNode {
  return line.image ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={line.image} alt="" className="w-10 h-12 shrink-0 rounded object-cover" />
  ) : (
    <div className="w-10 h-12 shrink-0 bg-surface-subtle rounded flex items-center justify-center">
      <Package className="w-4 h-4 text-text-muted" />
    </div>
  );
}

/* ------------------------------------------------------------------ return */

function ReturnForm({ order, onBusy, onClose, onDone }: { order: FixOrder; onBusy: (b: boolean) => void; onClose: () => void; onDone: () => void }) {
  const { t } = useT();
  const { toast } = useToast();
  const lines = order.order_items ?? [];
  const [scope, setScope] = useState<"all" | "some">("all");
  const [qty, setQty] = useState<Record<string, string>>(() => Object.fromEntries(lines.map((l) => [l.id, "0"])));
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    const items =
      scope === "all"
        ? lines.map((l) => ({ order_item_id: l.id, quantity: Number(l.quantity) }))
        : lines.map((l) => ({ order_item_id: l.id, quantity: Math.floor(Number(qty[l.id] ?? 0)) })).filter((i) => i.quantity > 0);
    if (!items.length) return setError(t("admin.orderFix.pickOne"));
    setBusy(true);
    onBusy(true);
    setError(null);
    const res = await fetch("/api/admin/returns", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ order_id: order.id, reason: reason.trim() || null, notes: note.trim() || null, items }),
    })
      .then(async (r) => ({ ok: r.ok, json: await r.json().catch(() => ({})) }))
      .catch(() => ({ ok: false, json: { error: t("admin.orderFix.offline") } }));
    setBusy(false);
    onBusy(false);
    // The shared quantity rule says which line and by how much (`detail`).
    if (!res.ok) return setError(res.json?.detail ?? res.json?.error ?? "Could not save the return");
    toast(t("admin.orderFix.returnDone"), "success");
    onDone();
  }

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-text-muted">{t("admin.orderFix.returnText")}</p>
      {!isSent(order) && <p className="rounded-lg bg-amber-500/10 px-3 py-2 text-sm text-on-surface">{t("admin.orderFix.notSentHint")}</p>}

      <div className="flex gap-2">
        {(["all", "some"] as const).map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => setScope(s)}
            aria-pressed={scope === s}
            className={`flex-1 rounded-lg border px-3 py-2 text-xs font-bold uppercase tracking-wider ${scope === s ? "border-primary bg-primary/10 text-primary" : "border-border-light text-on-surface-variant hover:bg-surface-subtle"}`}
          >
            {t(s === "all" ? "admin.orderFix.allItems" : "admin.orderFix.someItems")}
          </button>
        ))}
      </div>

      <ul className="flex flex-col gap-2">
        {lines.map((l) => (
          <li key={l.id} className="flex items-center gap-3 rounded-lg border border-border-light p-2">
            <Thumb line={l} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-semibold text-on-surface">{l.title}</p>
              <p className="text-[11px] text-text-muted">
                {[l.size, l.color].filter(Boolean).join(" · ")}
                {l.size || l.color ? " · " : ""}
                {t("admin.orderFix.each", { price: formatTaka(Number(l.unit_price)), n: l.quantity })}
              </p>
            </div>
            <input
              type="number"
              min={0}
              max={l.quantity}
              value={scope === "all" ? String(l.quantity) : (qty[l.id] ?? "0")}
              disabled={scope === "all"}
              onChange={(e) => setQty({ ...qty, [l.id]: e.target.value })}
              aria-label={t("admin.orderFix.qtyLabel", { title: l.title })}
              className="w-16 h-9 rounded-lg border border-border-light bg-surface-card px-2 text-center text-sm disabled:bg-surface-subtle"
            />
          </li>
        ))}
      </ul>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-xs font-semibold text-on-surface-variant">
          {t("admin.orderFix.returnReason")}
          <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t("admin.orderFix.returnReasonHint")} maxLength={200} className={`mt-1 ${input}`} />
        </label>
        <label className="text-xs font-semibold text-on-surface-variant">
          {t("admin.orderFix.note")}
          <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} className={`mt-1 ${input}`} />
        </label>
      </div>

      {error && <p className="text-sm text-badge-discount">{error}</p>}

      <div className="flex justify-end gap-2">
        <button type="button" onClick={onClose} disabled={busy} className={ghost}>
          {t("admin.orderFix.close")}
        </button>
        <button type="button" onClick={() => void submit()} disabled={busy || !lines.length} className="inline-flex items-center gap-2 h-10 px-4 rounded-lg bg-primary text-sm font-bold text-white hover:bg-primary-container disabled:opacity-60">
          {busy && <Loader2 className="w-4 h-4 animate-spin" />}
          {t("admin.orderFix.confirmReturn")}
        </button>
      </div>
    </div>
  );
}
