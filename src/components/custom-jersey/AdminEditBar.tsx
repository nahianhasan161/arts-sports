"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { Pencil } from "lucide-react";
import { useAuth } from "@/components/auth/AuthProvider";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { useT } from "@/i18n/client";

// The editor (admin screens + admin text) is only downloaded when staff press Edit.
const PageEditor = dynamic(() => import("@/components/admin/custom-jersey/PageEditor"), { ssr: false });

/**
 * Staff-only strip at the top of /custom-jersey with an "Edit page" button
 * that opens the design catalogue and the fabric/price setup over the page.
 * Shoppers see nothing: the check is the browser's own Supabase session
 * (already loaded by AuthProvider) plus, for staff, my_permissions() straight
 * from Supabase, so no request reaches the Next.js Worker.
 */
export function AdminEditBar() {
  const { t } = useT();
  const { isAdmin, role, loading } = useAuth();
  const [staffMay, setStaffMay] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (loading || role !== "staff") return;
    let alive = true;
    const supabase = getSupabaseBrowserClient();
    void (async () => {
      const { data } = supabase ? await supabase.rpc("my_permissions") : { data: [] };
      if (alive) setStaffMay(Array.isArray(data) && data.includes("custom_orders.manage"));
    })();
    return () => {
      alive = false;
    };
  }, [loading, role]);

  if (loading || !(isAdmin || (role === "staff" && staffMay))) return null;

  return (
    <>
      <div className="bg-accent-gold-soft border-b border-border-light">
        <div className="max-w-container-max mx-auto px-4 sm:px-6 py-2 flex items-center gap-3">
          <p className="flex-1 text-xs sm:text-sm text-on-surface">{t("customJersey.adminBar.text")}</p>
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="shrink-0 h-9 px-4 rounded-lg bg-primary text-primary-foreground text-sm font-semibold inline-flex items-center gap-2 hover:opacity-90"
          >
            <Pencil className="w-4 h-4" />
            {t("customJersey.adminBar.edit")}
          </button>
        </div>
      </div>
      {open && <PageEditor onClose={() => setOpen(false)} />}
    </>
  );
}
