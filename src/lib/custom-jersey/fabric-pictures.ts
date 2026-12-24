import type { Fabric } from "./types";

/**
 * The close-up picture of a fabric's weave. A picture the staff uploaded always wins; without
 * one, the fabrics the shop sells have a file in public/fabrics/ (made by
 * scripts/draw-fabrics.mjs), found by the fabric's name because staff add fabrics themselves.
 * A name that is not in the list has no picture: better none than the wrong weave.
 */
export interface FabricPicture {
  src: string;
  /** A closer crop for the small card. */
  thumb: string;
  /** Drawn by us, not a photo of the cloth: the page must say so. */
  drawn: boolean;
}

/** First match wins, so the longer names come before the shorter ones in them. */
const FILES: [RegExp, string][] = [
  [/nike/, "nike"],
  [/adidas/, "adidas"],
  [/honey.?comb.*jac/, "honeycomb-jacquard"],
  [/leaf/, "leaf"],
  [/tiger/, "tiger"],
  [/brush/, "brush"],
  [/diamond/, "diamond"],
  [/honey.?comb/, "honey-comb"],
  [/thai.?mesh/, "thai-mesh"],
  [/mesh/, "mesh"],
  [/lorex/, "lorex"],
  [/chini.?gura|chini.?guda/, "chiniguda"],
  [/interlock|\bpp\b/, "interlock"],
];
/** Real photos among the files. */
const PHOTOS = ["nike"];

export function fabricPicture(f: Pick<Fabric, "slug" | "name_en" | "image_url">): FabricPicture | null {
  if (f.image_url) return { src: f.image_url, thumb: f.image_url, drawn: false };
  const name = `${f.name_en} ${f.slug}`.toLowerCase();
  const file = FILES.find(([re]) => re.test(name))?.[1];
  return file ? { src: `/fabrics/${file}.webp`, thumb: `/fabrics/${file}-sm.webp`, drawn: !PHOTOS.includes(file) } : null;
}
