/**
 * The image AIs the print-file maker can use. Shared by the server and the
 * screen, so nothing secret is here: a paid model only works when its key is in
 * the server's env (PROVIDER_KEYS). Admins pick the default model, add models of
 * the paid providers and set the daily spending stop on the DTF page; that is
 * kept in app_settings `image_ai`, a table anyone can read. Never put a key there.
 */
export type ImageProvider = "cloudflare" | "openai" | "gemini" | "fal";
export type PaidProvider = Exclude<ImageProvider, "cloudflare">;

export const PAID_PROVIDERS: PaidProvider[] = ["openai", "gemini", "fal"];
export const PROVIDER_NAMES: Record<ImageProvider, string> = { cloudflare: "Cloudflare", openai: "OpenAI", gemini: "Google Gemini", fal: "fal.ai" };
export const PROVIDER_KEYS: Record<PaidProvider, string> = { openai: "OPENAI_API_KEY", gemini: "GEMINI_API_KEY", fal: "FAL_KEY" };

export interface ImageModel {
  id: string;
  provider: ImageProvider;
  /** The provider's own name for it. */
  model: string;
  name: string;
  /** About what one picture costs in US dollars; 0 = inside Cloudflare's free daily allowance. */
  usd: number;
  custom?: boolean;
}

/** Prices looked up 2026-12-11. The paid ones are rough on purpose: they feed the daily stop, not a bill. */
export const BUILT_IN_MODELS: ImageModel[] = [
  { id: "free", provider: "cloudflare", model: "@cf/black-forest-labs/flux-2-klein-4b", name: "FLUX.2 klein 4B", usd: 0 },
  { id: "free-better", provider: "cloudflare", model: "@cf/black-forest-labs/flux-2-klein-9b", name: "FLUX.2 klein 9B", usd: 0 },
  { id: "openai-sunburst", provider: "openai", model: "gpt-image-2.5-sunburst", name: "GPT Image 2.5 Sunburst", usd: 0.15 },
  { id: "openai-flare", provider: "openai", model: "gpt-image-2.5-flare", name: "GPT Image 2.5 Flare", usd: 0.15 },
  { id: "gemini-banana-3", provider: "gemini", model: "gemini-nano-banana-3", name: "Nano Banana 3", usd: 0.06 },
  { id: "fal-qwen-2511", provider: "fal", model: "fal-ai/qwen-image-edit-2511", name: "Qwen Image Edit 2511", usd: 0.06 },
];

export const FREE_MODEL = BUILT_IN_MODELS[0];

export interface ImageAiSettings {
  /** Model id used unless the person picks another. */
  model: string;
  custom: ImageModel[];
  /** Paid models stop for the day (UTC) at this many US dollars. */
  dailyUsd: number;
}

export const DEFAULT_IMAGE_AI: ImageAiSettings = { model: FREE_MODEL.id, custom: [], dailyUsd: 2 };
export const MAX_CUSTOM_MODELS = 12;
const MAX_DAILY_USD = 100;

/** The name goes into a web address or a form: only what real model names are made of. */
const MODEL_NAME: Record<PaidProvider, RegExp> = {
  openai: /^[a-z0-9][a-z0-9.-]{2,80}$/i,
  gemini: /^[a-z0-9][a-z0-9.-]{2,80}$/i,
  fal: /^[a-z0-9][a-z0-9_-]*(\/[a-z0-9][a-z0-9_.-]*){1,5}$/i,
};

export function validModelName(provider: PaidProvider, model: string): boolean {
  return MODEL_NAME[provider].test(model) && !model.includes("..");
}

const object = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});

