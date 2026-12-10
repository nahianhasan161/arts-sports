"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, History, ScanSearch, Search, Truck } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useT } from "@/i18n/client";
import { taka } from "@/lib/pos/types";
import { api, btnGhost, btnPrimary, card, dateTime, field } from "@/components/admin/pos/api";
import { Worksheet } from "@/components/admin/inventory/Worksheet";
import { Suppliers } from "@/components/admin/inventory/Suppliers";
import { ToBring } from "@/components/admin/inventory/ToBring";
import { Labels } from "@/components/admin/inventory/Labels";
import { ItemHistory } from "@/components/admin/inventory/ItemHistory";
import type { Showroom, StockRow, Supplier } from "@/components/admin/inventory/types";
import { LIST_VIEWS, Thumb, ViewToggle, type ListView } from "@/components/admin/list/ViewBits";
import { useUrlState } from "@/lib/url-state";

const TABS = ["stock", "bring", "receive", "count", "transfer", "labels", "suppliers", "history"] as const;
type Tab = (typeof TABS)[number];

interface Movement {
  variant_id: string;
  delta: number;
  reason: string;
  note: string | null;
  unit_cost: number | null;
  staff: string;
  title: string;
  label: string;
  created_at: string;
}

const KNOWN_REASONS = ["pos_sale", "pos_return", "stock_in", "stock_in_fix", "adjust_count", "adjust_damaged", "adjust_lost", "adjust_found", "adjust_other", "transfer_in", "transfer_out"] as const;

/** On our shelf and free: what online orders already hold is not ready to give. */
const ready = (r: StockRow) => Math.max(0, r.quantity - r.reserved);
/** Pieces suppliers can still give of one item. */
const atSupplier = (r: StockRow) => r.suppliers.reduce((n, s) => n + s.quantity, 0);
/** Ours = green (red when none); a supplier's = amber with a truck, so staff see it takes time. */
const READY = "bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200";
const FROM_SUPPLIER = "bg-amber-100 text-amber-800 dark:bg-amber-900 dark:text-amber-200";

