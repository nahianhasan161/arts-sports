import "server-only";
import { getCloudflareContext } from "@opennextjs/cloudflare";

/** The private R2 bucket with the encrypted database backups (binding BACKUPS of the admin API Worker, live site only). */
interface BackupBucket {
  list(options: { prefix: string; limit?: number }): Promise<{ objects: { key: string; size: number; uploaded: Date }[] }>;
  get(key: string): Promise<{ body: ReadableStream; size: number } | null>;
}

export function backupBucket(): BackupBucket | null {
  try {
    return (getCloudflareContext().env as { BACKUPS?: BackupBucket }).BACKUPS ?? null;
  } catch {
    return null; // next dev
  }
}

export const BACKUP_KEY = /^(daily\/\d{4}-\d{2}-\d{2}_\d{4}|monthly\/\d{4}-\d{2})\.dump\.enc$/;
