import { NextResponse } from "next/server";
import { handleAdminError } from "@/lib/admin/auth";
import { requirePermission } from "@/lib/auth/permissions";
import { AiLimitError } from "@/lib/ai/cloudflare";
import { draw, type DrawRequest } from "@/lib/ai/draw";
import { AiAccountError, AiBudgetError, AiFlaggedError, AiPictureError } from "@/lib/ai/image-errors";
import { findModel, loadImageAi, modelReady } from "@/lib/ai/image-settings";
import { KEY_COLOURS } from "@/lib/dtf/pixels";
import { piecePrompt, redrawPrompt, type PieceFrom } from "@/lib/dtf/redraw";

/**
 * The AI step of the print-file maker (/admin/{online,offline}/dtf).
 *   POST form { model, mode, notes, photo + width + height, style + styleWidth + styleHeight (optional), ... }
 *     mode "print": + key = the plain background colour to draw on
 *     mode "piece": + ratio (piece width / height), from, sleeve, logos (see PieceWish)
 *     Pictures are JPEGs, already shrunk by the browser.
 *     -> the provider's JSON as it came; the browser finds the picture in it
 *   Errors: 402 daily spending stop, 424 provider key/credit, 429 free allowance used up, 451 filter, 422 photo refused, 503 off
 * Nothing is stored: the browser cuts out the background and makes the print file.
 * The models and what is left today: api/admin/dtf/models.
 */
export const dynamic = "force-dynamic";

const MAX_PHOTO_BYTES = 3_000_000;

function picture(form: FormData, name: "photo" | "style"): DrawRequest["photos"][number] | null {
  const file = form.get(name);
  const side = (v: FormDataEntryValue | null) => {
    const n = Number(v);
    return Number.isInteger(n) && n >= 16 && n <= 1024 ? n : null;
  };
  const width = side(form.get(name === "photo" ? "width" : "styleWidth"));
  const height = side(form.get(name === "photo" ? "height" : "styleHeight"));
  if (!(file instanceof Blob) || file.type !== "image/jpeg" || file.size === 0 || file.size > MAX_PHOTO_BYTES || !width || !height) return null;
  return { file, width, height };
}

export async function POST(request: Request) {
  try {
    await requirePermission("custom_orders.manage");
    const form = await request.formData().catch(() => null);
    if (!form) return NextResponse.json({ error: "Send a form." }, { status: 400 });
    const photo = picture(form, "photo");
    if (!photo) return NextResponse.json({ error: "Send one photo (JPEG)." }, { status: 400 });
    const notes = String(form.get("notes") ?? "").slice(0, 300);

    const photos = [photo];
    let ratio = photo.width / photo.height;
    let prompt: string;
    if (form.get("mode") === "piece") {
      const asked = Number(form.get("ratio"));
      if (!(asked >= 0.25 && asked <= 4)) return NextResponse.json({ error: "Wrong piece shape." }, { status: 400 });
      ratio = asked;
      const from: PieceFrom = form.get("from") === "match" ? "match" : form.has("style") ? "both" : "photo";
      if (from === "both") {
        const style = picture(form, "style");
        if (!style) return NextResponse.json({ error: "Send the finished piece as a JPEG." }, { status: 400 });
        photos.push(style);
      }
      prompt = piecePrompt({ from, sleeve: form.get("sleeve") === "1", logos: form.get("logos") === "1" }, notes);
    } else {
      const key = String(form.get("key") ?? "");
      if (!KEY_COLOURS.some((k) => k.name === key)) return NextResponse.json({ error: "Unknown background colour." }, { status: 400 });
      prompt = redrawPrompt(key, notes);
    }

    const settings = await loadImageAi();
    const model = findModel(settings, String(form.get("model") ?? ""));
    if (!model) return NextResponse.json({ error: "Unknown AI model." }, { status: 400 });
    if (!modelReady(model)) return NextResponse.json({ error: "This AI model is off: its key is not set on the server." }, { status: 503 });

    try {
      const body = await draw({ model, prompt, photos, ratio }, settings);
      return new Response(body, { headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
    } catch (err) {
      const status =
        err instanceof AiLimitError ? 429
        : err instanceof AiBudgetError ? 402
        : err instanceof AiAccountError ? 424
        : err instanceof AiFlaggedError ? 451
        : err instanceof AiPictureError ? 422
        : 502;
      if (status === 502) console.error("DTF redraw failed:", err instanceof Error ? err.message : err);
      const error = status === 502 ? "The AI did not answer. Try again in a minute." : status === 422 ? "The AI could not use this photo." : (err as Error).message;
      return NextResponse.json({ error }, { status });
    }
  } catch (error) {
    return handleAdminError(error);
  }
}