/** Settings from the database or an admin's form, with anything wrong left out. */
export function normalizeImageAi(raw: unknown): ImageAiSettings {
  const r = object(raw);
  const custom: ImageModel[] = [];
  for (const item of Array.isArray(r.custom) ? r.custom : []) {
    const m = object(item);
    const provider = PAID_PROVIDERS.find((p) => p === m.provider);
    const model = String(m.model ?? "").trim();
    const usd = Number(m.usd);
    if (!provider || !validModelName(provider, model) || !Number.isFinite(usd) || usd <= 0 || usd > 10) continue;
    const id = `${provider}:${model}`;
    if (custom.length >= MAX_CUSTOM_MODELS || custom.some((c) => c.id === id)) continue;
    custom.push({ id, provider, model, name: String(m.name ?? "").trim().slice(0, 60) || model, usd, custom: true });
  }
  const wanted = String(r.model ?? "");
  const daily = Number(r.dailyUsd);
  return {
    model: [...BUILT_IN_MODELS, ...custom].some((m) => m.id === wanted) ? wanted : DEFAULT_IMAGE_AI.model,
    custom,
    dailyUsd: r.dailyUsd !== undefined && Number.isFinite(daily) && daily >= 0 ? Math.min(MAX_DAILY_USD, daily) : DEFAULT_IMAGE_AI.dailyUsd,
  };
}

export interface Size {
  width: number;
  height: number;
}

const step16 = (v: number) => Math.round(v / 16) * 16;

/** Sides in steps of 16 for a picture of about `area` pixels, no side over `maxSide`. */
function sized(ratio: number, area: number, maxSide: number): Size {
  const h = Math.sqrt(area / ratio);
  const k = Math.min(1, maxSide / Math.max(h, h * ratio));
  return { width: Math.max(256, step16(h * ratio * k)), height: Math.max(256, step16(h * k)) };
}

/** The picture to ask for, in the shape `ratio` (width / height). More pixels = sharper print. */
export function drawingSize(provider: ImageProvider, ratio: number): Size {
  if (provider === "cloudflare") {
    // The free models draw up to 1920 a side.
    const r = Math.min(4, Math.max(0.25, ratio));
    const side = (v: number) => Math.min(1920, Math.max(256, step16(v)));
    return r >= 1 ? { width: 1920, height: side(1920 / r) } : { width: side(1920 * r), height: 1920 };
  }
  // OpenAI: shape up to 3:1; over 2560 x 1440 pixels is still experimental there.
  if (provider === "openai") return sized(Math.min(2.95, Math.max(0.34, ratio)), 3_600_000, 3840);
  return sized(Math.min(4, Math.max(0.25, ratio)), 2_000_000, 2560);
}

const SHAPES = ["1:4", "9:16", "2:3", "3:4", "4:5", "1:1", "5:4", "4:3", "3:2", "16:9", "21:9", "4:1"];

/** Gemini takes a named shape, not pixels. */
export function nearestShape(ratio: number): string {
  const off = (s: string) => {
    const [w, h] = s.split(":").map(Number);
    return Math.abs(Math.log(w / h / ratio));
  };
  return SHAPES.reduce((best, s) => (off(s) < off(best) ? s : best));
}

const tiles = (s: Size) => Math.ceil(s.width / 512) * Math.ceil(s.height / 512);
const megapixels = (s: Size) => (s.width * s.height) / (1024 * 1024);

/** Neurons for one free drawing, rounded up (developers.cloudflare.com/workers-ai/platform/pricing, 2026-12). */
export function drawingNeurons(model: string, inputs: Size[], output: Size): number {
  if (model.endsWith("klein-4b")) return Math.ceil(inputs.reduce((n, s) => n + tiles(s) * 5.37, 0) + tiles(output) * 26.05);
  const extra = Math.max(0, megapixels(output) - 1);
  return Math.ceil(1363.64 + Math.ceil(extra) * 181.82 + inputs.reduce((n, s) => n + Math.ceil(megapixels(s)) * 181.82, 0));
}

/** One row of the model picker. */
export interface ModelChoice extends ImageModel {
  /** Can be used now: the free AI is on, or the provider's key is set. */
  ready: boolean;
  /** Pictures left today. */
  left: number;
  /** Free models: Neurons for a usual picture. 0 for paid ones. */
  neurons: number;
}

export interface ImageAiInfo {
  models: ModelChoice[];
  settings: ImageAiSettings;
  /** Spent on paid models today (our own estimate). */
  spentUsd: number;
  /** Cloudflare's free daily Neurons; shown as credits (credits.ts). total 0 = the free AI is off. */
  free: { left: number; total: number };
  /** Photos of a jersey the AI can still read today, and the Neurons one takes. */
  readsLeft: number;
  readNeurons: number;
}
