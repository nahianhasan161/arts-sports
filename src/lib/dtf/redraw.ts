import { KEY_COLOURS } from "./pixels";

/**
 * The AI step of the DTF maker: which free Workers AI model, how big, what it
 * costs in Neurons, and the words it gets. Shared by the API and the tests.
 * Rates: developers.cloudflare.com/workers-ai/platform/pricing (2026-12).
 */
export type RedrawQuality = "fast" | "best";

export const REDRAW_MODELS: Record<RedrawQuality, string> = {
  fast: "@cf/black-forest-labs/flux-2-klein-4b",
  best: "@cf/black-forest-labs/flux-2-klein-9b",
};

/** The models draw 256 to 1920 pixels a side. */
const MIN_SIDE = 256;
const MAX_SIDE = 1920;

/** Biggest picture the model can draw in the photo's shape, sides in steps of 16. */
export function redrawSize(width: number, height: number): { width: number; height: number } {
  const ratio = Math.min(4, Math.max(0.25, width / height));
  const step = (v: number) => Math.min(MAX_SIDE, Math.max(MIN_SIDE, Math.round(v / 16) * 16));
  return ratio >= 1 ? { width: MAX_SIDE, height: step(MAX_SIDE / ratio) } : { width: step(MAX_SIDE * ratio), height: MAX_SIDE };
}

const tiles = (w: number, h: number) => Math.ceil(w / 512) * Math.ceil(h / 512);
const megapixels = (w: number, h: number) => (w * h) / (1024 * 1024);

/** Neurons for one picture, rounded up. */
export function redrawNeurons(quality: RedrawQuality, input: { width: number; height: number }, output: { width: number; height: number }): number {
  if (quality === "fast") return Math.ceil(tiles(input.width, input.height) * 5.37 + tiles(output.width, output.height) * 26.05);
  const extra = Math.max(0, megapixels(output.width, output.height) - 1);
  return Math.ceil(1363.64 + Math.ceil(extra) * 181.82 + Math.ceil(megapixels(input.width, input.height)) * 181.82);
}

export function redrawPrompt(keyName: string, notes: string): string {
  const key = KEY_COLOURS.find((k) => k.name === keyName) ?? KEY_COLOURS[0];
  const extra = notes.replace(/\s+/g, " ").trim().slice(0, 300);
  return [
    "Take the printed graphic in this photo and redraw it as flat, print-ready artwork.",
    "Keep exactly the same design: same shapes, layout, proportions, colours, letters, numbers and spelling. Do not add, remove or restyle anything.",
    "Show it straight from the front, with no tilt or perspective, whole and not cut off, with a small empty margin on every side.",
    "Remove the shirt or background, fabric texture, folds, wrinkles, seams, shadows, glare and blur. Crisp sharp edges and even, solid colours.",
    `Behind the artwork: one perfectly plain, solid ${key.name} background, hex ${key.hex}, filling the whole picture, also inside any holes and gaps of the design. No shadow, glow, gradient, frame or shirt shape. Do not use ${key.name} in the artwork itself.`,
    extra ? `Also: ${extra}` : "",
  ]
    .filter(Boolean)
    .join(" ");
}
