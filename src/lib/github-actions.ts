import "server-only";

/**
 * Starts and looks up this repo's GitHub Actions workflows ("Publish site",
 * "Back up now"). Env (off until set, see .env.example):
 *   GITHUB_PUBLISH_TOKEN  fine-grained token, this repo only, "Actions: read and write"
 *   GITHUB_PUBLISH_REPO   owner/name
 *   GITHUB_PUBLISH_REF    branch to run on (default main)
 */
export type WorkflowRun = { status: string; conclusion: string | null; created_at: string; url: string };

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

export async function workflowRuns(workflow: string): Promise<{ ready: boolean; runs: WorkflowRun[]; error?: string }> {
  const cfg = config();
  if (!cfg) return { ready: false, runs: [] };
  const res = await gh(cfg.token, `/repos/${cfg.repo}/actions/workflows/${workflow}/runs?branch=${encodeURIComponent(cfg.ref)}&per_page=3`);
  if (!res.ok) return { ready: true, runs: [], error: `GitHub ${res.status}` };
  const json = (await res.json()) as { workflow_runs?: { status: string; conclusion: string | null; created_at: string; html_url: string }[] };
  return { ready: true, runs: (json.workflow_runs ?? []).map((r) => ({ status: r.status, conclusion: r.conclusion, created_at: r.created_at, url: r.html_url })) };
}

/** null when started, else what went wrong. */
export async function startWorkflow(workflow: string): Promise<{ error: string; status: number } | null> {
  const cfg = config();
  if (!cfg) return { error: "Not set up (GITHUB_PUBLISH_TOKEN / GITHUB_PUBLISH_REPO).", status: 503 };
  const res = await gh(cfg.token, `/repos/${cfg.repo}/actions/workflows/${workflow}/dispatches`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ref: cfg.ref }),
  });
  if (res.status === 204) return null;
  const text = await res.text().catch(() => "");
  return { error: `GitHub said ${res.status}: ${text.slice(0, 200)}`, status: 502 };
}
