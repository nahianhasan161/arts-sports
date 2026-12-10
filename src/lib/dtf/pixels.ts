/**
 * Pixel work for the DTF print-file maker. Pure functions on plain arrays (no
 * DOM), so the browser's worker and a Node script run the same code.
 *
 * Why the edges end up hard: a DTF printer lays white ink under every pixel
 * that is not fully transparent, so half-transparent edge pixels come out as a
 * white halo. The cut-out keeps soft edges while it is small; they are only
 * made hard (on/off) after enlarging to 300 DPI, where one step is 0.08 mm.
 */

export type Rgb = [number, number, number];

/** RGBA, 4 bytes per pixel, not premultiplied (same layout as ImageData). */
export interface Pixels {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export const PRINT_DPI = 300;
/** Sublimation on fabric: big pieces, so a lower DPI is the norm. */
export const PATTERN_DPI = 150;
export const CM_PER_INCH = 2.54;
/** Common DTF film roll width. */
export const FILM_WIDTH_CM = 58;
/** Thinner lines than this tend not to hold the glue powder. */
export const MIN_LINE_MM = 0.5;
/** Biggest file made in the browser (about 58 x 72 cm at 300 DPI). */
export const MAX_PRINT_PIXELS = 60_000_000;

export const cmToPx = (cm: number, dpi = PRINT_DPI) => Math.max(1, Math.round((cm / CM_PER_INCH) * dpi));

/**
 * Backgrounds the AI may be asked to draw on. The one least like the photo is
 * used, so nothing in the design is cut away with it.
 */
export const KEY_COLOURS: { name: string; hex: string; rgb: Rgb }[] = [
  { name: "magenta", hex: "#FF00FF", rgb: [255, 0, 255] },
  { name: "green", hex: "#00FF00", rgb: [0, 255, 0] },
  { name: "blue", hex: "#0000FF", rgb: [0, 0, 255] },
  { name: "cyan", hex: "#00FFFF", rgb: [0, 255, 255] },
];

const distance = (d: Uint8ClampedArray, i: number, c: Rgb) => {
  const r = d[i] - c[0];
  const g = d[i + 1] - c[1];
  const b = d[i + 2] - c[2];
  return Math.sqrt(r * r + g * g + b * b);
};

/** Index into KEY_COLOURS of the colour the picture has least of. */
export function pickKeyColour(px: Pixels): number {
  const total = px.width * px.height;
  const step = Math.max(1, Math.floor(total / 40_000));
  const near = KEY_COLOURS.map(() => 0);
  for (let p = 0; p < total; p += step) {
    const i = p * 4;
    if (px.data[i + 3] < 128) continue;
    KEY_COLOURS.forEach((k, n) => {
      if (distance(px.data, i, k.rgb) < 170) near[n]++;
    });
  }
  // The first colour the picture practically does not have; they are listed best first.
  const few = (total / step) * 0.003;
  const free = near.findIndex((c) => c <= few);
  return free >= 0 ? free : near.indexOf(Math.min(...near));
}

/** The most common colour along the picture's outer edge. */
export function borderColour(px: Pixels): Rgb {
  const { data, width: w, height: h } = px;
  const count = new Map<number, { n: number; r: number; g: number; b: number }>();
  const add = (x: number, y: number) => {
    const i = (y * w + x) * 4;
    const key = ((data[i] >> 4) << 8) | ((data[i + 1] >> 4) << 4) | (data[i + 2] >> 4);
    const c = count.get(key) ?? { n: 0, r: 0, g: 0, b: 0 };
    c.n++;
    c.r += data[i];
    c.g += data[i + 1];
    c.b += data[i + 2];
    count.set(key, c);
  };
  const depth = Math.max(1, Math.min(4, Math.floor(Math.min(w, h) / 20)));
  for (let d = 0; d < depth; d++) {
    for (let x = 0; x < w; x++) {
      add(x, d);
      add(x, h - 1 - d);
    }
    for (let y = 0; y < h; y++) {
      add(d, y);
      add(w - 1 - d, y);
    }
  }
  let best = { n: 0, r: 255, g: 255, b: 255 };
  for (const c of count.values()) if (c.n > best.n) best = c;
  const n = Math.max(1, best.n);
  return [Math.round(best.r / n), Math.round(best.g / n), Math.round(best.b / n)];
}

/** True when the file already has a real transparent background (a ready PNG). */
export function hasTransparency(px: Pixels): boolean {
  const total = px.width * px.height;
  let clear = 0;
  for (let i = 3; i < total * 4; i += 4) if (px.data[i] < 16) clear++;
  return clear > total * 0.01;
}

export interface CutOptions {
  /** How different from the background a pixel must be to stay (10 to 150). */
  tolerance: number;
  /**
   * true: the background colour is removed everywhere, also inside letters and
   * rings. false: only where it touches the outer edge, so white inside a logo
   * on white paper stays.
   */
  everywhere: boolean;
  /** Places the person tapped to remove, 0 to 1 across the picture. */
  taps: { x: number; y: number }[];
}

export interface CutResult {
  /** Whole canvas, background transparent, soft edges, edge colours cleaned. */
  pixels: Pixels;
  /** The part that has ink; null when nothing is left. */
  bounds: Box | null;
  /** 0 to 1: share of the design that is half-transparent away from its edges (glow, shadow, fade). */
  softShare: number;
}

/** Marks pixels reached from `seeds` while `ok` holds (4 directions). */
function flood(w: number, h: number, seeds: number[], ok: (p: number) => boolean, mark: (p: number) => void, seen: Uint8Array) {
  const stack: number[] = [];
  const push = (p: number) => {
    if (seen[p] || !ok(p)) return;
    seen[p] = 1;
    mark(p);
    stack.push(p);
  };
  seeds.forEach(push);
  while (stack.length) {
    const p = stack.pop()!;
    const x = p % w;
    if (x > 0) push(p - 1);
    if (x < w - 1) push(p + 1);
    if (p >= w) push(p - w);
    if (p < w * (h - 1)) push(p + w);
  }
}

function borderSeeds(w: number, h: number): number[] {
  const out: number[] = [];
  for (let x = 0; x < w; x++) out.push(x, (h - 1) * w + x);
  for (let y = 0; y < h; y++) out.push(y * w, y * w + w - 1);
  return out;
}

/** Clears islands smaller than `minArea` pixels (dust the AI or the camera left). */
function removeSpecks(alpha: Uint8Array, w: number, h: number, minArea: number) {
  const seen = new Uint8Array(w * h);
  let island: number[] = [];
  for (let p = 0; p < w * h; p++) {
    if (seen[p] || alpha[p] < 64) continue;
    island = [];
    flood(w, h, [p], (q) => alpha[q] >= 64, (q) => island.push(q), seen);
    if (island.length < minArea) for (const q of island) alpha[q] = 0;
  }
}

/** Removes the background and gives every edge pixel the design's own colour. */
export function cutOut(src: Pixels, opts: CutOptions): CutResult {
  const { width: w, height: h } = src;
  const n = w * h;
  const d = src.data;
  const out = new Uint8ClampedArray(d);
  const alpha = new Uint8Array(n);
  /** 0 = design, k = background number k (colours[k - 1]). */
  const bg = new Uint8Array(n);
  const colours: Rgb[] = [];
  const ready = hasTransparency(src);

  if (ready) {
    for (let p = 0; p < n; p++) alpha[p] = d[p * 4 + 3];
  } else {
    alpha.fill(255);
    const c = borderColour(src);
    colours.push(c);
    const isBg = (p: number) => distance(d, p * 4, c) < opts.tolerance;
    if (opts.everywhere) {
      for (let p = 0; p < n; p++) if (isBg(p)) bg[p] = 1;
    } else {
      flood(w, h, borderSeeds(w, h), isBg, (p) => (bg[p] = 1), new Uint8Array(n));
    }
  }

  for (const tap of opts.taps.slice(0, 200)) {
    const x = Math.min(w - 1, Math.max(0, Math.floor(tap.x * w)));
    const y = Math.min(h - 1, Math.max(0, Math.floor(tap.y * h)));
    const p0 = y * w + x;
    if (bg[p0] || alpha[p0] < 16) continue;
    const c: Rgb = [d[p0 * 4], d[p0 * 4 + 1], d[p0 * 4 + 2]];
    colours.push(c);
    const k = Math.min(255, colours.length);
    const tol = Math.max(24, Math.min(60, opts.tolerance));
    flood(w, h, [p0], (p) => !bg[p] && alpha[p] >= 16 && distance(d, p * 4, c) < tol, (p) => (bg[p] = k), new Uint8Array(n));
  }

  // Edge pixels (within 3 of the background) are a mix of design and background.
  // `near` holds which background they touch; `solid` marks colours we can trust.
  const near = new Uint8Array(bg);
  for (let pass = 0; pass < 3; pass++) {
    const prev = new Uint8Array(near);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const p = y * w + x;
        if (prev[p]) continue;
        near[p] =
          (x > 0 && prev[p - 1]) || (x < w - 1 && prev[p + 1]) || (y > 0 && prev[p - w]) || (y < h - 1 && prev[p + w]) || 0;
      }
    }
  }

  const solid = new Uint8Array(n);
  for (let p = 0; p < n; p++) solid[p] = !near[p] && alpha[p] >= 250 ? 1 : 0;

  const R = 4;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = y * w + x;
      if (bg[p]) {
        alpha[p] = 0;
        continue;
      }
      if (!near[p]) continue;
      const i = p * 4;
      const b = colours[near[p] - 1];
      // The design's colour here: the nearest trusted pixel, or on a thin line
      // (no trusted pixel) the one least like the background.
      let bestSolid = -1;
      let bestD = Infinity;
      let far = p;
      let farD = -1;
      for (let dy = -R; dy <= R; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= h) continue;
        for (let dx = -R; dx <= R; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= w) continue;
          const q = yy * w + xx;
          if (bg[q]) continue;
          const dd = dx * dx + dy * dy;
          if (solid[q] && dd < bestD) {
            bestD = dd;
            bestSolid = q;
          }
          if (dd <= 5) {
            const fd = distance(d, q * 4, b);
            if (fd > farD) {
              farD = fd;
              far = q;
            }
          }
        }
      }
      const mix = (f: number) => {
        const j = f * 4;
        const fr = d[j] - b[0];
        const fg = d[j + 1] - b[1];
        const fb = d[j + 2] - b[2];
        const len = fr * fr + fg * fg + fb * fb;
        if (len < 900) return { a: 1, miss: 0 };
        const pr = d[i] - b[0];
        const pg = d[i + 1] - b[1];
        const pb = d[i + 2] - b[2];
        const a = Math.min(1, Math.max(0, (pr * fr + pg * fg + pb * fb) / len));
        return { a, miss: Math.hypot(pr - a * fr, pg - a * fg, pb - a * fb) };
      };
      let from = bestSolid >= 0 ? bestSolid : far;
      let m = mix(from);
      if (m.miss > 45 && far !== from) {
        // A thin outline in another colour sits between: use that colour instead.
        const alt = mix(far);
        if (alt.miss < m.miss) {
          from = far;
          m = alt;
        }
      }
      alpha[p] = Math.min(alpha[p], Math.round(m.a * 255));
      if (m.miss <= 45) {
        out[i] = d[from * 4];
        out[i + 1] = d[from * 4 + 1];
        out[i + 2] = d[from * 4 + 2];
      }
    }
  }

  removeSpecks(alpha, w, h, Math.max(6, Math.round(n * 0.00001)));

  // Half-transparent pixels that are not just an edge: a glow or a shadow.
  let ink = 0;
  let soft = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const p = y * w + x;
      if (alpha[p] < 16) continue;
      ink++;
      const part = (a: number) => a > 20 && a < 235;
      if (part(alpha[p]) && part(alpha[p - 1]) && part(alpha[p + 1]) && part(alpha[p - w]) && part(alpha[p + w])) soft++;
    }
  }

  bleed(out, alpha, w, h, 4);
  let x0 = w;
  let y0 = h;
  let x1 = -1;
  let y1 = -1;
  for (let p = 0; p < n; p++) {
    out[p * 4 + 3] = alpha[p];
    if (alpha[p] < 128) continue;
    const x = p % w;
    const y = (p - x) / w;
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  return {
    pixels: { data: out, width: w, height: h },
    bounds: x1 < 0 ? null : { x: x0, y: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 },
    softShare: ink ? soft / ink : 0,
  };
}

