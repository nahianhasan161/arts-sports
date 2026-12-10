import { NextResponse } from "next/server";
import { handleAdminError } from "@/lib/admin/auth";
import { requirePermission } from "@/lib/auth/permissions";
import { AiLimitError, cloudflareAiConfig } from "@/lib/ai/cloudflare";
import { readJersey } from "@/lib/ai/jersey-reader";

/**
 * POST form { photo: JPEG, at most 1024 a side } -> JerseyRead: where the front,
 * back, sleeves, logos and letters are. Free AI only; takes up to a minute.
 */
export const dynamic = "force-dynamic";

const MAX_PHOTO_BYTES = 1_500_000;

export async function POST(request: Request) {
  try {
    await requirePermission("custom_orders.manage");
    if (!cloudflareAiConfig().configured) return NextResponse.json({ error: "The AI is off." }, { status: 503 });
    const form = await request.formData().catch(() => null);
    const photo = form?.get("photo");
    if (!(photo instanceof Blob) || photo.type !== "image/jpeg" || photo.size === 0 || photo.size > MAX_PHOTO_BYTES) {
      return NextResponse.json({ error: "Send one photo (JPEG)." }, { status: 400 });
    }
    try {
      const read = await readJersey(`data:image/jpeg;base64,${Buffer.from(await photo.arrayBuffer()).toString("base64")}`);
      return read ? NextResponse.json(read) : NextResponse.json({ error: "The AI could not read this photo." }, { status: 422 });
    } catch (err) {
      if (err instanceof AiLimitError) return NextResponse.json({ error: err.message }, { status: 429 });
      console.error("Jersey reading failed:", err instanceof Error ? err.message : err);
      return NextResponse.json({ error: "The AI did not answer. Try again in a minute." }, { status: 502 });
    }
  } catch (error) {
    return handleAdminError(error);
  }
}
