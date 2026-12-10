import { KEY_COLOURS } from "./pixels";

/** The words the image AI gets. Shared by the API and the tests. */

/** print: one design, cut out later. piece: the fabric of one jersey piece, edge to edge. */
export type RedrawMode = "print" | "piece";

/**
 * What the AI is shown for a piece.
 *   photo: a photo of the piece. match: only a piece drawn before, to make
 *   another that goes with it. both: the photo, then the piece drawn before.
 */
export type PieceFrom = "photo" | "match" | "both";

export interface PieceWish {
  from: PieceFrom;
  sleeve: boolean;
  /** Keep the logos and letters that are printed on it. */
  logos: boolean;
}

const notesLine = (notes: string) => {
  const extra = notes.replace(/\s+/g, " ").trim().slice(0, 300);
  return extra ? `Also: ${extra}` : "";
};

/**
 * Tried 2026-12-11 with FLUX.2 klein 4B. It talks about fabric only: words like
 * jersey, collar, seam or sleeve made it draw a shirt, even after "no", and
 * exact colour codes made the colours worse (fill.ts puts them right instead).
 */
export function piecePrompt(wish: PieceWish, notes: string): string {
  const what =
    wish.from === "match"
      ? wish.sleeve
        ? "A wide, low rectangle of fabric from the same collection as this artwork: the same colours, the same gradient from top to bottom, the same thin lines and a few of the same shapes growing from the bottom edge."
        : "Another large piece of fabric from the same collection as this artwork: exactly the same colours, gradient and drawing style, the same shapes along both sides, the middle calm and simple."
      : wish.from === "both"
        ? "Image 1 is a photo of a fabric, image 2 is finished flat artwork from the same collection. Redraw image 1 as flat textile artwork for sublimation printing: its shapes, lines and stripes in the same places, in the colours, gradient and drawing style of image 2."
        : "Redraw this fabric as flat textile artwork for sublimation printing. Keep the same colours, gradient, drawings, shapes, lines and stripes in the same places.";
  const logos = wish.logos && wish.from !== "match";
  return [
    what,
    logos ? "Keep every badge, word and number printed on it, with exactly the same spelling, in the same places." : "Pure abstract fabric pattern, no logos, letters or numbers.",
    "It fills the whole picture edge to edge, flat, with crisp clean lines and smooth even colours, no folds, shadows or cloth texture.",
    notesLine(notes),
  ]
    .filter(Boolean)
    .join(" ");
}

export function redrawPrompt(keyName: string, notes: string): string {
  const key = KEY_COLOURS.find((k) => k.name === keyName) ?? KEY_COLOURS[0];
  return [
    "Take the printed graphic in this photo and redraw it as flat, print-ready artwork.",
    "Keep exactly the same design: same shapes, layout, proportions, colours, letters, numbers and spelling. Do not add, remove or restyle anything.",
    "Show it straight from the front, with no tilt or perspective, whole and not cut off, with a small empty margin on every side.",
    "Remove the shirt or background, fabric texture, folds, wrinkles, seams, shadows, glare and blur. Crisp sharp edges and even, solid colours.",
    `Behind the artwork: one perfectly plain, solid ${key.name} background, hex ${key.hex}, filling the whole picture, also inside any holes and gaps of the design. No shadow, glow, gradient, frame or shirt shape. Do not use ${key.name} in the artwork itself.`,
    notesLine(notes),
  ]
    .filter(Boolean)
    .join(" ");
}