/**
 * Spreads the design's colour a few pixels into the transparent area, so that
 * enlarging does not mix the removed background back into the edges.
 */
function bleed(rgb: Uint8ClampedArray, alpha: Uint8Array, w: number, h: number, passes: number) {
  const n = w * h;
  const known = new Uint8Array(n);
  for (let p = 0; p < n; p++) known[p] = alpha[p] > 0 ? 1 : 0;
  for (let pass = 0; pass < passes; pass++) {
    const add: number[] = [];
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const p = y * w + x;
        if (known[p]) continue;
        let r = 0;
        let g = 0;
        let b = 0;
        let c = 0;
        const take = (q: number) => {
          if (!known[q]) return;
          r += rgb[q * 4];
          g += rgb[q * 4 + 1];
          b += rgb[q * 4 + 2];
          c++;
        };
        if (x > 0) take(p - 1);
        if (x < w - 1) take(p + 1);
        if (y > 0) take(p - w);
        if (y < h - 1) take(p + w);
        if (!c) continue;
        rgb[p * 4] = r / c;
        rgb[p * 4 + 1] = g / c;
        rgb[p * 4 + 2] = b / c;
        add.push(p);
      }
    }
    for (const p of add) known[p] = 1;
  }
}

export function crop(px: Pixels, box: Box): Pixels {
  const out = new Uint8ClampedArray(box.width * box.height * 4);
  for (let y = 0; y < box.height; y++) {
    const from = ((box.y + y) * px.width + box.x) * 4;
    out.set(px.data.subarray(from, from + box.width * 4), y * box.width * 4);
  }
  return { data: out, width: box.width, height: box.height };
}

