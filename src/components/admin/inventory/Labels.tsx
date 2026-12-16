"use client";

import { useEffect, useMemo, useState } from "react";
import { Printer } from "lucide-react";
import { useT } from "@/i18n/client";
import { api, btnGhost, btnPrimary, field } from "@/components/admin/pos/api";
import type { LabelRef } from "@/lib/pos/label-code";
import type { StockRow } from "./types";
import { LabelSettings, LabelSheet, useLabelOptions, type LabelItem } from "./LabelSheet";

/**
 * Labels on a sticker sheet or a label roll (layout and settings: LabelSheet.tsx). The code printed is
 * the variant's barcode, or its SKU when it has no barcode; "Give barcodes"
 * makes one for every chosen item that has neither.
 *
 * The code on each label is a QR holding the 20-digit label number, with the
 * number printed under it (`lib/pos/label-code.ts`): first 8 digits = the item,
 * 3rd group = buying price (staff only), last 7 = the lot ("1" + lot no)
 * or the numbered piece ("2" + piece no). The register reads it back on a
 * scan, so the sale takes from that exact lot / piece.
 *
 * Lots: one per supplier purchase (20261129100000). A product tracked piece
 * by piece gets exactly one label per piece in stock.
 */

interface Lot {
  id: string;
  lot_no: number;
  variant_id: string;
  kind: string;
  received_at: string;
  cost: number | null;
  left: number;
}
interface Unit {
  id: string;
  unit_no: number;
  variant_id: string;
  lot_id: string;
}

type Label = { row: StockRow; key: string; ref: LabelRef | null; cost: number | null };

