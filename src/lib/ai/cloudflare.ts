import "server-only";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { thumbUrl } from "@/lib/media/thumb";
import { AI_FREE_NEURONS, neuronsUsedToday, recordAiCall, type AiFeature } from "./usage";

/**
 * Cloudflare Workers AI, two ways:
 *   - the Worker's `AI` binding (wrangler.jsonc "ai"): on the live/dev site, no token needed;
 *   - the REST API (OpenAI-style chat endpoint) when CLOUDFLARE_AI_ACCOUNT_ID + CLOUDFLARE_AI_TOKEN
 *     are set: `next dev`, scripts. The token needs "Workers AI: Read" + "Workers AI: Edit";
 *     add "Account Analytics: Read" for the live Cloudflare numbers on the usage page.
 * Both take the same messages (photo = image_url content part with a data: URI; checked
 * against Llama 4 Scout 2026-12-09) and reply in the chat-completion shape.
 *
 * Every call is counted in Neurons (usage.ts). Calls stop for the day at
 * CLOUDFLARE_AI_DAILY_LIMIT (default: the 10,000 free Neurons), so the free
 * plan never sees an error and a paid plan never sees a bill.
 */

export const DEFAULT_CF_MODEL = "@cf/meta/llama-4-scout-17b-16e-instruct";
/** What one call usually costs (≈2k tokens in with a photo, 600 out): kept free before calling. */
const CALL_RESERVE = 120;

export class AiLimitError extends Error {
  constructor() {
    super("Today's free AI allowance is used up. It starts again at 6:00 AM Bangladesh time (00:00 UTC).");
    this.name = "AiLimitError";
  }
}

interface AiBinding {
  run(model: string, input: Record<string, unknown>, options?: { returnRawResponse?: boolean }): Promise<unknown>;
}

/** The Worker's Workers AI binding, or null (next dev, scripts, a Worker without it). */
export function aiBinding(): AiBinding | null {
  try {
    const ai = (getCloudflareContext().env as { AI?: AiBinding }).AI;
    return ai && typeof ai.run === "function" ? ai : null;
  } catch {
    return null;
  }
}

export function cloudflareAiConfig() {
  const accountId = process.env.CLOUDFLARE_AI_ACCOUNT_ID?.trim() ?? "";
  const token = process.env.CLOUDFLARE_AI_TOKEN?.trim() ?? "";
  const model = process.env.CLOUDFLARE_AI_MODEL?.trim() || DEFAULT_CF_MODEL;
  const limitRaw = Number(process.env.CLOUDFLARE_AI_DAILY_LIMIT);
  const dailyLimit = Number.isFinite(limitRaw) && limitRaw > 0 ? limitRaw : AI_FREE_NEURONS;
  const rest = Boolean(accountId && token);
  const binding = aiBinding() !== null;
  return { accountId, token, model, dailyLimit, rest, binding, configured: rest || binding };
}

export function isCloudflareAiConfigured(): boolean {
  return cloudflareAiConfig().configured;
}

/** The photo as a data: URI (the model gets the bytes, so private or local images work too). */
async function imageDataUri(url: string): Promise<string | null> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
    if (!res.ok) return null;
    const type = (res.headers.get("content-type") ?? "").split(";")[0].trim();
    if (!type.startsWith("image/")) return null;
    const bytes = await res.arrayBuffer();
    if (bytes.byteLength === 0 || bytes.byteLength > 3_000_000) return null;
    return `data:${type};base64,${Buffer.from(bytes).toString("base64")}`;
  } catch {
    return null;
  }
}

/** "Reply with JSON" text built from a JSON schema's properties. */
function jsonInstruction(schema: Record<string, unknown>): string {
  const props = (schema.properties ?? {}) as Record<string, { type?: string; description?: string }>;
  const lines = Object.entries(props).map(
    ([k, p]) => `- "${k}" (${p.type === "array" ? "array of strings" : (p.type ?? "string")}): ${p.description ?? ""}`,
  );
  return `\n\nReply with ONE JSON object and nothing else (no markdown, no notes). Keys:\n${lines.join("\n")}`;
}

