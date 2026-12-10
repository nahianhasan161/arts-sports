import "server-only";
import { drawOnCloudflare } from "./cloudflare-image";
import { AiAccountError, AiBudgetError, AiFlaggedError, AiPictureError } from "./image-errors";
import { drawingSize, nearestShape, type ImageAiSettings, type ImageModel, type Size } from "./image-models";
import { providerKey } from "./image-settings";
import { readAiLedger, recordAiCall, utcDay } from "./usage";

export interface DrawRequest {
  model: ImageModel;
  prompt: string;
  /** JPEGs, the main photo first. */
  photos: ({ file: Blob } & Size)[];
  /** Width / height of the drawing to make. */
  ratio: number;
}

/** GPT Image can take two minutes on a detailed picture. */
const PAID_TIMEOUT_MS = 180_000;

const dataUri = async (file: Blob) => `data:image/jpeg;base64,${Buffer.from(await file.arrayBuffer()).toString("base64")}`;

/**
 * Photos in, one drawing out, from whichever model was picked. The provider's
 * JSON goes to the browser as it came (a few MB of base64 cannot be parsed in
 * the free plan's 10 ms CPU); `pictureFrom()` in lib/dtf/client.ts knows the shapes.
 *
 * The paid calls follow the providers' docs of 2026-12-11; they have not been run with a real key yet.
 */
export async function draw(req: DrawRequest, settings: ImageAiSettings): Promise<ReadableStream<Uint8Array>> {
  const { model } = req;
  const out = drawingSize(model.provider, req.ratio);
  if (model.provider === "cloudflare") return drawOnCloudflare(req, out);

  const spent = (await readAiLedger()).days[utcDay()]?.usd ?? 0;
  if (spent + model.usd > settings.dailyUsd + 1e-9) throw new AiBudgetError();

  const count = (ok: boolean) =>
    recordAiCall({ feature: "dtf", model: model.model, inputTokens: 0, outputTokens: 0, neurons: 0, usd: ok ? model.usd : 0, ok });

  let res: Response;
  try {
    res = await fetch(...(await paidCall(req, out)));
  } catch (err) {
    // It may have been drawn and billed before the connection broke: count the money.
    await count(true);
    throw err;
  }
  if (!res.ok || !res.body) {
    const msg = (await res.text().catch(() => "")).slice(0, 500);
    await count(false);
    console.error(`${model.provider} refused a drawing (${res.status}):`, msg);
    if (/moderation|safety|content[_ ]policy|nsfw|prohibited/i.test(msg)) throw new AiFlaggedError();
    if ([401, 402, 403, 429].includes(res.status) || /billing|quota|credit|balance/i.test(msg)) throw new AiAccountError();
    if ([400, 413, 415, 422].includes(res.status)) throw new AiPictureError(msg);
    throw new Error(`${model.provider} answered ${res.status}`);
  }
  await count(true);
  return res.body;
}

async function paidCall(req: DrawRequest, out: Size): Promise<[string, RequestInit]> {
  const { provider, model } = req.model;
  const signal = AbortSignal.timeout(PAID_TIMEOUT_MS);
  const json = (url: string, headers: Record<string, string>, body: unknown): [string, RequestInit] => [
    url,
    { method: "POST", headers: { ...headers, "Content-Type": "application/json" }, body: JSON.stringify(body), signal },
  ];

  if (provider === "openai") {
    const form = new FormData();
    form.append("model", model);
    form.append("prompt", req.prompt);
    req.photos.forEach((p, i) => form.append("image[]", p.file, `photo-${i}.jpg`));
    form.append("size", `${out.width}x${out.height}`);
    form.append("quality", "medium");
    form.append("output_format", "png");
    return ["https://api.openai.com/v1/images/edits", { method: "POST", headers: { Authorization: `Bearer ${providerKey("openai")}` }, body: form, signal }];
  }

  if (provider === "gemini") {
    const photos = await Promise.all(
      req.photos.map(async (p) => ({ type: "image", mime_type: "image/jpeg", data: Buffer.from(await p.file.arrayBuffer()).toString("base64") })),
    );
    return json(
      "https://generativelanguage.googleapis.com/v1beta/interactions",
      { "x-goog-api-key": providerKey("gemini"), "Api-Revision": "2026-05-20" },
      {
        model,
        input: [{ type: "text", text: req.prompt }, ...photos],
        response_format: { type: "image", mime_type: "image/jpeg", aspect_ratio: nearestShape(req.ratio), image_size: "2K" },
      },
    );
  }

  return json(
    `https://fal.run/${model}`,
    { Authorization: `Key ${providerKey("fal")}` },
    { prompt: req.prompt, image_urls: await Promise.all(req.photos.map((p) => dataUri(p.file))), image_size: out, num_images: 1, output_format: "png", sync_mode: true },
  );
}
