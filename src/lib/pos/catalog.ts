import type { SupabaseClient } from "@supabase/supabase-js";
import type { PosCatalog, PosStock } from "./types";
import { explainPosError } from "./server";
import { buildCatalog as build, loadShelf as shelf } from "./catalog-build";

/**
 * Server side of the register catalogue: the same builder as the browser
 * (./catalog-build.ts), with database errors turned into staff-readable text.
 * The register normally builds it in the browser; these back
 * /api/admin/pos/catalog and /api/admin/pos/stock, used as the fallback.
 */
const explained = <T,>(p: Promise<T>) =>
  p.catch((e: unknown) => {
    throw new Error(explainPosError(e instanceof Error ? e.message : String(e)));
  });

export const buildCatalog = (db: SupabaseClient): Promise<PosCatalog> => explained(build(db));
export const loadShelf = (db: SupabaseClient, showroomId: string): Promise<PosStock> => explained(shelf(db, showroomId));