export function Labels({ rows, onChanged }: { rows: StockRow[]; onChanged: (message: string) => void }) {
  const { t } = useT();
  // copies per "<variant>" (plain label) or "<variant>:<lot id>" (lot label)
  const [copies, setCopies] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [lots, setLots] = useState<Lot[] | null>(null);
  const [units, setUnits] = useState<Unit[]>([]);
  const [skipUnits, setSkipUnits] = useState<Record<string, boolean>>({});
  const [options, setOptions] = useLabelOptions();

  const ids = rows.map((r) => r.variant_id).join(",");
  useEffect(() => {
    if (!ids) return;
    let live = true;
    void api<{ lots: Lot[]; units: Unit[]; ready: boolean }>(`/api/admin/stock/lots?variant_ids=${encodeURIComponent(ids)}`).then((res) => {
      if (!live) return;
      setLots(res.ok && res.data.ready ? res.data.lots : []);
      setUnits(res.ok ? res.data.units : []);
    });
    return () => {
      live = false;
    };
  }, [ids]);

  const code = (r: StockRow) => r.barcode ?? r.sku ?? "";
  const missing = rows.filter((r) => !code(r));
  const lotsOf = (r: StockRow) => (lots ?? []).filter((l) => l.variant_id === r.variant_id && l.left > 0);
  const unitsOf = (r: StockRow) => units.filter((u) => u.variant_id === r.variant_id);

  const labels = useMemo<Label[]>(() => {
    const out: Label[] = [];
    for (const r of rows) {
      if (!code(r)) continue;
      const pieces = units.filter((u) => u.variant_id === r.variant_id);
      if (pieces.length && !skipUnits[r.variant_id]) {
        const lotCost = new Map((lots ?? []).map((l) => [l.id, l.cost]));
        for (const u of pieces) out.push({ row: r, key: `u:${u.id}`, ref: { kind: "unit", no: u.unit_no }, cost: lotCost.get(u.lot_id) ?? r.buying_price ?? null });
        continue;
      }
      const own = (lots ?? []).filter((l) => l.variant_id === r.variant_id && l.left > 0);
      own.forEach((l, i) => {
        const n = Math.min(200, Math.max(0, Number(copies[`${r.variant_id}:${l.id}`] ?? (i === 0 ? 1 : 0)) || 0));
        for (let k = 0; k < n; k++) out.push({ row: r, key: `${l.id}:${k}`, ref: { kind: "lot", no: l.lot_no }, cost: l.cost ?? r.buying_price ?? null });
      });
      const plain = Math.min(200, Math.max(0, Number(copies[r.variant_id] ?? (own.length ? 0 : 1)) || 0));
      for (let k = 0; k < plain; k++) out.push({ row: r, key: `${r.variant_id}:${k}`, ref: null, cost: r.buying_price ?? null });
    }
    return out;
  }, [rows, units, lots, copies, skipUnits]);

  const items: LabelItem[] = labels.map(({ row, key, ref, cost }) => ({ key, title: row.title, label: row.label, code: code(row), cost, price: row.price ?? null, ref }));

  if (!rows.length) return <p className="text-sm text-text-muted">{t("shop.stock.pickFirst")}</p>;

  async function generate() {
    const res = await api<{ made: number }>("/api/admin/inventory", { action: "barcodes", variant_ids: missing.map((r) => r.variant_id) });
    if (!res.ok) return setError(res.error);
    setError(null);
    onChanged(t("shop.labels.generated", { n: res.data.made }));
  }

  const date = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
  const setCopy = (key: string, value: string) => setCopies((c) => ({ ...c, [key]: value.replace(/[^\d]/g, "") }));

  return (
    <div className="flex flex-col gap-3">
      <div className="print:hidden flex flex-col gap-3 max-w-3xl">
        <p className="text-sm text-text-muted">{t("shop.labels.hint")}</p>
        <p className="text-sm text-text-muted">{t("shop.labels.lotHint")}</p>
        {missing.length > 0 && (
          <div className="rounded-lg border border-amber-300 bg-amber-50 text-amber-900 text-sm p-3 flex items-center justify-between gap-3">
            <span>{t("shop.labels.noCode", { n: missing.length })}</span>
            <button className={btnGhost} onClick={generate}>
              {t("shop.labels.generate")}
            </button>
          </div>
        )}
        {error && <p className="text-sm text-badge-discount">{error}</p>}
        <ul className="flex flex-col gap-3">
          {rows.map((r) => {
            const own = lotsOf(r);
            const pieces = unitsOf(r);
            return (
              <li key={r.variant_id} className="text-sm border-b border-border-light pb-2">
                <p className="font-medium text-on-surface">
                  {r.title} <span className="text-text-muted font-normal">{r.label}</span> <code className="text-xs text-text-muted">{code(r) || "—"}</code>
                </p>
                {lots === null ? (
                  <p className="text-xs text-text-muted mt-1">{t("shop.common.loading")}</p>
                ) : pieces.length > 0 ? (
                  <label className="mt-1 flex items-center gap-2 text-xs">
                    <input type="checkbox" checked={!skipUnits[r.variant_id]} onChange={(e) => setSkipUnits((s) => ({ ...s, [r.variant_id]: !e.target.checked }))} />
                    {t("shop.labels.perPiece", { n: pieces.length })}
                  </label>
                ) : null}
                {lots !== null && (!pieces.length || skipUnits[r.variant_id]) && (
                  <ul className="mt-1 flex flex-col gap-1">
                    {own.map((l, i) => (
                      <li key={l.id} className="flex items-center gap-2 flex-wrap">
                        <input value={copies[`${r.variant_id}:${l.id}`] ?? (i === 0 ? "1" : "0")} onChange={(e) => setCopy(`${r.variant_id}:${l.id}`, e.target.value)} className={`${field} !w-16`} inputMode="numeric" disabled={!code(r)} />
                        <span className="text-on-surface">
                          {t("shop.labels.lot", { no: l.lot_no })} <span className="text-text-muted">· {l.kind === "opening" ? t("shop.labels.oldStock") : date(l.received_at)} · {t("shop.labels.left", { n: l.left })}</span>
                        </span>
                        <button className="text-xs underline text-text-muted" onClick={() => setCopy(`${r.variant_id}:${l.id}`, String(l.left))} disabled={!code(r)}>
                          {t("shop.labels.asStock", { n: l.left })}
                        </button>
                      </li>
                    ))}
                    <li className="flex items-center gap-2">
                      <input value={copies[r.variant_id] ?? (own.length ? "0" : "1")} onChange={(e) => setCopy(r.variant_id, e.target.value)} className={`${field} !w-16`} inputMode="numeric" disabled={!code(r)} />
                      <span className="text-text-muted">{t("shop.labels.noLot")}</span>
                      {!own.length && (
                        <button className="text-xs underline text-text-muted" onClick={() => setCopy(r.variant_id, String(r.quantity))} disabled={!code(r)}>
                          {t("shop.labels.asStock", { n: r.quantity })}
                        </button>
                      )}
                    </li>
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
        <button className={`${btnPrimary} self-start`} disabled={!labels.length} onClick={() => window.print()}>
          <Printer className="w-4 h-4" /> {t("shop.labels.print", { n: labels.length })}
        </button>
      </div>

      <LabelSettings options={options} onChange={setOptions} />
      <LabelSheet items={items} options={options} />
    </div>
  );
}
