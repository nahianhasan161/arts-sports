import "server-only";
import { getServiceSupabase } from "@/lib/supabase/service";
import { cloudflareAiConfig } from "./cloudflare";
import { JERSEY_READ_NEURONS } from "./jersey-reader";
import { BUILT_IN_MODELS, PROVIDER_KEYS, drawingNeurons, drawingSize, normalizeImageAi, type ImageAiInfo, type ImageAiSettings, type ImageModel, type ImageProvider } from "./image-models";
import { readAiLedger, utcDay } from "./usage";

const KEY = "image_ai";

export async function loadImageAi(): Promise<ImageAiSettings> {
  const { data } = await getServiceSupabase().from("app_settings").select("value").eq("key", KEY).maybeSingle();
  try {
    return normalizeImageAi(data?.value ? JSON.parse(data.value) : {});
  } catch {
    return normalizeImageAi({});
  }
}

export async function saveImageAi(user: { id: string }, settings: ImageAiSettings): Promise<void> {
  const { error } = await getServiceSupabase(user)
    .from("app_settings")
    .upsert({ key: KEY, value: JSON.stringify(settings), updated_at: new Date().toISOString() }, { onConflict: "key" });
  if (error) throw new Error(error.message);
}

/** The provider's key, or "" when it is not set. */
export function providerKey(provider: Exclude<ImageProvider, "cloudflare">): string {
  return process.env[PROVIDER_KEYS[provider]]?.trim() ?? "";
}

export function modelReady(m: ImageModel): boolean {
  return m.provider === "cloudflare" ? cloudflareAiConfig().configured : providerKey(m.provider) !== "";
}

export function findModel(settings: ImageAiSettings, id: string): ImageModel | undefined {
  return [...BUILT_IN_MODELS, ...settings.custom].find((m) => m.id === id);
}

/** Everything the model picker shows. */
export async function imageAiInfo(): Promise<ImageAiInfo> {
  const [settings, ledger] = await Promise.all([loadImageAi(), readAiLedger()]);
  const { configured, dailyLimit } = cloudflareAiConfig();
  const today = ledger.days[utcDay()];
  const neurons = configured ? Math.max(0, dailyLimit - (today?.neurons ?? 0)) : 0;
  const spentUsd = today?.usd ?? 0;
  const usual = { width: 1024, height: 1024 };
  const models = [...BUILT_IN_MODELS, ...settings.custom].map((m) => {
    const ready = modelReady(m);
    const cost = m.provider === "cloudflare" ? drawingNeurons(m.model, [usual], drawingSize("cloudflare", 0.75)) : 0;
    const left = !ready
      ? 0
      : m.provider === "cloudflare"
        ? Math.floor(neurons / cost)
        : Math.max(0, Math.floor((settings.dailyUsd - spentUsd) / m.usd + 1e-9));
    return { ...m, ready, left, neurons: cost };
  });
  return {
    models,
    settings,
    spentUsd,
    free: { left: neurons, total: configured ? dailyLimit : 0 },
    readsLeft: Math.floor(neurons / JERSEY_READ_NEURONS),
    readNeurons: JERSEY_READ_NEURONS,
  };
}
