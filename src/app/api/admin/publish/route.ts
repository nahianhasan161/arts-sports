import { NextResponse } from "next/server";
import { handleAdminError } from "@/lib/admin/auth";
import { requirePermission } from "@/lib/auth/permissions";

/**
 * "Publish site": the storefront is saved as files at deploy time
 * (scripts/static-snapshot.mjs, served by the guard Worker), so product and
 * content edits reach shoppers with the next deploy. This starts one.
 *
 * GET  /api/admin/publish → { ready, runs: [{ status, conclusion, created_at, url }] }
 * POST /api/admin/publish → { ok: true }  (GitHub Actions "Deploy" on the site's branch)
 *
 * Env (feature is off until set, see .env.example):
 *   GITHUB_PUBLISH_TOKEN  fine-grained token, this repo only, "Actions: read and write"
 *   GITHUB_PUBLISH_REPO   owner/name
 *   GITHUB_PUBLISH_REF    branch to deploy (default main)
 * A run already waiting is replaced by the newest press (workflow concurrency),
 * so pressing it several times costs one extra deploy at most.
 */
const WORKFLOW = "deploy.yml";

function config() {
  const token = process.env.GITHUB_PUBLISH_TOKEN?.trim();
  const repo = process.env.GITHUB_PUBLISH_REPO?.trim();
  const ref = process.env.GITHUB_PUBLISH_REF?.trim() || "main";
  return token && repo && /^[\w.-]+\/[\w.-]+$/.test(repo) ? { token, repo, ref } : null;
}

const gh = (token: string, path: string, init: RequestInit = {}) =>
  fetch(`https://api.github.com${path}`, {
    ...init,
    headers: {
      authorization: `Bearer ${token}`,
      accept: "application/vnd.github+json",
      "x-github-api-version": "2022-11-28",
      "user-agent": "arts-sports-admin",
      ...(init.headers ?? {}),
    },
  });

export async function GET() {
  try {
    await requirePermission("products.manage");
    const cfg = config();
    if (!cfg) return NextResponse.json({ ready: false, runs: [] });
    const res = await gh(cfg.token, `/repos/${cfg.repo}/actions/workflows/${WORKFLOW}/runs?branch=${encodeURIComponent(cfg.ref)}&per_page=3`);
    if (!res.ok) return NextResponse.json({ ready: true, runs: [], error: `GitHub ${res.status}` });
    const json = (await res.json()) as { workflow_runs?: { status: string; conclusion: string | null; created_at: string; html_url: string }[] };
    const runs = (json.workflow_runs ?? []).map((r) => ({ status: r.status, conclusion: r.conclusion, created_at: r.created_at, url: r.html_url }));
    return NextResponse.json({ ready: true, runs });
  } catch (error) {
    return handleAdminError(error);
  }
}

export async function POST() {
  try {
    await requirePermission("products.manage");
    const cfg = config();
    if (!cfg) return NextResponse.json({ error: "Publishing is not set up (GITHUB_PUBLISH_TOKEN / GITHUB_PUBLISH_REPO)." }, { status: 503 });
    const res = await gh(cfg.token, `/repos/${cfg.repo}/actions/workflows/${WORKFLOW}/dispatches`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ref: cfg.ref }),
    });
    if (res.status !== 204) {
      const text = await res.text().catch(() => "");
      return NextResponse.json({ error: `GitHub said ${res.status}: ${text.slice(0, 200)}` }, { status: 502 });
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    return handleAdminError(error);
  }
}
