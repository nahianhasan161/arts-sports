"use client";

import { useEffect, useState } from "react";
import { AlertCircle, Check, Loader2 } from "lucide-react";
import { OnlineDiscount } from "@/components/admin/OnlineDiscount";
import { Skeleton } from "@/components/ui/skeleton";

const NUMBER_FIELDS: { key: string; label: string; help: string }[] = [
  { key: "delivery_fee_dhaka", label: "Delivery charge inside Dhaka (৳)", help: "Dhaka city thanas." },
  { key: "delivery_fee_outside", label: "Delivery charge outside Dhaka (৳)", help: "Everywhere else, including Savar and Keraniganj unless listed below." },
  { key: "free_delivery_over", label: "Free delivery from (৳)", help: "Order subtotal after coupon. To turn free delivery off, set a very high number." },
  { key: "cod_min_advance", label: "Advance when delivery is free (৳)", help: "Asked from risky COD orders that have no delivery charge." },
  { key: "cod_high_value", label: "New-customer COD limit (৳)", help: "Above this, a first-time customer must pay the delivery charge first." },
  { key: "risk_low_max", label: "Low risk: score up to", help: "COD orders at or below this are confirmed automatically." },
  { key: "risk_high_min", label: "High risk: score from", help: "COD orders at or above this must pay the delivery charge first." },
  // Loyalty points (20261129120000): shop, website and custom jersey.
  { key: "loyalty_enabled", label: "Loyalty points on (1 = on, 0 = off)", help: "Off: no points are earned or spent anywhere. Balances are kept." },
  { key: "loyalty_points_per_100", label: "Points per ৳100 paid", help: "Earned on what was paid for the goods, not the delivery charge. Website and custom orders earn when delivered." },
  { key: "loyalty_point_value", label: "৳ off per point", help: "1 = each point takes ৳1 off." },
  { key: "loyalty_min_redeem", label: "Fewest points to use at once", help: "A customer needs at least this many points before they can spend them." },
  { key: "loyalty_max_redeem_percent", label: "Most of a bill paid with points (%)", help: "Of the goods total, after other discounts." },
];

// Shop contact details, shown on every page, receipts, Google and AI answers (lib/store-contact.ts).
const CONTACT_FIELDS: { key: string; label: string; help: string; wide?: boolean; type?: string }[] = [
  { key: "store_phone", label: "Shop phone", help: "Mobile number, e.g. 01911904618.", type: "tel" },
  { key: "store_whatsapp", label: "WhatsApp number", help: "Empty = same as the shop phone.", type: "tel" },
  { key: "store_email", label: "Email", help: "Shown on the policy pages and footer.", type: "email" },
  { key: "store_corporate_email", label: "Bulk / corporate orders email", help: "Empty = same as the email above.", type: "email" },
  { key: "store_address", label: "Address (English)", help: "The shop address.", wide: true },
  { key: "store_address_bn", label: "Address (Bangla)", help: "Shown to Bangla visitors. Empty = the English address.", wide: true },
  { key: "store_map_url", label: "Google Maps link", help: "Share link from Google Maps (https://maps.app.goo.gl/...). The address links to it.", wide: true, type: "url" },
  { key: "store_facebook", label: "Facebook page link", help: "e.g. https://facebook.com/artssportsbd. Empty = no Facebook button.", type: "url" },
  { key: "store_instagram", label: "Instagram link", help: "e.g. https://instagram.com/artssportsbd. Empty = no Instagram button.", type: "url" },
];

