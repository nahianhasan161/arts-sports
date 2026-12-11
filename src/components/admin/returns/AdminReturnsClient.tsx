"use client";

import { PeriodSelect, inPeriod, type Period } from "@/components/admin/filters/period";
import React, { useState, useEffect } from "react";
import Link from "next/link";
import { Search, Plus } from "lucide-react";
import { useToast } from "@/components/ui/toast";
import { PaymentTransactionsTable } from "@/components/admin/payments/PaymentTransactionsTable";
import { RefundBuilder } from "@/components/admin/refunds/RefundBuilder";
import { OrderFixDialog } from "@/components/admin/orders/CancelReturn";
import { useT } from "@/i18n/client";
import type { Return, ReturnStatus } from "@/types";

/** What the list route returns: the return plus its joined items. */
interface ReturnRow extends Return {
  return_items?: {
    id: string;
    order_item_id: string;
    quantity: number;
    order_items?: { title: string; size: string | null; color: string | null } | null;
  }[];
  orders?: { customer_name: string; total_amount: number } | null;
}

/**
 * Returns, in the admin.
 *
 * Three things this surface has never had:
 *
 *   1. the transactions behind a return, so an admin can see the refund that
 *      answered it without going to the payments tab;
 *   2. a way to return SOME of an order's products rather than all of them --
 *      the old form required typing line ids by hand, so a partial return was
 *      only possible if you already knew them;
 *   3. creating a return at all from this screen. It only ever listed them.
 *      Staff now browse or search the orders to pick one (OrderFixDialog,
 *      shared with the order page).
 *
 * The quantity rule is still enforced by the shared helper, so a partial return
 * cannot exceed what was ordered and is not already coming back.
 */