interface Taps {
  start: Int32Array;
  weights: Float32Array;
  size: number;
}

/** Catmull-Rom weights for one direction; widened when shrinking so nothing is skipped. */
function kernel(from: number, to: number): Taps {
  const scale = from / to;
  const spread = Math.max(1, scale);
  const size = Math.ceil(2 * spread) * 2 + 1;
  const start = new Int32Array(to);
  const weights = new Float32Array(to * size);
  for (let i = 0; i < to; i++) {
    const centre = (i + 0.5) * scale - 0.5;
    const first = Math.floor(centre - 2 * spread) + 1;
    start[i] = first;
    let sum = 0;
    for (let k = 0; k < size; k++) {
      const t = Math.abs((first + k - centre) / spread);
      const v = t < 1 ? 1.5 * t * t * t - 2.5 * t * t + 1 : t < 2 ? -0.5 * t * t * t + 2.5 * t * t - 4 * t + 2 : 0;
      weights[i * size + k] = v;
      sum += v;
    }
    for (let k = 0; k < size; k++) weights[i * size + k] /= sum;
  }
  return { start, weights, size };
}

/** High-quality resize (bicubic). Colours and transparency are resized apart. */
export function resize(px: Pixels, width: number, height: number): Pixels {
  const { data, width: w, height: h } = px;
  if (w === width && h === height) return { data: new Uint8ClampedArray(data), width, height };
  const kx = kernel(w, width);
  const mid = new Uint8ClampedArray(width * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < width; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let k = 0; k < kx.size; k++) {
        const v = kx.weights[x * kx.size + k];
        if (!v) continue;
        const sx = Math.min(w - 1, Math.max(0, kx.start[x] + k));
        const i = (y * w + sx) * 4;
        r += data[i] * v;
        g += data[i + 1] * v;
        b += data[i + 2] * v;
        a += data[i + 3] * v;
      }
      const o = (y * width + x) * 4;
      mid[o] = r;
      mid[o + 1] = g;
      mid[o + 2] = b;
      mid[o + 3] = a;
    }
  }
  const ky = kernel(h, height);
  const out = new Uint8ClampedArray(width * height * 4);
  const row = new Float32Array(width * 4);
  for (let y = 0; y < height; y++) {
    row.fill(0);
    for (let k = 0; k < ky.size; k++) {
      const v = ky.weights[y * ky.size + k];
      if (!v) continue;
      const sy = Math.min(h - 1, Math.max(0, ky.start[y] + k));
      const base = sy * width * 4;
      for (let x = 0; x < row.length; x++) row[x] += mid[base + x] * v;
    }
    out.set(row, y * width * 4);
  }
  return { data: out, width, height };
}

