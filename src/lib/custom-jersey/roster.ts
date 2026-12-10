import { firstSheetPath, sheetCells } from "../xlsx/sheet";
import { openZip } from "../xlsx/zip";
import { BOYS_SIZES, CUSTOM_SIZE, type Fit, type RosterRow, type Sleeve } from "./types";
import { parseAgeSize } from "./size-chart";

/**
 * Team list import: CSV, pasted cells from Excel/Sheets (tab separated) and
 * .xlsx files. Runs in the browser; nothing is uploaded.
 *
 * Columns are found by their header (name, number, size, sleeve, in English
 * or Bangla). Without a header row the order is: name, number, size, sleeve.
 */

export const MAX_ROSTER = 500;

/** Columns a file can have (the design a row belongs to is set by the screen, not the file). */
type Column = Exclude<keyof RosterRow, "item_id">;

const HEADERS: Record<Column, RegExp> = {
  player_name: /^(player\s*)?name$|নাম/i,
  player_number: /^(no\.?|number|num|jersey\s*(no\.?|number)|#)$|নম্বর|নাম্বার/i,
  size: /^size$|সাইজ|মাপ/i,
  sleeve: /^(sleeve|হাতা)(\s*type)?$/i,
  fit: /^(fit|type|men\s*\/\s*boys|for)$|ধরন/i,
  chest: /chest|বুক/i,
  length: /^(body\s*)?(length|long)$|লম্বা|লং/i,
  sleeve_length: /sleeve.*(len|long|inch)|হাতার\s*(মাপ|লম্বা)/i,
  pant_size: /^(pant|pants|short|shorts|trouser)s?(\s*size)?$|প্যান্ট/i,
};

/** A measurement in inches, or null. Accepts Bangla digits and 38.5. */
export function parseInches(raw: unknown): number | null {
  const n = Number(toAsciiDigits(String(raw ?? "")).replace(/["”in\s]/gi, ""));
  return Number.isFinite(n) && n >= 4 && n <= 80 ? Math.round(n * 2) / 2 : null;
}

export function parseFit(raw: unknown, size = ""): Fit {
  const v = String(raw ?? "").trim().toLowerCase();
  if (/boy|kid|child|junior|বাচ্চা|ছেলে|শিশু/.test(v)) return "boys";
  if (!v && ((BOYS_SIZES as readonly string[]).includes(size) || parseAgeSize(size))) return "boys";
  return "men";
}

/**
 * Server-side clean-up of one row sent by a browser. Returns null when the row
 * has no size, or is CUSTOM without chest and length.
 */
export function cleanRosterRow(raw: unknown, fallbackSleeve: Sleeve): RosterRow | null {
  const row = (raw ?? {}) as Record<string, unknown>;
  const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
  const size = str(row.size, 12).toUpperCase();
  if (!size) return null;
  const chest = parseInches(row.chest);
  const length = parseInches(row.length);
  if (size === CUSTOM_SIZE && (!chest || !length)) return null;
  return {
    player_name: str(row.player_name, 40),
    player_number: str(row.player_number, 4),
    size,
    sleeve: row.sleeve === "full" ? "full" : row.sleeve === "short" ? "short" : fallbackSleeve,
    fit: row.fit === "boys" ? "boys" : "men",
    chest,
    length,
    sleeve_length: parseInches(row.sleeve_length),
  };
}

/** A pant column: a size, or "yes" / "✓" for the same size as the jersey; blank / "no" = no pant. */
function parsePant(raw: string, size: string): string | null {
  const v = raw.trim().toUpperCase();
  if (!v || /^(NO|N|0|না|-)$/.test(v)) return null;
  if (/^(YES|Y|1|✓|✔|হ্যাঁ|হা)$/.test(v)) return size;
  return v.replace(/\s+/g, " ").slice(0, 20);
}

function toAsciiDigits(s: string): string {
  return s.replace(/[০-৯]/g, (d) => String(d.charCodeAt(0) - 0x09e6));
}

function parseSleeve(raw: string, fallback: Sleeve): Sleeve {
  const v = raw.trim().toLowerCase();
  if (!v) return fallback;
  if (/full|long|ফুল|লম্বা/.test(v)) return "full";
  if (/short|half|হাফ|ছোট/.test(v)) return "short";
  return fallback;
}

/** Splits delimited text into rows of cells, honouring "quoted, cells". */
export function parseDelimited(text: string): string[][] {
  const clean = text.replace(/^﻿/, "");
  const firstLine = clean.split(/\r?\n/, 1)[0] ?? "";
  const delimiter = firstLine.includes("\t") ? "\t" : firstLine.split(";").length > firstLine.split(",").length ? ";" : ",";

  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < clean.length; i++) {
    const c = clean[i];
    if (quoted) {
      if (c === '"' && clean[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"' && cell === "") quoted = true;
    else if (c === delimiter) {
      row.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && clean[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += c;
  }
  if (cell !== "" || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ""));
}

export interface RosterImport {
  rows: RosterRow[];
  /** Rows left out because they had no size, or were past the limit. */
  skipped: number;
}

export function rowsToRoster(cells: string[][], defaultSleeve: Sleeve = "short"): RosterImport {
  if (cells.length === 0) return { rows: [], skipped: 0 };

  const header = cells[0].map((c) => c.trim());
  const columns: Partial<Record<Column, number>> = {};
  for (const key of Object.keys(HEADERS) as Column[]) {
    const index = header.findIndex((h) => HEADERS[key].test(h));
    if (index !== -1) columns[key] = index;
  }
  const hasHeader = Object.keys(columns).length >= 2 || columns.size !== undefined;
  const col = hasHeader
    ? columns
    : ({ player_name: 0, player_number: 1, size: 2, sleeve: 3, fit: 4, chest: 5, length: 6, sleeve_length: 7, pant_size: 8 } satisfies Record<Column, number>);
  const body = hasHeader ? cells.slice(1) : cells;

  const rows: RosterRow[] = [];
  let skipped = 0;
  for (const r of body) {
    const get = (key: Column) => (col[key] === undefined ? "" : (r[col[key]!] ?? "").trim());
    const chest = parseInches(get("chest"));
    const length = parseInches(get("length"));
    const typed = toAsciiDigits(get("size"));
    let size = parseAgeSize(typed) ?? typed.toUpperCase().replace(/\s+/g, "").slice(0, 12);
    if (!size && chest && length) size = CUSTOM_SIZE;
    if (size === "CUSTOM" && !(chest && length)) size = "";
    if (!size || rows.length >= MAX_ROSTER) {
      skipped++;
      continue;
    }
    rows.push({
      player_name: get("player_name").slice(0, 40),
      player_number: toAsciiDigits(get("player_number")).replace(/\.0+$/, "").slice(0, 4),
      size,
      sleeve: parseSleeve(get("sleeve"), defaultSleeve),
      fit: parseFit(get("fit"), size),
      chest,
      length,
      sleeve_length: parseInches(get("sleeve_length")),
      pant_size: parsePant(get("pant_size"), size),
    });
  }
  return { rows, skipped };
}

// ---------------------------------------------------------------------------
// .xlsx: a zip of XML files. Only the first sheet's text and numbers are read,
// see lib/xlsx.
// ---------------------------------------------------------------------------

export async function parseXlsx(buffer: ArrayBuffer): Promise<string[][]> {
  const zip = openZip(buffer);
  const rows = await sheetCells(zip, await firstSheetPath(zip));
  return rows.filter((r) => r.some((c) => c.trim() !== ""));
}

export async function importRosterFile(file: File, defaultSleeve: Sleeve = "short"): Promise<RosterImport> {
  if (file.size > 5 * 1024 * 1024) throw new Error("The file is over 5 MB");
  const isXlsx = /\.xlsx$/i.test(file.name);
  if (/\.xls$/i.test(file.name)) throw new Error("Old .xls files are not supported. Save it as .xlsx or CSV.");
  const cells = isXlsx ? await parseXlsx(await file.arrayBuffer()) : parseDelimited(await file.text());
  return rowsToRoster(cells, defaultSleeve);
}

export const ROSTER_SAMPLE_CSV =
  "Name,Number,Size,Sleeve,Fit,Chest,Length,Sleeve length,Pant\nRAHIM,10,M,Short,Men,,,,Yes\nKARIM,7,L,Full,Men,,,25,XL\nSAKIB,9,Age 5-6,Short,Boys,,,,\nTAMIM,3,Custom,Short,Men,44,31,,W34 L40\n";
