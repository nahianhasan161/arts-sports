"use client";

import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import PageSkeleton from "@/components/ui/PageSkeleton";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Download, Plus, Printer, Receipt } from "lucide-react";
import { useT } from "@/i18n/client";
import { PAY_METHODS, taka, type PayMethod } from "@/lib/pos/types";
import { readUrlParam, writeUrlParams } from "@/lib/url-state";
import { api } from "@/components/admin/pos/api";
import { dateRange, periodDays } from "@/components/admin/filters/period";
import { isOpenBill } from "@/components/admin/pos/DueBox";
import { PageBar } from "@/components/admin/shell/ControlPanel";
import { SearchFacets } from "@/components/admin/shell/SearchFacets";
import { DateRangeButton, useDayLabel } from "@/components/admin/shell/DateRangeButton";
import { DataTable, type Column } from "@/components/admin/shell/DataTable";
import { EmptyState } from "@/components/admin/shell/EmptyState";
import { StatusPill, kitPrimary, kitSecondary } from "@/components/admin/shell/Record";
import { REGISTER } from "@/components/admin/nav";
import { BILLS, rememberBillList, type SaleRow, type SaleStatus, SALE_STATUSES, dayOf, timeOf, mainMethod, statusTone, exportBillsCsv, printBills } from "./bill-utils";

const GROUPS = ["day", "staff", "method", "status"] as const;
type GroupKey = (typeof GROUPS)[number] | "";

interface Filters {
  range: { from: string; to: string };
  status: SaleStatus | "due" | "";
  method: PayMethod | "";
  staff: string;
  group: GroupKey;
}

/** Filters as they come from the link, so a reload or a shared link keeps them. */
function initialFilters(q: string): Filters {
  const from = readUrlParam("from");
  const to = readUrlParam("to");
  const status = readUrlParam("status") as SaleStatus | "due" | null;
  const method = readUrlParam("method") ?? "";
  const group = readUrlParam("group");
  // A scanned receipt or a typed search should find the bill whatever day it was sold.
  // Unpaid bills are looked for on every day too, unless dates were picked.
  const range = from === "all" || q || (status === "due" && !from && !to) ? { from: "", to: "" } : from || to ? { from: from ?? "", to: to ?? "" } : periodDays("today");
  return {
    range,
    status: status && (status === "due" || (SALE_STATUSES as readonly string[]).includes(status)) ? status : "",
    method: (PAY_METHODS as readonly string[]).includes(method) ? (method as PayMethod) : "",
    staff: readUrlParam("staff") ?? "",
    group: group === "none" ? "" : (GROUPS as readonly string[]).includes(group ?? "") ? (group as GroupKey) : "day",
  };
}

/**
 * Bills & returns as a list (Odoo style): one search box with filter chips, a
 * date button, totals, then a dense table grouped by day. A row opens the bill's
 * own page (/admin/offline/orders/<id>), where it can be reprinted or taken back.
 */
export function BillsList() {
  // Filters come from the link, which only the browser has: draw after mounting.
  const mounted = useSyncExternalStore(noop, () => true, () => false);
  const { t } = useT();
  if (!mounted) return <PageSkeleton label={t("shop.common.loading")} />;
  return <BillsListBody />;
}

const noop = () => () => {};

