"use client";

import { useState } from "react";
import { CheckCircle2, KeyRound, Loader2, Plus, Trash2 } from "lucide-react";
import { useT } from "@/i18n/client";
import { api, btnGhost, btnPrimary, field } from "@/components/admin/pos/api";
import { creditCost } from "@/lib/ai/credits";
import { MAX_CUSTOM_MODELS, PAID_PROVIDERS, PROVIDER_KEYS, PROVIDER_NAMES, validModelName, type ImageAiInfo, type ImageAiSettings, type PaidProvider } from "@/lib/ai/image-models";

/** Admins: the default model, the daily spending stop, and models of the paid providers. Keys stay on the server. */
export function ModelSettings({ info, onSaved }: { info: ImageAiInfo; onSaved: (info: ImageAiInfo) => void }) {
  const { t, locale } = useT();
  const [daily, setDaily] = useState(String(info.settings.dailyUsd));
  const [provider, setProvider] = useState<PaidProvider>("openai");
  const [model, setModel] = useState("");
  const [name, setName] = useState("");
  const [usd, setUsd] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const num = (n: number) => new Intl.NumberFormat(locale === "bn" ? "bn-BD" : "en-US", { maximumFractionDigits: 2 }).format(n);
  const { settings } = info;

  const save = async (change: Partial<ImageAiSettings>): Promise<boolean> => {
    setSaving(true);
    setError("");
    const r = await api<ImageAiInfo>("/api/admin/dtf/models", { ...settings, ...change }, "PUT");
    setSaving(false);
    if (!r.ok) {
      setError(r.error);
      return false;
    }
    onSaved(r.data);
    return true;
  };

  const add = async () => {
    const id = model.trim();
    const price = Number(usd);
    if (!validModelName(provider, id) || !(price > 0 && price <= 10)) {
      setError(t("admin.dtf.ai.addBad"));
      return;
    }
    if (await save({ custom: [...settings.custom, { id: `${provider}:${id}`, provider, model: id, name: name.trim() || id, usd: price, custom: true }] })) {
      setModel("");
      setName("");
      setUsd("");
    }
  };

  return (
    <div className="space-y-4 rounded-lg border border-border-light bg-surface-subtle p-3 text-sm">
      {error && <p role="alert" className="text-red-600 dark:text-red-400">{error}</p>}

      <fieldset disabled={saving} className="space-y-1.5">
        <legend className="font-semibold text-on-surface mb-1.5">{t("admin.dtf.ai.models")}</legend>
        {info.models.map((m) => (
          <div key={m.id} className="flex items-center gap-2 rounded-lg bg-surface-card px-2.5 py-2">
            <label className="flex min-w-0 flex-1 items-center gap-2">
              <input type="radio" name="image-model" checked={settings.model === m.id} disabled={!m.ready} onChange={() => void save({ model: m.id })} />
              <span className="min-w-0">
                <span className="block truncate font-semibold text-on-surface">{m.name}</span>
                <span className="block truncate text-xs text-text-muted">
                  {PROVIDER_NAMES[m.provider]} · {m.usd === 0 ? `${t("admin.dtf.ai.free")} · ${t("admin.dtf.ai.creditsEach", { n: num(creditCost(m.neurons)) })}` : t("admin.dtf.ai.price", { usd: num(m.usd) })}
                </span>
              </span>
            </label>
            {m.ready ? (
              <span className="inline-flex items-center gap-1 text-xs text-emerald-700 dark:text-emerald-400"><CheckCircle2 className="h-3.5 w-3.5" />{t("admin.dtf.ai.ready")}</span>
            ) : (
              <span className="inline-flex items-center gap-1 text-xs text-amber-700 dark:text-amber-400"><KeyRound className="h-3.5 w-3.5" />{m.provider === "cloudflare" ? "CLOUDFLARE_AI_TOKEN" : PROVIDER_KEYS[m.provider]}</span>
            )}
            {m.custom && (
              <button type="button" aria-label={t("admin.dtf.ai.remove", { name: m.name })} className="p-1.5 text-text-muted hover:text-red-600" onClick={() => void save({ custom: settings.custom.filter((c) => c.id !== m.id) })}>
                <Trash2 className="h-4 w-4" />
              </button>
            )}
          </div>
        ))}
        <p className="text-xs text-text-muted">{t("admin.dtf.ai.keyHint")}</p>
      </fieldset>

      <fieldset disabled={saving} className="space-y-1.5">
        <label htmlFor="ai-daily" className="block font-semibold text-on-surface">{t("admin.dtf.ai.daily")}</label>
        <div className="flex items-center gap-2">
          <span>$</span>
          <input id="ai-daily" type="number" min={0} max={100} step={0.5} value={daily} onChange={(e) => setDaily(e.target.value)} className={`${field} !w-24 bg-surface-card`} />
          <button type="button" className={btnGhost} disabled={daily.trim() === "" || Number(daily) === settings.dailyUsd} onClick={() => void save({ dailyUsd: Number(daily) })}>{t("admin.dtf.ai.save")}</button>
          <span className="text-xs text-text-muted">{t("admin.dtf.ai.spent", { usd: num(info.spentUsd) })}</span>
        </div>
      </fieldset>

      {settings.custom.length < MAX_CUSTOM_MODELS && (
        <fieldset disabled={saving} className="space-y-2">
          <legend className="font-semibold text-on-surface mb-1.5">{t("admin.dtf.ai.add")}</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            <select aria-label={t("admin.dtf.ai.provider")} value={provider} onChange={(e) => setProvider(e.target.value as PaidProvider)} className={`${field} bg-surface-card`}>
              {PAID_PROVIDERS.map((p) => <option key={p} value={p}>{PROVIDER_NAMES[p]}</option>)}
            </select>
            <input aria-label={t("admin.dtf.ai.modelId")} placeholder={t("admin.dtf.ai.modelId")} value={model} onChange={(e) => setModel(e.target.value)} className={`${field} bg-surface-card`} />
            <input aria-label={t("admin.dtf.ai.name")} placeholder={t("admin.dtf.ai.name")} value={name} maxLength={60} onChange={(e) => setName(e.target.value)} className={`${field} bg-surface-card`} />
            <input aria-label={t("admin.dtf.ai.usd")} placeholder={t("admin.dtf.ai.usd")} type="number" min={0} max={10} step={0.01} value={usd} onChange={(e) => setUsd(e.target.value)} className={`${field} bg-surface-card`} />
          </div>
          <button type="button" className={btnPrimary} disabled={!model.trim() || !usd} onClick={() => void add()}>
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
            {t("admin.dtf.ai.addButton")}
          </button>
        </fieldset>
      )}
    </div>
  );
}
