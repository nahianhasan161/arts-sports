import { NextResponse } from "next/server";
import { handleAdminError } from "@/lib/admin/auth";
import { requirePermission } from "@/lib/auth/permissions";
import { AiLimitError, cloudflareAiConfig } from "@/lib/ai/cloudflare";
import { AiFlaggedError, AiPictureError, redrawForPrint } from "@/lib/ai/cloudflare-image";
import { neuronsUsedToday } from "@/lib/ai/usage";
import { KEY_COLOURS } from "@/lib/dtf/pixels";
import { redrawNeurons, redrawSize, type RedrawMode, type RedrawQuality } from "@/lib/dtf/redraw";

/**
 * The AI step of the DTF print-file maker (/admin/{online,offline}/dtf).
 *   GET  -> { on, left, cost }: is the free AI on, Neurons left today, usual cost per picture
 *   POST form { photo (JPEG, already shrunk by the browser), width, height, key, quality, notes, mode, ratio }
 *        mode "pattern" = the jersey's fabric design without logos, drawn in `ratio` (piece width / height)
 *        -> the model's JSON as it came ({ image } or { result: { image } }, base64)
 * Nothing is stored: the browser cuts out the background and makes the print file.
 */
export const dynamic = "force-dynamic";

const MAX_PHOTO_BYTES = 3_000_000;

export async function GET() {
  try {
    await requirePermission("custom_orders.manage");
    const { configured, dailyLimit } = cloudflareAiConfig();
    const input = { width: 1024, height: 1024 };
    const out = redrawSize(1, 1);
    return NextResponse.json({
      on: configured,
      left: configured ? Math.max(0, Math.floor(dailyLimit - (await neuronsUsedToday()))) : 0,
      cost: { fast: redrawNeurons("fast", input, out), best: redrawNeurons("best", input, out) },
    });
  } catch (error) {
    return handleAdminError(error);
  }
}

const side = (v: FormDataEntryValue | null) => {
  const n = Number(v);
  return Number.isInteger(n) && n >= 16 && n <= 1024 ? n : null;
};

export async function POST(request: Request) {
  try {
    await requirePermission("custom_orders.manage");
    if (!cloudflareAiConfig().configured) {
      return NextResponse.json({ error: "The AI is off. Set CLOUDFLARE_AI_ACCOUNT_ID + CLOUDFLARE_AI_TOKEN to turn it on." }, { status: 503 });
    }
    const form = await request.formData().catch(() => null);
    const photo = form?.get("photo");
    const width = side(form?.get("width") ?? null);
    const height = side(form?.get("height") ?? null);
    const key = String(form?.get("key") ?? "");
    const quality: RedrawQuality = form?.get("quality") === "best" ? "best" : "fast";
    const mode: RedrawMode = form?.get("mode") === "pattern" ? "pattern" : "print";
    const asked = Number(form?.get("ratio"));
    const notes = String(form?.get("notes") ?? "").slice(0, 300);
    if (!(photo instanceof Blob) || photo.type !== "image/jpeg" || photo.size === 0 || photo.size > MAX_PHOTO_BYTES || !width || !height) {
      return NextResponse.json({ error: "Send one photo (JPEG)." }, { status: 400 });
    }
    if (!KEY_COLOURS.some((k) => k.name === key)) return NextResponse.json({ error: "Unknown background colour." }, { status: 400 });
    try {
      const ratio = mode === "pattern" && asked >= 0.25 && asked <= 4 ? asked : width / height;
      const body = await redrawForPrint({ photo, width, height, key, quality, notes, mode, ratio });
      return new Response(body, { headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
    } catch (err) {
      if (err instanceof AiLimitError) return NextResponse.json({ error: err.message }, { status: 429 });
      if (err instanceof AiFlaggedError) return NextResponse.json({ error: err.message }, { status: 451 });
      if (err instanceof AiPictureError) return NextResponse.json({ error: "The AI could not use this photo." }, { status: 422 });
      console.error("DTF redraw failed:", err instanceof Error ? err.message : err);
      return NextResponse.json({ error: "The AI did not answer. Try again in a minute." }, { status: 502 });
    }
  } catch (error) {
    return handleAdminError(error);
  }
}
