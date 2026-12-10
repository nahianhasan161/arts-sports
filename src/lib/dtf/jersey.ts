/**
 * A whole jersey from a photo: what the AI is asked to find, and its answer
 * made safe. Shared by the server, the screen and the tests.
 */
export interface Area {
  x: number;
  y: number;
  width: number;
  height: number;
}

export const PIECES = ["front", "back", "left_sleeve", "right_sleeve"] as const;
export type PieceId = (typeof PIECES)[number];

const ELEMENT_TYPES = ["logo", "text", "number", "drawing"] as const;
export type ElementType = (typeof ELEMENT_TYPES)[number];

/** All areas are 0 to 1 across the photo. */
export interface JerseyRead {
  garment: boolean;
  pieces: { id: PieceId; area: Area }[];
  elements: { type: ElementType; label: string; area: Area }[];
  /** Not fabric: the neck opening, a sewn-in label. */
  holes: Area[];
}

export const JERSEY_READ_PROMPT = `Look at this photo of a sports jersey. It may show one view (front or back) or both views.
Give boxes as [x1, y1, x2, y2] in whole numbers from 0 to 1000, where 0,0 is the top left of the picture and 1000,1000 the bottom right. Boxes are tight.
Reply with ONE JSON object and nothing else:
{"garment": true or false,
 "pieces": [{"name": "front" | "back" | "left_sleeve" | "right_sleeve", "box": [..]}],
 "elements": [{"type": "logo" | "text" | "number" | "drawing", "label": "the exact letters, or what it shows", "box": [..]}],
 "holes": [{"box": [..]}]}
pieces: front and back are the body part only, shoulder to hem, without sleeves. Also give both sleeves with their own boxes (the wearer's left and right). Only pieces you can see, each once, from the view that shows it best.
elements: every badge, logo, sponsor, name, word and number on the jersey, one box each. Not the fabric pattern.
holes: the neck opening with its collar, and any sewn-in label.`;

const list = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter((x) => x && typeof x === "object") : []);

/** [x1, y1, x2, y2] out of 1000, or null when it is not a usable box. */
function areaOf(box: unknown): Area | null {
  if (!Array.isArray(box) || box.length !== 4) return null;
  const [x1, y1, x2, y2] = box.map((v) => Math.min(1000, Math.max(0, Number(v))) / 1000);
  const area = { x: Math.min(x1, x2), y: Math.min(y1, y2), width: Math.abs(x2 - x1), height: Math.abs(y2 - y1) };
  return Number.isFinite(area.x + area.y + area.width + area.height) && area.width >= 0.005 && area.height >= 0.005 ? area : null;
}

export function parseJerseyRead(reply: Record<string, unknown>): JerseyRead {
  const pieces: JerseyRead["pieces"] = [];
  for (const p of list(reply.pieces)) {
    const id = PIECES.find((k) => k === p.name);
    const area = areaOf(p.box);
    if (id && area && !pieces.some((x) => x.id === id)) pieces.push({ id, area });
  }
  const elements: JerseyRead["elements"] = [];
  for (const e of list(reply.elements).slice(0, 40)) {
    const area = areaOf(e.box);
    if (!area) continue;
    elements.push({ type: ELEMENT_TYPES.find((k) => k === e.type) ?? "logo", label: String(e.label ?? "").replace(/\s+/g, " ").trim().slice(0, 80), area });
  }
  const holes = list(reply.holes).slice(0, 10).map((h) => areaOf(h.box)).filter((a): a is Area => a !== null);
  return { garment: reply.garment !== false && pieces.length > 0, pieces, elements, holes };
}
