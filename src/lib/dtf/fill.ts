import type { Box, Pixels } from "./pixels";

/**
 * Gets one piece of a jersey photo ready for the AI, and puts its colours back
 * afterwards. Pure functions, like pixels.ts: browser worker and Node.
 *
 * Tried 2026-12-11 with the free model: when the photo shows the shirt's
 * outline or a logo, the drawing gets a shirt outline or a ghost of the logo.
 * So both are painted over with the fabric around them first.
 */

/** More of a piece than this in the backdrop's colour means the shirt has that colour too. */
const MOSTLY_BACKDROP = 0.55;

const inBox = (b: Box, x: number, y: number) => x >= b.x && x < b.x + b.width && y >= b.y && y < b.y + b.height;

/** The plain backdrop colour of a product photo, or null when the edge is not one even colour. */
export function plainBackdrop(px: Pixels): [number, number, number] | null {
  const { data, width: w, height: h } = px;
  const seen: number[][] = [];
  const add = (x: number, y: number) => {
    const i = (y * w + x) * 4;
    if (data[i + 3] > 127) seen.push([data[i], data[i + 1], data[i + 2]]);
  };
  const step = Math.max(1, Math.floor((w + h) / 400));
  for (let x = 0; x < w; x += step) {
    add(x, 0);
    add(x, h - 1);
  }
  for (let y = 0; y < h; y += step) {
    add(0, y);
    add(w - 1, y);
  }
  if (seen.length < 20) return null;
  const mid = (c: number) => seen.map((s) => s[c]).sort((a, b) => a - b)[seen.length >> 1];
  const m: [number, number, number] = [mid(0), mid(1), mid(2)];
  const near = seen.filter((s) => Math.hypot(s[0] - m[0], s[1] - m[1], s[2] - m[2]) < 40).length;
  return near / seen.length > 0.7 ? m : null;
}

/** 1 = not fabric: the backdrop joined to the picture's edge, and everything inside `boxes`. */
export function notFabric(px: Pixels, boxes: Box[], backdrop: [number, number, number] | null): Uint8Array {
  const { data, width: w, height: h } = px;
  const mask = new Uint8Array(w * h);
  if (backdrop) {
    const light = Math.max(1, backdrop[0] + backdrop[1] + backdrop[2]);
    // The shirt's shadow is the same backdrop, only darker.
    const ok = (p: number) => {
      const i = p * 4;
      if (data[i + 3] < 128) return true;
      const k = (data[i] + data[i + 1] + data[i + 2]) / light;
      if (k < 0.5 || k > 1.25) return false;
      return Math.hypot(data[i] - backdrop[0] * k, data[i + 1] - backdrop[1] * k, data[i + 2] - backdrop[2] * k) < 26;
    };
    const stack: number[] = [];
    const push = (p: number) => {
      if (!mask[p] && ok(p)) {
        mask[p] = 1;
        stack.push(p);
      }
    };
    for (let x = 0; x < w; x++) {
      push(x);
      push((h - 1) * w + x);
    }
    for (let y = 0; y < h; y++) {
      push(y * w);
      push(y * w + w - 1);
    }
    while (stack.length) {
      const p = stack.pop()!;
      const x = p % w;
      if (x > 0) push(p - 1);
      if (x < w - 1) push(p + 1);
      if (p >= w) push(p - w);
      if (p < w * (h - 1)) push(p + w);
    }
    // A white shirt on white: the backdrop cannot be told from the fabric, so leave it.
    let marked = 0;
    for (let p = 0; p < mask.length; p++) marked += mask[p];
    if (marked > mask.length * MOSTLY_BACKDROP) mask.fill(0);
    // The outline itself is half backdrop, half shadow: take a little more.
    const grow = Math.max(2, Math.round(Math.max(w, h) * 0.012));
    if (marked <= mask.length * MOSTLY_BACKDROP) spread(mask, w, h, grow);
  }
  for (const b of boxes) {
    const pad = Math.max(2, Math.round(Math.max(w, h) * 0.014));
    const wide = { x: b.x - pad, y: b.y - pad, width: b.width + pad * 2, height: b.height + pad * 2 };
    const y0 = Math.max(0, Math.floor(wide.y));
    const y1 = Math.min(h, Math.ceil(wide.y + wide.height));
    const x0 = Math.max(0, Math.floor(wide.x));
    const x1 = Math.min(w, Math.ceil(wide.x + wide.width));
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (inBox(wide, x, y)) mask[y * w + x] = 1;
  }
  return mask;
}

/** Grows the marked area by `r` pixels, across and then down. */
function spread(mask: Uint8Array, w: number, h: number, r: number) {
  const pass = (count: number, len: number, at: (c: number, i: number) => number) => {
    const line = new Uint8Array(len);
    for (let c = 0; c < count; c++) {
      for (let i = 0; i < len; i++) line[i] = mask[at(c, i)];
      let last = -Infinity;
      for (let i = 0; i < len; i++) {
        if (line[i]) last = i;
        if (i - last <= r) mask[at(c, i)] = 1;
      }
      last = Infinity;
      for (let i = len - 1; i >= 0; i--) {
        if (line[i]) last = i;
        if (last - i <= r) mask[at(c, i)] = 1;
      }
    }
  };
  pass(h, w, (c, i) => c * w + i);
  pass(w, h, (c, i) => i * w + c);
}

interface Level {
  w: number;
  h: number;
  /** r, g, b, weight per pixel. */
  v: Float32Array;
}