/** Every pixel fully on or fully off; off pixels are white, for programs that ignore transparency. */
export function hardenEdges(px: Pixels): void {
  const { data } = px;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] >= 128) {
      data[i + 3] = 255;
    } else {
      data[i] = data[i + 1] = data[i + 2] = 255;
      data[i + 3] = 0;
    }
  }
}

/** The finished print: trimmed, enlarged to `widthCm` at 300 DPI, hard edges. */
export function toPrint(cut: CutResult, widthCm: number): Pixels | null {
  if (!cut.bounds) return null;
  const { width, height } = printSize(cut.bounds, widthCm);
  const art = resize(crop(cut.pixels, cut.bounds), width, height);
  hardenEdges(art);
  return art;
}

export function printSize(bounds: Box, widthCm: number): { width: number; height: number; heightCm: number } {
  const width = cmToPx(widthCm);
  const height = Math.max(1, Math.round((width * bounds.height) / bounds.width));
  return { width, height, heightCm: (height / PRINT_DPI) * CM_PER_INCH };
}

/**
 * A fabric pattern for sublimation: fills the whole piece, nothing see-through.
 * What does not fit the piece's shape is cut off evenly, never stretched.
 */
export function toPattern(src: Pixels, widthCm: number, heightCm: number, mirror: boolean): Pixels {
  const width = cmToPx(widthCm, PATTERN_DPI);
  const height = cmToPx(heightCm, PATTERN_DPI);
  // The AI sometimes leaves a thin light line on the very edge: 1% comes off each side.
  const w = src.width * 0.98;
  const h = src.height * 0.98;
  const scale = Math.min(w / width, h / height);
  const box = { width: Math.max(1, Math.floor(width * scale)), height: Math.max(1, Math.floor(height * scale)), x: 0, y: 0 };
  box.x = Math.floor((src.width - box.width) / 2);
  box.y = Math.floor((src.height - box.height) / 2);
  const art = resize(crop(src, box), width, height);
  const { data } = art;
  for (let i = 3; i < data.length; i += 4) data[i] = 255;
  if (mirror) {
    const px = new Uint32Array(data.buffer, data.byteOffset, width * height);
    for (let y = 0; y < height; y++) px.subarray(y * width, (y + 1) * width).reverse();
  }
  return art;
}

