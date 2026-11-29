import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Stock lots (every purchase line = a lot) and numbered pieces.
 * SQL: 20261129100000_stock_lots_units.sql. Lot / piece numbers are read off
 * the label (lib/pos/label-code.ts) and sent with bill lines as lot_nos /
 * unit_nos; the *_lots wrappers turn them into hints for the stock trigger.
 */

/** Up to 200 positive whole numbers from a request field (numbers off labels). */
export function labelNos(raw: unknown): number[] {
  if (!Array.isArray(raw)) return [];
  const out = new Set<number>();
  for (const x of raw.slice(0, 200)) {
    const n = Math.floor(Number(x));
    if (Number.isFinite(n) && n > 0 && n < 1e15) out.add(n);
  }
  return [...out];
}

/** True when the error says the function is not in the database yet. */
export function missingFunction(message: string | undefined): boolean {
  return !!message && /Could not find the function|function .* does not exist|schema cache/i.test(message);
}

/**
 * Call the lot-aware wrapper; before the migration is applied, fall back to
 * the plain function (same input; the extra fields are ignored there).
 */
export async function rpcLots<T>(db: SupabaseClient, withLots: string, plain: string, p: Record<string, unknown>): Promise<{ data: T | null; error: { message: string } | null }> {
  const first = await db.rpc(withLots, { p });
  if (!first.error || !missingFunction(first.error.message)) return first as { data: T | null; error: { message: string } | null };
  return (await db.rpc(plain, { p })) as { data: T | null; error: { message: string } | null };
}
