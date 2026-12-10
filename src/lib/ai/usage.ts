import "server-only";
import { getServiceSupabase } from "@/lib/supabase/service";

/**
 * Our own count of AI calls, per UTC day, for the "Free limits & usage" page
 * and the daily stop. Kept as one JSON row in app_settings (`ai_usage`), last
 * 35 days, so no table is needed. Two saves at the same moment can lose one
 * count; fine for a handful of admin calls a day.
 *
 * Cloudflare Workers AI bills in Neurons: 10,000 free a day (Free and Paid
 * plans), reset 00:00 UTC. Neurons are worked out from the tokens each reply
 * reports, with Cloudflare's published rate per model (pricing page, 2026-11).
 */

export const AI_USAGE_KEY = "ai_usage";
/** Workers AI free allocation per day (both plans). */
export const AI_FREE_NEURONS = 10_000;
const KEEP_DAYS = 35;

/** Neurons per million input / output tokens (developers.cloudflare.com/workers-ai/platform/pricing). */
const RATES: Record<string, [number, number]> = {
  "@cf/meta/llama-4-scout-17b-16e-instruct": [24545, 77273],
  "@cf/google/gemma-3-12b-it": [31371, 50560],
  "@cf/mistralai/mistral-small-3.1-24b-instruct": [31876, 50488],
  "@cf/qwen/qwen3.8-27b": [40909, 290909],
  "@cf/meta/llama-3.3-70b-instruct-fp8-fast": [26668, 204805],
};
/** Unknown model: count like Llama 4 Scout and say it is an estimate. */
const FALLBACK_RATE: [number, number] = RATES["@cf/meta/llama-4-scout-17b-16e-instruct"];

export function hasKnownRate(model: string): boolean {
  return model in RATES;
}

export function neuronsFor(model: string, inputTokens: number, outputTokens: number): number {
  const [i, o] = RATES[model] ?? FALLBACK_RATE;
  return (inputTokens * i + outputTokens * o) / 1_000_000;
}

export type AiFeature = "seo" | "describe" | "dtf";

export interface AiDay {
  calls: number;
  failed: number;
  neurons: number;
  input: number;
  output: number;
  by: Partial<Record<AiFeature, { calls: number; neurons: number }>>;
  /** US dollars spent on paid image models (estimate); absent when none. */
  usd?: number;
}

export interface AiLedger {
  days: Record<string, AiDay>;
}

/** YYYY-MM-DD in UTC: the day Cloudflare counts in. */
export function utcDay(d = new Date()): string {
  return d.toISOString().slice(0, 10);
}

function emptyDay(): AiDay {
  return { calls: 0, failed: 0, neurons: 0, input: 0, output: 0, by: {} };
}

export async function readAiLedger(): Promise<AiLedger> {
  const { data } = await getServiceSupabase().from("app_settings").select("value").eq("key", AI_USAGE_KEY).maybeSingle();
  try {
    const parsed = data?.value ? (JSON.parse(data.value) as AiLedger) : null;
    return parsed && typeof parsed.days === "object" ? parsed : { days: {} };
  } catch {
    return { days: {} };
  }
}

export async function neuronsUsedToday(): Promise<number> {
  const ledger = await readAiLedger();
  return ledger.days[utcDay()]?.neurons ?? 0;
}

/** Add one call to today's count. Never throws: counting must not break the feature. */
export async function recordAiCall(entry: {
  feature: AiFeature;
  model: string;
  inputTokens: number;
  outputTokens: number;
  /** Cloudflare's own count when the reply has it; else worked out from the tokens. */
  neurons?: number;
  /** Paid image models: about what the call cost. */
  usd?: number;
  /** Cloudflare said today's free Neurons are gone: our count was behind, so put it at the full amount. */
  usedUp?: boolean;
  ok: boolean;
}): Promise<void> {
  try {
    const ledger = await readAiLedger();
    const key = utcDay();
    const day = ledger.days[key] ?? emptyDay();
    const neurons =
      typeof entry.neurons === "number" && Number.isFinite(entry.neurons)
        ? entry.neurons
        : neuronsFor(entry.model, entry.inputTokens, entry.outputTokens);
    day.calls += 1;
    if (!entry.ok) day.failed += 1;
    day.neurons = Math.round((day.neurons + neurons) * 100) / 100;
    if (entry.usedUp) day.neurons = Math.max(day.neurons, AI_FREE_NEURONS);
    if (entry.usd) day.usd = Math.round(((day.usd ?? 0) + entry.usd) * 10_000) / 10_000;
    day.input += entry.inputTokens;
    day.output += entry.outputTokens;
    const f = day.by[entry.feature] ?? { calls: 0, neurons: 0 };
    f.calls += 1;
    f.neurons = Math.round((f.neurons + neurons) * 100) / 100;
    day.by[entry.feature] = f;
    ledger.days[key] = day;
    // Drop old days.
    const keep = Object.keys(ledger.days).sort().slice(-KEEP_DAYS);
    ledger.days = Object.fromEntries(keep.map((k) => [k, ledger.days[k]]));
    await getServiceSupabase()
      .from("app_settings")
      .upsert({ key: AI_USAGE_KEY, value: JSON.stringify(ledger), updated_at: new Date().toISOString() }, { onConflict: "key" });
  } catch (err) {
    console.error("AI usage not counted:", err instanceof Error ? err.message : err);
  }
}
