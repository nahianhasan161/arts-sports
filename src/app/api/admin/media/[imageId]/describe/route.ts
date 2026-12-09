import { NextResponse } from "next/server";
import { handleAdminError, requireAdmin } from "@/lib/admin/auth";
import { getServerUrl } from "@/lib/config";
import { publicBaseUrl } from "@/lib/media/storage";
import { isAiSeoConfigured, writeImageAlt } from "@/lib/seo/ai-writer";
import { AiLimitError } from "@/lib/ai/cloudflare";

/**
 * POST { url, productName? } -> { alt }  AI alt text for one photo in the
 * library ("AI" next to Alt text). Not saved here: the panel saves it like
 * typed text. Only our own media URLs are fetched.
 */
function ownMedia(url: string): boolean {
  if (url.startsWith("/api/media/")) return true;
  const base = publicBaseUrl();
  if (base && url.startsWith(`${base}/`)) return true;
  const media = process.env.MEDIA_ORIGIN?.trim().replace(/\/+$/, "");
  if (media && url.startsWith(`${media}/`)) return true;
  const site = getServerUrl().replace(/\/+$/, "");
  return url.startsWith(`${site}/api/media/`);
}

export async function POST(request: Request) {
  try {
    await requireAdmin();
    if (!isAiSeoConfigured()) {
      return NextResponse.json(
        { error: "The AI writer is off. Set CLOUDFLARE_AI_ACCOUNT_ID + CLOUDFLARE_AI_TOKEN (or ANTHROPIC_API_KEY) to turn it on." },
        { status: 503 },
      );
    }
    const body = (await request.json().catch(() => ({}))) as { url?: unknown; productName?: unknown };
    const url = typeof body.url === "string" ? body.url.trim() : "";
    if (!url || !ownMedia(url)) return NextResponse.json({ error: "Not one of this shop's photos." }, { status: 400 });
    const name = typeof body.productName === "string" ? body.productName.slice(0, 200) : null;
    let alt: string | null;
    try {
      alt = await writeImageAlt(url, name);
    } catch (err) {
      if (err instanceof AiLimitError) return NextResponse.json({ error: err.message }, { status: 429 });
      throw err;
    }
    if (!alt) return NextResponse.json({ error: "The AI could not describe this photo. Try again, or type it." }, { status: 502 });
    return NextResponse.json({ alt });
  } catch (error) {
    return handleAdminError(error);
  }
}
