import { NextResponse } from "next/server";
import { handleAdminError } from "@/lib/admin/auth";
import { requirePermission } from "@/lib/auth/permissions";
import { startWorkflow, workflowRuns } from "@/lib/github-actions";

/**
 * "Publish site": the storefront is saved as files at deploy time
 * (scripts/static-snapshot.mjs, served by the guard Worker), so product and
 * content edits reach shoppers with the next deploy. This starts one.
 *
 * GET  /api/admin/publish → { ready, runs: [{ status, conclusion, created_at, url }] }
 * POST /api/admin/publish → { ok: true }  (GitHub Actions "Deploy" on the site's branch)
 *
 * Off until GITHUB_PUBLISH_* is set (lib/github-actions.ts).
 * A run already waiting is replaced by the newest press (workflow concurrency),
 * so pressing it several times costs one extra deploy at most.
 */
const WORKFLOW = "deploy.yml";

export async function GET() {
  try {
    await requirePermission("products.manage");
    return NextResponse.json(await workflowRuns(WORKFLOW));
  } catch (error) {
    return handleAdminError(error);
  }
}

export async function POST() {
  try {
    await requirePermission("products.manage");
    const failed = await startWorkflow(WORKFLOW);
    if (failed) return NextResponse.json({ error: failed.error }, { status: failed.status });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return handleAdminError(error);
  }
}
