import "server-only";
import { cloudflareAiConfig } from "@/lib/ai/cloudflare";

/**
 * Live Cloudflare free-plan usage for the admin "Free limits & usage" page,
 * from the GraphQL Analytics API (api.cloudflare.com/client/v4/graphql).
 * Uses the Workers AI token (CLOUDFLARE_AI_*); it needs "Account Analytics:
 * Read" as well. Each block is asked for on its own, so one that fails (no
 * permission, dataset not on the account) only hides that block.
 *
 * Analytics are sampled: Cloudflare says not to treat them as the billing
 * count, so the page shows them as "about".
 */

export const FREE_LIMITS = {
  workerRequestsPerDay: 100_000,
  workerCpuMs: 10,
  r2StorageBytes: 10 * 1024 ** 3,
  r2ClassAPerMonth: 1_000_000,
  r2ClassBPerMonth: 10_000_000,
} as const;

// R2 operation classes (developers.cloudflare.com/r2/pricing). Deletes are free.
const CLASS_A = new Set([
  "ListBuckets", "PutBucket", "ListObjects", "PutObject", "CopyObject", "CompleteMultipartUpload",
  "CreateMultipartUpload", "ListMultipartUploads", "UploadPart", "UploadPartCopy", "ListParts",
  "PutBucketEncryption", "PutBucketCors", "PutBucketLifecycleConfiguration", "LifecycleStorageTierTransition",
]);
const CLASS_B = new Set([
  "HeadBucket", "HeadObject", "GetObject", "UsageSummary", "GetBucketEncryption", "GetBucketLocation",
  "GetBucketCors", "GetBucketLifecycleConfiguration",
]);

type Block<T> = ({ ok: true } & T) | { ok: false; error: string };

export interface CloudflareUsage {
  configured: boolean;
  workers?: Block<{ requests: number; errors: number; byWorker: { name: string; requests: number; cpuP50Ms: number | null; cpuP99Ms: number | null }[] }>;
  r2Storage?: Block<{ bytes: number; objects: number; byBucket: { name: string; bytes: number; objects: number }[] }>;
  r2Ops?: Block<{ classA: number; classB: number }>;
  aiAccount?: Block<{ neurons: number }>;
}

async function gql<T>(query: string, variables: Record<string, unknown>): Promise<T> {
  const { token } = cloudflareAiConfig();
  const res = await fetch("https://api.cloudflare.com/client/v4/graphql", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ query, variables }),
    signal: AbortSignal.timeout(15_000),
  });
  const body = (await res.json().catch(() => ({}))) as { data?: T; errors?: { message?: string }[] | null };
  if (!res.ok || body.errors?.length) {
    throw new Error(body.errors?.map((e) => e.message).join("; ") || `HTTP ${res.status}`);
  }
  if (!body.data) throw new Error("no data");
  return body.data;
}

type Accounts<K extends string, R> = { viewer: { accounts: Record<K, R[]>[] } };

function rows<K extends string, R>(data: Accounts<K, R>, key: K): R[] {
  return data.viewer.accounts[0]?.[key] ?? [];
}

async function block<T>(run: () => Promise<T>): Promise<Block<T>> {
  try {
    return { ok: true, ...(await run()) };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message.slice(0, 200) : "failed" };
  }
}

