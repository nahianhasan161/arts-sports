"use client";

import { Fragment, useMemo, useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, ChevronRight } from "lucide-react";
import { useT } from "@/i18n/client";

/**
 * A dense list (Odoo style): thin rows, money right-aligned, a sum row under the
 * money columns, optional collapsible group rows with their own subtotals, and
 * sortable headers. No per-row buttons: a click on a row opens the record.
 */
export interface Column<T> {
  key: string;
  header: ReactNode;
  cell: (row: T) => ReactNode;
  align?: "left" | "right" | "center";
  /** A number to add up in group rows and the sum row. */
  sum?: (row: T) => number;
  /** How the sum is shown (default: plain number). */
  formatSum?: (n: number) => ReactNode;
  /** Makes the header clickable for sorting. */
  sortValue?: (row: T) => string | number;
  /** Hidden on narrow screens. */
  hideBelow?: "sm" | "md" | "lg" | "xl";
  className?: string;
}

export interface RowGroup {
  key: string;
  label: ReactNode;
}

const HIDE: Record<NonNullable<Column<unknown>["hideBelow"]>, string> = {
  sm: "hidden sm:table-cell",
  md: "hidden md:table-cell",
  lg: "hidden lg:table-cell",
  xl: "hidden xl:table-cell",
};
const ALIGN = { left: "text-left", right: "text-right", center: "text-center" };

