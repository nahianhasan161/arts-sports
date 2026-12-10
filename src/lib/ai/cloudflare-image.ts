import "server-only";
import { AiLimitError, aiBinding, cloudflareAiConfig, isLimitMessage } from "./cloudflare";
import { AiFlaggedError, AiPictureError } from "./image-errors";
import { drawingNeurons, type Size } from "./image-models";
import type { DrawRequest } from "./draw";
import { neuronsUsedToday, recordAiCall } from "./usage";

/**
 * FLUX.2 [klein] on Workers AI: photo in, flat artwork out. Same free daily
 * Neurons, binding or REST, as the writer (cloudflare.ts). The reply is JSON
 * with a few MB of base64; it is handed on unread, because parsing it would
 * pass the free plan's 10 ms CPU. So the Neurons are worked out from the sizes.
 */
export async function drawOnCloudflare(req: DrawRequest, out: Size): Promise<ReadableStream<Uint8Array>> {
  const { accountId, token, dailyLimit } = cloudflareAiConfig();
  const model = req.model.model;
  const neurons = drawingNeurons(model, req.photos, out);
  if ((await neuronsUsedToday()) + neurons > dailyLimit) throw new AiLimitError();

  const form = new FormData();
  form.append("prompt", req.prompt);
  req.photos.forEach((p, i) => form.append(`input_image_${i}`, p.file, `photo-${i}.jpg`));
  form.append("width", String(out.width));
  form.append("height", String(out.height));

  const count = (ok: boolean, usedUp = false) =>
    recordAiCall({ feature: "dtf", model, inputTokens: 0, outputTokens: 0, neurons: ok ? neurons : 0, usedUp, ok });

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
    const msg = err instanceof Error ? err.message : String(err);
    await count(false, isLimitMessage(msg));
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
    await count(false, isLimitMessage(msg));
    if (res.status === 429 || isLimitMessage(msg)) throw new AiLimitError();
    console.error(`AI redraw refused (${res.status}):`, msg);
    if ([400, 413, 415, 422].includes(res.status)) throw new AiPictureError(msg);
    throw new Error(`Workers AI answered ${res.status}`);
  }
  await count(true);
  return res.body;
}
