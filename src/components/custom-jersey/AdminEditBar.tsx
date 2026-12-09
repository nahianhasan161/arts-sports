"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { Check, Pencil, Settings2 } from "lucide-react";
import { useAuth } from "@/components/auth/AuthProvider";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { useT } from "@/i18n/client";
import { useCustomJerseyEditMode } from "@/lib/custom-jersey/edit-mode";

// The editor (admin screens + admin text) is only downloaded when staff press Edit.
const PageEditor = dynamic(() => import("@/components/admin/custom-jersey/PageEditor"), { ssr: false });
const EditModePublish = dynamic(() => import("@/components/admin/custom-jersey/InlineEditors").then((m) => m.EditModePublish), { ssr: false });

/**
 * Staff-only strip at the top of /custom-jersey. "Edit page" turns on edit
 * mode (lib/custom-jersey/edit-mode.ts): the design and fabric cards get a
 * pencil to edit them in place and a + card to add one. "All designs &
 * prices" opens the full catalogue / price setup over the page.
 * Shoppers see nothing: the check is the browser's own Supabase session
 * (already loaded by AuthProvider) plus, for staff, my_permissions() straight
 * from Supabase, so no request reaches the Next.js Worker.
 */
export function AdminEditBar() {
  const { t } = useT();
  const { isAdmin, role, loading } = useAuth();
  const [staffMay, setStaffMay] = useState(false);
  const [open, setOpen] = useState(false);
  const editing = useCustomJerseyEditMode((s) => s.editing);
  const setEditing = useCustomJerseyEditMode((s) => s.setEditing);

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
        <div className="max-w-container-max mx-auto px-4 sm:px-6 py-2 flex flex-wrap items-center gap-2 sm:gap-3">
          <p className="flex-1 min-w-[12rem] text-xs sm:text-sm text-on-surface">{t(editing ? "customJersey.adminBar.editingText" : "customJersey.adminBar.text")}</p>
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="shrink-0 h-9 px-3 rounded-lg border border-border-light bg-surface-card text-on-surface text-sm font-semibold inline-flex items-center gap-2 hover:bg-surface-subtle"
          >
            <Settings2 className="w-4 h-4" />
            {t("customJersey.adminBar.more")}
          </button>
          <button
            type="button"
            onClick={() => setEditing(!editing)}
            aria-pressed={editing}
            className="shrink-0 h-9 px-4 rounded-lg bg-primary text-primary-foreground text-sm font-semibold inline-flex items-center gap-2 hover:opacity-90"
          >
            {editing ? <Check className="w-4 h-4" /> : <Pencil className="w-4 h-4" />}
            {t(editing ? "customJersey.adminBar.done" : "customJersey.adminBar.edit")}
          </button>
        </div>
        {editing && (
          <div className="max-w-container-max mx-auto px-4 sm:px-6 pb-2">
            <EditModePublish />
          </div>
        )}
      </div>
      {open && <PageEditor onClose={() => setOpen(false)} />}
    </>
  );
}