function BillsListBody() {
  const { t } = useT();
  const router = useRouter();
  const day = useDayLabel();
  const [init] = useState(() => {
    const q = readUrlParam("q") ?? readUrlParam("receipt") ?? "";
    return { q, f: initialFilters(q) };
  });
  const [q, setQ] = useState(init.q);
  const [term, setTerm] = useState(init.q);
  const [f, setF] = useState<Filters>(init.f);
  const [rows, setRows] = useState<SaleRow[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [canManage, setCanManage] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [staffSeen, setStaffSeen] = useState<Record<string, string>>({});
  const set = useCallback(<K extends keyof Filters>(k: K, v: Filters[K]) => setF((cur) => ({ ...cur, [k]: v })), []);

  // Old links: ?sale=<id> opened the bill in a side panel; it has its own page now.
  useEffect(() => {
    const sale = readUrlParam("sale");
    if (sale) router.replace(`${BILLS}/${encodeURIComponent(sale)}`);
  }, [router]);

  useEffect(() => {
    let alive = true;
    const timer = setTimeout(async () => {
      setLoading(true);
      const { from, to } = dateRange(f.range.from, f.range.to);
      const p = new URLSearchParams({ q: term });
      if (from) p.set("from", from);
      if (to) p.set("to", to);
      if (f.status) p.set("status", f.status);
      if (f.staff) p.set("staff", f.staff);
      const res = await api<{ sales: SaleRow[]; has_more?: boolean; can_manage?: boolean }>(`/api/admin/pos/sales?${p}`);
      if (!alive) return;
      setLoading(false);
      if (!res.ok) return setError(res.error);
      setError(null);
      setRows(res.data.sales);
      setHasMore(res.data.has_more === true);
      setCanManage(res.data.can_manage === true);
      setStaffSeen((seen) => {
        const next = { ...seen };
        for (const s of res.data.sales) if (s.sold_by && s.staff) next[s.sold_by] = s.staff;
        return next;
      });
      // A scan or an exact receipt number finds one bill: open it.
      // The search leaves the link first, so Back from the bill lands on the list instead of re-opening it.
      if (term && res.data.sales.length === 1) {
        writeUrlParams({ q: null, receipt: null });
        router.push(`${BILLS}/${res.data.sales[0].id}`);
      }
    }, 0);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [term, f.range, f.status, f.staff, router]);

  // Keep the filters in the link.
  useEffect(() => {
    const today = periodDays("today");
    const isToday = f.range.from === today.from && f.range.to === today.to;
    writeUrlParams({
      q: term || null,
      receipt: null,
      from: isToday ? null : f.range.from || (f.range.to ? null : "all"),
      to: isToday ? null : f.range.to || null,
      status: f.status || null,
      method: f.method || null,
      staff: f.staff || null,
      group: f.group === "day" ? null : f.group || "none",
    });
  }, [term, f]);

  const shown = useMemo(() => (f.method ? rows.filter((r) => (r.paid?.[f.method] ?? 0) > 0) : rows), [rows, f.method]);

  // The record page's ‹ › steps through what is shown here.
  useEffect(() => {
    rememberBillList(shown.map((r) => r.id), window.location.search);
  }, [shown]);

  const summary = useMemo(() => {
    const byMethod: Record<string, number> = {};
    let gross = 0;
    let returns = 0;
    let pieces = 0;
    let due = 0;
    for (const r of shown) {
      gross += Number(r.total || 0);
      returns += Number(r.refunded_total || 0);
      pieces += Number(r.item_count || 0);
      if (r.status !== "refunded") due += Number(r.due_amount || 0);
      for (const [m, a] of Object.entries(r.paid ?? {})) byMethod[m] = (byMethod[m] ?? 0) + a;
    }
    return { gross, returns, net: gross - returns, pieces, due, byMethod };
  }, [shown]);
  const methodsUsed = PAY_METHODS.filter((m) => (summary.byMethod[m] ?? 0) > 0);
  const staffList = Object.entries(staffSeen).sort((a, b) => a[1].localeCompare(b[1]));
  const filtered = Boolean(f.status || f.method || f.staff || term);

  const groupOf = useMemo(() => {
    if (!f.group) return undefined;
    return (r: SaleRow) => {
      switch (f.group) {
        case "staff":
          return { key: r.sold_by ?? "-", label: r.staff || "—" };
        case "method": {
          const m = mainMethod(r);
          return { key: m ?? "-", label: m ? t(`shop.method.${m}`) : "—" };
        }
        case "status":
          return { key: r.status, label: t(`shop.sales.status.${r.status}`) };
        default: {
          const d = dayOf(r.created_at);
          return { key: d, label: day(d, true) };
        }
      }
    };
  }, [f.group, t, day]);

  const columns: Column<SaleRow>[] = [
    { key: "bill", header: t("shop.bills.col.bill"), cell: (r) => <span className="font-bold text-on-surface whitespace-nowrap">{r.receipt_no}</span>, sortValue: (r) => r.receipt_no },
    {
      key: "when",
      header: f.group === "day" ? t("shop.bills.col.time") : t("shop.bills.col.date"),
      cell: (r) => <span className="text-on-surface-variant whitespace-nowrap tabular-nums">{f.group === "day" ? timeOf(r.created_at) : `${day(dayOf(r.created_at))}, ${timeOf(r.created_at)}`}</span>,
      sortValue: (r) => r.created_at,
    },
    {
      key: "customer",
      header: t("shop.bills.col.customer"),
      cell: (r) =>
        r.customer_name || r.customer_phone ? (
          <span className="block min-w-0 max-w-[16rem]">
            <span className="block truncate text-on-surface">{r.customer_name || r.customer_phone}</span>
            {r.customer_name && r.customer_phone && <span className="block text-xs text-text-muted font-mono">{r.customer_phone}</span>}
          </span>
        ) : (
          <span className="text-text-muted">{t("shop.sales.walkIn")}</span>
        ),
      sortValue: (r) => r.customer_name || r.customer_phone || "",
    },
    { key: "staff", header: t("shop.bills.col.staff"), cell: (r) => <span className="text-on-surface-variant whitespace-nowrap">{r.staff}</span>, hideBelow: "lg", sortValue: (r) => r.staff },
    {
      key: "pay",
      header: t("shop.bills.col.payment"),
      hideBelow: "xl",
      cell: (r) => (
        <span className="flex flex-wrap gap-1">
          {PAY_METHODS.filter((m) => (r.paid?.[m] ?? 0) > 0).map((m) => (
            <StatusPill key={m} tone="muted">
              {t(`shop.method.${m}`)}
            </StatusPill>
          ))}
        </span>
      ),
    },
    { key: "pieces", header: t("shop.bills.col.pieces"), align: "right", hideBelow: "md", cell: (r) => r.item_count ?? 0, sum: (r) => Number(r.item_count || 0), sortValue: (r) => Number(r.item_count || 0) },
    { key: "total", header: t("shop.bills.col.total"), align: "right", cell: (r) => <span className={r.status === "refunded" ? "line-through text-text-muted" : ""}>{taka(r.total)}</span>, sum: (r) => Number(r.total || 0), formatSum: taka, sortValue: (r) => Number(r.total || 0) },
    {
      key: "returned",
      header: t("shop.bills.col.returned"),
      align: "right",
      hideBelow: "sm",
      cell: (r) => (Number(r.refunded_total) ? <span className="text-badge-discount">−{taka(r.refunded_total)}</span> : <span className="text-text-muted">—</span>),
      sum: (r) => Number(r.refunded_total || 0),
      formatSum: (n) => (n ? <span className="text-badge-discount">−{taka(n)}</span> : taka(0)),
    },
    { key: "net", header: t("shop.bills.col.net"), align: "right", cell: (r) => <b>{taka(Number(r.total || 0) - Number(r.refunded_total || 0))}</b>, sum: (r) => Number(r.total || 0) - Number(r.refunded_total || 0), formatSum: taka },
    { key: "status", header: t("shop.bills.col.status"), hideBelow: "sm", cell: (r) => (
        <span className="flex flex-wrap gap-1">
          <StatusPill tone={statusTone(r.status)}>{t(`shop.sales.status.${r.status}`)}</StatusPill>
          {isOpenBill(r) && <StatusPill tone="bad">{Number(r.due_amount ?? 0) > 0 ? t("shop.due.amount", { amount: taka(r.due_amount) }) : t("shop.due.waitingShort")}</StatusPill>}
        </span>
      ) },
  ];

  function clearAll() {
    setQ("");
    setTerm("");
    setF((cur) => ({ ...cur, status: "", method: "", staff: "", range: periodDays("today") }));
  }

  return (
    <>
      <PageBar
        primary={
          <Link href={REGISTER} className={`${kitPrimary} h-8`}>
            <Plus className="w-4 h-4" /> {t("shop.bills.newBill")}
          </Link>
        }
        menu={[
          { label: t("shop.sales.printList"), icon: Printer, onClick: () => printBills(shown, f.range, t), disabled: !shown.length },
          { label: t("shop.sales.exportCsv"), icon: Download, onClick: () => exportBillsCsv(shown, f.range), disabled: !shown.length },
        ]}
        center={
          <SearchFacets
            query={q}
            onQuery={setQ}
            onSubmit={(v) => setTerm(v.trim())}
            placeholder={t("shop.sales.searchPlaceholder")}
            autoFocus
            filters={[
              { id: "status", label: t("shop.bills.filter.status"), value: f.status, onChange: (v) => setF((cur) => ({ ...cur, status: v as Filters["status"], range: v === "due" ? { from: "", to: "" } : cur.range })), options: [{ value: "due", label: t("shop.due.filter") }, ...SALE_STATUSES.map((s) => ({ value: s as string, label: t(`shop.sales.status.${s}`) }))] },
              { id: "method", label: t("shop.bills.filter.method"), value: f.method, onChange: (v) => set("method", v as PayMethod | ""), options: PAY_METHODS.map((m) => ({ value: m, label: t(`shop.method.${m}`) })) },
              ...(canManage && staffList.length
                ? [{ id: "staff", label: t("shop.bills.filter.staff"), value: f.staff, onChange: (v: string) => set("staff", v), options: staffList.map(([id, name]) => ({ value: id, label: name })) }]
                : []),
            ]}
            groupBy={{ value: f.group, onChange: (v) => set("group", v as GroupKey), options: GROUPS.map((g) => ({ value: g, label: t(`shop.bills.group.${g}`) })) }}
          />
        }
        right={
          <>
            <span className="hidden sm:inline text-xs text-text-muted tabular-nums">{t("shop.bills.count", { n: shown.length })}</span>
            <DateRangeButton from={f.range.from} to={f.range.to} onChange={(from, to) => set("range", { from, to })} />
          </>
        }
      />

      <div className="flex flex-col gap-3">
        {/* Totals for what is shown */}
        <div className={`grid grid-cols-2 lg:grid-cols-4 gap-px overflow-hidden rounded-lg border border-border-light bg-border-light transition-opacity ${loading ? "opacity-60" : ""}`}>
          <Kpi label={t("shop.sales.summary.bills")} value={String(shown.length)} sub={t("shop.sales.summary.pieces", { n: summary.pieces })} />
          <Kpi label={t("shop.sales.summary.gross")} value={taka(summary.gross)} sub={shown.length ? t("shop.sales.summary.avg", { amount: taka(Math.round(summary.gross / shown.length)) }) : undefined} />
          <Kpi
            label={t("shop.sales.summary.returns")}
            value={summary.returns ? `−${taka(summary.returns)}` : taka(0)}
            tone={summary.returns ? "bad" : undefined}
          />
          <Kpi label={t("shop.sales.summary.net")} value={taka(summary.net)} sub={summary.due > 0 ? t("shop.due.amount", { amount: taka(summary.due) }) : undefined} strong />
        </div>
        {methodsUsed.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="text-text-muted mr-1">{t("shop.sales.receivedBy")}:</span>
            {methodsUsed.map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => set("method", f.method === m ? "" : m)}
                aria-pressed={f.method === m}
                className={`px-2.5 py-1 rounded-full border font-semibold transition-colors ${f.method === m ? "bg-primary text-primary-foreground border-primary" : "bg-surface-card border-border-light text-on-surface hover:bg-surface-subtle"}`}
              >
                {t(`shop.method.${m}`)} · {taka(summary.byMethod[m])}
              </button>
            ))}
          </div>
        )}

        {error && <p className="text-sm text-badge-discount">{error}</p>}
        {hasMore && <p className="text-xs text-text-muted bg-surface-subtle rounded-lg px-3 py-2">{t("shop.sales.moreThanShown", { n: rows.length })}</p>}

        <DataTable
          rows={shown}
          columns={columns}
          rowKey={(r) => r.id}
          groupOf={groupOf}
          loading={loading}
          onRowClick={(r) => router.push(`${BILLS}/${r.id}`)}
          rowHref={(r) => `${BILLS}/${r.id}`}
          empty={
            <EmptyState
              icon={Receipt}
              title={filtered ? t("shop.bills.emptyFilteredTitle") : t("shop.bills.emptyTitle")}
              text={t("shop.bills.emptyText")}
              action={
                <>
                  {(filtered || f.range.from !== periodDays("today").from) && (
                    <button type="button" onClick={clearAll} className={kitSecondary}>
                      {t("shop.filters.clear")}
                    </button>
                  )}
                  <Link href={REGISTER} className={kitPrimary}>
                    <Plus className="w-4 h-4" /> {t("shop.bills.newBill")}
                  </Link>
                </>
              }
              sample={<SampleRows />}
            />
          }
        />
        {loading && !shown.length && <div className="h-40 rounded-lg border border-border-light bg-surface-card animate-pulse" />}
      </div>
    </>
  );
}

