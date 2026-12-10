"use client";

import { FileImage, Plus, X } from "lucide-react";
import { useT } from "@/i18n/client";
import { btnGhost } from "@/components/admin/pos/api";
import type { Mark } from "./JerseyStudio";

/** The logos, names and numbers found on the jersey. Each can become its own transparent PNG. */
export function ElementList({ marks, chosen, disabled, onChoose, onRemove, adding, onAdd, onPrint }: {
  marks: Mark[];
  chosen: string;
  disabled: boolean;
  onChoose: (m: Mark) => void;
  onRemove: (m: Mark) => void;
  adding: boolean;
  onAdd: () => void;
  onPrint: (m: Mark) => void;
}) {
  const { t } = useT();
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-semibold text-on-surface">{t("admin.dtf.jersey.marks")}</p>
        <button type="button" aria-pressed={adding} className={`${btnGhost} ${adding ? "!border-accent-gold !bg-accent-gold/10" : ""}`} disabled={disabled} onClick={onAdd}>
          <Plus className="h-4 w-4" />
          {t("admin.dtf.jersey.mark")}
        </button>
      </div>
      <p className="text-xs text-text-muted">{t("admin.dtf.jersey.marksHint")}</p>
      {marks.length > 0 && (
        <ul className="divide-y divide-border-light rounded-lg border border-border-light">
          {marks.map((m) => {
            const type = m.type === "hole" ? "logo" : m.type;
            const name = m.label || t(`admin.dtf.jersey.${type}`);
            return (
              <li key={m.id} className={`flex items-center gap-1 px-2 py-1 ${chosen === `m${m.id}` ? "bg-accent-gold/10" : ""}`}>
                <button type="button" className="min-w-0 flex-1 py-1.5 text-left text-sm" disabled={disabled} onClick={() => onChoose(m)}>
                  <span className="block truncate font-semibold text-on-surface">{name}</span>
                  <span className="block text-xs text-text-muted">{t(`admin.dtf.jersey.${type}`)}</span>
                </button>
                <button type="button" className={`${btnGhost} shrink-0`} disabled={disabled} onClick={() => onPrint(m)}>
                  <FileImage className="h-4 w-4" />
                  {t("admin.dtf.jersey.toPrint")}
                </button>
                <button type="button" aria-label={t("admin.dtf.jersey.remove", { name })} className="p-2 text-text-muted hover:text-red-600 disabled:opacity-50" disabled={disabled} onClick={() => onRemove(m)}>
                  <X className="h-4 w-4" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
