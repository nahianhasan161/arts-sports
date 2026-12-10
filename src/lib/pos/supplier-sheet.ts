import { openZip } from "../xlsx/zip";
import { firstSheetPath, sheetCells, sheetPictures } from "../xlsx/sheet";

/**
 * A supplier's stock sheet: one row per jersey, one column per size, the sizes
 * written once per sleeve ("Half Sleeve" S…4XL, then "Full Sleeve" S…4XL).
 *
 *   Style | Type | Season | Edition | [pictures] | S | M | … | Total | [pictures] | S | M | …
 *
 * Every row × sleeve is its own product here: the sleeves have their own
 * pictures and price. Runs in the browser.
 */

export interface SheetRow {
  /** Same jersey in every later version of the sheet. */
  key: string;
  title: string;
  sleeve: "half" | "full" | "";
  /** Slug of the Jersey sub-category this kit goes in; "" when the sheet names none. */
  kit: "home" | "away" | "3rd-kit" | "";
  /** Size (see `sizeKey`) → pieces. Every size column is present; blank = 0. */
  qty: Record<string, number>;
  total: number;
}

/** "2XL" and "XXL" are one size, whatever the sheet or the shop calls it. */
export function sizeKey(raw: string): string | null {
  const s = raw.trim().toUpperCase().replace(/[\s.-]/g, "");
  if (/^(XS|S|M|L|XL)$/.test(s)) return s;
  if (/^X{2,6}L$/.test(s)) return `${s.length - 1}XL`;
  return /^[2-6]XL$/.test(s) ? s : null;
}

/** One line of text. A whole number in an .xlsx may be stored as "2026.0"; the CSV says "2026". */
const clean = (s: string | undefined) => (s ?? "").replace(/\s+/g, " ").trim().replace(/^(\d+)\.0+$/, "$1");
const HEAD = {
  style: /^(style|name|team|club|product|item|jersey|নাম|পণ্য)$/i,
  type: /^(type|kit)$/i,
  season: /^(season|year)$/i,
  edition: /^(edition|version|quality)$/i,
};

/** "psg" → "PSG", "Al nasser" → "Al Nasser"; what is already capital stays. */
function nameCase(s: string): string {
  if (/^[a-z]{2,3}$/.test(s)) return s.toUpperCase();
  return s.replace(/(^|[\s(])([a-z])/g, (_, a: string, b: string) => a + b.toUpperCase());
}

function titleOf(style: string, type: string, season: string, edition: string, sleeve: SheetRow["sleeve"]): string {
  const name = nameCase(style).replace(/\(\s+/g, "(").replace(/\s+\)/g, ")");
  const kit = /^(3rd|third)(\s*kit)?$/i.test(type) ? "Third" : nameCase(type);
  return [
    [name, kit, /jersey|\bkit\b/i.test(name) ? "" : "Jersey", season].filter(Boolean).join(" "),
    edition ? `${nameCase(edition)} Edition` : "",
    sleeve === "full" ? "Full Sleeve" : "",
  ]
    .filter(Boolean)
    .join(" - ")
    .slice(0, 200);
}

const kitOf = (type: string): SheetRow["kit"] => (/^home/i.test(type) ? "home" : /^away/i.test(type) ? "away" : /^(3rd|third)/i.test(type) ? "3rd-kit" : "");

interface Block {
  sleeve: SheetRow["sleeve"];
  /** Pictures of this block lie between the previous block and its first size. */
  from: number;
  start: number;
  sizes: { col: number; key: string }[];
}

/** Finds the header row and reads the rows under it. `at` = index of the row in `cells`. */
export function parseSupplierSheet(cells: string[][]): { rows: (SheetRow & { at: number; block: number })[]; blocks: Block[] } {
  const headAt = cells.slice(0, 15).findIndex((r) => r.some((c) => HEAD.style.test(clean(c))) && r.filter((c) => sizeKey(c ?? "")).length >= 2);
  if (headAt === -1) throw new Error('This sheet could not be understood. It needs a header row with "Style" (or Name) and size columns (S, M, L, XL…).');
  const head = cells[headAt].map(clean);
  const col = (re: RegExp) => head.findIndex((h) => re.test(h));
  const cols = { style: col(HEAD.style), type: col(HEAD.type), season: col(HEAD.season), edition: col(HEAD.edition) };

  const blocks: Block[] = [];
  let prevEnd = Math.max(cols.style, cols.type, cols.season, cols.edition);
  head.forEach((h, c) => {
    const key = sizeKey(h);
    if (!key) return;
    const last = blocks[blocks.length - 1];
    if (last && last.sizes[last.sizes.length - 1].col === c - 1 && !last.sizes.some((s) => s.key === key)) {
      last.sizes.push({ col: c, key });
      return;
    }
    if (last) prevEnd = last.sizes[last.sizes.length - 1].col;
    blocks.push({ sleeve: "", from: prevEnd + 1, start: c, sizes: [{ col: c, key }] });
  });
  const above = headAt > 0 ? cells[headAt - 1].map(clean) : [];
  for (const b of blocks) {
    const label = above.slice(b.from, b.sizes[b.sizes.length - 1].col + 1).find(Boolean) ?? "";
    b.sleeve = /full|long|ফুল/i.test(label) ? "full" : /half|short|হাফ/i.test(label) ? "half" : "";
  }

  const rows: (SheetRow & { at: number; block: number })[] = [];
  const seen = new Set<string>();
  for (let at = headAt + 1; at < cells.length; at++) {
    const r = cells[at] ?? [];
    const get = (c: number) => (c === -1 ? "" : clean(r[c]));
    const style = get(cols.style);
    if (!style || /^(grand\s*)?total$/i.test(style)) continue;
    const parts = [style, get(cols.type), get(cols.season), get(cols.edition)] as const;
    blocks.forEach((b, block) => {
      const key = [...parts, b.sleeve].join("|").toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      const qty: Record<string, number> = {};
      for (const s of b.sizes) {
        const n = Math.floor(Number(clean(r[s.col]).replace(/,/g, "")));
        qty[s.key] = Number.isFinite(n) && n > 0 ? n : 0;
      }
      rows.push({ key, title: titleOf(...parts, b.sleeve), sleeve: b.sleeve, kit: kitOf(parts[1]), qty, total: Object.values(qty).reduce((n, q) => n + q, 0), at, block });
    });
  }
  if (!rows.length) throw new Error("No jersey rows found under the header.");
  return { rows, blocks };
}

const TYPES: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp" };

/** The jersey pictures inside the .xlsx: row key → files, in the sheet's order (front, back). */
export async function supplierSheetPictures(buffer: ArrayBuffer): Promise<Map<string, File[]>> {
  const zip = openZip(buffer);
  const path = await firstSheetPath(zip);
  const { rows, blocks } = parseSupplierSheet(await sheetCells(zip, path));
  const out = new Map<string, File[]>();
  const used = new Set<string>();
  for (const p of await sheetPictures(zip, path)) {
    const block = blocks.findIndex((b) => p.col >= b.from && p.col < b.start);
    const row = rows.find((r) => r.at === p.row && r.block === block);
    const type = TYPES[p.path.split(".").pop()?.toLowerCase() ?? ""];
    if (!row || !type || used.has(`${row.key}:${p.path}`)) continue;
    used.add(`${row.key}:${p.path}`);
    const data = await zip.bytes(p.path);
    if (!data) continue;
    // A copy, so the 60 MB workbook can be freed.
    out.set(row.key, [...(out.get(row.key) ?? []), new File([data.slice() as BlobPart], p.path.split("/").pop()!, { type })]);
  }
  return out;
}