export function DataTable<T>({
  rows,
  columns,
  rowKey,
  onRowClick,
  rowHref,
  groupOf,
  selectedKey,
  loading,
  empty,
  showSums = true,
  rowClassName,
}: {
  rows: T[];
  columns: Column<T>[];
  rowKey: (row: T) => string;
  onRowClick?: (row: T) => void;
  /** Lets the row be opened in a new tab with a middle click / ⌘-click. */
  rowHref?: (row: T) => string;
  /** Puts rows under collapsible group rows, in the order the groups first appear. */
  groupOf?: (row: T) => RowGroup;
  selectedKey?: string;
  loading?: boolean;
  empty?: ReactNode;
  showSums?: boolean;
  rowClassName?: (row: T) => string;
}) {
  const { t } = useT();
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 } | null>(null);
  const [closed, setClosed] = useState<Set<string>>(new Set());

  const sorted = useMemo(() => {
    const col = sort && columns.find((c) => c.key === sort.key);
    if (!col?.sortValue || !sort) return rows;
    const get = col.sortValue;
    return [...rows].sort((a, b) => {
      const x = get(a);
      const y = get(b);
      return (typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y))) * sort.dir;
    });
  }, [rows, columns, sort]);

  const groups = useMemo(() => {
    if (!groupOf) return null;
    const out: { group: RowGroup; rows: T[] }[] = [];
    const at = new Map<string, number>();
    // Group order follows the incoming order (e.g. newest day first), not the sort.
    for (const r of rows) {
      const g = groupOf(r);
      if (!at.has(g.key)) {
        at.set(g.key, out.length);
        out.push({ group: g, rows: [] });
      }
    }
    for (const r of sorted) out[at.get(groupOf(r).key)!].rows.push(r);
    return out;
  }, [rows, sorted, groupOf]);

  const hasSums = showSums && columns.some((c) => c.sum);
  const sumCells = (list: T[], strong = false) =>
    columns.map((c, i) => {
      const cls = `${c.hideBelow ? HIDE[c.hideBelow] : ""} ${ALIGN[c.align ?? "left"]} px-3 py-2 tabular-nums whitespace-nowrap ${strong ? "font-bold" : "font-semibold"}`;
      if (!c.sum) return <td key={c.key} className={cls}>{i === 0 ? t("admin.kit.total") : null}</td>;
      const n = list.reduce((s, r) => s + (c.sum!(r) || 0), 0);
      return <td key={c.key} className={cls}>{c.formatSum ? c.formatSum(n) : n.toLocaleString("en-IN")}</td>;
    });

  const renderRow = (r: T) => {
    const k = rowKey(r);
    const on = selectedKey === k;
    const href = rowHref?.(r);
    return (
      <tr
        key={k}
        onClick={(e) => {
          if (href && (e.metaKey || e.ctrlKey)) return void window.open(href, "_blank");
          onRowClick?.(r);
        }}
        onAuxClick={(e) => {
          if (href && e.button === 1) window.open(href, "_blank");
        }}
        className={`border-t border-border-light ${onRowClick ? "cursor-pointer hover:bg-surface-subtle" : ""} ${on ? "bg-accent-gold/10" : ""} ${rowClassName?.(r) ?? ""}`}
      >
        {columns.map((c) => (
          <td key={c.key} className={`${c.hideBelow ? HIDE[c.hideBelow] : ""} ${ALIGN[c.align ?? "left"]} px-3 py-2 align-middle ${c.align === "right" ? "tabular-nums whitespace-nowrap" : ""} ${c.className ?? ""}`}>
            {c.cell(r)}
          </td>
        ))}
      </tr>
    );
  };

  if (!rows.length && !loading && empty) return <>{empty}</>;

  return (
    <div className={`bg-surface-card border border-border-light rounded-lg overflow-x-auto transition-opacity ${loading ? "opacity-60" : ""}`}>
      <table className="w-full text-sm">
        <thead className="bg-surface-subtle/60">
          <tr>
            {columns.map((c) => {
              const s = sort?.key === c.key ? sort.dir : 0;
              return (
                <th key={c.key} scope="col" aria-sort={s ? (s > 0 ? "ascending" : "descending") : undefined} className={`${c.hideBelow ? HIDE[c.hideBelow] : ""} ${ALIGN[c.align ?? "left"]} px-3 py-2 text-xs font-semibold text-on-surface-variant whitespace-nowrap`}>
                  {c.sortValue ? (
                    <button
                      type="button"
                      onClick={() => setSort((cur) => (cur?.key !== c.key ? { key: c.key, dir: 1 } : cur.dir === 1 ? { key: c.key, dir: -1 } : null))}
                      className={`inline-flex items-center gap-1 hover:text-on-surface ${c.align === "right" ? "flex-row-reverse" : ""}`}
                    >
                      {c.header}
                      {s > 0 ? <ArrowUp className="w-3 h-3" /> : s < 0 ? <ArrowDown className="w-3 h-3" /> : <span className="w-3" />}
                    </button>
                  ) : (
                    c.header
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {groups
            ? groups.map(({ group, rows: list }) => {
                const isClosed = closed.has(group.key);
                return (
                  <Fragment key={group.key}>
                    <tr
                      className="border-t border-border-light bg-surface-subtle/40 cursor-pointer hover:bg-surface-subtle"
                      onClick={() =>
                        setClosed((s) => {
                          const n = new Set(s);
                          if (n.has(group.key)) n.delete(group.key);
                          else n.add(group.key);
                          return n;
                        })
                      }
                      aria-expanded={!isClosed}
                    >
                      {columns.map((c, i) =>
                        i === 0 ? (
                          // The label may run over the next (empty) cells instead of widening the first column.
                          <td key={c.key} className="relative h-9 px-3 font-semibold text-on-surface">
                            <span className="absolute inset-y-0 left-3 z-[1] flex items-center gap-1.5 whitespace-nowrap">
                              <ChevronRight className={`w-3.5 h-3.5 text-text-muted transition-transform ${isClosed ? "" : "rotate-90"}`} />
                              {group.label}
                              <span className="text-xs font-normal text-text-muted">· {t("admin.kit.records", { n: list.length })}</span>
                            </span>
                          </td>
                        ) : c.sum ? (
                          <td key={c.key} className={`${c.hideBelow ? HIDE[c.hideBelow] : ""} ${ALIGN[c.align ?? "left"]} px-3 py-2 font-semibold tabular-nums whitespace-nowrap`}>
                            {(() => {
                              const n = list.reduce((s, r) => s + (c.sum!(r) || 0), 0);
                              return c.formatSum ? c.formatSum(n) : n.toLocaleString("en-IN");
                            })()}
                          </td>
                        ) : (
                          <td key={c.key} className={c.hideBelow ? HIDE[c.hideBelow] : ""} />
                        ),
                      )}
                    </tr>
                    {!isClosed && list.map(renderRow)}
                  </Fragment>
                );
              })
            : sorted.map(renderRow)}
        </tbody>
        {hasSums && rows.length > 0 && (
          <tfoot className="border-t-2 border-border-light bg-surface-subtle/40">
            <tr>{sumCells(rows, true)}</tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}
