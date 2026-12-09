"use client";

import { useEffect, useState } from "react";
import { X } from "lucide-react";
import "@/i18n/admin-messages";
import { useT } from "@/i18n/client";
import { writeUrlParams } from "@/lib/url-state";
import { DesignCatalog } from "@/components/admin/designs/DesignCatalog";
import { PublishSite } from "@/components/admin/PublishSite";
import { CustomJerseySetup } from "./CustomJerseySetup";

type Tab = "designs" | "setup";

/**
 * Full-screen editor opened from the "Edit page" button on /custom-jersey
 * (components/custom-jersey/AdminEditBar.tsx). Same screens as the admin
 * pages /admin/online/designs and /admin/online/custom-jersey, so adding or
 * editing designs, categories, fabrics and prices works the same way. The
 * page itself is a saved copy: changes show there after "Publish now".
 */
export default function PageEditor({ onClose }: { onClose: () => void }) {
  const { t } = useT();
  const [tab, setTab] = useState<Tab>("designs");

  // Keep the page behind still; put the URL back as it was when closing
  // (the design catalogue writes ?category= / ?design= while it is open).
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
      writeUrlParams({ category: null, design: null, edit_category: null });
    };
  }, []);

  const tabBtn = (id: Tab, label: string) => (
    <button
      type="button"
      role="tab"
      aria-selected={tab === id}
      onClick={() => setTab(id)}
      className={`h-9 px-3 rounded-lg text-sm font-semibold ${tab === id ? "bg-primary text-primary-foreground" : "text-on-surface hover:bg-surface-subtle"}`}
    >
      {label}
    </button>
  );

  return (
    <div className="fixed inset-0 z-[60] bg-surface flex flex-col" role="dialog" aria-modal="true" aria-label={t("admin.pageEdit.title")}>
      <div className="shrink-0 border-b border-border-light bg-surface-card">
        <div className="max-w-6xl mx-auto px-4 py-2 flex flex-wrap items-center gap-2">
          <h2 className="font-display text-base sm:text-lg uppercase font-bold text-primary mr-2">{t("admin.pageEdit.title")}</h2>
          <div role="tablist" className="flex gap-1">
            {tabBtn("designs", t("admin.pageEdit.designs"))}
            {tabBtn("setup", t("admin.pageEdit.setup"))}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="ml-auto h-9 px-3 rounded-lg border border-border-light bg-surface-card text-sm font-semibold inline-flex items-center gap-1.5 hover:bg-surface-subtle"
          >
            <X className="w-4 h-4" />
            {t("admin.pageEdit.close")}
          </button>
        </div>
      </div>
      <div className="flex-1 overflow-y-auto">
        <div className="max-w-6xl mx-auto px-4 py-4 space-y-4">
          <p className="text-xs text-text-muted">{t("admin.pageEdit.note")}</p>
          <PublishSite />
          {tab === "designs" ? <DesignCatalog /> : <CustomJerseySetup embedded />}
        </div>
      </div>
    </div>
  );
}
