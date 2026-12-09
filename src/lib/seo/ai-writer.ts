import "server-only";
import type { Product } from "@/types";
import { aiJson, aiProvider } from "@/lib/ai/json";
import { getServerUrl } from "@/lib/config";
import { clip, plainText, SEO_LIMITS, type SeoContext, type SeoFields } from "./product-seo";

/**
 * Writes a product's search text (and, on request, its description and specs) from the
 * product's own facts and its main photo, with the AI chosen in lib/ai/json.ts
 * (Cloudflare Workers AI, else Claude). Without one the site keeps using the
 * automatic text from product-seo.ts.
 *
 * One short call per product save (skipped when the facts did not change).
 * At Cloudflare's daily limit these throw AiLimitError.
 */

export function isAiSeoConfigured(): boolean {
  return aiProvider() !== null;
}

const SCHEMA = {
  type: "object",
  properties: {
    title_en: { type: "string", description: "English page title, at most 46 characters, no price, no shop name." },
    title_bn: { type: "string", description: "Bangla page title in Bangla script, at most 46 characters, no price." },
    description_en: { type: "string", description: "English meta description, 120-155 characters." },
    description_bn: { type: "string", description: "Bangla meta description in Bangla script, 100-150 characters." },
    keywords: {
      type: "array",
      items: { type: "string" },
      description: "8-15 search phrases shoppers in Bangladesh type: English, Bangla script and Banglish.",
    },
    image_alt_en: { type: "string", description: "English alt text for the main photo, what is in it, at most 120 characters." },
    image_alt_bn: { type: "string", description: "Bangla alt text for the main photo, at most 120 characters." },
  },
  required: ["title_en", "title_bn", "description_en", "description_bn", "keywords", "image_alt_en", "image_alt_bn"],
  additionalProperties: false,
} as const;

const SYSTEM = `You write search-engine text for product pages of Arts Sports, an online sports shop in Bangladesh (custom team jerseys, jerseys, sportswear, sports gear; delivery all over Bangladesh, cash on delivery).

Rules:
- Use only the facts given and what is plainly visible in the photo. Never invent materials, technologies, team licences, player endorsements, discounts, ratings or delivery promises that are not in the facts.
- Do not put prices in titles or descriptions; prices change and the site adds them itself.
- Do not add the shop name to titles; the site appends it.
- Titles: lead with what the product is, in the words people search for (e.g. "Argentina Home Jersey 2026 Fan Edition"). At most 46 characters.
- Descriptions: one or two plain sentences that make a shopper want to click: what it is, who it is for, a concrete detail (fabric, fit, colours, sizes) from the facts, and "cash on delivery all over Bangladesh" when there is room.
- Bangla: natural Bangla as a Bangladeshi shop writes it, in Bangla script, not a word-for-word translation. Common English sport words (jersey, polo, trouser) may be written in Bangla script (জার্সি).
- Keywords: real phrases, mixing English ("football jersey price in bd"), Bangla ("ফুটবল জার্সি") and Banglish ("jersey dam koto"). No keyword stuffing, no competitor brand names unless the product is that brand.
- Alt text: describe the photo for someone who cannot see it.`;

