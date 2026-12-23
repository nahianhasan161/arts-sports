"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, DatabaseBackup, Download, ExternalLink, Loader2, TriangleAlert, XCircle } from "lucide-react";
import { useT } from "@/i18n/client";
import { api, btnGhost, btnPrimary, card } from "@/components/admin/pos/api";
import { Skeleton } from "@/components/ui/skeleton";
import { useBackups, type BackupFile } from "./use-backups";

/** Admin → Backup. Downloads are for the owner only. Opening and restoring a file: docs/backup.md. */
export function BackupsView() {
  const { t, locale } = useT();
  const { data, error, load } = useBackups();
  // Time of the run seen before the press, until a newer one shows up.
  const [waitingAfter, setWaitingAfter] = useState<string | null>(null);
  const [startError, setStartError] = useState<string | null>(null);

  const run = data?.runs[0];
  const waiting = waitingAfter !== null && (run?.created_at ?? "") === waitingAfter;
  const running = waiting || (run && run.status !== "completed");
  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => void load(), 15000);
    return () => clearInterval(id);
  }, [running, load]);

  const start = async () => {
    setStartError(null);
    setWaitingAfter(run?.created_at ?? "");
    const res = await api("/api/admin/backups", {});
    if (!res.ok) {
      setWaitingAfter(null);
      setStartError(res.error);
    }
  };

  const when = (iso: string) => {
    const part = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(locale === "bn" ? "bn-BD" : "en-GB", { ...o, timeZone: "Asia/Dhaka" }).format(new Date(iso));
    return `${part({ day: "numeric", month: "long", ...(iso.slice(0, 4) === new Date().toISOString().slice(0, 4) ? {} : { year: "numeric" }) })}, ${part({ hour: "numeric", minute: "2-digit", hour12: true })}`;
  };
  const size = (n: number) => `${new Intl.NumberFormat(locale === "bn" ? "bn-BD" : "en-GB", { maximumFractionDigits: 1 }).format(n / 1048576)} MB`;

  if (error) return <p className="text-sm text-badge-discount">{error}</p>;
  if (!data) return <Skeleton className="h-40 w-full max-w-3xl" />;
  if (!data.ready) return <p className="text-sm text-text-muted">{t("admin.backups.notHere")}</p>;

  const list = (title: string, note: string, files: BackupFile[]) =>
    files.length > 0 && (
      <section className={`${card} p-4`}>
        <h2 className="text-sm font-bold text-on-surface">{title}</h2>
        <p className="text-xs text-text-muted">{note}</p>
        <ul className="mt-2 divide-y divide-border-light">
          {files.map((f) => (
            <li key={f.key} className="flex items-center justify-between gap-3 py-2 text-sm">
              <span>
                {when(f.at)} <span className="text-text-muted">· {size(f.size)}</span>
              </span>
              {data.owner && (
                <a href={`/api/admin/backups?file=${encodeURIComponent(f.key)}`} download className={btnGhost}>
                  <Download className="h-4 w-4" />
                  {t("admin.backups.download")}
                </a>
              )}
            </li>
          ))}
        </ul>
      </section>
    );

  const newest = data.files[0];
  return (
    <div className="max-w-3xl space-y-4">
      <section className={`${card} p-4 flex flex-wrap items-center gap-4 ${data.late ? "border-red-300 bg-red-50" : ""}`}>
        {data.late ? <TriangleAlert className="h-8 w-8 shrink-0 text-red-700" /> : <CheckCircle2 className="h-8 w-8 shrink-0 text-green-600" />}
        <div className="flex-1 min-w-[220px]">
          <p className={`text-base font-bold ${data.late ? "text-red-800" : "text-on-surface"}`}>{newest ? t("admin.backups.last", { when: when(newest.at) }) : t("admin.backups.none")}</p>
          <p className={`text-xs ${data.late ? "text-red-800" : "text-text-muted"}`}>{t(data.late && newest ? "admin.backups.late" : "admin.backups.intro")}</p>
          {running ? (
            <p className="mt-1 flex items-center gap-1.5 text-xs text-on-surface">
              <Loader2 className="h-3.5 w-3.5 animate-spin" /> {t("admin.backups.running")}
            </p>
          ) : (
            run && run.conclusion !== "success" && (
              <a href={run.url} target="_blank" rel="noopener noreferrer" className="mt-1 inline-flex items-center gap-1.5 text-xs text-red-800 underline">
                <XCircle className="h-3.5 w-3.5" /> {t("admin.backups.failed", { when: when(run.created_at) })} <ExternalLink className="h-3 w-3" />
              </a>
            )
          )}
          {startError && <p className="mt-1 text-xs text-badge-discount">{startError}</p>}
        </div>
        <button type="button" onClick={() => void start()} disabled={Boolean(running)} className={btnPrimary}>
          <DatabaseBackup className="h-4 w-4" />
          {t("admin.backups.now")}
        </button>
      </section>
      {list(t("admin.backups.daily"), t("admin.backups.dailyNote"), data.files.filter((f) => f.key.startsWith("daily/")))}
      {list(t("admin.backups.monthly"), t("admin.backups.monthlyNote"), data.files.filter((f) => f.key.startsWith("monthly/")))}
      <p className="text-xs text-text-muted">{t(data.owner ? "admin.backups.care" : "admin.backups.ownerOnly")}</p>
    </div>
  );
}
