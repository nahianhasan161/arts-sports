import "server-only";
import { AiLimitError, aiBinding, cloudflareAiConfig, isLimitMessage } from "./cloudflare";
import { neuronsUsedToday, recordAiCall } from "./usage";
import { REDRAW_MODELS, redrawNeurons, patternPrompt, redrawPrompt, redrawSize, type RedrawMode, type RedrawQuality } from "@/lib/dtf/redraw";

/** The model would not take this picture (too big, unreadable, refused by its filter). */
export class AiPictureError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AiPictureError";
  }
}

/** Cloudflare's own filter stopped the drawing (seen with a national team's crest). Trying again does not help. */
export class AiFlaggedError extends Error {
  constructor() {
    super("The AI's filter does not allow this design.");
    this.name = "AiFlaggedError";
  }
}

/**
 * FLUX.2 [klein] on Workers AI: photo in, flat artwork out. Same free daily
 * Neurons, binding or REST, as the writer (cloudflare.ts). The reply is JSON
 * with a few MB of base64; it is handed on unread, because parsing it would
 * pass the free plan's 10 ms CPU. So the Neurons are worked out from the sizes.
 */
export async function redrawForPrint(req: {
  photo: Blob;
  width: number;
  height: number;
  key: string;
  mode: RedrawMode;
  /** Width / height of the drawing to make. */
  ratio: number;
  quality: RedrawQuality;
  notes: string;
}): Promise<ReadableStream<Uint8Array>> {
  const { accountId, token, dailyLimit } = cloudflareAiConfig();
  const model = REDRAW_MODELS[req.quality];
  const out = redrawSize(req.ratio, 1);
  const neurons = redrawNeurons(req.quality, req, out);
  if ((await neuronsUsedToday()) + neurons > dailyLimit) throw new AiLimitError();

  const form = new FormData();
  form.append("prompt", req.mode === "pattern" ? patternPrompt(req.notes) : redrawPrompt(req.key, req.notes));
  form.append("input_image_0", req.photo, "photo.jpg");
  form.append("width", String(out.width));
  form.append("height", String(out.height));

  const count = (ok: boolean) =>
    recordAiCall({ feature: "dtf", model, inputTokens: 0, outputTokens: 0, neurons: ok ? neurons : 0, ok });

  let res: Response;
  try {
    const ai = aiBinding();
    if (ai) {
      // A Response turns the form into bytes + its content type, which the binding asks for.
      const packed = new Response(form);
      const reply = await ai.run(
        model,
        { multipart: { body: packed.body, contentType: packed.headers.get("content-type") } },
        { returnRawResponse: true },
      );
      res = reply instanceof Response ? reply : Response.json(reply);
    } else {
      res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/${model}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: form,
        signal: AbortSignal.timeout(90_000),
      });
    }
  } catch (err) {
    await count(false);
    const msg = err instanceof Error ? err.message : String(err);
    if (isLimitMessage(msg)) throw new AiLimitError();
    throw err;
  }

  if (!res.ok || !res.body) {
    const msg = (await res.text().catch(() => "")).slice(0, 500);
    if (/\b3030\b|flagged/i.test(msg)) {
      // It is stopped after drawing, so count it as used.
      await count(true);
      throw new AiFlaggedError();
    }
    await count(false);
    if (res.status === 429 || isLimitMessage(msg)) throw new AiLimitError();
    console.error(`AI redraw refused (${res.status}):`, msg);
    if ([400, 413, 415, 422].includes(res.status)) throw new AiPictureError(msg);
    throw new Error(`Workers AI answered ${res.status}`);
  }
  await count(true);
  return res.body;
}