function absolute(url: string): string {
  if (/^https?:\/\//.test(url)) return url;
  return `${getServerUrl().replace(/\/+$/, "")}${url.startsWith("/") ? "" : "/"}${url}`;
}

function mainImage(product: Product): string | null {
  const image = product.images?.find((u) => typeof u === "string" && u);
  return image ? absolute(image) : null;
}

function factsOf(product: Product, ctx: SeoContext): string {
  const lines = [
    `Name (English): ${product.title}`,
    product.title_bn && `Name (Bangla): ${product.title_bn}`,
    ctx.brand && `Brand: ${ctx.brand}`,
    (ctx.category || product.category) && `Category: ${ctx.category || product.category}${ctx.categoryBn ? ` (${ctx.categoryBn})` : ""}`,
    (ctx.subCategory || product.sub_category) && `Sub-category: ${ctx.subCategory || product.sub_category}`,
    product.colors?.length && `Colours: ${product.colors.map((c) => c.name).join(", ")}`,
    product.sizes?.length && `Sizes: ${product.sizes.map((s) => s.size).join(", ")}`,
    product.gender && `For: ${product.gender}`,
    product.specs && Object.keys(product.specs).length > 0 &&
      `Specs: ${Object.entries(product.specs).map(([k, v]) => `${k}: ${v}`).join("; ")}`,
    product.short_description && `Short description: ${plainText(product.short_description)}`,
    product.description && `Description: ${plainText(product.description).slice(0, 3000)}`,
    product.short_description_bn && `Short description (Bangla): ${plainText(product.short_description_bn)}`,
    product.description_bn && `Description (Bangla): ${plainText(product.description_bn).slice(0, 3000)}`,
    product.tags?.length && `Tags: ${product.tags.join(", ")}`,
  ];
  return lines.filter(Boolean).join("\n");
}

/** Search text for one product, or null when the writer is off or failed (the automatic text stays). */
export async function writeProductSeo(product: Product, ctx: SeoContext = {}): Promise<SeoFields | null> {
  if (!isAiSeoConfigured()) return null;
  const out = (await aiJson({
    feature: "seo",
    system: SYSTEM,
    text: `Product facts:\n${factsOf(product, ctx)}\n\nWrite the search text.`,
    imageUrl: mainImage(product),
    schema: SCHEMA as unknown as Record<string, unknown>,
  })) as Partial<SeoFields> | null;
  // A small model may answer with empty boxes: keep the automatic text then.
  if (!out || (!out.title_en && !out.description_en)) return null;
  const s = (v: unknown, max: number) => clip(typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "", max);
  return {
    title_en: s(out.title_en, SEO_LIMITS.title + 4),
    title_bn: s(out.title_bn, SEO_LIMITS.title + 4),
    description_en: s(out.description_en, SEO_LIMITS.description + 10),
    description_bn: s(out.description_bn, SEO_LIMITS.description + 10),
    keywords: (Array.isArray(out.keywords) ? out.keywords : [])
      .map((k) => s(k, 60))
      .filter(Boolean)
      .slice(0, 15),
    image_alt_en: s(out.image_alt_en, 125),
    image_alt_bn: s(out.image_alt_bn, 125),
  };
}

/* ---------- Product description + specs from the photo and staff notes ---------- */

const COPY_PROPS = {
  intro: {
    type: "string",
    description: "2-3 plain English sentences: what the product is, what it looks like in the photo, who it is for.",
  },
  points: {
    type: "array",
    items: { type: "string" },
    description: "3-6 short bullet points: design, colours, fabric, fit, sizes, use. Only facts given or plainly visible.",
  },
  specs: {
    type: "array",
    items: { type: "string" },
    description:
      'Product specs, one per item as "Name: Value" (e.g. "Fabric: Polyester mesh", "Sleeve: Short", "Collar: V-neck"). 4-12 items, only facts given or plainly visible.',
  },
} as const;

function copySchema(want: { description: boolean; specs: boolean }): Record<string, unknown> {
  const keys = [...(want.description ? (["intro", "points"] as const) : []), ...(want.specs ? (["specs"] as const) : [])];
  return {
    type: "object",
    properties: Object.fromEntries(keys.map((k) => [k, COPY_PROPS[k]])),
    required: keys,
    additionalProperties: false,
  };
}

const COPY_SYSTEM = `You write product text for a product page of Arts Sports, an online sports shop in Bangladesh (jerseys, sportswear, sports gear).

Look at the product photo (when there is one), read the facts and the staff notes. Rules:
- Describe what is plainly visible: type of garment or item, colours, pattern, collar, sleeves, logos or crests you can clearly see, print style.
- Staff notes come from the shop and are true: use every fact in them (fabric, GSM, features, sizes, use). They may be in Bangla or Banglish; still write in English.
- Use only the facts given and the notes for anything not visible. Never invent materials, technologies, licences, player endorsements, discounts or delivery promises.
- Specs: short names (Fabric, GSM, Sleeve, Collar, Fit, Print, Weight, Material, Size range...) and short values. Keep the specs that already exist unless the notes change them. Skip a spec rather than guess it.
- If the staff notes ask for a style or a focus (shorter, more sporty, mention a team), follow it within these rules.
- No prices, no shop name, no emojis, no ALL CAPS.
- Plain, warm English a shopper in Bangladesh reads easily.`;

/** Plain text inside a tag: the editor's sanitizer escapes "&" itself, so only angle brackets go. */
function escapeHtml(s: string): string {
  return s.replace(/[<>]/g, "");
}

export interface ProductCopyOptions {
  /** What staff typed for the AI: facts, features, how to write it. */
  note?: string;
  description?: boolean;
  specs?: boolean;
  /** The specs in the form now (maybe not saved yet), used instead of the saved ones. */
  currentSpecs?: { key: string; value: string }[];
}

export interface ProductCopy {
  /** Description HTML (one paragraph + a list), when asked for. */
  html?: string;
  /** Spec rows, when asked for. */
  specs?: { key: string; value: string }[];
}

/**
 * A product description and/or specs written from the main photo, the facts
 * and the staff notes, or null when the AI is off or failed. Not saved: the
 * form puts them in the editor for staff to check.
 */
export async function writeProductCopy(
  product: Product,
  ctx: SeoContext = {},
  opts: ProductCopyOptions = {},
): Promise<ProductCopy | null> {
  if (!isAiSeoConfigured()) return null;
  const want = { description: opts.description !== false, specs: Boolean(opts.specs) };
  if (!want.description && !want.specs) return null;
  const specs =
    opts.currentSpecs !== undefined
      ? Object.fromEntries(opts.currentSpecs.filter((s) => s.key.trim()).map((s) => [s.key.trim(), s.value.trim()]))
      : product.specs;
  const facts = factsOf({ ...product, specs, description: "", short_description: "" } as Product, ctx);
  const note = opts.note?.trim().slice(0, 2000);
  const task = [want.description && "the description", want.specs && "the specs"].filter(Boolean).join(" and ");
  const out = await aiJson({
    feature: "describe",
    system: COPY_SYSTEM,
    text: `Product facts:\n${facts}${note ? `\n\nStaff notes:\n${note}` : ""}\n\nWrite ${task}.`,
    imageUrl: mainImage(product),
    schema: copySchema(want),
    maxTokens: want.specs && want.description ? 1800 : 1200,
  });
  if (!out) return null;
  const clean = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
  const result: ProductCopy = {};
  if (want.description) {
    const intro = clean(out.intro, 800);
    const points = (Array.isArray(out.points) ? out.points : []).map((p) => clean(p, 200)).filter(Boolean).slice(0, 8);
    if (intro || points.length > 0) {
      result.html = [
        intro && `<p>${escapeHtml(intro)}</p>`,
        points.length > 0 && `<ul>${points.map((p) => `<li><p>${escapeHtml(p)}</p></li>`).join("")}</ul>`,
      ]
        .filter(Boolean)
        .join("");
    }
  }
  if (want.specs) {
    const rows = (Array.isArray(out.specs) ? out.specs : [])
      .map((line) => {
        const text = clean(line, 160);
        const at = text.indexOf(":");
        if (at <= 0) return null;
        const key = text.slice(0, at).trim().slice(0, 60);
        const value = text.slice(at + 1).trim().slice(0, 120);
        return key && value ? { key, value } : null;
      })
      .filter((r): r is { key: string; value: string } => r !== null)
      .slice(0, 16);
    if (rows.length > 0) result.specs = rows;
  }
  return result.html || result.specs ? result : null;
}

/* ---------- Alt text for one library photo ---------- */

const ALT_SCHEMA = {
  type: "object",
  properties: {
    alt: {
      type: "string",
      description: "English alt text: what is in the photo, for someone who cannot see it. 60-120 characters, no 'image of'.",
    },
  },
  required: ["alt"],
  additionalProperties: false,
} as const;

const ALT_SYSTEM = `You write alt text for product photos of Arts Sports, a sports shop in Bangladesh.
Describe only what is plainly visible: the item, colours, pattern, view (front/back), any clearly readable name or number.
Never guess brands, teams or materials you cannot see. No "image of" / "photo of", no emojis, one sentence.`;

/** Alt text for a photo (absolute URL), or null when the AI is off or failed. */
export async function writeImageAlt(imageUrl: string, productName?: string | null): Promise<string | null> {
  if (!isAiSeoConfigured()) return null;
  const out = await aiJson({
    feature: "describe",
    system: ALT_SYSTEM,
    text: productName ? `This photo belongs to the product "${productName}". Write the alt text.` : "Write the alt text.",
    imageUrl: absolute(imageUrl),
    schema: ALT_SCHEMA as unknown as Record<string, unknown>,
    maxTokens: 300,
  });
  const alt = typeof out?.alt === "string" ? out.alt.replace(/\s+/g, " ").trim().slice(0, 200) : "";
  return alt || null;
}