function Kpi({ label, value, sub, tone, strong, onClick }: { label: string; value: string; sub?: string; tone?: "bad"; strong?: boolean; onClick?: () => void }) {
  const body = (
    <>
      <p className="text-xs text-text-muted">{label}</p>
      <p className={`font-display text-xl sm:text-2xl font-bold tabular-nums ${tone === "bad" ? "text-badge-discount" : strong ? "text-gold-ink" : "text-on-surface"}`}>{value}</p>
      {sub && <p className="text-[11px] text-text-muted">{sub}</p>}
    </>
  );
  return onClick ? (
    <button type="button" onClick={onClick} className="bg-surface-card px-4 py-3 text-left hover:bg-surface-subtle">
      {body}
    </button>
  ) : (
    <div className="bg-surface-card px-4 py-3">{body}</div>
  );
}

/** Faded example rows behind the empty state. */
function SampleRows() {
  const rows = [
    ["R-1001", "10:24", "Rahim", "৳1,250"],
    ["R-1002", "11:02", "—", "৳690"],
    ["R-1003", "12:40", "Karim", "৳2,300"],
    ["R-1004", "15:15", "—", "৳480"],
    ["R-1005", "17:50", "Nusrat", "৳1,790"],
  ];
  return (
    <table className="w-full text-sm">
      <tbody>
        {rows.map((r) => (
          <tr key={r[0]} className="border-t border-border-light">
            {r.map((c, i) => (
              <td key={i} className={`px-3 py-2.5 ${i === 3 ? "text-right font-bold" : ""}`}>
                {c}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
