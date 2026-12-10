import "server-only";
import { cloudflareVisionJson } from "./cloudflare";
import { JERSEY_READ_PROMPT, parseJerseyRead, type JerseyRead } from "@/lib/dtf/jersey";

/**
 * Finds the pieces and logos in a jersey photo. Tried 2026-12-11 on one photo
 * with three free Workers AI models: Qwen's boxes were right, Llama 4 Scout's
 * and Mistral Small's were not. It answered in 20 to 53 s for 310 to 590 Neurons.
 */
const MODEL = "@cf/qwen/qwen3.8-27b";
export const JERSEY_READ_NEURONS = 600;

/** null = the answer could not be used. Throws AiLimitError at the daily limit. */
export async function readJersey(photo: string): Promise<JerseyRead | null> {
  const reply = await cloudflareVisionJson({
    feature: "dtf",
    model: MODEL,
    text: JERSEY_READ_PROMPT,
    photo,
    maxTokens: 5000,
    timeoutMs: 95_000,
    reserve: JERSEY_READ_NEURONS,
    input: { temperature: 0.1, reasoning_effort: "low" },
  });
  return reply ? parseJerseyRead(reply) : null;
}
