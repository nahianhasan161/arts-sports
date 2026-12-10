/// <reference lib="webworker" />
import { PATTERN_DPI, PRINT_DPI, crop, cutOut, hardenEdges, resize, thinShare, toPattern, toPrint, type CutOptions, type CutResult, type Pixels } from "./pixels";
import { encodePng } from "./png";
import type { WorkerReply, WorkerRequest } from "./client";

/**
 * Runs the pixel work off the page's main thread, so the screen does not
 * freeze. Keeps the last picture and cut-out, so changing the print size or
 * tapping a spot does not send the picture again.
 */
const scope = self as unknown as DedicatedWorkerGlobalScope;

let source: Pixels | null = null;
let cut: CutResult | null = null;
/** The on-screen preview is never bigger than this. */
const PREVIEW_MAX = 1600;

async function preview(c: CutResult): Promise<Blob | null> {
  if (!c.bounds) return null;
  let art = crop(c.pixels, c.bounds);
  const scale = Math.min(1, PREVIEW_MAX / Math.max(art.width, art.height));
  if (scale < 1) art = resize(art, Math.max(1, Math.round(art.width * scale)), Math.max(1, Math.round(art.height * scale)));
  hardenEdges(art);
  return encodePng(art, PRINT_DPI);
}

async function handle(msg: WorkerRequest): Promise<WorkerReply> {
  if (msg.type === "cut") {
    if (msg.pixels) source = msg.pixels;
    if (!source) throw new Error("no picture");
    cut = cutOut(source, msg.options as CutOptions);
    return { id: msg.id, type: "cut", preview: await preview(cut), bounds: cut.bounds, softShare: cut.softShare, sourceWidth: source.width, sourceHeight: source.height };
  }
  if (msg.type === "pattern") {
    const art = toPattern(msg.pixels, msg.widthCm, msg.heightCm, msg.mirror);
    return { id: msg.id, type: "print", file: await encodePng(art, PATTERN_DPI), width: art.width, height: art.height };
  }
  if (!cut) throw new Error("no cut-out");
  if (msg.type === "check") return { id: msg.id, type: "check", thin: thinShare(cut, msg.widthCm) };
  const art = toPrint(cut, msg.widthCm);
  if (!art) throw new Error("empty");
  return { id: msg.id, type: "print", file: await encodePng(art, PRINT_DPI), width: art.width, height: art.height };
}

// One at a time, in order: a "check" must see the cut-out asked for before it.
let queue: Promise<void> = Promise.resolve();
scope.onmessage = (e: MessageEvent<WorkerRequest>) => {
  const msg = e.data;
  queue = queue.then(async () => {
    try {
      scope.postMessage(await handle(msg));
    } catch (err) {
      scope.postMessage({ id: msg.id, type: "error", error: err instanceof Error ? err.message : "failed" } satisfies WorkerReply);
    }
  });
};
