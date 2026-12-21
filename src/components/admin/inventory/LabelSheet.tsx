"use client";

import { useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { useT } from "@/i18n/client";
import { field } from "@/components/admin/pos/api";
import { Barcode, QrCode } from "@/components/admin/pos/Codes";
import { labelNumber, priceMark, type LabelRef } from "@/lib/pos/label-code";
import { taka } from "@/lib/pos/types";

/**
 * Product labels, shared by Stock → Labels and a purchase's label sheet.
 *
 * Every label: name + size/colour, selling price, a QR or a Code 128 barcode
 * (both carry the same 20-digit label number, so the register reads either),
 * the number in print, the lot / piece, and the buying price mark.
 *
 * Positions are in mm, page by page (one <div> per sheet, page break after
 * each), so the last row of page 5 sits where the last row of page 1 did.
 * The print copy is portalled to <body> and everything else is hidden while
 * printing, so the admin shell around it can't move it.
 */

export interface LabelItem {
  key: string;
  title: string;
  label: string;
  /** The item's barcode / SKU (what labelNumber is built from). */
  code: string;
  /** Buying price of this lot / piece. */
  cost: number | null;
  /** Selling price. */
  price: number | null;
  ref: LabelRef | null;
}

interface Sheet {
  cols: number;
  rows: number;
  /** label width / height, mm */
  w: number;
  h: number;
  /** page margins and gaps, mm */
  top: number;
  left: number;
  gapX: number;
  gapY: number;
  pageW: number;
  pageH: number;
}

export const SHEETS = {
  "a4-70x37": { cols: 3, rows: 8, w: 70, h: 37, top: 0.5, left: 0, gapX: 0, gapY: 0, pageW: 210, pageH: 297 },
  "a4-63x34": { cols: 3, rows: 8, w: 63.5, h: 33.9, top: 12.9, left: 7.2, gapX: 2.5, gapY: 0, pageW: 210, pageH: 297 },
  "a4-70x42": { cols: 3, rows: 7, w: 70, h: 42.3, top: 0.4, left: 0, gapX: 0, gapY: 0, pageW: 210, pageH: 297 },
  "a4-52x30": { cols: 4, rows: 10, w: 52.5, h: 29.7, top: 0, left: 0, gapX: 0, gapY: 0, pageW: 210, pageH: 297 },
  "a4-38x21": { cols: 5, rows: 13, w: 38.1, h: 21.2, top: 10.7, left: 4.75, gapX: 2.5, gapY: 0, pageW: 210, pageH: 297 },
  "roll-50x25": { cols: 1, rows: 1, w: 50, h: 25, top: 0, left: 0, gapX: 0, gapY: 0, pageW: 50, pageH: 25 },
  "roll-38x25": { cols: 1, rows: 1, w: 38, h: 25, top: 0, left: 0, gapX: 0, gapY: 0, pageW: 38, pageH: 25 },
} satisfies Record<string, Sheet>;
export type SheetId = keyof typeof SHEETS;

export interface LabelOptions {
  kind: "qr" | "barcode";
  /** Print the selling price. */
  price: boolean;
  /** Buying price: as the staff mark (C0700 = 700), as the plain amount, or not at all. */
  cost: "code" | "exact" | "off";
  sheet: SheetId;
  /** Nudge the whole sheet, mm (printers feed a little off). */
  nudgeX: number;
  nudgeY: number;
}

/**
 * Biggest size of the code on a label, mm (small label / big label). Kept small
 * so the label stays readable, but not below what a scanner or phone camera reads:
 * the QR is 21 squares wide (13.5 mm = 0.64 mm each), the barcode 165 bars
 * with its white sides (50 mm = 0.3 mm each).
 */
const QR_MAX = { small: 13.5, big: 17 };
const BAR_MAX = { width: 50, height: 8 };

const DEFAULTS: LabelOptions = { kind: "qr", price: true, cost: "code", sheet: "a4-70x37", nudgeX: 0, nudgeY: 0 };
const STORE = "pos:label-options";

/** The label settings, kept on this device. */
export function useLabelOptions(): [LabelOptions, (patch: Partial<LabelOptions>) => void] {
  // Read once on the client; the label screens render nothing that uses it on the server.
  const [options, setOptions] = useState<LabelOptions>(() => {
    if (typeof window === "undefined") return DEFAULTS;
    try {
      const saved = JSON.parse(localStorage.getItem(STORE) ?? "null") as Partial<LabelOptions> | null;
      return saved ? { ...DEFAULTS, ...saved, sheet: saved.sheet && saved.sheet in SHEETS ? saved.sheet : DEFAULTS.sheet } : DEFAULTS;
    } catch {
      return DEFAULTS; // a broken saved value just means the defaults
    }
  });
  const update = (patch: Partial<LabelOptions>) =>
    setOptions((o) => {
      const next = { ...o, ...patch };
      try {
        localStorage.setItem(STORE, JSON.stringify(next));
      } catch {
        // Private mode: settings last for this visit only.
      }
      return next;
    });
  return [options, update];
}

/** The settings row (code type, price, buying price, sheet, nudge). */
export function LabelSettings({ options, onChange }: { options: LabelOptions; onChange: (patch: Partial<LabelOptions>) => void }) {
  const { t } = useT();
  const seg = (on: boolean) => `px-3 h-9 text-sm border border-border-light first:rounded-l-md last:rounded-r-md -ml-px first:ml-0 ${on ? "bg-primary text-primary-foreground border-primary relative z-10" : "bg-surface-card text-on-surface hover:bg-surface-subtle"}`;
  const nudge = (v: string) => Math.max(-10, Math.min(10, Number(v.replace(",", ".")) || 0));
  return (
    <div className="print:hidden rounded-lg border border-border-light bg-surface-card p-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 text-sm">
      <div className="flex flex-col gap-1">
        <span className="text-xs text-text-muted">{t("shop.labels.codeType")}</span>
        <div className="flex">
          <button type="button" className={seg(options.kind === "qr")} onClick={() => onChange({ kind: "qr" })}>
            {t("shop.labels.qr")}
          </button>
          <button type="button" className={seg(options.kind === "barcode")} onClick={() => onChange({ kind: "barcode" })}>
            {t("shop.labels.barcode")}
          </button>
        </div>
      </div>
      <div className="flex flex-col gap-1">
        <span className="text-xs text-text-muted">{t("shop.labels.costOnLabel")}</span>
        <div className="flex">
          {(["code", "exact", "off"] as const).map((c) => (
            <button key={c} type="button" className={seg(options.cost === c)} onClick={() => onChange({ cost: c })}>
              {t(`shop.labels.cost_${c}`)}
            </button>
          ))}
        </div>
      </div>
      <label className="flex items-center gap-2 self-end h-9">
        <input type="checkbox" checked={options.price} onChange={(e) => onChange({ price: e.target.checked })} />
        {t("shop.labels.showPrice")}
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-xs text-text-muted">{t("shop.labels.sheet")}</span>
        <select value={options.sheet} onChange={(e) => onChange({ sheet: e.target.value as SheetId })} className={field}>
          {(Object.keys(SHEETS) as SheetId[]).map((id) => (
            <option key={id} value={id}>
              {t(`shop.labels.sheets.${id}`)}
            </option>
          ))}
        </select>
      </label>
      <div className="flex flex-col gap-1">
        <span className="text-xs text-text-muted">{t("shop.labels.nudge")}</span>
        <div className="flex items-center gap-2">
          <span className="text-xs text-text-muted">↔</span>
          <input type="number" step={0.5} value={options.nudgeX} onChange={(e) => onChange({ nudgeX: nudge(e.target.value) })} className={`${field} !w-20`} />
          <span className="text-xs text-text-muted">↕</span>
          <input type="number" step={0.5} value={options.nudgeY} onChange={(e) => onChange({ nudgeY: nudge(e.target.value) })} className={`${field} !w-20`} />
          <span className="text-xs text-text-muted">mm</span>
        </div>
      </div>
      <p className="text-xs text-text-muted self-end">{t("shop.labels.costHint")}</p>
    </div>
  );
}

function chunk<T>(list: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

const mm = (n: number) => `${n}mm`;

function Page({ items, sheet, options, last, preview }: { items: LabelItem[]; sheet: Sheet; options: LabelOptions; last: boolean; preview?: boolean }) {
  const style: CSSProperties = {
    width: mm(sheet.pageW),
    height: mm(sheet.pageH),
    paddingTop: mm(Math.max(0, sheet.top + options.nudgeY)),
    paddingLeft: mm(Math.max(0, sheet.left + options.nudgeX)),
    display: "grid",
    gridTemplateColumns: `repeat(${sheet.cols}, ${mm(sheet.w)})`,
    gridAutoRows: mm(sheet.h),
    columnGap: mm(sheet.gapX),
    rowGap: mm(sheet.gapY),
    alignContent: "start",
    boxSizing: "border-box",
    overflow: "hidden",
    breakAfter: last ? "auto" : "page",
    pageBreakAfter: last ? "auto" : "always",
    background: "#fff",
  };
  return (
    <div style={style} className={preview ? "shadow-md ring-1 ring-gray-300" : ""}>
      {items.map((item) => (
        <OneLabel key={item.key} item={item} sheet={sheet} options={options} outline={preview} />
      ))}
    </div>
  );
}

function OneLabel({ item, sheet, options, outline }: { item: LabelItem; sheet: Sheet; options: LabelOptions; outline?: boolean }) {
  const { t } = useT();
  const n = labelNumber(item.code, item.cost, item.ref);
  const small = sheet.h < 30 || sheet.w < 45;
  // A4 sheets with no page margin: printers can't reach the paper edge and
  // die-cuts drift a little, so the padding is wider there.
  const edge = sheet.pageW > 100 && sheet.left < 3;
  const pad = edge ? 3 : small ? 1.5 : 2.2;
  const ref = item.ref ? (item.ref.kind === "lot" ? `L${item.ref.no}` : `#${item.ref.no}`) : "";
  const cost =
    options.cost === "off" || item.cost === null || !(item.cost > 0)
      ? ""
      : options.cost === "code"
        ? `C${priceMark(item.cost)}`
        : t("shop.labels.costExact", { amount: taka(item.cost) });
  const price = options.price && item.price !== null && item.price > 0 ? taka(item.price) : "";
  const foot = [ref, cost].filter(Boolean).join(" · ");
  // Font sizes in pt; 1pt ≈ 0.353mm.
  const nameSize = small ? 6.5 : 8;
  const priceSize = small ? 9 : 12;
  const numSize = small ? 5 : 6.5;
  const box: CSSProperties = {
    width: mm(sheet.w),
    height: mm(sheet.h),
    padding: mm(pad),
    boxSizing: "border-box",
    overflow: "hidden",
    color: "#000",
    background: "#fff",
    fontFamily: "Arial, Helvetica, sans-serif",
    display: "flex",
    flexDirection: "column",
    breakInside: "avoid",
    outline: outline ? "1px dashed #d1d5db" : undefined,
    outlineOffset: "-1px",
  };
  const name = (lines: number): CSSProperties => ({
    fontSize: `${nameSize}pt`,
    fontWeight: 700,
    lineHeight: 1.15,
    display: "-webkit-box",
    WebkitLineClamp: lines,
    WebkitBoxOrient: "vertical",
    overflow: "hidden",
    wordBreak: "break-word",
  });
  const variant: CSSProperties = { fontSize: `${nameSize - 0.5}pt`, lineHeight: 1.15, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" };
  const number: CSSProperties = { fontFamily: "'Courier New', monospace", fontSize: `${numSize}pt`, lineHeight: 1, whiteSpace: "nowrap", letterSpacing: "0.02em", textAlign: "center" };
  const footStyle: CSSProperties = { fontSize: `${numSize}pt`, fontWeight: 700, lineHeight: 1, whiteSpace: "nowrap" };

  if (options.kind === "barcode") {
    // Bar height = what the text rows leave (pt → mm), at most BAR_MAX, so the block sits centred.
    const textRows = ((nameSize + nameSize - 0.5) * 1.15 + numSize * 2) * 0.353 + 1.5;
    const barH = Math.max(5, Math.min(BAR_MAX.height, sheet.h - pad * 2 - textRows - 0.5));
    return (
      <div style={{ ...box, justifyContent: "center" }}>
        <div style={{ display: "flex", alignItems: "flex-start", gap: mm(1.5) }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={name(1)}>{item.title}</div>
            {item.label && <div style={variant}>{item.label}</div>}
          </div>
          {price && <div style={{ fontSize: `${priceSize}pt`, fontWeight: 800, lineHeight: 1, whiteSpace: "nowrap" }}>{price}</div>}
        </div>
        <div style={{ height: mm(barH), width: "100%", maxWidth: mm(BAR_MAX.width), alignSelf: "center", flexShrink: 0, position: "relative", marginTop: mm(0.6) }}>
          <Barcode value={n.bars} height={60} style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }} />
        </div>
        <div style={{ ...number, marginTop: mm(0.4) }}>{n.text}</div>
        <div style={{ display: "flex", justifyContent: "space-between", marginTop: mm(0.5), minHeight: mm(numSize * 0.36) }}>
          <span style={footStyle}>{ref}</span>
          <span style={footStyle}>{cost}</span>
        </div>
      </div>
    );
  }

  // QR: one square block of [QR | text], number along the bottom.
  // The QR is drawn without its own white border (the label padding is the
  // quiet zone), so its black edge, the number and the text share the same
  // lines: QR top = name top, QR bottom = price baseline, QR left = number left.
  const qPad = edge || !small ? 3 : 1.8;
  const gap = small ? 1.5 : 2.5;
  const numberRow = numSize * 0.353 + (small ? 0.8 : 1.2);
  const qr = Math.min(small ? QR_MAX.small : QR_MAX.big, sheet.h - qPad * 2 - numberRow, (sheet.w - qPad * 2 - gap) * 0.46);
  return (
    <div style={{ ...box, padding: mm(qPad), justifyContent: "center" }}>
      <div style={{ height: mm(qr), display: "flex", gap: mm(gap), flexShrink: 0 }}>
        <QrCode value={n.bars} quiet={0} size={96} className="block flex-shrink-0" style={{ width: mm(qr), height: mm(qr) }} />
        <div style={{ flex: 1, minWidth: 0, height: "100%", display: "flex", flexDirection: "column" }}>
          <div style={{ ...name(2), lineHeight: 1.1, marginTop: "-0.1em" }}>{item.title}</div>
          {item.label && <div style={{ ...variant, marginTop: mm(0.4) }}>{item.label}</div>}
          <div style={{ flex: 1, minHeight: mm(0.5) }} />
          {foot && <div style={{ ...footStyle, marginBottom: mm(small ? 0.6 : 1) }}>{foot}</div>}
          {price && <div style={{ fontSize: `${priceSize}pt`, fontWeight: 800, lineHeight: 0.8, whiteSpace: "nowrap" }}>{price}</div>}
        </div>
      </div>
      <div style={{ ...number, textAlign: "left", marginTop: mm(numberRow - numSize * 0.353) }}>{n.text}</div>
    </div>
  );
}

/** Every page of labels, as printed. */
export function LabelPages({ items, options }: { items: LabelItem[]; options: LabelOptions }) {
  const sheet: Sheet = SHEETS[options.sheet];
  const pages = chunk(items, sheet.cols * sheet.rows);
  return (
    <>
      {pages.map((p, i) => (
        <Page key={i} items={p} sheet={sheet} options={options} last={i === pages.length - 1} />
      ))}
    </>
  );
}

/**
 * The sheet: an on-screen preview of the first page and, for printing, every
 * page portalled to <body>.
 */
export function LabelSheet({ items, options }: { items: LabelItem[]; options: LabelOptions }) {
  const { t } = useT();
  const sheet: Sheet = SHEETS[options.sheet];
  const perPage = sheet.cols * sheet.rows;
  const pages = chunk(items, perPage);
  // Only drawn on the client (after the labels are loaded), so document is there.
  const body = typeof document === "undefined" ? null : document.body;

  const css = `
@media print {
  @page { size: ${sheet.pageW}mm ${sheet.pageH}mm; margin: 0; }
  html, body { margin: 0 !important; padding: 0 !important; background: #fff !important; height: auto !important; overflow: visible !important; }
  body > *:not(#label-print) { display: none !important; }
  #label-print { display: block !important; }
  #label-print * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
}
#label-print { display: none; }
#label-print svg, .label-preview svg { shape-rendering: crispEdges; }
`;

  if (!items.length) return null;
  const previewScale = sheet.pageW > 100 ? 0.75 : 2;
  return (
    <>
      <style>{css}</style>
      <div className="print:hidden flex flex-col gap-2">
        <p className="text-xs text-text-muted">{t("shop.labels.preview", { pages: pages.length, perPage })}</p>
        <div className="label-preview overflow-auto rounded-lg bg-gray-100 p-4">
          <div style={{ zoom: previewScale } as CSSProperties} className="w-max">
            <Page items={pages[0]} sheet={sheet} options={options} last preview />
          </div>
        </div>
      </div>
      {body &&
        createPortal(
          <div id="label-print">
            <LabelPages items={items} options={options} />
          </div>,
          body
        )}
    </>
  );
}
