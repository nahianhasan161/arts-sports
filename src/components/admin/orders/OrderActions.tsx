"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Ban, Loader2, X } from "lucide-react";
import { useT } from "@/i18n/client";
import { useToast } from "@/components/ui/toast";
import { useConfirm } from "@/components/ui/confirm";
import { api } from "@/components/admin/pos/api";

const REASONS = ["fake", "test", "customer", "duplicate", "other"] as const;
type Reason = (typeof REASONS)[number];

export interface ActionOrder {
  id: string;
  customer_phone: string;
}

/** What a reject of several orders gave, for the list's bulk bar. */
export interface RejectOutcome {
  /** Orders sent to the dialog. */
  total: number;
  ok: number;
  /** Orders not rejected, and numbers that could not be blocked. */
  failed: { id: string; error: string }[];
}

/**
 * Reject (fake / test / cancelled orders) and "bring back", shared by the order
 * list and the order page. `reject(order)` opens the dialog, `rejectMany(list)`
 * the same dialog for ticked orders (one reason for all); `dialog` must be
 * rendered somewhere on the page.
 */
export function useOrderActions(
  onChanged: () => void,
  onManyDone?: (r: RejectOutcome) => void,
): { reject: (o: ActionOrder) => void; rejectMany: (list: ActionOrder[]) => void; reopen: (o: ActionOrder) => Promise<void>; dialog: ReactNode } {
  const { t } = useT();
  const { toast } = useToast();
  const ask = useConfirm();
  const [target, setTarget] = useState<ActionOrder[] | null>(null);

  const reopen = useCallback(
    async (o: ActionOrder) => {
      const ok = await ask({ title: t("admin.orders.reopen.title", { id: o.id }), description: t("admin.orders.reopen.text"), confirmText: t("admin.orders.reopen.button") });
      if (!ok) return;
      const res = await api("/api/admin/order-confirmation", { order_id: o.id, decision: "reopen" });
      if (!res.ok) return toast(res.error, "error");
      toast(t("admin.orders.reopen.done"), "success");
      onChanged();
    },
    [ask, t, toast, onChanged],
  );

  const dialog = target ? (
    <RejectDialog
      orders={target}
      onClose={() => setTarget(null)}
      onDone={(r) => {
        setTarget(null);
        if (target.length > 1) onManyDone?.(r);
        onChanged();
      }}
    />
  ) : null;

  const reject = useCallback((o: ActionOrder) => setTarget([o]), []);
  const rejectMany = useCallback((list: ActionOrder[]) => setTarget(list.length ? list : null), []);
  return { reject, rejectMany, reopen, dialog };
}

function RejectDialog({ orders, onClose, onDone }: { orders: ActionOrder[]; onClose: () => void; onDone: (r: RejectOutcome) => void }) {
  const { t } = useT();
  const { toast } = useToast();
  const [reason, setReason] = useState<Reason>("fake");
  const [note, setNote] = useState("");
  const [block, setBlock] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);
  const many = orders.length > 1;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !busy && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  async function submit() {
    setBusy(true);
    setError(null);
    // Stored in English so the history reads the same for everyone.
    const words: Record<Reason, string> = { fake: "Fake order", test: "Test order", customer: "Customer cancelled", duplicate: "Duplicate order", other: "Other" };
    const text = [words[reason], note.trim()].filter(Boolean).join(": ");
    if (!many) {
      const order = orders[0];
      const res = await api("/api/admin/order-confirmation", { order_id: order.id, decision: "rejected", reason: text });
      if (!res.ok) {
        setBusy(false);
        return setError(res.error);
      }
      if (block) {
        const b = await api("/api/admin/blacklist", { phone: order.customer_phone, blacklisted: true, reason: text });
        if (!b.ok) toast(t("admin.orders.reject.blockFailed", { error: b.error }), "warning");
      }
      toast(t("admin.orders.reject.done"), "success");
      return onDone({ total: 1, ok: 1, failed: [] });
    }
    // Several: one at a time, each through the same check as a single reject.
    const out: RejectOutcome = { total: orders.length, ok: 0, failed: [] };
    const blocked = new Set<string>();
    for (const [i, order] of orders.entries()) {
      setProgress(i);
      const res = await api("/api/admin/order-confirmation", { order_id: order.id, decision: "rejected", reason: text });
      if (!res.ok) {
        out.failed.push({ id: order.id, error: res.error });
        continue;
      }
      out.ok += 1;
      if (block && order.customer_phone && !blocked.has(order.customer_phone)) {
        blocked.add(order.customer_phone);
        const b = await api("/api/admin/blacklist", { phone: order.customer_phone, blacklisted: true, reason: text });
        if (!b.ok) out.failed.push({ id: order.customer_phone, error: t("admin.orders.reject.blockFailed", { error: b.error }) });
      }
    }
    onDone(out);
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-black/40 p-0 sm:p-4" onClick={() => !busy && onClose()}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="reject-title"
        className="w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl border border-border-light bg-surface-card p-5 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-badge-discount/10 text-badge-discount">
            <Ban className="w-5 h-5" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="reject-title" className="text-base font-bold text-on-surface">
              {many ? t("admin.bulk.orders.rejectTitle", { n: orders.length }) : t("admin.orders.reject.title", { id: orders[0].id })}
            </h2>
            <p className="mt-1 text-sm text-text-muted">{t("admin.orders.reject.text")}</p>
            {many && <p className="mt-1 max-h-16 overflow-y-auto text-xs text-on-surface-variant">{orders.map((o) => o.id).join(", ")}</p>}
          </div>
          <button type="button" onClick={onClose} disabled={busy} className="p-1 rounded-lg text-text-muted hover:bg-surface-subtle" aria-label={t("admin.orders.reject.cancel")}>
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="mt-4 mb-2 text-xs font-semibold text-on-surface-variant">{t("admin.orders.reject.why")}</p>
        <div className="flex flex-wrap gap-2">
          {REASONS.map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setReason(r)}
              aria-pressed={reason === r}
              className={`rounded-full border px-3 py-1.5 text-sm font-semibold ${reason === r ? "border-badge-discount bg-badge-discount/10 text-badge-discount" : "border-border-light text-on-surface hover:bg-surface-subtle"}`}
            >
              {t(`admin.orders.reject.reasons.${r}`)}
            </button>
          ))}
        </div>

        <label className="mt-3 block text-xs font-semibold text-on-surface-variant">
          {t("admin.orders.reject.note")}
          <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} className="mt-1 block w-full rounded-lg border border-border-light bg-surface-subtle px-3 py-2 text-sm text-on-surface" />
        </label>

        <label className="mt-3 flex items-start gap-2 text-sm text-on-surface">
          <input type="checkbox" checked={block} onChange={(e) => setBlock(e.target.checked)} className="mt-0.5" />
          {t("admin.orders.reject.block")}
        </label>

        {error && <p className="mt-3 text-sm text-badge-discount">{error}</p>}

        <div className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={onClose} disabled={busy} className="h-10 px-4 rounded-lg border border-border-light text-sm font-semibold text-on-surface hover:bg-surface-subtle">
            {t("admin.orders.reject.cancel")}
          </button>
          <button type="button" onClick={submit} disabled={busy} className="inline-flex items-center gap-2 h-10 px-4 rounded-lg bg-badge-discount text-sm font-bold text-white hover:opacity-90 disabled:opacity-60">
            {busy && <Loader2 className="w-4 h-4 animate-spin" />}
            {t("admin.orders.reject.confirm")}
            {many && (busy ? ` ${progress + 1}/${orders.length}` : ` (${orders.length})`)}
          </button>
        </div>
      </div>
    </div>
  );
}
