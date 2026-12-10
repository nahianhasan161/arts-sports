import { KEY_COLOURS, pickKeyColour, type Box, type CutOptions, type Pixels, type Rgb } from "./pixels";

/** Browser side of the DTF maker: read the picture, ask the AI, talk to the worker. */

export type WorkerRequest =
  | { id: number; type: "cut"; pixels?: Pixels; options: CutOptions }
  | { id: number; type: "check"; widthCm: number }
  | { id: number; type: "print"; widthCm: number }
  | { id: number; type: "pattern"; pixels: Pixels; widthCm: number; heightCm: number; mirror: boolean };

export interface CutReply {
  id: number;
  type: "cut";
  preview: Blob | null;
  bounds: Box | null;
  softShare: number;
  sourceWidth: number;
  sourceHeight: number;
}
export interface PrintReply {
  id: number;
  type: "print";
  file: Blob;
  width: number;
  height: number;
}
export type WorkerReply = CutReply | PrintReply | { id: number; type: "check"; thin: number } | { id: number; type: "error"; error: string };

/** The worker as async calls. `close()` when the page goes away. */
export class DtfWorker {
  private worker = new Worker(new URL("./worker.ts", import.meta.url));
  private next = 1;
  private waiting = new Map<number, { done: (r: WorkerReply) => void; fail: (e: Error) => void }>();

  constructor() {
    this.worker.onmessage = (e: MessageEvent<WorkerReply>) => {
      const w = this.waiting.get(e.data.id);
      this.waiting.delete(e.data.id);
      if (e.data.type === "error") w?.fail(new Error(e.data.error));
      else w?.done(e.data);
    };
    this.worker.onerror = () => {
      for (const w of this.waiting.values()) w.fail(new Error("worker failed"));
      this.waiting.clear();
    };
  }

  private send<T extends WorkerReply>(msg: WorkerRequest, transfer: Transferable[] = []): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      this.waiting.set(msg.id, { done: (r) => resolve(r as T), fail: reject });
      this.worker.postMessage(msg, transfer);
    });
  }

  /** `pixels` only when the picture is new; it is handed over, not copied. */
  cut(options: CutOptions, pixels?: Pixels) {
    return this.send<CutReply>({ id: this.next++, type: "cut", options, pixels }, pixels ? [pixels.data.buffer] : []);
  }
  async check(widthCm: number) {
    return (await this.send<Extract<WorkerReply, { type: "check" }>>({ id: this.next++, type: "check", widthCm })).thin;
  }
  print(widthCm: number) {
    return this.send<PrintReply>({ id: this.next++, type: "print", widthCm });
  }
  /** A fabric pattern at 150 DPI, filling the whole piece. */
  pattern(pixels: Pixels, widthCm: number, heightCm: number, mirror: boolean) {
    return this.send<PrintReply>({ id: this.next++, type: "pattern", pixels, widthCm, heightCm, mirror }, [pixels.data.buffer]);
  }
  close() {
    this.worker.terminate();
    this.waiting.clear();
  }
}

/** Part of the picture to use, 0 to 1 across it. */
export interface CropArea {
  x: number;
  y: number;
  width: number;
  height: number;
}

const MAX_SOURCE_PIXELS = 24_000_000;
/** A vector logo has no size of its own worth using: draw it this big. */
const SVG_SIDE = 3500;

async function decode(file: Blob): Promise<{ source: CanvasImageSource; width: number; height: number; close: () => void }> {
  if (file.type === "image/svg+xml") {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      const w = img.naturalWidth || 1000;
      const h = img.naturalHeight || 1000;
      const scale = SVG_SIDE / Math.max(w, h);
      return { source: img, width: Math.round(w * scale), height: Math.round(h * scale), close: () => URL.revokeObjectURL(url) };
    } catch (err) {
      URL.revokeObjectURL(url);
      throw err;
    }
  }
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  return { source: bitmap, width: bitmap.width, height: bitmap.height, close: () => bitmap.close() };
}

/** The picture, or a part of it, on a canvas no bigger than `limit` says. */
export async function drawPart(file: Blob, area: CropArea | null, limit: (w: number, h: number) => number): Promise<HTMLCanvasElement> {
  const pic = await decode(file);
  try {
    const a = area ?? { x: 0, y: 0, width: 1, height: 1 };
    const w = Math.max(1, a.width * pic.width);
    const h = Math.max(1, a.height * pic.height);
    const scale = Math.min(1, limit(w, h));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("canvas");
    ctx.imageSmoothingQuality = "high";
    // The whole picture is drawn and the canvas cuts it: an SVG has no pixel box to crop from.
    ctx.drawImage(pic.source, -a.x * pic.width * scale, -a.y * pic.height * scale, pic.width * scale, pic.height * scale);
    return canvas;
  } finally {
    pic.close();
  }
}

