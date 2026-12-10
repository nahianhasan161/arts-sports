"use client";

import { useState } from "react";
import { Settings2 } from "lucide-react";
import { useT } from "@/i18n/client";
import { useAdminAccess } from "@/components/admin/access";
import { creditCost } from "@/lib/ai/credits";
import { PROVIDER_NAMES } from "@/lib/ai/image-models";
import type { AiChoice } from "./ai-choice";
import { ModelSettings } from "./ModelSettings";

/** Which AI draws. Only models that work now are offered; admins can open the settings from here. */
export function ModelPicker({ ai, disabled }: { ai: AiChoice; disabled: boolean }) {
  const { t, locale } = useT();
  const { isStaff } = useAdminAccess();
  const [open, setOpen] = useState(false);
  const num = (n: number) => new Intl.NumberFormat(locale === "bn" ? "bn-BD" : "en-US", { maximumFractionDigits: 2 }).format(n);
  const ready = ai.info?.models.filter((m) => m.ready) ?? [];

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-semibold text-on-surface">{t("admin.dtf.ai.title")}</p>
        {!isStaff && ai.info && (
          <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="inline-flex items-center gap-1 text-xs font-semibold text-gold-ink underline">
            <Settings2 className="h-3.5 w-3.5" />
            {t(open ? "admin.dtf.ai.close" : "admin.dtf.ai.change")}
          </button>
        )}
      </div>
      {ai.info && ready.length === 0 && <p className="text-sm text-amber-700 dark:text-amber-400">{t("admin.dtf.errOff")}</p>}
      <div className="grid gap-2 grid-cols-2" role="group" aria-label={t("admin.dtf.ai.title")}>
        {ready.map((m) => {
          const on = ai.model?.id === m.id;
          return (
            <button
              key={m.id}
              type="button"
              aria-pressed={on}
              disabled={disabled}
              onClick={() => ai.pick(m.id)}
              className={`rounded-lg border p-3 text-left transition-colors disabled:opacity-60 ${on ? "border-accent-gold bg-accent-gold/10" : "border-border-light bg-surface-card hover:bg-surface-subtle"}`}
            >
              <span className="block text-sm font-semibold text-on-surface">
                {m.id === "free" ? t("admin.dtf.fast") : m.id === "free-better" ? t("admin.dtf.best") : m.name}
              </span>
              <span className="block text-xs text-text-muted">{m.usd === 0 ? `${t("admin.dtf.ai.creditsEach", { n: num(creditCost(m.neurons)) })} · ${m.name}` : `${PROVIDER_NAMES[m.provider]} · ${t("admin.dtf.ai.price", { usd: num(m.usd) })}`}</span>
              <span className="block text-xs text-text-muted">{m.left > 0 ? t("admin.dtf.left", { n: num(m.left) }) : t("admin.dtf.none")}</span>
            </button>
          );
        })}
      </div>
      {open && ai.info && <ModelSettings info={ai.info} onSaved={ai.setInfo} />}
    </div>
  );
}