/** The JSON object in a reply, even with ``` fences or a sentence around it. */
export function parseJsonReply(text: string): Record<string, unknown> | null {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const v = JSON.parse(text.slice(start, end + 1));
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

interface ChatReply {
  choices?: { message?: { content?: string | null } }[];
  /** Native Workers AI field; may already be the parsed JSON object. */
  response?: unknown;
  usage?: { prompt_tokens?: number; completion_tokens?: number; neurons?: number };
  errors?: { code?: number; message?: string }[];
}

class CfHttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export const isLimitMessage = (msg: string) => /neuron|allocation|quota|4006/i.test(msg);

async function viaRest(model: string, input: Record<string, unknown>, timeoutMs: number): Promise<ChatReply> {
  const { accountId, token } = cloudflareAiConfig();
  let res: Response;
  try {
    res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/v1/chat/completions`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model, ...input }),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    throw new CfHttpError(0, err instanceof Error ? err.message : "no connection");
  }
  const body = (await res.json().catch(() => ({}))) as ChatReply;
  if (!res.ok) throw new CfHttpError(res.status, body.errors?.map((e) => e.message).join("; ") || `HTTP ${res.status}`);
  return body;
}

async function viaBinding(ai: AiBinding, model: string, input: Record<string, unknown>): Promise<ChatReply> {
  try {
    return ((await ai.run(model, input)) ?? {}) as ChatReply;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    // The binding gives no HTTP status: treat it as a bad request (photo refused) unless it is the limit.
    throw new CfHttpError(isLimitMessage(msg) ? 429 : 400, msg);
  }
}

/** The answer text (or the already-parsed object) from either reply shape. */
function replyContent(body: ChatReply): string | Record<string, unknown> {
  const text = body.choices?.[0]?.message?.content;
  if (typeof text === "string" && text) return text;
  if (body.response && typeof body.response === "object") return body.response as Record<string, unknown>;
  return typeof body.response === "string" ? body.response : "";
}

async function chat(
  feature: AiFeature,
  messages: unknown[],
  maxTokens: number,
  approxInputChars: number,
  special: { model?: string; timeoutMs?: number; input?: Record<string, unknown> } = {},
): Promise<string | Record<string, unknown>> {
  const config = cloudflareAiConfig();
  const { rest } = config;
  const model = special.model ?? config.model;
  const binding = aiBinding();
  const input = { messages, max_tokens: maxTokens, temperature: 0.4, ...special.input };
  let body: ChatReply;
  try {
    body = binding ? await viaBinding(binding, model, input) : rest ? await viaRest(model, input, special.timeoutMs ?? 60_000) : {};
  } catch (err) {
    // A refused call costs nothing but is still worth seeing on the usage page.
    const usedUp = err instanceof Error && isLimitMessage(err.message);
    await recordAiCall({ feature, model, inputTokens: 0, outputTokens: 0, usedUp, ok: false });
    if (usedUp) throw new AiLimitError();
    throw err;
  }
  const content = replyContent(body);
  const length = typeof content === "string" ? content.length : JSON.stringify(content).length;
  // Count what the reply says it used (Cloudflare includes the Neurons); guess from length if it says nothing.
  const inputTokens = body.usage?.prompt_tokens ?? Math.ceil(approxInputChars / 3);
  const outputTokens = body.usage?.completion_tokens ?? Math.ceil(length / 3);
  await recordAiCall({ feature, model, inputTokens, outputTokens, neurons: body.usage?.neurons, ok: length > 0 });
  return content;
}

/**
 * One JSON answer from Workers AI. With a photo the model looks at it; if the
 * model or the photo is refused (400/413/415/422), it is asked again with words only.
 * Null when the answer is not usable. Throws AiLimitError at the daily limit.
 */
export async function cloudflareJson(req: {
  feature: AiFeature;
  system: string;
  text: string;
  imageUrl?: string | null;
  schema: Record<string, unknown>;
  maxTokens?: number;
}): Promise<Record<string, unknown> | null> {
  const { dailyLimit } = cloudflareAiConfig();
  if ((await neuronsUsedToday()) + CALL_RESERVE > dailyLimit) throw new AiLimitError();

  const system = req.system + jsonInstruction(req.schema);
  const maxTokens = req.maxTokens ?? 1500;
  const chars = system.length + req.text.length;
  // The small grid copy is plenty for the model and costs fewer tokens; old photos may not have one.
  const thumb = req.imageUrl ? thumbUrl(req.imageUrl) : "";
  const image = req.imageUrl
    ? ((thumb && thumb !== req.imageUrl ? await imageDataUri(thumb) : null) ?? (await imageDataUri(req.imageUrl)))
    : null;

  const ask = (withImage: boolean) =>
    chat(
      req.feature,
      [
        { role: "system", content: system },
        {
          role: "user",
          content:
            withImage && image
              ? [
                  { type: "text", text: req.text },
                  { type: "image_url", image_url: { url: image } },
                ]
              : req.text,
        },
      ],
      maxTokens,
      chars,
    );

  let reply: string | Record<string, unknown>;
  try {
    reply = await ask(true);
  } catch (err) {
    if (err instanceof CfHttpError && image && [400, 413, 415, 422].includes(err.status)) {
      reply = await ask(false);
    } else {
      throw err;
    }
  }
  return typeof reply === "string" ? parseJsonReply(reply) : reply;
}

/**
 * One question about one photo to a named vision model (the jersey reader).
 * `photo` is a data: URI. Null when the answer is not JSON. Throws AiLimitError.
 */
export async function cloudflareVisionJson(req: {
  feature: AiFeature;
  model: string;
  text: string;
  photo: string;
  maxTokens: number;
  timeoutMs: number;
  /** Neurons that must be left before asking. */
  reserve: number;
  input?: Record<string, unknown>;
}): Promise<Record<string, unknown> | null> {
  const { dailyLimit } = cloudflareAiConfig();
  if ((await neuronsUsedToday()) + req.reserve > dailyLimit) throw new AiLimitError();
  const content = [
    { type: "text", text: req.text },
    { type: "image_url", image_url: { url: req.photo } },
  ];
  const reply = await chat(req.feature, [{ role: "user", content }], req.maxTokens, req.text.length + 3000, { model: req.model, timeoutMs: req.timeoutMs, input: req.input });
  return typeof reply === "string" ? parseJsonReply(reply) : reply;
}
