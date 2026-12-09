import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { jsonSchemaOutputFormat } from "@anthropic-ai/sdk/helpers/json-schema";
import { cloudflareAiConfig, cloudflareJson } from "./cloudflare";
import type { AiFeature } from "./usage";

/**
 * Which AI writes product text (SEO, description from the photo):
 *   - Cloudflare Workers AI when CLOUDFLARE_AI_ACCOUNT_ID + CLOUDFLARE_AI_TOKEN are set (free daily allowance),
 *   - else Claude when ANTHROPIC_API_KEY is set,
 *   - else none (the site keeps its automatic text).
 * AI_PROVIDER=anthropic|cloudflare picks one when both are set.
 */
export type AiProvider = "cloudflare" | "anthropic";

export function aiProvider(): AiProvider | null {
  const cf = cloudflareAiConfig().configured;
  const claude = Boolean(process.env.ANTHROPIC_API_KEY?.trim());
  const wanted = process.env.AI_PROVIDER?.trim().toLowerCase();
  if (wanted === "anthropic" && claude) return "anthropic";
  if (wanted === "cloudflare" && cf) return "cloudflare";
  if (cf) return "cloudflare";
  if (claude) return "anthropic";
  return null;
}

export function aiProviderLabel(p: AiProvider | null = aiProvider()): string | null {
  if (p === "cloudflare") return `Cloudflare Workers AI (${cloudflareAiConfig().model})`;
  if (p === "anthropic") return `Claude (${CLAUDE_MODEL})`;
  return null;
}

const CLAUDE_MODEL = "claude-opus-5-5";

let claude: Anthropic | null = null;
function getClaude(): Anthropic {
  claude ??= new Anthropic({ timeout: 60_000, maxRetries: 1 });
  return claude;
}

async function claudeJson(req: AiJsonRequest, withImage: boolean): Promise<Record<string, unknown> | null> {
  const content: Anthropic.Beta.BetaContentBlockParam[] = [];
  if (withImage && req.imageUrl) content.push({ type: "image", source: { type: "url", url: req.imageUrl } });
  content.push({ type: "text", text: req.text });
  const response = await getClaude().beta.messages.parse({
    model: CLAUDE_MODEL,
    max_tokens: 4000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    system: req.system,
    // Copywriting from given facts, not reasoning.
    output_config: { effort: "low", format: jsonSchemaOutputFormat(req.schema as never) },
    messages: [{ role: "user", content }],
  });
  if (response.stop_reason === "refusal" || response.stop_reason === "max_tokens") return null;
  return (response.parsed_output as Record<string, unknown> | null) ?? null;
}

export interface AiJsonRequest {
  feature: AiFeature;
  system: string;
  text: string;
  /** Absolute URL of a photo the model should look at. */
  imageUrl?: string | null;
  /** JSON schema of the answer (object with properties). */
  schema: Record<string, unknown>;
  maxTokens?: number;
}

/**
 * One JSON answer from the configured AI, or null when it is off or the
 * answer was not usable. Throws AiLimitError (Cloudflare daily limit) so the
 * caller can say so; other failures are logged and give null.
 */
export async function aiJson(req: AiJsonRequest): Promise<Record<string, unknown> | null> {
  const provider = aiProvider();
  if (provider === "cloudflare") {
    try {
      return await cloudflareJson(req);
    } catch (err) {
      if (err instanceof Error && err.name === "AiLimitError") throw err;
      console.error(`AI (${req.feature}) failed:`, err instanceof Error ? err.message : err);
      return null;
    }
  }
  if (provider === "anthropic") {
    try {
      return await claudeJson(req, true);
    } catch (err) {
      // A photo Claude cannot fetch (local dev, private bucket) is a 400: try once with words only.
      if (err instanceof Anthropic.BadRequestError && req.imageUrl) {
        try {
          return await claudeJson(req, false);
        } catch (retryErr) {
          console.error(`AI (${req.feature}) failed:`, retryErr instanceof Error ? retryErr.message : retryErr);
          return null;
        }
      }
      console.error(`AI (${req.feature}) failed:`, err instanceof Error ? err.message : err);
      return null;
    }
  }
  return null;
}
