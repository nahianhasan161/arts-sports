import { PAY_METHODS, taka, type PayMethod } from "@/lib/pos/types";
import { OFFLINE } from "@/components/admin/nav";

/** The bills list; one bill is at `${BILLS}/<id or receipt no>`. */
export const BILLS = `${OFFLINE}/orders`;

export const SALE_STATUSES = ["completed", "partially_refunded", "refunded"] as const;
export type SaleStatus = (typeof SALE_STATUSES)[number];

export interface SaleRow {
  id: string;
  receipt_no: string;
  customer_name: string | null;
  customer_phone: string | null;
  total: number;
  refunded_total: number;
  status: SaleStatus;
  sold_by: string | null;
  staff: string;
  created_at: string;
  /** Money taken for this bill, by method (refunds not included). */
  paid?: Record<string, number>;
  item_count?: number;
  /** Still to be paid, and goods left to collect (20261223100000). */
  due_amount?: number;
  pickup_status?: "taken" | "waiting";
}

const DHAKA = 6 * 3_600_000;
export const dayOf = (iso: string) => new Date(Date.parse(iso) + DHAKA).toISOString().slice(0, 10);
export const timeOf = (iso: string) => new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Dhaka" });
const dayLabel = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });

/** The method most of the bill was paid with. */
export function mainMethod(r: SaleRow): PayMethod | null {
  let best: PayMethod | null = null;
  for (const m of PAY_METHODS) if ((r.paid?.[m] ?? 0) > (best ? r.paid?.[best] ?? 0 : 0)) best = m;
  return best;
}

export const statusTone = (s: string) => (s === "refunded" ? "bad" : s === "partially_refunded" ? "warn" : "good") as "bad" | "warn" | "good";

// ── The record page's ‹ › pager: the ids the list was showing, and its link. ──
const NAV_KEY = "bills:list";

export function rememberBillList(ids: string[], search: string) {
  try {
    sessionStorage.setItem(NAV_KEY, JSON.stringify({ ids: ids.slice(0, 500), search }));
  } catch {
    // private mode / full: the pager just hides
  }
}

export function readBillList(): { ids: string[]; search: string } | null {
  try {
    const raw = sessionStorage.getItem(NAV_KEY);
    return raw ? (JSON.parse(raw) as { ids: string[]; search: string }) : null;
  } catch {
    return null;
  }
}

// ── Export ──
/** The page's t(); typed loosely because these keys are built from data. */
const tt = (t: unknown) => t as (key: string, vars?: Record<string, string | number>) => string;

