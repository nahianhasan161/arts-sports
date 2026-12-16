/**
 * The 20-digit number on a product label. The label's QR code carries this
 * number (older labels carry it in a Code 128 barcode), so a scan at the counter
 * reads it and the register turns it back into the item (see labelHead / labelScanHead).
 *
 *   digits 1-8  = "head": the barcode's own 8 digits (AS12345678 -> 12345678),
 *                 or, for a code that isn't AS + 8 digits, 8 digits worked out
 *                 from the code. This is what identifies the item.
 *   next 4 (5)  = staff-only price mark: the buying price in whole taka (0000 when
 *                 unknown, 5 digits from 10000). Labels printed before 2026-12-17
 *                 carry the buying price + 50.
 *   the rest    = filler worked out from the code, the same on every print;
 *                 or, on a lot / piece label, its last 7 digits are the
 *                 reference: "1" + lot number (6 digits) or "2" + piece
 *                 number (6 digits). See labelRef. (Lots: 20261129100000.)
 *
 * The price part does not take part in the lookup, so a label keeps scanning
 * after the buying price changes.
 */
export const LABEL_DIGITS = 20;

/** Digits worked out from the text (FNV-1a), so a code always gets the same ones. */
function hashDigits(text: string, length: number): string {
  let out = "";
  let h = 2166136261;
  for (let round = 0; out.length < length; round++) {
    for (const ch of `${text}#${round}`) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
    out += String(h).padStart(10, "0");
  }
  return out.slice(0, length);
}

/** The 8 digits that stand for a code on its label. */
export function labelHead(code: string): string {
  const m = /^AS(\d{8})$/i.exec(code.trim());
  return m ? m[1] : hashDigits(code.trim().toLowerCase(), 8);
}

/**
 * The label number for a code and its buying price: `bars` (20 digits, what
 * the barcode carries) and `text` (the same, printed in groups of 4 with the
 * price mark kept as one group).
 */
/** The staff-only buying price mark: the buying price in whole taka, at least 4 digits ("0000" when unknown). */
export function priceMark(cost: number | null): string {
  return cost === null || !Number.isFinite(cost) || cost <= 0 ? "0000" : String(Math.round(cost)).padStart(4, "0");
}

export function labelNumber(code: string, cost: number | null, ref?: LabelRef | null): { bars: string; text: string } {
  const mark = priceMark(cost);
  const head = labelHead(code);
  const size = LABEL_DIGITS - head.length - mark.length;
  let tail = hashDigits(`${code}:tail`, size);
  if (ref && ref.no > 0 && ref.no <= REF_MAX) {
    tail = tail.slice(0, size - REF_DIGITS) + (ref.kind === "lot" ? "1" : "2") + String(ref.no).padStart(REF_DIGITS - 1, "0");
  }
  return { bars: head + mark + tail, text: [head.slice(0, 4), head.slice(4), mark, ...(tail.match(/.{1,4}/g) ?? [])].join(" ") };
}

/** Which lot or numbered piece a label stands for. */
export interface LabelRef {
  kind: "lot" | "unit";
  no: number;
}
const REF_DIGITS = 7;
/** Biggest lot / piece number that fits on a label. */
export const REF_MAX = 999_999;

/**
 * The lot / piece a scanned label number points at, or null for a plain item
 * label. `code` (the item's barcode or SKU) lets an old label's filler be
 * told apart from a reference; without it the reference is trusted, so the
 * caller must check that the lot / piece belongs to the scanned item.
 */
export function labelRef(term: string, code?: string | null): LabelRef | null {
  const digits = term.replace(/\s+/g, "");
  if (!/^\d{20}$/.test(digits)) return null;
  if (code) {
    for (const size of [7, 8]) if (digits.slice(LABEL_DIGITS - size) === hashDigits(`${code}:tail`, size)) return null;
  }
  const ref = digits.slice(LABEL_DIGITS - REF_DIGITS);
  const no = Number(ref.slice(1));
  if (!(no > 0)) return null;
  if (ref[0] === "1") return { kind: "lot", no };
  if (ref[0] === "2") return { kind: "unit", no };
  return null;
}

/**
 * A short typed reference: "L123" = lot 123, "P45" / "U45" = piece 45.
 * For the trace screen's search box.
 */
export function typedRef(term: string): LabelRef | null {
  const m = /^\s*([lpu])\s*-?\s*(\d{1,9})\s*$/i.exec(term);
  if (!m) return null;
  return { kind: m[1].toLowerCase() === "l" ? "lot" : "unit", no: Number(m[2]) };
}

/** When a scanned/typed term is a label number, its 8-digit head; otherwise null. */
export function labelScanHead(term: string): string | null {
  const digits = term.replace(/\s+/g, "");
  return /^\d{20}$/.test(digits) ? digits.slice(0, 8) : null;
}

/** Server side: a label number whose head came from an AS barcode, as that barcode. */
export function labelToBarcode(term: string): string | null {
  const head = labelScanHead(term);
  return head ? `AS${head}` : null;
}