export default function SettingsPage() {
  const [values, setValues] = useState<Record<string, string>>({});
  const [defaults, setDefaults] = useState<string[]>([]);
  const [contactDefaults, setContactDefaults] = useState<Record<string, string>>({});
  const [thanas, setThanas] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    fetch("/api/admin/settings")
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok) throw new Error(json.error ?? "Could not load settings");
        setValues(json.settings);
        setDefaults(json.default_dhaka_thanas);
        setContactDefaults(json.contact_defaults ?? {});
        try {
          setThanas(json.settings.dhaka_inside_thanas ? (JSON.parse(json.settings.dhaka_inside_thanas) as string[]).join("\n") : "");
        } catch {
          setThanas("");
        }
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Could not load settings"))
      .finally(() => setLoading(false));
  }, []);

  const save = async () => {
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      const body: Record<string, unknown> = {};
      for (const f of NUMBER_FIELDS) if (values[f.key] !== undefined && values[f.key] !== "") body[f.key] = Number(values[f.key]);
      body.courier_dhaka = values.courier_dhaka || "pathao";
      body.courier_outside = values.courier_outside || "steadfast";
      for (const f of CONTACT_FIELDS) body[f.key] = values[f.key] ?? "";
      body.dhaka_inside_thanas = thanas.split("\n").map((t) => t.trim()).filter(Boolean);
      const res = await fetch("/api/admin/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Could not save");
      setSaved(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save");
    } finally {
      setSaving(false);
    }
  };

  const field = "w-full h-9 px-3 rounded-lg border border-border-light text-sm";

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h1 className="font-display text-2xl font-bold text-primary">Shop Settings</h1>
        <p className="text-xs text-text-muted mt-1">Shop contact, delivery charges, fake-order rules and couriers. Changes apply to the next order.</p>
      </div>

      <OnlineDiscount />

      {error && (
        <div className="flex items-center gap-2 rounded-lg border border-badge-discount/40 bg-badge-discount/5 px-3 py-2.5 text-xs text-badge-discount">
          <AlertCircle className="w-4 h-4 shrink-0" /> {error}
        </div>
      )}

      {loading ? (
        <Skeleton className="h-96 w-full rounded-xl" />
      ) : (
        <div className="bg-surface-card border border-border-light rounded-xl p-4 space-y-5">
          <div>
            <h2 className="font-display text-base font-bold text-primary">Shop contact</h2>
            <p className="text-xs text-text-muted mt-0.5">
              Shown in the header, footer, policy pages, order pages, receipts and to Google. Empty fields use the value shown in grey.
              The public pages show changes after you press &ldquo;Publish site&rdquo;.
            </p>
          </div>
          <div className="grid sm:grid-cols-2 gap-4">
            {CONTACT_FIELDS.map((f) => (
              <label key={f.key} className={`text-xs space-y-1 ${f.wide ? "sm:col-span-2" : ""}`}>
                <span className="font-semibold block">{f.label}</span>
                <input
                  type={f.type ?? "text"}
                  className={field}
                  value={values[f.key] ?? ""}
                  placeholder={contactDefaults[f.key] ?? ""}
                  onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
                />
                <span className="text-text-muted block">{f.help}</span>
              </label>
            ))}
          </div>

          <hr className="border-border-light" />
          <h2 className="font-display text-base font-bold text-primary">Delivery, orders and points</h2>
          <div className="grid sm:grid-cols-2 gap-4">
            {NUMBER_FIELDS.map((f) => (
              <label key={f.key} className="text-xs space-y-1">
                <span className="font-semibold block">{f.label}</span>
                <input
                  type="number"
                  min={0}
                  className={field}
                  value={values[f.key] ?? ""}
                  onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
                />
                <span className="text-text-muted block">{f.help}</span>
              </label>
            ))}
            {(["courier_dhaka", "courier_outside"] as const).map((key) => (
              <label key={key} className="text-xs space-y-1">
                <span className="font-semibold block">{key === "courier_dhaka" ? "Courier inside Dhaka" : "Courier outside Dhaka"}</span>
                <select className={field} value={values[key] ?? (key === "courier_dhaka" ? "pathao" : "steadfast")} onChange={(e) => setValues((v) => ({ ...v, [key]: e.target.value }))}>
                  <option value="pathao">Pathao</option>
                  <option value="steadfast">Steadfast</option>
                </select>
              </label>
            ))}
          </div>

          <label className="text-xs space-y-1 block">
            <span className="font-semibold block">Thanas charged as inside Dhaka (one per line)</span>
            <textarea rows={6} className="w-full px-3 py-2 rounded-lg border border-border-light text-sm font-mono" value={thanas} onChange={(e) => setThanas(e.target.value)} placeholder={defaults.join("\n")} />
            <span className="text-text-muted block">Leave empty to use the built-in Dhaka city list ({defaults.length} thanas). Names must match the checkout list.</span>
          </label>

          <div className="flex items-center gap-3">
            <button type="button" onClick={() => void save()} disabled={saving} className="h-9 px-4 bg-primary text-primary-foreground text-[11px] font-bold uppercase rounded-lg inline-flex items-center gap-2 disabled:opacity-60">
              {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Save
            </button>
            {saved && (
              <span className="text-xs text-emerald-700 inline-flex items-center gap-1">
                <Check className="w-3.5 h-3.5" /> Saved
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