export async function getCloudflareUsage(now = new Date()): Promise<CloudflareUsage> {
  // Analytics need the REST token; the Worker's AI binding cannot read them.
  const { accountId, rest } = cloudflareAiConfig();
  if (!rest) return { configured: false };

  const dayStart = `${now.toISOString().slice(0, 10)}T00:00:00Z`;
  const monthStart = `${now.toISOString().slice(0, 7)}-01T00:00:00Z`;
  const until = now.toISOString();
  const yesterday = new Date(now.getTime() - 26 * 3600_000).toISOString();
  const vars = { accountTag: accountId, until };

  const [workers, r2Storage, r2Ops, aiAccount] = await Promise.all([
    block(async () => {
      type W = { sum: { requests: number; errors: number }; quantiles?: { cpuTimeP50?: number; cpuTimeP99?: number }; dimensions: { scriptName: string } };
      const data = await gql<Accounts<"workersInvocationsAdaptive", W>>(
        `query ($accountTag: string!, $since: Time!, $until: Time!) {
          viewer { accounts(filter: { accountTag: $accountTag }) {
            workersInvocationsAdaptive(limit: 100, filter: { datetime_geq: $since, datetime_leq: $until }) {
              sum { requests errors }
              quantiles { cpuTimeP50 cpuTimeP99 }
              dimensions { scriptName }
            }
          } }
        }`,
        { ...vars, since: dayStart },
      );
      const list = rows(data, "workersInvocationsAdaptive");
      // One row per Worker (and status); add them up per Worker.
      const by = new Map<string, { name: string; requests: number; cpuP50Ms: number | null; cpuP99Ms: number | null }>();
      for (const r of list) {
        const cur = by.get(r.dimensions.scriptName) ?? { name: r.dimensions.scriptName, requests: 0, cpuP50Ms: null, cpuP99Ms: null };
        cur.requests += r.sum.requests;
        // CPU time comes in microseconds.
        if (r.quantiles?.cpuTimeP50 != null) cur.cpuP50Ms = Math.max(cur.cpuP50Ms ?? 0, r.quantiles.cpuTimeP50 / 1000);
        if (r.quantiles?.cpuTimeP99 != null) cur.cpuP99Ms = Math.max(cur.cpuP99Ms ?? 0, r.quantiles.cpuTimeP99 / 1000);
        by.set(cur.name, cur);
      }
      return {
        requests: list.reduce((n, r) => n + r.sum.requests, 0),
        errors: list.reduce((n, r) => n + r.sum.errors, 0),
        byWorker: [...by.values()].sort((a, b) => b.requests - a.requests),
      };
    }),
    block(async () => {
      type S = { max: { payloadSize: number; metadataSize: number; objectCount: number }; dimensions: { bucketName: string } };
      const data = await gql<Accounts<"r2StorageAdaptiveGroups", S>>(
        `query ($accountTag: string!, $since: Time!, $until: Time!) {
          viewer { accounts(filter: { accountTag: $accountTag }) {
            r2StorageAdaptiveGroups(limit: 100, filter: { datetime_geq: $since, datetime_leq: $until }) {
              max { payloadSize metadataSize objectCount }
              dimensions { bucketName }
            }
          } }
        }`,
        { ...vars, since: yesterday },
      );
      const byBucket = rows(data, "r2StorageAdaptiveGroups")
        .map((r) => ({ name: r.dimensions.bucketName, bytes: r.max.payloadSize + r.max.metadataSize, objects: r.max.objectCount }))
        .sort((a, b) => b.bytes - a.bytes);
      return {
        bytes: byBucket.reduce((n, b) => n + b.bytes, 0),
        objects: byBucket.reduce((n, b) => n + b.objects, 0),
        byBucket,
      };
    }),
    block(async () => {
      type O = { sum: { requests: number }; dimensions: { actionType: string } };
      const data = await gql<Accounts<"r2OperationsAdaptiveGroups", O>>(
        `query ($accountTag: string!, $since: Time!, $until: Time!) {
          viewer { accounts(filter: { accountTag: $accountTag }) {
            r2OperationsAdaptiveGroups(limit: 1000, filter: { datetime_geq: $since, datetime_leq: $until }) {
              sum { requests }
              dimensions { actionType }
            }
          } }
        }`,
        { ...vars, since: monthStart },
      );
      let classA = 0;
      let classB = 0;
      for (const r of rows(data, "r2OperationsAdaptiveGroups")) {
        if (CLASS_A.has(r.dimensions.actionType)) classA += r.sum.requests;
        else if (CLASS_B.has(r.dimensions.actionType)) classB += r.sum.requests;
      }
      return { classA, classB };
    }),
    // Account-wide Workers AI Neurons (also counts calls made outside this site).
    // Dataset name not in Cloudflare's public docs; when it is refused the page
    // shows only our own count, which is exact for this site's calls.
    block(async () => {
      type A = { sum: { totalNeurons: number } };
      const data = await gql<Accounts<"aiInferenceAdaptiveGroups", A>>(
        `query ($accountTag: string!, $since: Time!, $until: Time!) {
          viewer { accounts(filter: { accountTag: $accountTag }) {
            aiInferenceAdaptiveGroups(limit: 1, filter: { datetime_geq: $since, datetime_leq: $until }) {
              sum { totalNeurons }
            }
          } }
        }`,
        { ...vars, since: dayStart },
      );
      return { neurons: rows(data, "aiInferenceAdaptiveGroups").reduce((n, r) => n + (r.sum.totalNeurons ?? 0), 0) };
    }),
  ]);

  return { configured: true, workers, r2Storage, r2Ops, aiAccount };
}
