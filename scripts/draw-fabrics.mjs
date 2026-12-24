/**
 * Draws the close-up fabric pictures in public/fabrics/ (custom jersey order form).
 *
 *   node scripts/draw-fabrics.mjs                     every drawn fabric
 *   node scripts/draw-fabrics.mjs mesh tiger          only these
 *   node scripts/draw-fabrics.mjs --photo nike a.png  make the two files from a real photo
 *
 * Each fabric gets <name>.webp (the big view) and <name>-sm.webp (a closer crop for the
 * small card). A drawing is a height map of the knit, lit from the top left. It shows the
 * kind of weave, not the shop's exact cloth: the site says so under it, and a picture the
 * staff upload for the fabric takes its place (lib/custom-jersey/fabric-pictures.ts).
 */
import sharp from "sharp";

const S = 1200;
const OUT = new URL("../public/fabrics/", import.meta.url).pathname.replace(/%20/g, " ");
const TAU = Math.PI * 2;

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const mod = (v, n) => ((v % n) + n) % n;
const hash = (x, y, s = 0) => { const n = Math.sin(x * 127.1 + y * 311.7 + s * 74.7) * 43758.5453; return n - Math.floor(n); };
function noise(x, y, s = 0) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const u = smooth(0, 1, x - xi), v = smooth(0, 1, y - yi);
  const a = hash(xi, yi, s), b = hash(xi + 1, yi, s), c = hash(xi, yi + 1, s), d = hash(xi + 1, yi + 1, s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
const fbm = (x, y, s = 0) => noise(x, y, s) * 0.55 + noise(x * 2.1, y * 2.1, s + 1) * 0.3 + noise(x * 4.3, y * 4.3, s + 2) * 0.15;

/* --- Stitches: height 0..1 --- */
/** Face of a plain knit: columns of small V loops. */
const knit = (x, y, w = 10, c = 8) => {
  const u = Math.abs(mod(x / w, 1) - 0.5) * 2;
  return (0.45 + 0.55 * Math.sin(Math.PI * clamp(u * 0.94 + 0.03))) * (0.72 + 0.28 * Math.cos(TAU * (y / c - u * 0.6)));
};
/** Raised vertical ribs. */
const rib = (x, y, w = 11, c = 5) => Math.pow(Math.abs(Math.sin((Math.PI * x) / w)), 0.7) * (0.9 + 0.1 * Math.cos((TAU * y) / c));
/** Flat ground: fine rows across. */
const flat = (x, y, w = 5, c = 5) => 0.5 + 0.2 * Math.cos((TAU * y) / c) + 0.1 * Math.cos((TAU * x) / w);
/** Distance to the nearest point of a staggered grid, in pixels. */
function stagger(x, y, gx, gy) {
  let best = 1e9;
  const r0 = Math.round(y / gy);
  for (let r = r0 - 1; r <= r0 + 1; r++) {
    const off = mod(r, 2) ? gx / 2 : 0;
    const cx = Math.round((x - off) / gx) * gx + off;
    best = Math.min(best, Math.hypot(x - cx, y - r * gy));
  }
  return best;
}
/** Hexagon grid: distance to the cell's edge (0 at the edge, 1 in the middle) and the cell. */
function hex(x, y, R) {
  const w = R * Math.sqrt(3), h = R * 1.5;
  let d1 = 1e9, d2 = 1e9, cell = [0, 0];
  const r0 = Math.round(y / h);
  for (let r = r0 - 1; r <= r0 + 1; r++) {
    const off = mod(r, 2) ? w / 2 : 0;
    const c0 = Math.round((x - off) / w);
    for (let c = c0 - 1; c <= c0 + 1; c++) {
      const d = Math.hypot(x - (c * w + off), y - r * h);
      if (d < d1) { d2 = d1; d1 = d; cell = [c, r]; } else if (d < d2) d2 = d;
    }
  }
  return { edge: clamp((d2 - d1) / w), cell };
}
/** A raised figure (m = 0..1) of ribs on a flat ground with small holes: how a jacquard is knitted. */
function jacquard(x, y, m, { ribs = 10, gx = 22, gy = 20 } = {}) {
  const hole = 1 - smooth(1.6, 3.6, stagger(x, y, gx, gy));
  const ground = flat(x, y) * 0.5 - hole * 0.9 * (1 - smooth(0, 0.35, m));
  return { h: ground * (1 - m) + (0.55 + rib(x, y, ribs) * 0.85) * m, hole: hole * (1 - smooth(0, 0.35, m)) };
}

/** One leaf pointing up from (0,0), length L: 1 inside, veins cut out. */
function leaf(x, y, L) {
  const t = y / L + 0.5;
  if (t <= 0 || t >= 1) return 0;
  const half = L * 0.27 * Math.pow(Math.sin(Math.PI * Math.pow(t, 0.8)), 0.9);
  const inside = smooth(0, 3, half - Math.abs(x));
  const mid = smooth(1.2, 3, Math.abs(x));
  const veins = smooth(0.1, 0.24, Math.abs(mod((y - Math.abs(x) * 0.9) / (L * 0.15), 1) - 0.5));
  return inside * mid * (0.25 + 0.75 * veins);
}

const FABRICS = {
  interlock: { tone: [226, 227, 231], relief: 2.4, fold: 0.07, at: (x, y) => ({ h: knit(x, y, 14, 11) }) },
  chiniguda: {
    tone: [226, 226, 229], relief: 3.4, fold: 0.05,
    at(x, y) {
      // Small rice grains, leaning left and right in turn.
      let g = 0;
      const gx = 26, gy = 19, r0 = Math.round(y / gy);
      for (let r = r0 - 1; r <= r0 + 1; r++) {
        const off = mod(r, 2) ? gx / 2 : 0, c = Math.round((x - off) / gx);
        const dx = x - (c * gx + off), dy = y - r * gy, a = mod(r, 2) ? 0.5 : -0.5;
        const p = dx * Math.cos(a) + dy * Math.sin(a), q = -dx * Math.sin(a) + dy * Math.cos(a);
        g = Math.max(g, 1 - Math.hypot(p / 5.5, q / 11.5));
      }
      return { h: flat(x, y) * 0.35 + Math.sqrt(clamp(g)) * 1.35 };
    },
  },
  mesh: {
    tone: [225, 226, 230], relief: 2.8, fold: 0.06,
    at(x, y) {
      const d = stagger(x, y, 34, 17);
      return { h: knit(x, y, 8.5, 7) * 0.7 + smooth(4, 10, d) * 0.7, hole: 1 - smooth(4, 6.4, d) };
    },
  },
  "honey-comb": {
    tone: [225, 225, 229], relief: 3.6, fold: 0.05,
    at(x, y) {
      const { edge } = hex(x, y, 21);
      const wall = 1 - smooth(0.12, 0.42, edge);
      return { h: wall * 1.5 + knit(x, y, 7, 6) * 0.45, hole: smooth(0.72, 0.95, edge) * 0.35 };
    },
  },
  "thai-mesh": {
    tone: [227, 228, 233], relief: 2.8, fold: 0.08, shine: 0.05,
    at(x, y) {
      const d = stagger(x, y * 0.72, 20, 10);
      return { h: rib(x + 5, y, 10, 6) * 0.95 + smooth(2, 5, d) * 0.4, hole: 1 - smooth(2.2, 4.2, d) };
    },
  },
  lorex: {
    tone: [219, 221, 228], relief: 1.5, fold: 0.16, shine: 0.16,
    at: (x, y) => ({ h: 0.6 * Math.abs(Math.sin((Math.PI * (x + y * 0.5)) / 7)) + 0.35 * Math.cos((TAU * y) / 5) * Math.cos((TAU * x) / 7) }),
  },
  leaf: {
    tone: [226, 226, 230], relief: 3, fold: 0.06,
    at(x, y) {
      let m = 0;
      const gx = 118, gy = 104, r0 = Math.round(y / gy);
      for (let r = r0 - 1; r <= r0 + 1; r++) {
        const off = mod(r, 2) ? gx / 2 : 0, c0 = Math.round((x - off) / gx);
        for (let c = c0 - 1; c <= c0 + 1; c++) {
          const a = (mod(c + r, 2) ? 0.62 : -0.62) + (hash(c, r) - 0.5) * 0.35;
          const dx = x - (c * gx + off), dy = y - r * gy;
          m = Math.max(m, leaf(dx * Math.cos(a) + dy * Math.sin(a), -dx * Math.sin(a) + dy * Math.cos(a), 118));
        }
      }
      return jacquard(x, y, m, { ribs: 8 });
    },
  },
  tiger: {
    small: 0.42, tone: [226, 226, 230], relief: 3, fold: 0.06,
    at(x, y) {
      // Stripes that come in from both sides, bend, swell and end in a point like a tiger's.
      const bend = (fbm(x / 230, y / 300, 5) - 0.5) * 150;
      const side = mod(x / 560, 1), row = (y + bend + Math.abs(side - 0.5) * 210) / 62;
      const k = Math.floor(row), across = Math.abs(row - k - 0.5) * 2;
      // Every stripe has its own start, length and thickness.
      const mid = hash(k, Math.floor(x / 560), 3) * 0.5 + 0.25, len = 0.3 + hash(k, Math.floor(x / 560), 4) * 0.22;
      const taper = Math.sqrt(clamp(1 - Math.pow(Math.abs(side - mid) / len, 2)));
      const width = taper * (0.5 + fbm(x / 70, y / 60, 9) * 0.42);
      return jacquard(x, y, smooth(0, 0.1, width - across) * smooth(0, 0.12, taper));
    },
  },
  brush: {
    small: 0.5, tone: [226, 226, 230], relief: 3, fold: 0.06,
    at(x, y) {
      // Slanted dry-brush strokes: noise pulled long in one direction.
      const a = -0.5, p = x * Math.cos(a) + y * Math.sin(a), q = -x * Math.sin(a) + y * Math.cos(a);
      const stroke = fbm(p / 260, q / 46, 3) - 0.5, hair = fbm(p / 150, q / 8, 7) - 0.5;
      return jacquard(x, y, smooth(0, 0.07, stroke + hair * 0.42 + 0.005));
    },
  },
  adidas: {
    tone: [227, 227, 231], relief: 3, fold: 0.06,
    at(x, y) {
      // Rows of slanted bars that change direction, with holes between.
      const row = Math.floor(y / 84), v = mod(y, 84), lean = mod(row, 2) ? 1 : -1;
      const u = Math.abs(mod((x + lean * v * 0.55) / 46, 1) - 0.5) * 46;
      const m = smooth(0, 3, 14 - u) * smooth(4, 8, v) * smooth(4, 8, 84 - v);
      return jacquard(x, y, m, { ribs: 7, gx: 18, gy: 14 });
    },
  },
  diamond: {
    tone: [226, 226, 230], relief: 3, fold: 0.06,
    at(x, y) {
      // Upright diamonds side by side: a raised frame with a smaller solid one inside.
      const u = x / 92, v = y / 132, a = Math.abs(mod(u + v, 1) - 0.5), b = Math.abs(mod(u - v, 1) - 0.5);
      const d = 1 - Math.max(a, b) * 2; // 0 on the edge, 1 in the middle
      const m = Math.max(smooth(0.1, 0.15, d) * (1 - smooth(0.3, 0.36, d)), smooth(0.54, 0.6, d));
      return jacquard(x, y, m, { ribs: 8, gx: 14, gy: 12 });
    },
  },
  "honeycomb-jacquard": {
    tone: [226, 226, 230], relief: 3, fold: 0.06,
    at(x, y) {
      const { edge, cell } = hex(x, y, 58);
      const ring = smooth(0.1, 0.14, edge) * (1 - smooth(0.44, 0.5, edge));
      const core = smooth(0.68, 0.74, edge) * (mod(cell[0] - cell[1], 3) ? 1 : 0);
      return jacquard(x, y, Math.max(ring, core), { ribs: 8, gx: 14, gy: 12 });
    },
  },
};

function draw({ at, tone, relief, fold, shine = 0 }) {
  const H = new Float32Array(S * S), holes = new Float32Array(S * S);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      // Cloth is never quite straight.
      const wx = x + (fbm(x / 260, y / 260, 21) - 0.5) * 26 + (noise(x / 24, y / 24, 31) - 0.5) * 1.6;
      const wy = y + (fbm(x / 260, y / 260, 41) - 0.5) * 26 + (noise(x / 24, y / 24, 51) - 0.5) * 1.6;
      const r = at(wx, wy);
      H[y * S + x] = r.h;
      holes[y * S + x] = r.hole ?? 0;
    }
  }
  const px = Buffer.alloc(S * S * 3);
  const get = (x, y) => H[clamp(y, 0, S - 1) * S + clamp(x, 0, S - 1)];
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const i = y * S + x;
      const gx = (get(x + 1, y) - get(x - 1, y)) * relief, gy = (get(x, y + 1) - get(x, y - 1)) * relief;
      const n = 1 / Math.sqrt(1 + gx * gx * 0.2 + gy * gy * 0.2);
      const light = clamp((gx * 0.6 + gy * 0.5) * n * 0.16, -0.3, 0.16);
      const depth = (H[i] - 0.6) * 0.1;
      const wave = fbm((x + y * 0.35) / 330, y / 900, 61) - 0.5;
      const gloss = shine * Math.pow(clamp(0.5 + wave * 1.5), 3);
      let v = 0.96 + light + depth + wave * fold * 2 + gloss + (hash(x, y, 71) - 0.5) * 0.025;
      v *= 1 - holes[i] * 0.62;
      for (let c = 0; c < 3; c++) px[i * 3 + c] = clamp(Math.round(tone[c] * v), 0, 255);
    }
  }
  return sharp(px, { raw: { width: S, height: S, channels: 3 } });
}

async function write(name, image, small, contrast = 1) {
  const png = await image.png().toBuffer();
  await sharp(png).webp({ quality: 80, effort: 6 }).toFile(`${OUT}${name}.webp`);
  const { width, height } = await sharp(png).metadata();
  const side = Math.round(Math.min(width, height) * small);
  await sharp(png)
    .extract({ left: Math.round((width - side) / 2), top: Math.round((height - side) / 2), width: side, height: side })
    .resize(288, 288)
    // Around light grey: a white cloth keeps its brightness, only the weave gets clearer.
    .linear(contrast, 215 * (1 - contrast))
    .webp({ quality: 78, effort: 6 })
    .toFile(`${OUT}${name}-sm.webp`);
  console.log(name);
}

const args = process.argv.slice(2);
if (args[0] === "--photo") {
  const [, name, file] = args;
  await write(name, sharp(file).rotate().resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true }), 0.35, 1.7);
} else {
  for (const name of args.length ? args : Object.keys(FABRICS)) {
    if (!FABRICS[name]) throw new Error(`No drawing for "${name}". Known: ${Object.keys(FABRICS).join(", ")}`);
    await write(name, draw(FABRICS[name]), FABRICS[name].small ?? 0.3);
  }
}
