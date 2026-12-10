import { RedrawError, askForDrawing, drawPart, pixelsOf, toJpeg, type CropArea } from "./client";
import { colourStats, fillFrom, matchColours, notFabric, plainBackdrop, type ColourStats } from "./fill";
import type { JerseyRead } from "./jersey";
import type { Pixels } from "./pixels";

/** Browser side of the jersey pieces: read the photo, clean a piece, have it drawn, put its colours right. */

const READ_SIDE = 1024;
const PIECE_SIDES = [1024, 504];
const STYLE_SIDE = 768;

export async function readJerseyPhoto(file: Blob): Promise<JerseyRead> {
  const canvas = await drawPart(file, null, (w, h) => READ_SIDE / Math.max(w, h));
  const form = new FormData();
  form.append("photo", await toJpeg(canvas), "photo.jpg");
  const res = await fetch("/api/admin/dtf/read", { method: "POST", body: form });
  const body = (await res.json().catch(() => null)) as (JerseyRead & { error?: string }) | null;
  if (!res.ok || !body) throw new RedrawError(body?.error ?? "", res.ok ? 502 : res.status);
  return body;
}

/** From the AI's colours to the photo's. */
export interface ColourMove {
  drawn: ColourStats;
  photo: ColourStats;
}

/** Full strength would also copy the photo's shadows. */
const MATCH = 0.7;

export interface DrawnPiece {
  /** As the AI drew it. */
  raw: Blob;
  /** With the photo's colours. */
  matched: Blob;
  move: ColourMove;
}

export interface PieceJob {
  /** The photo and where the piece is in it; null = make it up from `style`. */
  photo: { file: Blob; area: CropArea } | null;
  /** Logos, letters and neck opening in that photo, to paint over with fabric. */
  cover: CropArea[];
  /** A piece made before: this one has to go with it. */
  style: DrawnPiece | null;
  ratio: number;
  sleeve: boolean;
  logos: boolean;
  model: string;
  notes: string;
}

/** The piece cut from the photo, with logos and backdrop painted over as fabric. */
async function cleanPiece(file: Blob, area: CropArea, cover: CropArea[], side: number): Promise<{ canvas: HTMLCanvasElement; colours: ColourStats }> {
  const backdrop = plainBackdrop(pixelsOf(await drawPart(file, null, (w, h) => 400 / Math.max(w, h))));
  const canvas = await drawPart(file, area, (w, h) => side / Math.max(w, h));
  const px = pixelsOf(canvas);
  const boxes = cover.map((c) => ({
    x: ((c.x - area.x) / area.width) * px.width,
    y: ((c.y - area.y) / area.height) * px.height,
    width: (c.width / area.width) * px.width,
    height: (c.height / area.height) * px.height,
  }));
  const mask = notFabric(px, boxes, backdrop);
  const colours = colourStats(px, mask);
  if (fillFrom(px, mask)) put(canvas, px);
  return { canvas, colours };
}

function put(canvas: HTMLCanvasElement, px: Pixels) {
  canvas.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(px.data), px.width, px.height), 0, 0);
}

const toPng = (canvas: HTMLCanvasElement) =>
  new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new RedrawError("canvas", 0))), "image/png"));

const whole = () => 1;

export async function drawPiece(job: PieceJob): Promise<DrawnPiece> {
  const style = job.style ? await drawPart(job.style.raw, null, (w, h) => STYLE_SIDE / Math.max(w, h)) : null;
  if (!job.photo && !style) throw new RedrawError("", 0);

  let last: unknown;
  for (const side of PIECE_SIDES) {
    const cleaned = job.photo ? await cleanPiece(job.photo.file, job.photo.area, job.cover, side) : null;
    const main = cleaned?.canvas ?? style!;
    const form = new FormData();
    form.append("mode", "piece");
    form.append("model", job.model);
    form.append("notes", job.notes);
    form.append("ratio", job.ratio.toFixed(4));
    form.append("sleeve", job.sleeve ? "1" : "0");
    form.append("logos", job.logos ? "1" : "0");
    if (!cleaned) form.append("from", "match");
    form.append("photo", await toJpeg(main), "photo.jpg");
    form.append("width", String(main.width));
    form.append("height", String(main.height));
    if (cleaned && style) {
      form.append("style", await toJpeg(style), "style.jpg");
      form.append("styleWidth", String(style.width));
      form.append("styleHeight", String(style.height));
    }
    try {
      const raw = await askForDrawing(form);
      const canvas = await drawPart(raw, null, whole);
      const px = pixelsOf(canvas);
      const move = cleaned ? { drawn: colourStats(px), photo: cleaned.colours } : job.style!.move;
      matchColours(px, move.drawn, move.photo, MATCH);
      put(canvas, px);
      return { raw, matched: await toPng(canvas), move };
    } catch (err) {
      last = err;
      if (!(err instanceof RedrawError) || err.status !== 422) break;
    }
  }
  throw last;
}

/** The other sleeve: the same drawing the other way round. No AI. */
export async function flipPiece(piece: DrawnPiece): Promise<DrawnPiece> {
  const flip = async (blob: Blob) => {
    const src = await drawPart(blob, null, whole);
    const canvas = document.createElement("canvas");
    canvas.width = src.width;
    canvas.height = src.height;
    const ctx = canvas.getContext("2d")!;
    ctx.translate(src.width, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(src, 0, 0);
    return toPng(canvas);
  };
  return { raw: await flip(piece.raw), matched: await flip(piece.matched), move: piece.move };
}