/**
 * Paints the marked pixels with the colours around them: the picture is made
 * smaller and smaller from the good pixels only, and the holes are filled from
 * the small copies. Smooth, so the AI sees fabric and no patch. Changes `px`.
 */
export function fillFrom(px: Pixels, mask: Uint8Array): boolean {
  const { data, width, height } = px;
  let good = 0;
  for (let p = 0; p < mask.length; p++) if (!mask[p]) good++;
  if (good < mask.length * 0.02) return false;

  const base: Level = { w: width, h: height, v: new Float32Array(width * height * 4) };
  for (let p = 0; p < mask.length; p++) {
    if (mask[p]) continue;
    const i = p * 4;
    base.v[i] = data[i];
    base.v[i + 1] = data[i + 1];
    base.v[i + 2] = data[i + 2];
    base.v[i + 3] = 1;
  }
  const levels = [base];
  while (levels[levels.length - 1].w > 1 || levels[levels.length - 1].h > 1) {
    const a = levels[levels.length - 1];
    const w = Math.max(1, (a.w + 1) >> 1);
    const h = Math.max(1, (a.h + 1) >> 1);
    const v = new Float32Array(w * h * 4);
    for (let y = 0; y < a.h; y++) {
      for (let x = 0; x < a.w; x++) {
        const i = (y * a.w + x) * 4;
        const k = a.v[i + 3];
        if (k === 0) continue;
        const o = ((y >> 1) * w + (x >> 1)) * 4;
        v[o] += a.v[i] * k;
        v[o + 1] += a.v[i + 1] * k;
        v[o + 2] += a.v[i + 2] * k;
        v[o + 3] += k;
      }
    }
    for (let i = 0; i < v.length; i += 4) {
      const k = v[i + 3];
      if (k === 0) continue;
      v[i] /= k;
      v[i + 1] /= k;
      v[i + 2] /= k;
      v[i + 3] = Math.min(1, k / 2);
    }
    levels.push({ w, h, v });
  }
  for (let n = levels.length - 2; n >= 0; n--) {
    const a = levels[n];
    const b = levels[n + 1];
    for (let y = 0; y < a.h; y++) {
      const fy = Math.max(0, Math.min(b.h - 1, (y + 0.5) / 2 - 0.5));
      const y0 = Math.floor(fy);
      const y1 = Math.min(b.h - 1, y0 + 1);
      const ty = fy - y0;
      for (let x = 0; x < a.w; x++) {
        const i = (y * a.w + x) * 4;
        const k = a.v[i + 3];
        if (k >= 1) continue;
        const fx = Math.max(0, Math.min(b.w - 1, (x + 0.5) / 2 - 0.5));
        const x0 = Math.floor(fx);
        const x1 = Math.min(b.w - 1, x0 + 1);
        const tx = fx - x0;
        for (let c = 0; c < 3; c++) {
          const top = b.v[(y0 * b.w + x0) * 4 + c] * (1 - tx) + b.v[(y0 * b.w + x1) * 4 + c] * tx;
          const low = b.v[(y1 * b.w + x0) * 4 + c] * (1 - tx) + b.v[(y1 * b.w + x1) * 4 + c] * tx;
          a.v[i + c] = a.v[i + c] * k + (top * (1 - ty) + low * ty) * (1 - k);
        }
        a.v[i + 3] = 1;
      }
    }
  }
  for (let p = 0; p < mask.length; p++) {
    if (!mask[p]) continue;
    const i = p * 4;
    data[i] = base.v[i];
    data[i + 1] = base.v[i + 1];
    data[i + 2] = base.v[i + 2];
    data[i + 3] = 255;
  }
  return true;
}

/** Average and spread of each colour channel. */
export interface ColourStats {
  mean: [number, number, number];
  spread: [number, number, number];
}

export function colourStats(px: Pixels, mask?: Uint8Array): ColourStats {
  const { data } = px;
  const sum = [0, 0, 0];
  const sq = [0, 0, 0];
  let n = 0;
  for (let p = 0; p < data.length / 4; p++) {
    if (mask?.[p]) continue;
    n++;
    for (let c = 0; c < 3; c++) {
      const v = data[p * 4 + c];
      sum[c] += v;
      sq[c] += v * v;
    }
  }
  n = Math.max(1, n);
  const mean = sum.map((s) => s / n) as [number, number, number];
  const spreadOf = sq.map((s, c) => Math.sqrt(Math.max(1, s / n - mean[c] * mean[c]))) as [number, number, number];
  return { mean, spread: spreadOf };
}

/** Moves a drawing's colours towards the photo's. `amount` 0 = as drawn, 1 = the photo. Changes `px`. */
export function matchColours(px: Pixels, drawn: ColourStats, photo: ColourStats, amount: number) {
  if (amount <= 0) return;
  const map = [0, 1, 2].map((c) => {
    // A little stretch only: more would make bands out of soft gradients.
    const gain = Math.min(1.35, Math.max(0.75, photo.spread[c] / drawn.spread[c]));
    const table = new Uint8ClampedArray(256);
    for (let v = 0; v < 256; v++) table[v] = v + ((v - drawn.mean[c]) * gain + photo.mean[c] - v) * amount;
    return table;
  });
  const { data } = px;
  for (let i = 0; i < data.length; i += 4) {
    data[i] = map[0][data[i]];
    data[i + 1] = map[1][data[i + 1]];
    data[i + 2] = map[2][data[i + 2]];
  }
}