/** Stock (roadmap 4.4). Needs the `inventory.manage` permission. */
export default function InventoryPage() {
  const { t } = useT();
  const pathname = usePathname();
  const traceBase = `${pathname.startsWith("/admin/offline") ? "/admin/offline" : "/admin/online"}/trace`;
  // Lots and numbered pieces of one item (the "Find a piece" screen).
  const traceHref = (r: StockRow) => `${traceBase}?q=${encodeURIComponent(r.barcode ?? r.sku ?? `variant:${r.variant_id}`)}`;
  const [tab, setTab] = useUrlState<Tab>("tab", "stock", { fromUrl: (v) => (TABS.includes(v as Tab) ? (v as Tab) : null) });
  const [toBring, setToBring] = useState(0);
  const [rows, setRows] = useState<StockRow[]>([]);
  const [showrooms, setShowrooms] = useState<Showroom[]>([]);
  const [showroomId, setShowroomId] = useState("");
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [q, setQ] = useState("");
  const [lowOnly, setLowOnly] = useState(false);
  const [picked, setPicked] = useState<Map<string, StockRow>>(new Map());
  const [movements, setMovements] = useState<Movement[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [historyOf, setHistoryOf] = useState<string | null>(null);
  const [view, setView] = useUrlState<ListView>("view", "cards", { fromUrl: (v) => (LIST_VIEWS.includes(v as ListView) ? (v as ListView) : null) });

  const load = useCallback(async () => {
    const res = await api<{ rows: StockRow[]; showrooms: Showroom[]; showroom_id: string; to_bring?: number }>(`/api/admin/inventory?q=${encodeURIComponent(q)}&low=${lowOnly ? 1 : 0}&showroom_id=${encodeURIComponent(showroomId)}`);
    setLoading(false);
    if (!res.ok) return setError(res.error);
    setError(null);
    setRows(res.data.rows);
    setShowrooms(res.data.showrooms);
    setToBring(res.data.to_bring ?? 0);
    setShowroomId((current) => current || res.data.showroom_id);
    // Keep the chosen rows' numbers fresh after a save.
    setPicked((current) => {
      if (!current.size) return current;
      const next = new Map(current);
      for (const r of res.data.rows) if (next.has(r.variant_id)) next.set(r.variant_id, r);
      return next;
    });
  }, [q, lowOnly, showroomId]);

  const loadSuppliers = useCallback(async () => {
    const res = await api<{ suppliers: Supplier[] }>("/api/admin/inventory/suppliers");
    if (res.ok) setSuppliers(res.data.suppliers);
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => void load(), q ? 300 : 0);
    return () => clearTimeout(timer);
  }, [load, q]);
  useEffect(() => {
    const timer = setTimeout(() => void loadSuppliers(), 0);
    return () => clearTimeout(timer);
  }, [loadSuppliers]);
  useEffect(() => {
    if (tab !== "history") return;
    const timer = setTimeout(() => void api<{ movements: Movement[] }>("/api/admin/inventory?movements=all").then((res) => (res.ok ? setMovements(res.data.movements) : setError(res.error))), 0);
    return () => clearTimeout(timer);
  }, [tab]);

  const supplierName = useMemo(() => new Map(suppliers.map((s) => [s.id, s.name])), [suppliers]);
  const chosen = useMemo(() => [...picked.values()], [picked]);
  const lowCount = rows.filter((r) => r.low).length;
  // Cards view: one card per product with its sizes.
  const byProduct = useMemo(() => {
    const m = new Map<string, StockRow[]>();
    for (const r of rows) m.set(r.product_id, [...(m.get(r.product_id) ?? []), r]);
    return [...m.values()];
  }, [rows]);

  const toggle = (r: StockRow) =>
    setPicked((current) => {
      const next = new Map(current);
      if (next.has(r.variant_id)) next.delete(r.variant_id);
      else next.set(r.variant_id, r);
      return next;
    });

  async function done(message: string) {
    setNotice(message);
    await load();
  }

  async function saveThreshold(r: StockRow, value: string) {
    if (value === String(r.low_stock_threshold ?? "")) return;
    const res = await api("/api/admin/inventory", { action: "threshold", variant_id: r.variant_id, value });
    if (!res.ok) return setError(res.error);
    void load();
  }

  const visibleTabs = TABS.filter((id) => id !== "transfer" || showrooms.length > 1);

  return (
    <div className="flex flex-col gap-4">
      <div className="print:hidden flex flex-wrap items-center gap-2">
        {visibleTabs.map((id) => (
          <button key={id} onClick={() => setTab(id)} className={`px-3 py-2 rounded-lg text-sm font-semibold ${tab === id ? "bg-primary text-primary-foreground" : "bg-surface-card border border-border-light"}`}>
            {t(`shop.stock.tabs.${id}`)}
            {id === "bring" && toBring > 0 && <span className={`ml-1.5 rounded-full px-1.5 py-0.5 text-xs ${FROM_SUPPLIER}`}>{toBring}</span>}
          </button>
        ))}
        <Link href={traceBase} className="px-3 py-2 rounded-lg text-sm font-semibold bg-surface-card border border-border-light inline-flex items-center gap-1.5">
          <ScanSearch className="w-4 h-4" /> {t("shop.trace.title")}
        </Link>
        {picked.size > 0 && (
          <span className="text-xs text-text-muted ml-2">
            {t("shop.stock.selected", { n: picked.size })}{" "}
            <button className="underline" onClick={() => setPicked(new Map())}>
              {t("shop.stock.clear")}
            </button>
          </span>
        )}
        {showrooms.length > 1 && (
          <select value={showroomId} onChange={(e) => setShowroomId(e.target.value)} className={`${field} !w-auto ml-auto`}>
            {showrooms.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        )}
      </div>

      {error && <p className="print:hidden text-sm text-badge-discount bg-badge-discount/10 rounded p-3">{error}</p>}
      {notice && <p className="print:hidden text-sm text-green-800 bg-green-50 rounded p-3">{notice}</p>}

      {tab === "stock" && (
        <>
          <div className="flex flex-wrap gap-2 items-center">
            <div className="relative flex-1 min-w-[220px] max-w-md">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-text-muted" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("shop.stock.searchPlaceholder")} className={`${field} pl-9`} />
            </div>
            <button className={`${lowOnly ? btnPrimary : btnGhost}`} onClick={() => setLowOnly((v) => !v)}>
              <AlertTriangle className="w-4 h-4" /> {t("shop.stock.lowOnly")} {lowCount > 0 && `(${lowCount})`}
            </button>
            <div className="ml-auto">
              <ViewToggle value={view} onChange={setView} />
            </div>
          </div>
          <p className="text-xs text-text-muted">{t("shop.stock.pickHint")}</p>
          <p className="flex flex-wrap gap-2 text-xs">
            <span className={`rounded-full px-2 py-0.5 ${READY}`}>{t("shop.stock.legendReady")}</span>
            <span className={`rounded-full px-2 py-0.5 inline-flex items-center gap-1 ${FROM_SUPPLIER}`}>
              <Truck className="w-3 h-3" /> {t("shop.stock.legendSupplier")}
            </span>
          </p>
          {view === "cards" ? (
            loading ? (
              <p className="text-sm text-text-muted">{t("shop.common.loading")}</p>
            ) : byProduct.length === 0 ? (
              <p className="text-sm text-text-muted">{t("shop.common.none")}</p>
            ) : (
              <ul className="grid grid-cols-[repeat(auto-fill,minmax(190px,1fr))] gap-3">
                {byProduct.map((list) => {
                  const first = list[0];
                  const total = list.reduce((n, r) => n + ready(r), 0);
                  const supplierTotal = list.reduce((n, r) => n + atSupplier(r), 0);
                  const low = list.some((r) => r.low);
                  const allPicked = list.every((r) => picked.has(r.variant_id));
                  return (
                    <li key={first.product_id} className={`${card} overflow-hidden flex flex-col ${list.every((r) => !r.is_active) ? "opacity-50" : ""} ${allPicked ? "ring-2 ring-primary" : ""}`}>
                      <button
                        type="button"
                        className="relative block aspect-[4/3] text-left"
                        onClick={() => setPicked((cur) => { const next = new Map(cur); for (const r of list) { if (allPicked) next.delete(r.variant_id); else next.set(r.variant_id, r); } return next; })}
                        title={t("shop.stock.pickAll")}
                      >
                        <Thumb src={first.image} className="absolute inset-0 w-full h-full" />
                        <span className="absolute top-1.5 right-1.5 flex flex-col items-end gap-1 text-xs font-bold tabular-nums">
                          <span className={`rounded-full px-2 py-0.5 ${low ? "bg-badge-discount text-white" : READY}`}>
                            {t("shop.stock.ready", { n: total })}{low && <AlertTriangle className="w-3 h-3 inline ml-1 -mt-0.5" />}
                          </span>
                          {supplierTotal > 0 && (
                            <span className={`rounded-full px-2 py-0.5 inline-flex items-center gap-1 ${FROM_SUPPLIER}`}>
                              <Truck className="w-3 h-3" /> {t("shop.stock.fromSupplier", { n: supplierTotal })}
                            </span>
                          )}
                        </span>
                      </button>
                      <div className="p-2.5 flex flex-col gap-2 flex-1">
                        <div className="flex items-start gap-1">
                          <span className="text-sm font-medium text-on-surface line-clamp-2 flex-1">{first.title}</span>
                          <Link href={traceHref(first)} className="text-text-muted hover:text-primary shrink-0 p-0.5" title={t("shop.tracking.open")} aria-label={t("shop.tracking.open")}>
                            <ScanSearch className="w-4 h-4" />
                          </Link>
                          <button className="text-text-muted hover:text-primary shrink-0 p-0.5" onClick={() => setHistoryOf(first.variant_id)} title={t("shop.history.item")} aria-label={t("shop.history.item")}>
                            <History className="w-4 h-4" />
                          </button>
                        </div>
                        <div className="flex flex-wrap gap-1">
                          {list.map((r) => {
                            const on = picked.has(r.variant_id);
                            return (
                              <button
                                key={r.variant_id}
                                type="button"
                                onClick={() => toggle(r)}
                                onDoubleClick={() => setHistoryOf(r.variant_id)}
                                title={`${r.barcode ?? r.sku ?? ""}${r.cost_price === null ? "" : ` · ${taka(r.cost_price)}`}`}
                                className={`h-7 px-2 rounded-md border text-xs inline-flex items-center gap-1 ${on ? "border-primary bg-primary/10 text-on-surface font-semibold" : r.low ? "border-badge-discount/50 text-badge-discount" : "border-border-light text-on-surface-variant hover:bg-surface-subtle"}`}
                              >
                                {r.label || "—"} <b className="tabular-nums">{ready(r)}</b>
                                {atSupplier(r) > 0 && <span className={`rounded px-1 tabular-nums ${FROM_SUPPLIER}`}>+{atSupplier(r)}</span>}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )
          ) : (
          <div className={`${card} overflow-x-auto`}>
            <table className="w-full text-sm">
              <thead className="text-xs text-text-muted text-left">
                <tr>
                  <th className="p-2 w-8" />
                  <th className="p-2">{t("shop.stock.product")}</th>
                  <th className="p-2">{t("shop.stock.code")}</th>
                  <th className="p-2 text-right">{t("shop.stock.onShelf")}</th>
                  <th className="p-2 text-right">{t("shop.stock.reserved")}</th>
                  <th className="p-2">{t("shop.stock.atSupplier")}</th>
                  <th className="p-2 text-right">{t("shop.stock.cost")}</th>
                  <th className="p-2 w-20">{t("shop.stock.alertAt")}</th>
                  <th className="p-2 w-8" />
                </tr>
              </thead>
              <tbody>
                {loading && (
                  <tr>
                    <td colSpan={9} className="p-4 text-text-muted">
                      {t("shop.common.loading")}
                    </td>
                  </tr>
                )}
                {!loading && rows.length === 0 && (
                  <tr>
                    <td colSpan={9} className="p-4 text-text-muted">
                      {t("shop.common.none")}
                    </td>
                  </tr>
                )}
                {rows.map((r) => (
                  <tr key={r.variant_id} className={`border-t border-border-light ${picked.has(r.variant_id) ? "bg-surface-subtle" : ""} ${r.is_active ? "" : "opacity-50"}`}>
                    <td className="p-2">
                      <input type="checkbox" checked={picked.has(r.variant_id)} onChange={() => toggle(r)} />
                    </td>
                    <td className="p-2 cursor-pointer" onClick={() => toggle(r)}>
                      {r.title} <span className="text-text-muted">{r.label}</span>
                    </td>
                    <td className="p-2 font-mono text-xs text-text-muted">{r.barcode ?? r.sku ?? "—"}</td>
                    <td className={`p-2 text-right font-semibold ${r.low ? "text-badge-discount" : ""}`}>
                      <span title={t("shop.stock.shelfTotal", { n: r.quantity })}>{ready(r)}</span>
                      {r.low && <AlertTriangle className="w-3.5 h-3.5 inline ml-1" />}
                    </td>
                    <td className="p-2 text-right text-text-muted">{r.reserved || ""}</td>
                    <td className="p-2 text-xs">
                      <span className="flex flex-wrap gap-1">
                        {r.suppliers.filter((s) => s.quantity > 0).map((s) => (
                          <span key={s.supplier_id} className={`rounded-full px-2 py-0.5 inline-flex items-center gap-1 whitespace-nowrap ${FROM_SUPPLIER}`}>
                            <Truck className="w-3 h-3" /> {supplierName.get(s.supplier_id) ?? "?"}: <b className="tabular-nums">{s.quantity}</b>
                            {s.lead_days !== null && ` · ${t("shop.suppliers.days", { n: s.lead_days })}`}
                          </span>
                        ))}
                      </span>
                    </td>
                    <td className="p-2 text-right text-text-muted">{r.cost_price === null ? "" : taka(r.cost_price)}</td>
                    <td className="p-2">
                      <input defaultValue={r.low_stock_threshold ?? ""} placeholder={String(r.threshold)} onBlur={(e) => saveThreshold(r, e.target.value.trim())} className="w-16 border border-border-light rounded px-1.5 py-1 bg-surface-subtle text-xs" inputMode="numeric" />
                    </td>
                    <td className="p-2 whitespace-nowrap">
                      <Link href={traceHref(r)} className="inline-block text-text-muted hover:text-primary mr-2" title={t("shop.tracking.open")} aria-label={t("shop.tracking.open")}>
                        <ScanSearch className="w-4 h-4" />
                      </Link>
                      <button className="text-text-muted hover:text-primary" onClick={() => setHistoryOf(r.variant_id)} title={t("shop.history.item")} aria-label={t("shop.history.item")}>
                        <History className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          )}
        </>
      )}

      {(tab === "receive" || tab === "count" || tab === "transfer") && <Worksheet key={tab} mode={tab} rows={chosen} suppliers={suppliers} showrooms={showrooms} showroomId={showroomId} onDone={done} />}
      {historyOf && <ItemHistory variantId={historyOf} onClose={() => setHistoryOf(null)} />}
      {tab === "bring" && <ToBring showroomId={showroomId} onChanged={done} />}
      {tab === "labels" && <Labels rows={chosen} onChanged={done} />}
      {tab === "suppliers" && <Suppliers onChanged={() => void Promise.all([load(), loadSuppliers()])} />}

      {tab === "history" && (
        <div className={`${card} overflow-x-auto`}>
          <table className="w-full text-sm">
            <tbody>
              {movements.length === 0 && (
                <tr>
                  <td className="p-4 text-text-muted">{t("shop.common.none")}</td>
                </tr>
              )}
              {movements.map((m, n) => (
                <tr key={n} className="border-t border-border-light first:border-0">
                  <td className="p-2 text-xs text-text-muted whitespace-nowrap">{dateTime(m.created_at)}</td>
                  <td className="p-2">
                    {m.title} <span className="text-text-muted">{m.label}</span>
                  </td>
                  <td className={`p-2 text-right font-bold ${m.delta < 0 ? "text-badge-discount" : "text-green-700"}`}>{m.delta > 0 ? `+${m.delta}` : m.delta}</td>
                  <td className="p-2 text-xs">
                    {(KNOWN_REASONS as readonly string[]).includes(m.reason) ? t(`shop.stock.why.${m.reason as (typeof KNOWN_REASONS)[number]}`) : m.reason}
                    {m.note && <span className="text-text-muted"> · {m.note}</span>}
                  </td>
                  <td className="p-2 text-xs text-text-muted">{m.staff}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
