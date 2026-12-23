import { NextRequest, NextResponse } from "next/server";
import { handleAdminError } from "@/lib/admin/auth";
import { requirePermission } from "@/lib/auth/permissions";
import { BACKUP_KEY, backupBucket } from "@/lib/backup/bucket";
import { startWorkflow, workflowRuns } from "@/lib/github-actions";

/**
 * Database backups (made by .github/workflows/backup.yml, docs/backup.md).
 *
 * GET  /api/admin/backups             → { ready, files: [{ key, size, at }], runs }
 * GET  /api/admin/backups?file=<key>  → the encrypted file
 * POST /api/admin/backups             → starts one now
 *
 * There is no restore here on purpose: it would wipe newer sales.
 */
const WORKFLOW = "backup.yml";

export async function GET(request: NextRequest) {
  try {
    await requirePermission("settings.manage");
    const bucket = backupBucket();
    const key = request.nextUrl.searchParams.get("file");
    if (key !== null) {
      const file = bucket && BACKUP_KEY.test(key) ? await bucket.get(key) : null;
      if (!file) return NextResponse.json({ error: "No such backup." }, { status: 404 });
      return new Response(file.body, {
        headers: {
          "content-type": "application/octet-stream",
          "content-length": String(file.size),
          "content-disposition": `attachment; filename="arts-sports-${key.split("/")[1]}"`,
          "cache-control": "private, no-store",
        },
      });
    }
    if (!bucket) return NextResponse.json({ ready: false, files: [], runs: [] });
    const [daily, monthly, github] = await Promise.all([
      bucket.list({ prefix: "daily/" }),
      bucket.list({ prefix: "monthly/" }),
      workflowRuns(WORKFLOW).catch(() => ({ runs: [] })),
    ]);
    const files = [...daily.objects, ...monthly.objects]
      .filter((o) => BACKUP_KEY.test(o.key))
      .map((o) => ({ key: o.key, size: o.size, at: new Date(o.uploaded).toISOString() }))
      .sort((a, b) => b.at.localeCompare(a.at));
    return NextResponse.json({ ready: true, files, runs: github.runs });
  } catch (error) {
    return handleAdminError(error);
  }
}

export async function POST() {
  try {
    await requirePermission("settings.manage");
    const failed = await startWorkflow(WORKFLOW);
    if (failed) return NextResponse.json({ error: failed.error }, { status: failed.status });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return handleAdminError(error);
  }
}
