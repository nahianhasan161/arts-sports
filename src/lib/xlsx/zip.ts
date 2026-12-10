/** Reads a zip (an .xlsx is one) in the browser. Each file is unpacked only when asked for. */
export interface Zip {
  names: string[];
  bytes(name: string): Promise<Uint8Array | null>;
  text(name: string): Promise<string | null>;
}

async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export function openZip(buffer: ArrayBuffer): Zip {
  if (typeof DecompressionStream === "undefined") {
    throw new Error("This browser cannot read .xlsx files. Save the sheet as CSV and upload that.");
  }
  const all = new Uint8Array(buffer);
  const view = new DataView(buffer);
  // End of central directory: search backwards for its signature.
  let eocd = -1;
  for (let i = all.length - 22; i >= Math.max(0, all.length - 66_000); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd === -1) throw new Error("Not an .xlsx file");
  const count = view.getUint16(eocd + 10, true);
  let offset = view.getUint32(eocd + 16, true);

  const decoder = new TextDecoder();
  const entries = new Map<string, { method: number; size: number; at: number }>();
  for (let n = 0; n < count; n++) {
    if (view.getUint32(offset, true) !== 0x02014b50) break;
    const nameLength = view.getUint16(offset + 28, true);
    entries.set(decoder.decode(all.subarray(offset + 46, offset + 46 + nameLength)), {
      method: view.getUint16(offset + 10, true),
      size: view.getUint32(offset + 20, true),
      at: view.getUint32(offset + 42, true),
    });
    offset += 46 + nameLength + view.getUint16(offset + 30, true) + view.getUint16(offset + 32, true);
  }

  const bytes = async (name: string) => {
    const e = entries.get(name);
    if (!e) return null;
    const start = e.at + 30 + view.getUint16(e.at + 26, true) + view.getUint16(e.at + 28, true);
    const data = all.subarray(start, start + e.size);
    return e.method === 0 ? data : e.method === 8 ? inflateRaw(data) : null;
  };
  return {
    names: [...entries.keys()],
    bytes,
    text: async (name) => {
      const b = await bytes(name);
      return b ? decoder.decode(b) : null;
    },
  };
}