export function pixelsOf(canvas: HTMLCanvasElement): Pixels {
  const { data, width, height } = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);
  return { data, width, height } as Pixels;
}

/** The picture (or the chosen part of it) at full size. */
export async function readPixels(file: Blob, area: CropArea | null = null): Promise<Pixels> {
  return pixelsOf(await drawPart(file, area, (w, h) => Math.sqrt(MAX_SOURCE_PIXELS / (w * h))));
}

/** Side sent to the AI. The free model may refuse big pictures, so a smaller one is tried then. */
const AI_SIDES = [1024, 504];

export class RedrawError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

export const toJpeg = (canvas: HTMLCanvasElement) =>
  new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new RedrawError("canvas", 0))), "image/jpeg", 0.92));

/** Sends one drawing job and takes the picture out of the provider's answer. */
export async function askForDrawing(form: FormData): Promise<Blob> {
  const res = await fetch("/api/admin/dtf/redraw", { method: "POST", body: form });
  const body: unknown = await res.json().catch(() => null);
  if (!res.ok) throw new RedrawError(String((body as { error?: string } | null)?.error ?? ""), res.status);
  const image = pictureFrom(body);
  if (!image) throw new RedrawError("", 502);
  return base64Blob(image);
}

/**
 * The AI redraws the print as flat artwork on a plain colour. Returns the
 * picture it made and the background colour it was asked for; that is cut away
 * afterwards (DtfWorker.cut).
 */
export async function redraw(file: Blob, area: CropArea | null, opts: { model: string; notes: string }): Promise<{ art: Blob; key: Rgb }> {
  let last: unknown;
  for (const side of AI_SIDES) {
    const canvas = await drawPart(file, area, (w, h) => side / Math.max(w, h));
    const key = KEY_COLOURS[pickKeyColour(pixelsOf(canvas))];
    // JPEG has no transparency: a see-through logo is shown on white, not black.
    const ctx = canvas.getContext("2d")!;
    ctx.globalCompositeOperation = "destination-over";
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const form = new FormData();
    form.append("mode", "print");
    form.append("model", opts.model);
    form.append("notes", opts.notes);
    form.append("key", key.name);
    form.append("photo", await toJpeg(canvas), "photo.jpg");
    form.append("width", String(canvas.width));
    form.append("height", String(canvas.height));
    try {
      return { art: await askForDrawing(form), key: key.rgb };
    } catch (err) {
      last = err;
      // 422 = the AI refused this picture; anything else is not about its size.
      if (!(err instanceof RedrawError) || err.status !== 422) break;
    }
  }
  throw last;
}

/** The picture (base64 or data: URI) in any provider's answer; see lib/ai/draw.ts. */
export function pictureFrom(body: unknown): string | null {
  const b = (body ?? {}) as {
    image?: string;
    result?: { image?: string };
    data?: { b64_json?: string }[];
    images?: { url?: string }[];
    steps?: { type?: string; content?: { type?: string; data?: string }[] }[];
  };
  // Cloudflare, then OpenAI, then fal (sync_mode gives a data: URI).
  const direct = b.image ?? b.result?.image ?? b.data?.[0]?.b64_json ?? b.images?.[0]?.url;
  if (typeof direct === "string" && direct) return /^https?:/.test(direct) ? null : direct;
  // Gemini: the last picture in its steps.
  const drawn = (Array.isArray(b.steps) ? b.steps : []).filter((s) => s.type === "model_output").flatMap((s) => s.content ?? []).filter((c) => c.type === "image" && c.data);
  return drawn[drawn.length - 1]?.data ?? null;
}

function base64Blob(text: string): Blob {
  const raw = atob(text.replace(/^data:[^,]+,/, ""));
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  // The model may answer in JPEG, PNG or WebP; the browser looks at the bytes, not the name.
  const type = bytes[0] === 0x89 ? "image/png" : bytes[0] === 0x52 ? "image/webp" : "image/jpeg";
  return new Blob([bytes], { type });
}
