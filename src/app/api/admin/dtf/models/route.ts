import { NextResponse } from "next/server";
import { handleAdminError, requireAdmin } from "@/lib/admin/auth";
import { requirePermission } from "@/lib/auth/permissions";
import { imageAiInfo, saveImageAi } from "@/lib/ai/image-settings";
import { normalizeImageAi } from "@/lib/ai/image-models";

/**
 * Image AI models of the print-file maker.
 *   GET -> ImageAiInfo: the models, which can be used, what is left today
 *   PUT ImageAiSettings -> saved, then the same answer. Admins only: it decides what may cost money.
 * The providers' keys are env only and are never sent here or back.
 */
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await requirePermission("custom_orders.manage");
    return NextResponse.json(await imageAiInfo());
  } catch (error) {
    return handleAdminError(error);
  }
}

export async function PUT(request: Request) {
  try {
    const { user } = await requireAdmin();
    const body: unknown = await request.json().catch(() => null);
    if (!body || typeof body !== "object") return NextResponse.json({ error: "Send the settings." }, { status: 400 });
    await saveImageAi(user, normalizeImageAi(body));
    return NextResponse.json(await imageAiInfo());
  } catch (error) {
    return handleAdminError(error);
  }
}
