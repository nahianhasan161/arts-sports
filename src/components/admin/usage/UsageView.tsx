"use client";

import { useCallback, useEffect, useState } from "react";
import { Cloud, Gauge, RefreshCw, Sparkles } from "lucide-react";
import { useT } from "@/i18n/client";
import { toCredits } from "@/lib/ai/credits";
import { card } from "@/components/admin/pos/api";
import { Skeleton } from "@/components/ui/skeleton";

/**
 * "Free limits & usage" (admins): the AI writer's daily Neurons from our own
 * count, plus live Cloudflare free-plan numbers when the token can read
 * analytics. Data: GET /api/admin/usage.
 */

type Block<T> = ({ ok: true } & T) | { ok: false; error: string };

interface UsageData {
  now: string;
  ai: {
    provider: "cloudflare" | "anthropic" | null;
    providerLabel: string | null;
    cloudflareConfigured: boolean;
    model: string;
    knownRate: boolean;
    freeNeurons: number;
    dailyLimit: number;
    today: { calls: number; failed: number; neurons: number; usd?: number; by: Partial<Record<"seo" | "describe" | "dtf", { calls: number; neurons: number }>> };
    days: { date: string; neurons: number; calls: number }[];
    month: { neurons: number; calls: number };
    nextReset: string;
  };
  limits: {
    workerRequestsPerDay: number;
    workerCpuMs: number;
    r2StorageBytes: number;
    r2ClassAPerMonth: number;
    r2ClassBPerMonth: number;
  };
  cloudflare: {
    configured: boolean;
    workers?: Block<{ requests: number; errors: number; byWorker: { name: string; requests: number; cpuP50Ms: number | null; cpuP99Ms: number | null }[] }>;
    r2Storage?: Block<{ bytes: number; objects: number; byBucket: { name: string; bytes: number; objects: number }[] }>;
    r2Ops?: Block<{ classA: number; classB: number }>;
    aiAccount?: Block<{ neurons: number }>;
  };
}

function toneFor(pct: number) {
  if (pct >= 90) return "bg-red-500";
  if (pct >= 70) return "bg-amber-500";
  return "bg-primary";
}

function Meter({ used, limit }: { used: number; limit: number }) {
  const pct = limit > 0 ? Math.min(100, (used / limit) * 100) : 0;
  return (
    <div className="h-2.5 w-full rounded-full bg-surface-subtle overflow-hidden" role="meter" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
      <div className={`h-full rounded-full transition-all ${toneFor(pct)}`} style={{ width: `${Math.max(pct, used > 0 ? 1.5 : 0)}%` }} />
    </div>
  );
}

