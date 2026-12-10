import type { Zip } from "./zip";

const xml = (text: string) => new DOMParser().parseFromString(text, "application/xml");
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";

function columnIndex(ref: string): number {
  let n = 0;
  for (const ch of ref.replace(/\d+/g, "")) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

/** The first tab: cells[r][c], where r is the sheet's own row (0 = row 1), blank rows included. */
export async function firstSheetPath(zip: Zip): Promise<string> {
  // Tab order is in the workbook; the file numbers can differ from it.
  const book = await zip.text("xl/workbook.xml");
  const id = book ? xml(book).getElementsByTagName("sheet")[0]?.getAttributeNS(REL, "id") : null;
  const path = id ? (await rels(zip, "xl/workbook.xml")).get(id) : undefined;
  if (path && zip.names.includes(path)) return path;
  const name = zip.names.filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))[0];
  if (!name) throw new Error("No sheet found in the file");
  return name;
}

export async function sheetCells(zip: Zip, path: string): Promise<string[][]> {
  const shared: string[] = [];
  const sharedXml = await zip.text("xl/sharedStrings.xml");
  if (sharedXml) {
    for (const si of Array.from(xml(sharedXml).getElementsByTagName("si"))) {
      shared.push(Array.from(si.getElementsByTagName("t")).map((t) => t.textContent ?? "").join(""));
    }
  }
  const rows: string[][] = [];
  for (const rowEl of Array.from(xml((await zip.text(path)) ?? "").getElementsByTagName("row"))) {
    const row: string[] = [];
    for (const c of Array.from(rowEl.getElementsByTagName("c"))) {
      const index = columnIndex(c.getAttribute("r") ?? "A1");
      const type = c.getAttribute("t");
      const v = c.getElementsByTagName("v")[0]?.textContent ?? "";
      let value = v;
      if (type === "s") value = shared[Number(v)] ?? "";
      else if (type === "inlineStr") value = Array.from(c.getElementsByTagName("t")).map((t) => t.textContent ?? "").join("");
      row[index] = value;
    }
    const at = Number(rowEl.getAttribute("r")) - 1;
    rows[at >= 0 ? at : rows.length] = Array.from(row, (cell) => cell ?? "");
  }
  return Array.from(rows, (r) => r ?? []);
}

/** A part's links: id → path in the zip. */
async function rels(zip: Zip, part: string): Promise<Map<string, string>> {
  const slash = part.lastIndexOf("/");
  const text = await zip.text(`${part.slice(0, slash)}/_rels/${part.slice(slash + 1)}.rels`);
  const out = new Map<string, string>();
  if (!text) return out;
  for (const r of Array.from(xml(text).getElementsByTagName("Relationship"))) {
    if (r.getAttribute("TargetMode") === "External") continue;
    const target = r.getAttribute("Target") ?? "";
    const base = target.startsWith("/") ? [] : part.slice(0, slash).split("/");
    for (const step of target.replace(/^\//, "").split("/")) {
      if (step === "..") base.pop();
      else if (step !== ".") base.push(step);
    }
    out.set(r.getAttribute("Id") ?? "", base.join("/"));
  }
  return out;
}

/** Pictures lying on a tab: the cell they start in (0-based) and their path in the zip. */
export async function sheetPictures(zip: Zip, path: string): Promise<{ row: number; col: number; path: string }[]> {
  const out: { row: number; col: number; path: string }[] = [];
  for (const drawing of (await rels(zip, path)).values()) {
    if (!/\/drawings\/drawing\d+\.xml$/.test(drawing)) continue;
    const links = await rels(zip, drawing);
    const doc = xml((await zip.text(drawing)) ?? "");
    for (const from of Array.from(doc.getElementsByTagNameNS("*", "from"))) {
      const anchor = from.parentNode as Element;
      const id = anchor.getElementsByTagNameNS("*", "blip")[0]?.getAttributeNS(REL, "embed");
      const file = id ? links.get(id) : undefined;
      const num = (tag: string) => Number(from.getElementsByTagNameNS("*", tag)[0]?.textContent ?? -1);
      if (file) out.push({ row: num("row"), col: num("col"), path: file });
    }
  }
  return out.sort((a, b) => a.row - b.row || a.col - b.col);
}
