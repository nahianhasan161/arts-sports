import type { PieceId } from "@/lib/dtf/jersey";

/** Piece sizes in cm as typed; both sleeves share one. Kept on this device. */
export interface SizeText {
  width: string;
  height: string;
}
export type SizeKey = "front" | "back" | "sleeve";
export interface Sizes {
  front: SizeText;
  back: SizeText;
  sleeve: SizeText;
  /** Extra cloth on every side for cutting and sewing. */
  bleed: string;
}

export const MIN_CM = 10;
export const MAX_CM = 120;
const MAX_BLEED = 5;

/** Only a starting point: the real sizes come from the shop's own cutting pattern. */
export const START_SIZES: Sizes = {
  front: { width: "55", height: "75" },
  back: { width: "55", height: "75" },
  sleeve: { width: "45", height: "25" },
  bleed: "1.5",
};

export const sizeKey = (id: PieceId): SizeKey => (id === "front" || id === "back" ? id : "sleeve");

export interface PieceCm {
  width: number;
  height: number;
  /** With the extra cloth: what the file covers. */
  fileWidth: number;
  fileHeight: number;
}

/** null while a number is missing or out of range, or the piece is too narrow for the AI. */
export function pieceCm(size: SizeText, bleedText: string): PieceCm | null {
  const width = Number(size.width);
  const height = Number(size.height);
  const bleed = Number(bleedText);
  const ok = (n: number) => Number.isFinite(n) && n >= MIN_CM && n <= MAX_CM;
  if (!ok(width) || !ok(height) || bleedText.trim() === "" || !(bleed >= 0 && bleed <= MAX_BLEED)) return null;
  const cm = { width, height, fileWidth: width + bleed * 2, fileHeight: height + bleed * 2 };
  const ratio = cm.fileWidth / cm.fileHeight;
  return ratio >= 0.25 && ratio <= 4 ? cm : null;
}

const STORE = "artssports-piece-sizes";

export function loadSizes(): Sizes {
  try {
    const v = JSON.parse(localStorage.getItem(STORE) ?? "null") as Partial<Sizes> | null;
    const side = (k: SizeKey): SizeText => ({ width: String(v?.[k]?.width ?? START_SIZES[k].width), height: String(v?.[k]?.height ?? START_SIZES[k].height) });
    return { front: side("front"), back: side("back"), sleeve: side("sleeve"), bleed: String(v?.bleed ?? START_SIZES.bleed) };
  } catch {
    return START_SIZES;
  }
}

export function saveSizes(sizes: Sizes) {
  try {
    localStorage.setItem(STORE, JSON.stringify(sizes));
  } catch {
    // Private window: the sizes are just not remembered.
  }
}