function bytes(n: number): string {
  if (n >= 1024 ** 3) return `${(n / 1024 ** 3).toFixed(2)} GB`;
  if (n >= 1024 ** 2) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  if (n >= 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${n} B`;
}

export default function UsageView() {
  const { t, locale } = useT();
  const [data, setData] = useState<UsageData | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const num = useCallback(
    (n: number, digits = 0) => new Intl.NumberFormat(locale === "bn" ? "bn-BD" : "en-US", { maximumFractionDigits: digits }).format(n),
    [locale],
  );

  /** Neurons as credits. */
  const credits = (neurons: number) => num(toCredits(neurons), 1);

  const fetchUsage = useCallback(
    () =>
      fetch("/api/admin/usage", { cache: "no-store" }).then(async (r) => {
        const body = await r.json();
        if (!r.ok) throw new Error(body.error ?? t("admin.usage.failed"));
        return body as UsageData;
      }),
    [t],
  );

  const apply = useCallback(
    (p: Promise<UsageData>) =>
      p
        .then((d) => {
          setData(d);
          setError("");
        })
        .catch((e) => setError(e instanceof Error ? e.message : t("admin.usage.failed")))
        .finally(() => setLoading(false)),
    [t],
  );

  useEffect(() => {
    void apply(fetchUsage());
  }, [apply, fetchUsage]);

  const load = () => {
    setLoading(true);
    void apply(fetchUsage());
  };

  const resetTime = data
    ? new Date(data.ai.nextReset).toLocaleTimeString(locale === "bn" ? "bn-BD" : "en-US", {
        timeZone: "Asia/Dhaka",
        hour: "numeric",
        minute: "2-digit",
      })
    : "";

  const notAvailable = (err: string) => <p className="text-xs text-text-muted">{t("admin.usage.notAvailable", { err })}</p>;

  return (
    <div className="space-y-4 max-w-4xl">
      <div className="flex flex-wrap items-center gap-3">
        <p className="text-sm text-text-muted flex-1 min-w-[240px]">{t("admin.usage.intro")}</p>
        <button
          type="button"
          onClick={load}
          disabled={loading}
          className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-border-light bg-surface-card text-sm font-semibold hover:bg-surface-subtle disabled:opacity-50"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          {t("admin.usage.refresh")}
        </button>
      </div>

      {error && <p className="text-sm text-red-600">{error}</p>}
      {!data && loading && (
        <div className="space-y-4">
          <Skeleton className="h-48 w-full" />
          <Skeleton className="h-64 w-full" />
        </div>
      )}

      {data && (
        <>
          {/* ---------- AI writer ---------- */}
          <section className={`${card} p-4 space-y-4`}>
            <div className="flex items-start gap-3">
              <Sparkles className="h-5 w-5 text-primary shrink-0 mt-0.5" />
              <div className="min-w-0">
                <h2 className="font-bold text-primary">{t("admin.usage.aiTitle")}</h2>
                <p className="text-xs text-text-muted mt-0.5">{t("admin.usage.aiUses")}</p>
                {data.ai.providerLabel && (
                  <p className="text-xs text-text-muted mt-0.5">{t("admin.usage.aiWith", { name: data.ai.providerLabel })}</p>
                )}
              </div>
            </div>

            {!data.ai.provider && <p className="text-sm text-amber-700 dark:text-amber-400">{t("admin.usage.aiOff")}</p>}
            {data.ai.provider === "anthropic" && <p className="text-sm text-amber-700 dark:text-amber-400">{t("admin.usage.aiClaude")}</p>}

            <div className="space-y-2">
              <div className="flex flex-wrap items-baseline gap-x-2">
                <span className="text-2xl font-bold tabular-nums text-on-surface">{credits(data.ai.today.neurons)}</span>
                <span className="text-sm text-text-muted">{t("admin.usage.ofFree", { n: credits(data.ai.freeNeurons) })}</span>
                <span className="ml-auto text-sm font-semibold text-on-surface">
                  {t("admin.usage.left", { n: credits(Math.max(0, data.ai.dailyLimit - data.ai.today.neurons)) })}
                </span>
              </div>
              <Meter used={data.ai.today.neurons} limit={data.ai.freeNeurons} />
              <p className="text-xs text-text-muted">
                {t("admin.usage.today")} · {t("admin.usage.calls", { n: num(data.ai.today.calls) })}
                {data.ai.today.failed > 0 && <> · {t("admin.usage.failedCalls", { n: num(data.ai.today.failed) })}</>} ·{" "}
                {t("admin.usage.resets", { time: resetTime })}
              </p>
              {(data.ai.today.usd ?? 0) > 0 && <p className="text-xs text-text-muted">{t("admin.usage.paidToday", { usd: (data.ai.today.usd ?? 0).toFixed(2) })}</p>}
            </div>

            {(data.ai.today.by.seo || data.ai.today.by.describe || data.ai.today.by.dtf) && (
              <dl className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-sm">
                {(["seo", "describe", "dtf"] as const).map((k) => {
                  const v = data.ai.today.by[k];
                  return (
                    <div key={k} className="rounded-lg bg-surface-subtle px-3 py-2">
                      <dt className="text-xs text-text-muted">{t(k === "seo" ? "admin.usage.bySeo" : k === "dtf" ? "admin.usage.byDtf" : "admin.usage.byDescribe")}</dt>
                      <dd className="font-semibold tabular-nums">
                        {credits(v?.neurons ?? 0)} · {t("admin.usage.calls", { n: num(v?.calls ?? 0) })}
                      </dd>
                    </div>
                  );
                })}
              </dl>
            )}

            <div>
              <p className="text-xs font-semibold text-on-surface mb-2">{t("admin.usage.last14")}</p>
              <div className="flex items-end gap-1 h-24" aria-label={t("admin.usage.last14")}>
                {data.ai.days.map((d) => {
                  const max = Math.max(data.ai.freeNeurons, ...data.ai.days.map((x) => x.neurons));
                  const h = max > 0 ? (d.neurons / max) * 100 : 0;
                  const pct = (d.neurons / data.ai.freeNeurons) * 100;
                  return (
                    <div key={d.date} className="flex-1 h-full flex flex-col justify-end" title={`${d.date}: ${credits(d.neurons)} · ${d.calls}`}>
                      <div className={`w-full rounded-t ${d.neurons > 0 ? toneFor(pct) : "bg-surface-subtle"}`} style={{ height: `${Math.max(h, 2)}%` }} />
                    </div>
                  );
                })}
              </div>
              <div className="flex justify-between text-[10px] text-text-muted mt-1 tabular-nums">
                <span>{data.ai.days[0]?.date.slice(5)}</span>
                <span>{data.ai.days[data.ai.days.length - 1]?.date.slice(5)}</span>
              </div>
            </div>

            <ul className="text-xs text-text-muted space-y-1 list-disc pl-4">
              <li>{t("admin.usage.month", { n: credits(data.ai.month.neurons), c: num(data.ai.month.calls) })}</li>
              <li>{t("admin.usage.perCall")}</li>
              <li>{t("admin.usage.stopAt", { n: credits(data.ai.dailyLimit) })}</li>
              {data.cloudflare.aiAccount?.ok && <li>{t("admin.usage.account", { n: credits(data.cloudflare.aiAccount.neurons) })}</li>}
              {!data.ai.knownRate && data.ai.cloudflareConfigured && <li>{t("admin.usage.estimate", { m: data.ai.model })}</li>}
            </ul>
          </section>

          {/* ---------- Cloudflare free plan ---------- */}
          <section className={`${card} p-4 space-y-4`}>
            <div className="flex items-start gap-3">
              <Cloud className="h-5 w-5 text-primary shrink-0 mt-0.5" />
              <h2 className="font-bold text-primary">{t("admin.usage.cfTitle")}</h2>
            </div>

            {!data.cloudflare.configured && <p className="text-sm text-text-muted">{t("admin.usage.cfOff")}</p>}

            {data.cloudflare.workers && (
              <div className="space-y-2">
                <p className="text-sm font-semibold text-on-surface">{t("admin.usage.workers")}</p>
                {data.cloudflare.workers.ok ? (
                  <>
                    <div className="flex items-baseline gap-2">
                      <span className="text-xl font-bold tabular-nums">{num(data.cloudflare.workers.requests)}</span>
                      <span className="text-sm text-text-muted">/ {num(data.limits.workerRequestsPerDay)}</span>
                    </div>
                    <Meter used={data.cloudflare.workers.requests} limit={data.limits.workerRequestsPerDay} />
                    <ul className="text-xs space-y-1">
                      {data.cloudflare.workers.byWorker.map((w) => (
                        <li key={w.name} className="flex flex-wrap justify-between gap-x-3">
                          <span className="font-mono">{w.name}</span>
                          <span className="tabular-nums text-text-muted">
                            {num(w.requests)}
                            {w.cpuP50Ms != null && w.cpuP99Ms != null && (
                              <>
                                {" · "}
                                <span className={w.cpuP99Ms > data.limits.workerCpuMs ? "text-red-600" : ""}>
                                  {t("admin.usage.cpu", { p50: num(w.cpuP50Ms, 1), p99: num(w.cpuP99Ms, 1) })}
                                </span>
                              </>
                            )}
                          </span>
                        </li>
                      ))}
                    </ul>
                    <p className="text-xs text-text-muted">{t("admin.usage.workersNote")}</p>
                  </>
                ) : (
                  notAvailable(data.cloudflare.workers.error)
                )}
              </div>
            )}

            {data.cloudflare.r2Storage && (
              <div className="space-y-2 border-t border-border-light pt-4">
                <p className="text-sm font-semibold text-on-surface">{t("admin.usage.r2Storage")}</p>
                {data.cloudflare.r2Storage.ok ? (
                  <>
                    <div className="flex items-baseline gap-2">
                      <span className="text-xl font-bold tabular-nums">{bytes(data.cloudflare.r2Storage.bytes)}</span>
                      <span className="text-sm text-text-muted">/ {bytes(data.limits.r2StorageBytes)}</span>
                      <span className="ml-auto text-xs text-text-muted">{t("admin.usage.objects", { n: num(data.cloudflare.r2Storage.objects) })}</span>
                    </div>
                    <Meter used={data.cloudflare.r2Storage.bytes} limit={data.limits.r2StorageBytes} />
                    <ul className="text-xs space-y-1">
                      {data.cloudflare.r2Storage.byBucket.map((b) => (
                        <li key={b.name} className="flex justify-between gap-3">
                          <span className="font-mono">{b.name}</span>
                          <span className="tabular-nums text-text-muted">
                            {bytes(b.bytes)} · {t("admin.usage.objects", { n: num(b.objects) })}
                          </span>
                        </li>
                      ))}
                    </ul>
                    <p className="text-xs text-text-muted">{t("admin.usage.r2StorageNote")}</p>
                  </>
                ) : (
                  notAvailable(data.cloudflare.r2Storage.error)
                )}
              </div>
            )}

            {data.cloudflare.r2Ops && (
              <div className="space-y-3 border-t border-border-light pt-4">
                {data.cloudflare.r2Ops.ok ? (
                  <>
                    {(
                      [
                        ["admin.usage.r2A", data.cloudflare.r2Ops.classA, data.limits.r2ClassAPerMonth],
                        ["admin.usage.r2B", data.cloudflare.r2Ops.classB, data.limits.r2ClassBPerMonth],
                      ] as const
                    ).map(([key, used, limit]) => (
                      <div key={key} className="space-y-1.5">
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                          <p className="text-sm font-semibold text-on-surface">{t(key)}</p>
                          <p className="text-sm tabular-nums">
                            <span className="font-bold">{num(used)}</span> <span className="text-text-muted">/ {num(limit)}</span>
                          </p>
                        </div>
                        <Meter used={used} limit={limit} />
                      </div>
                    ))}
                    <p className="text-xs text-text-muted">{t("admin.usage.r2OpsNote")}</p>
                  </>
                ) : (
                  notAvailable(data.cloudflare.r2Ops.error)
                )}
              </div>
            )}

            {data.cloudflare.configured && <p className="text-[11px] text-text-muted">{t("admin.usage.approx")}</p>}
          </section>

          {/* ---------- Other limits ---------- */}
          <section className={`${card} p-4 space-y-2`}>
            <div className="flex items-start gap-3">
              <Gauge className="h-5 w-5 text-primary shrink-0 mt-0.5" />
              <h2 className="font-bold text-primary">{t("admin.usage.otherTitle")}</h2>
            </div>
            <ul className="text-xs text-text-muted space-y-1 list-disc pl-4">
              <li>{t("admin.usage.supabase")}</li>
              <li>{t("admin.usage.staticPages")}</li>
            </ul>
          </section>
        </>
      )}
    </div>
  );
}