export function exportBillsCsv(rows: SaleRow[], range: { from: string; to: string }) {
  const cell = (v: string | number | null | undefined) => {
    const s = v == null ? "" : String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const head = ["Receipt", "Date", "Time", "Customer", "Phone", "Staff", "Pieces", "Total", "Returned", "Net", "Due", "Status", ...PAY_METHODS];
  const lines = rows.map((r) => [
    r.receipt_no,
    dayOf(r.created_at),
    timeOf(r.created_at),
    r.customer_name,
    r.customer_phone,
    r.staff,
    r.item_count ?? "",
    r.total,
    r.refunded_total,
    Number(r.total || 0) - Number(r.refunded_total || 0),
    Number(r.due_amount || 0) || "",
    r.status,
    ...PAY_METHODS.map((m) => r.paid?.[m] ?? ""),
  ]);
  const csv = "﻿" + [head, ...lines].map((l) => l.map(cell).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `shop-bills-${range.from || "all"}${range.to && range.to !== range.from ? `_${range.to}` : ""}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

/** A printable list of the bills shown, grouped by day, in a new window. */
export function printBills(rows: SaleRow[], range: { from: string; to: string }, translate: unknown) {
  const t = tt(translate);
  const esc = (v: string | number | null | undefined) => String(v ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);
  const period = range.from ? (range.to && range.to !== range.from ? `${range.from} → ${range.to}` : range.from) : t("shop.filters.periods.all");
  const days: { day: string; rows: SaleRow[]; net: number }[] = [];
  const byMethod: Record<string, number> = {};
  let gross = 0;
  let returns = 0;
  for (const r of rows) {
    const d = dayOf(r.created_at);
    let g = days[days.length - 1];
    if (!g || g.day !== d) days.push((g = { day: d, rows: [], net: 0 }));
    g.rows.push(r);
    g.net += Number(r.total || 0) - Number(r.refunded_total || 0);
    gross += Number(r.total || 0);
    returns += Number(r.refunded_total || 0);
    for (const [m, a] of Object.entries(r.paid ?? {})) byMethod[m] = (byMethod[m] ?? 0) + a;
  }
  const body = days
    .map((g) => {
      const rowsHtml = g.rows
        .map((r) => {
          const net = Number(r.total || 0) - Number(r.refunded_total || 0);
          const methods = PAY_METHODS.filter((m) => (r.paid?.[m] ?? 0) > 0).map((m) => t(`shop.method.${m}`)).join(", ");
          return `<tr><td>${esc(r.receipt_no)}</td><td>${esc(timeOf(r.created_at))}</td><td>${esc(r.customer_name)}<br><small>${esc(r.customer_phone)}</small></td><td>${esc(r.staff)}</td><td class="n">${esc(r.item_count ?? "")}</td><td>${esc(methods)}</td><td class="n">${esc(taka(r.total))}</td><td class="n">${r.refunded_total ? esc(`−${taka(r.refunded_total)}`) : ""}</td><td class="n"><b>${esc(taka(net))}</b></td><td>${esc(t(`shop.sales.status.${r.status}`))}</td></tr>`;
        })
        .join("");
      return `<tr class="day"><td colspan="8">${esc(dayLabel(g.day))} · ${g.rows.length}</td><td class="n" colspan="2"><b>${esc(taka(g.net))}</b></td></tr>${rowsHtml}`;
    })
    .join("");
  const methodLine = PAY_METHODS.filter((m) => (byMethod[m] ?? 0) > 0)
    .map((m) => `${esc(t(`shop.method.${m}`))}: ${esc(taka(byMethod[m]))}`)
    .join(" · ");
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>${esc(t("shop.sales.printTitle"))} ${esc(period)}</title>
<style>
body{font-family:system-ui,"Noto Sans Bengali",sans-serif;font-size:12px;color:#111;margin:16px}
h1{font-size:18px;margin:0 0 4px}.meta{color:#555;margin-bottom:10px}
.sum{display:flex;gap:18px;flex-wrap:wrap;margin:8px 0 12px;font-size:13px}
table{width:100%;border-collapse:collapse}th,td{border:1px solid #ccc;padding:4px 6px;text-align:left;vertical-align:top}
th{background:#eee}.n{text-align:right;white-space:nowrap}tr.day td{background:#f6f3ea;font-weight:600}small{color:#666}
@media print{body{margin:0}button{display:none}}
</style></head><body>
<h1>${esc(t("shop.sales.printTitle"))}</h1>
<div class="meta">${esc(period)} · ${esc(new Date().toLocaleString("en-GB", { timeZone: "Asia/Dhaka" }))}</div>
<div class="sum"><span>${esc(t("shop.sales.summary.bills"))}: <b>${rows.length}</b></span><span>${esc(t("shop.sales.summary.gross"))}: <b>${esc(taka(gross))}</b></span><span>${esc(t("shop.sales.summary.returns"))}: <b>${esc(taka(returns))}</b></span><span>${esc(t("shop.sales.summary.net"))}: <b>${esc(taka(gross - returns))}</b></span></div>
${methodLine ? `<div class="meta">${methodLine}</div>` : ""}
<table><thead><tr><th>${esc(t("shop.sales.col.receipt"))}</th><th>${esc(t("shop.sales.col.time"))}</th><th>${esc(t("shop.sales.col.customer"))}</th><th>${esc(t("shop.sales.col.staff"))}</th><th class="n">${esc(t("shop.sales.col.pieces"))}</th><th>${esc(t("shop.sales.receivedBy"))}</th><th class="n">${esc(t("shop.sales.col.total"))}</th><th class="n">${esc(t("shop.sales.summary.returns"))}</th><th class="n">${esc(t("shop.sales.summary.net"))}</th><th>${esc(t("shop.common.status"))}</th></tr></thead>
<tbody>${body}</tbody></table>
<script>window.onload=function(){window.print()}</script></body></html>`;
  const w = window.open("", "_blank");
  if (!w) return window.alert(t("shop.sales.popupBlocked"));
  w.document.open();
  w.document.write(html);
  w.document.close();
}
