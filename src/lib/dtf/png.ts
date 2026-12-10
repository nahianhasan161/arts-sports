import type { Pixels } from "./pixels";

/**
 * PNG writer. The browser's own canvas export cannot store the DPI, and print
 * software then guesses 72 or 96 and the design comes out the wrong size. This
 * one writes the DPI (pHYs), has no canvas size limit, and runs in Node too.
 */

const CRC = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

type Bytes = Uint8Array<ArrayBuffer>;

function chunk(type: string, body: Uint8Array): Bytes {
  const out = new Uint8Array(body.length + 12);
  const view = new DataView(out.buffer);
  view.setUint32(0, body.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(body, 8);
  let crc = 0xffffffff;
  for (let i = 4; i < body.length + 8; i++) crc = CRC[(crc ^ out[i]) & 255] ^ (crc >>> 8);
  view.setUint32(body.length + 8, (crc ^ 0xffffffff) >>> 0);
  return out;
}

const ROWS_AT_ONCE = 64;

export async function encodePng(px: Pixels, dpi: number): Promise<Blob> {
  const { data, width, height } = px;
  const stride = width * 4;

  const head = new Uint8Array(13);
  const hv = new DataView(head.buffer);
  hv.setUint32(0, width);
  hv.setUint32(4, height);
  head.set([8, 6, 0, 0, 0], 8); // 8 bit, RGBA

  const phys = new Uint8Array(9);
  const pv = new DataView(phys.buffer);
  const perMetre = Math.round(dpi / 0.0254);
  pv.setUint32(0, perMetre);
  pv.setUint32(4, perMetre);
  phys[8] = 1; // metres

  const zip = new CompressionStream("deflate");
  const writer = zip.writable.getWriter();
  const feed = (async () => {
    for (let y0 = 0; y0 < height; y0 += ROWS_AT_ONCE) {
      const rows = Math.min(ROWS_AT_ONCE, height - y0);
      const raw = new Uint8Array(rows * (stride + 1));
      for (let r = 0; r < rows; r++) {
        const y = y0 + r;
        const o = r * (stride + 1);
        const from = y * stride;
        raw[o] = y === 0 ? 0 : 2; // "Up": each byte minus the one above
        for (let x = 0; x < stride; x++) raw[o + 1 + x] = y === 0 ? data[from + x] : data[from + x] - data[from + x - stride];
      }
      await writer.write(raw);
    }
    await writer.close();
  })();

  const parts: Bytes[] = [
    new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", head),
    chunk("sRGB", new Uint8Array([0])),
    chunk("pHYs", phys),
  ];
  const reader = zip.readable.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(chunk("IDAT", value));
  }
  await feed;
  parts.push(chunk("IEND", new Uint8Array(0)));
  return new Blob(parts, { type: "image/png" });
}