/** Grow (max) or shrink (min) a mask by a `size`-pixel square, one direction at a time. */
function morph(mask: Uint8Array, w: number, h: number, size: number, grow: boolean, shift: number): Uint8Array {
  const line = (src: Uint8Array, count: number, len: number, at: (c: number, i: number) => number) => {
    const out = new Uint8Array(src.length);
    for (let c = 0; c < count; c++) {
      let on = 0;
      const val = (i: number) => (i < 0 || i >= len ? 0 : src[at(c, i)]);
      for (let k = 0; k < size; k++) on += val(k - shift);
      for (let i = 0; i < len; i++) {
        out[at(c, i)] = grow ? (on > 0 ? 1 : 0) : on === size ? 1 : 0;
        on += val(i + size - shift) - val(i - shift);
      }
    }
    return out;
  };
  const across = line(mask, h, w, (c, i) => c * w + i);
  return line(across, w, h, (c, i) => i * w + c);
}

/** 0 to 1: share of the design in lines thinner than `minMm` at this print width. */
export function thinShare(cut: CutResult, widthCm: number, minMm = MIN_LINE_MM): number {
  if (!cut.bounds) return 0;
  const { pixels, bounds } = cut;
  const pxPerMm = bounds.width / (widthCm * 10);
  const size = Math.round(minMm * pxPerMm);
  if (size < 2) return 0;
  const w = bounds.width;
  const h = bounds.height;
  const mask = new Uint8Array(w * h);
  let ink = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (pixels.data[((bounds.y + y) * pixels.width + bounds.x + x) * 4 + 3] < 128) continue;
      mask[y * w + x] = 1;
      ink++;
    }
  }
  if (!ink) return 0;
  const back = size - 1;
  const opened = morph(morph(mask, w, h, size, false, 0), w, h, size, true, back);
  // Sharp corners lose a little too: what sits right next to a thick part does not count.
  const reach = size * 2 + 1;
  const thick = morph(opened, w, h, reach, true, size);
  let thin = 0;
  for (let p = 0; p < mask.length; p++) if (mask[p] && !thick[p]) thin++;
  return thin / ink;
}