export function AdminReturnsClient() {
  const { toast } = useToast();
  const { t } = useT();

  const [returns, setReturns] = useState<ReturnRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("");
  const [period, setPeriod] = useState<Period>("all");
  const limit = 25;

  /** The return whose detail panel is open. */
  const [openFor, setOpenFor] = useState<string | null>(null);
  const [refundingFor, setRefundingFor] = useState<string | null>(null);

  /** The new-return dialog (pick an order, then the items). */
  const [creating, setCreating] = useState(false);

  async function fetchReturns() {
    setLoading(true);
    try {
      const q = new URLSearchParams({
        offset: String(page * limit),
        limit: String(limit),
        ...(statusFilter && { status: statusFilter }),
      });
      const res = await fetch(`/api/admin/returns?${q.toString()}`);
      const json = await res.json();
      if (json.error) throw new Error(json.error);
      setReturns(json.data || []);
      setTotal(json.count || 0);
    } catch (error) {
      toast("Error fetching returns: " + String(error), "error");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void fetchReturns();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, statusFilter]);

  const statusColors: Record<ReturnStatus, string> = {
    requested: "bg-yellow-100 text-yellow-700",
    approved: "bg-blue-100 text-blue-700",
    received: "bg-indigo-100 text-indigo-700",
    completed: "bg-green-100 text-green-700",
    rejected: "bg-red-100 text-red-700",
  };

  const filteredReturns = returns.filter((r) => {
    if (!inPeriod(r.created_at, period)) return false;
    if (search) {
      const s = search.toLowerCase();
      return (
        r.id.toLowerCase().includes(s) ||
        r.order_id.toLowerCase().includes(s) ||
        (r.orders?.customer_name ?? "").toLowerCase().includes(s)
      );
    }
    return true;
  });

  return (
    <div className="flex flex-col gap-4">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-48">
          <Search className="absolute left-3 top-2.5 w-4 h-4 text-text-muted" />
          <input
            type="text"
            placeholder="Search by return ID, order ID or name..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full h-9 pl-10 pr-3 text-sm rounded-lg border border-border-light focus:outline-none focus:ring-1 focus:ring-primary"
          />
        </div>
        <PeriodSelect value={period} onChange={setPeriod} className="h-9 px-3 text-sm rounded-lg border border-border-light bg-surface-card focus:outline-none focus:ring-1 focus:ring-primary" />
        <select
          value={statusFilter}
          onChange={(e) => { setStatusFilter(e.target.value); setPage(0); }}
          className="h-9 px-3 text-sm rounded-lg border border-border-light focus:outline-none focus:ring-1 focus:ring-primary"
        >
          <option value="">All Statuses</option>
          <option value="requested">Requested</option>
          <option value="approved">Approved</option>
          <option value="received">Received</option>
          <option value="completed">Completed</option>
          <option value="rejected">Rejected</option>
        </select>
        <button
          onClick={() => setCreating(true)}
          className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-bold uppercase tracking-wider text-white bg-primary rounded-lg hover:bg-primary-container transition-colors"
        >
          <Plus className="w-4 h-4" />
          {t("admin.orderFix.newReturn")}
        </button>
      </div>

      {creating && (
        <OrderFixDialog
          mode="return"
          onClose={() => setCreating(false)}
          onDone={() => {
            setCreating(false);
            void fetchReturns();
          }}
        />
      )}

      {/* List */}
      <div className="bg-surface-card border border-border-light rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="bg-surface-subtle">
              <tr>
                <th className="text-left text-xs font-semibold text-text-muted uppercase tracking-wider px-4 py-3">Return ID</th>
                <th className="text-left text-xs font-semibold text-text-muted uppercase tracking-wider px-4 py-3">Order</th>
                <th className="text-left text-xs font-semibold text-text-muted uppercase tracking-wider px-4 py-3">Reason</th>
                <th className="text-right text-xs font-semibold text-text-muted uppercase tracking-wider px-4 py-3">Refund</th>
                <th className="text-center text-xs font-semibold text-text-muted uppercase tracking-wider px-4 py-3">Status</th>
                <th className="text-center text-xs font-semibold text-text-muted uppercase tracking-wider px-4 py-3">Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={6} className="px-4 py-8 text-center text-text-muted">Loading...</td></tr>
              ) : filteredReturns.length === 0 ? (
                <tr><td colSpan={6} className="px-4 py-8 text-center text-text-muted">No returns found.</td></tr>
              ) : (
                filteredReturns.map((r) => (
                  <React.Fragment key={r.id}>
                    <tr className="border-b border-border-light last:border-b-0 hover:bg-surface-subtle/30">
                      <td className="px-4 py-3 text-sm font-mono text-on-surface">
                        <button
                          onClick={() => setOpenFor(openFor === r.id ? null : r.id)}
                          className="hover:text-primary"
                        >
                          {r.id.slice(0, 8)}…
                        </button>
                      </td>
                      <td className="px-4 py-3 text-sm font-mono text-on-surface">
                        <Link href={`/admin/online/orders/${encodeURIComponent(r.order_id)}`} className="hover:text-primary hover:underline" title={t("admin.orderFix.openOrder")}>
                          {r.order_id}
                        </Link>
                        {r.orders?.customer_name && <span className="block font-sans text-xs text-text-muted">{r.orders.customer_name}</span>}
                      </td>
                      <td className="px-4 py-3 text-sm text-on-surface max-w-xs truncate">{r.reason || "—"}</td>
                      <td className="px-4 py-3 text-sm text-on-surface text-right">
                        {r.refund_amount && Number(r.refund_amount) > 0
                          ? `৳ ${Number(r.refund_amount).toFixed(2)}`
                          : "—"}
                      </td>
                      <td className="px-4 py-3 text-center">
                        <span
                          className={`inline-block px-2 py-0.5 rounded-full text-xs font-medium ${
                            statusColors[r.status as ReturnStatus] ?? "bg-gray-100 text-gray-700"
                          }`}
                        >
                          {r.status}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1 justify-center">
                          {r.status === "requested" && (
                            <>
                              <button
                                onClick={() => void changeStatus(r.id, "approved")}
                                className="px-2 py-1 text-xs font-medium text-blue-700 bg-blue-50 rounded hover:bg-blue-100"
                              >
                                Approve
                              </button>
                              <button
                                onClick={() => void changeStatus(r.id, "rejected")}
                                className="px-2 py-1 text-xs font-medium text-red-700 bg-red-50 rounded hover:bg-red-100"
                              >
                                Reject
                              </button>
                            </>
                          )}
                          {r.status === "approved" && (
                            <button
                              onClick={() => void changeStatus(r.id, "received")}
                              className="px-2 py-1 text-xs font-medium text-indigo-700 bg-indigo-50 rounded hover:bg-indigo-100"
                            >
                              Received
                            </button>
                          )}
                          {["received", "approved", "completed"].includes(r.status) && (
                            <button
                              onClick={() => setRefundingFor(refundingFor === r.id ? null : r.id)}
                              className="px-2 py-1 text-xs font-medium text-primary bg-primary/10 rounded hover:bg-primary/20"
                            >
                              {refundingFor === r.id ? "Close" : "Refund"}
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>

                    {/* Detail: items, then the transactions this return produced. */}
                    {openFor === r.id && (
                      <tr>
                        <td colSpan={6} className="px-4 py-4 bg-surface-subtle border-t border-border-light">
                          <div className="flex flex-col gap-4">
                            <div>
                              <h4 className="text-xs font-semibold text-text-muted uppercase tracking-wider mb-2">
                                Items
                              </h4>
                              <div className="flex flex-col gap-1.5">
                                {(r.return_items ?? []).length === 0 ? (
                                  <p className="text-xs text-text-muted">No items recorded.</p>
                                ) : (
                                  (r.return_items ?? []).map(
                                    (item) => (
                                      <div
                                        key={item.id}
                                        className="flex items-center gap-3 bg-surface-card rounded-lg p-2 text-xs"
                                      >
                                        <span className="text-on-surface">
                                          {item.order_items?.title ?? item.order_item_id.slice(0, 8) + "…"}
                                          {item.order_items && (item.order_items.size || item.order_items.color) && (
                                            <span className="text-text-muted">
                                              {" "}· {[item.order_items.size, item.order_items.color].filter(Boolean).join(" · ")}
                                            </span>
                                          )}
                                        </span>
                                        <span className="ml-auto text-text-muted">
                                          Qty {item.quantity}
                                        </span>
                                      </div>
                                    )
                                  )
                                )}
                              </div>
                            </div>

                            <div className="pt-3 border-t border-border-light">
                              <h4 className="text-xs font-semibold text-text-muted uppercase tracking-wider mb-2">
                                Transactions
                              </h4>
                              <PaymentTransactionsTable orderId={r.order_id} returnId={r.id} />
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}

                    {/* The refund builder, on the return it belongs to. */}
                    {refundingFor === r.id && (
                      <tr>
                        <td colSpan={6} className="px-4 py-4 bg-surface-subtle border-t border-border-light">
                          <RefundBuilder
                            orderId={r.order_id}
                            returnId={r.id}
                            onDone={() => void fetchReturns()}
                          />
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="p-4 border-t border-border-light flex items-center justify-between text-sm text-text-muted">
          <span>{total} returns total</span>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setPage(Math.max(0, page - 1))}
              disabled={page === 0}
              className="p-1.5 rounded-lg hover:bg-surface-subtle disabled:opacity-40"
            >
              Previous
            </button>
            <span>Page {page + 1} of {Math.max(1, Math.ceil(total / limit))}</span>
            <button
              onClick={() => setPage(page + 1)}
              disabled={(page + 1) * limit >= total}
              className="p-1.5 rounded-lg hover:bg-surface-subtle disabled:opacity-40"
            >
              Next
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  async function changeStatus(id: string, status: string) {
    try {
      const res = await fetch("/api/admin/returns", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, status }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error ?? "Could not update the return");
      if (json.note) toast(json.note, "info");
      await fetchReturns();
    } catch (error) {
      toast("Error updating return: " + String(error), "error");
    }
  }
}
