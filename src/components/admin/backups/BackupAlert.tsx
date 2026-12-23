"use client";

import Link from "next/link";
import { TriangleAlert } from "lucide-react";
import { useT } from "@/i18n/client";
import { useBackups } from "./use-backups";

/** Red line on the dashboard when a night passed without a backup. Shows nothing otherwise, or to staff without the settings permission. */
export function BackupAlert() {
  const { t } = useT();
  const { data } = useBackups();
  if (!data?.late) return null;
  return (
    <Link href="/admin/online/backups" className="flex items-center gap-2 rounded-2xl border border-red-300 bg-red-50 p-4 text-sm font-semibold text-red-800">
      <TriangleAlert className="h-5 w-5 shrink-0" />
      {t(data.files.length ? "admin.backups.late" : "admin.backups.none")}
    </Link>
  );
}
