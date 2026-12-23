"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "@/components/admin/pos/api";

export type BackupFile = { key: string; size: number; at: string };
type Run = { status: string; conclusion: string | null; created_at: string; url: string };
type Data = { ready: boolean; files: BackupFile[]; runs: Run[]; owner: boolean; late: boolean };

/** One a night: a day and a half without a new file means a night was missed. */
const LATE_MS = 36 * 3600_000;

export function useBackups() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    const res = await api<Omit<Data, "late">>("/api/admin/backups");
    if (!res.ok) return setError(res.error);
    const newest = res.data.files[0];
    setError(null);
    setData({ ...res.data, late: res.data.ready && (!newest || Date.now() - Date.parse(newest.at) > LATE_MS) });
  }, []);
  useEffect(() => {
    const id = setTimeout(() => void load(), 0);
    return () => clearTimeout(id);
  }, [load]);
  return { data, error, load };
}
