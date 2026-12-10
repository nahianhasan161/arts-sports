"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, ImageDown, Link2, Loader2, PackagePlus, RefreshCw } from "lucide-react";
import { useT } from "@/i18n/client";
import { useConfirm } from "@/components/ui/confirm";
import { api, btnGhost, btnPrimary, card, dateTime, field } from "@/components/admin/pos/api";
import { parseDelimited } from "@/lib/custom-jersey/roster";
import { appendImageFiles, optimizeImageFile } from "@/lib/media/client-optimize";
import { parseSupplierSheet, sizeKey, supplierSheetPictures, type SheetRow } from "@/lib/pos/supplier-sheet";
import { bySize, stockOf, type SheetLink as Link, type SheetProduct as ShopProduct } from "@/lib/pos/supplier-sheet-stock";
import { slugify } from "@/lib/products/import";
import { flattenCategoryTree } from "@/lib/utils";
import type { Category } from "@/types";

interface Saved {
  url: string;
  links: Record<string, Link>;
  synced_at?: string;
}
/** The last automatic check (lib/pos/supplier-sheet-sync.ts). */
interface AutoCheck {
  checked_at: string;
  error: string | null;
  missing: number;
}
interface SizeOption {
  id: string;
  name: string;
  display_name: string | null;
  type?: string | null;
}
/** What staff typed for one row. */
interface Draft {
  title?: string;
  price?: string;
  cost?: string;
  off?: boolean;
}

/** A product that may already be this jersey: same team word, kit and season. Only a hint. */
function lookalike(row: SheetRow, products: ShopProduct[]): ShopProduct | undefined {
  const words = (s: string) => s.toLowerCase().replace(/\bbarca\b/g, "barcelona").split(/[^a-z0-9]+/).filter((w) => w.length > 1);
  const skip = new Set(["jersey", "player", "edition", "full", "sleeve", "official", "the", "and"]);
  const want = words(row.title).filter((w) => !skip.has(w));
  return products.find((p) => {
    const has = new Set(words(p.title));
    return has.has("full") === (row.sleeve === "full") && want.length > 1 && want.every((w) => has.has(w));
  });
}

async function readJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const body = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(body.error ?? `Request failed (${res.status})`);
  return body;
}
const postJson = (body: unknown): RequestInit => ({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

/**
 * A supplier's Google Sheet (a row per jersey, a column per size) → their
 * stock here. The first time each row becomes a product, with the sheet's own
 * pictures; after that one click brings the new numbers.
 */
export function SupplierSheet({ supplierId, onChanged }: { supplierId: string; onChanged: () => void }) {
  const { t } = useT();
  const confirm = useConfirm();
  const [saved, setSaved] = useState<Saved>({ url: "", links: {} });
  const [auto, setAuto] = useState<AutoCheck | null>(null);
  const [url, setUrl] = useState("");
  const [products, setProducts] = useState<ShopProduct[]>([]);
  const [sizes, setSizes] = useState<SizeOption[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [rows, setRows] = useState<SheetRow[] | null>(null);
  const [draft, setDraft] = useState<Record<string, Draft>>({});
  const [pics, setPics] = useState<Map<string, { file: File; src: string }[]>>(new Map());
  const [prices, setPrices] = useState({ half: "", full: "", halfCost: "", fullCost: "" });
  const [categoryId, setCategoryId] = useState("");
  const [status, setStatus] = useState<"draft" | "published">("draft");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [problems, setProblems] = useState<string[]>([]);
  /** Products are being made (the only job that can be stopped half way). */
  const [making, setMaking] = useState(false);
  const stop = useRef(false);

  const load = useCallback(async () => {
    const data = await readJson<{ sheet: Saved; auto: AutoCheck | null; products: ShopProduct[] }>(`/api/admin/inventory/supplier-sheet?supplier_id=${encodeURIComponent(supplierId)}`);
    const sheet = { ...data.sheet, links: data.sheet.links ?? {} };
    setSaved(sheet);
    setAuto(data.auto);
    setProducts(data.products);
    return { sheet, products: data.products };
  }, [supplierId]);

  // The parent remounts this per supplier (key), so state starts clean.
  useEffect(() => {
    const timer = setTimeout(() => {
      load().then((d) => setUrl(d.sheet.url ?? ""), (e: Error) => setError(e.message));
    }, 0);
    return () => clearTimeout(timer);
  }, [load]);
  useEffect(() => () => pics.forEach((list) => list.forEach((p) => URL.revokeObjectURL(p.src))), [pics]);

  const productById = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  /** The product a row is linked to, if that product still exists. */
  const linked = (key: string, links = saved.links, list = productById) => (links[key] ? list.get(links[key].product_id) : undefined);
  const shopSize = useMemo(() => {
    const m = new Map<string, SizeOption>();
    // Clothing sizes win over e.g. a glove size with the same name.
    for (const s of [...sizes].sort((a, b) => Number(b.type === "clothing") - Number(a.type === "clothing"))) {
      const key = sizeKey(s.display_name || s.name) ?? sizeKey(s.name);
      if (key && !m.has(key)) m.set(key, s);
    }
    return m;
  }, [sizes]);

  const shown = (rows ?? []).filter((r) => r.total > 0 || linked(r.key));
  const fresh = shown.filter((r) => !linked(r.key) && !draft[r.key]?.off);
  const priceOf = (r: SheetRow) => draft[r.key]?.price ?? (r.sleeve === "full" ? prices.full : prices.half);
  const costOf = (r: SheetRow) => draft[r.key]?.cost ?? (saved.links[r.key]?.cost != null ? String(saved.links[r.key].cost) : r.sleeve === "full" ? prices.fullCost : prices.halfCost);
  const missingSizes = rows && sizes.length ? [...new Set(fresh.flatMap((r) => Object.keys(r.qty).filter((k) => r.qty[k] > 0 && !shopSize.has(k))))] : [];
  const gone = rows ? Object.keys(saved.links).filter((k) => linked(k) && !rows.some((r) => r.key === k)) : [];

  async function read() {
    setBusy(t("shop.supplierSheet.reading"));
    setError(null);
    setMessage(null);
    setProblems([]);
    try {
      const res = await fetch(`/api/admin/products/import?sheet=${encodeURIComponent(url.trim())}`);
      if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? "Could not read the sheet");
      const found = parseSupplierSheet(parseDelimited(await res.text())).rows;
      const [, s, c] = await Promise.all([
        load(),
        readJson<{ data: SizeOption[] }>("/api/admin/sizes?limit=200"),
        readJson<{ data: Category[] }>("/api/admin/categories?limit=100"),
      ]);
      setSizes(s.data ?? []);
      const flat = flattenCategoryTree(c.data ?? []);
      setCategories(flat);
      setCategoryId((cur) => cur || flat.find((x) => /jersey|জার্সি/i.test(x.name) && !/custom/i.test(x.name))?.id || "");
      setRows(found);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  async function loadPictures(file?: File) {
    setBusy(t("shop.supplierSheet.gettingPictures"));
    setError(null);
    try {
      let buffer: ArrayBuffer;
      if (file) buffer = await file.arrayBuffer();
      else {
        const res = await fetch(`/api/admin/products/import?book=${encodeURIComponent(url.trim())}`);
        if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? "Could not get the pictures");
        buffer = await res.arrayBuffer();
      }
      const found = await supplierSheetPictures(buffer);
      setPics(new Map([...found].map(([key, files]) => [key, files.map((f) => ({ file: f, src: URL.createObjectURL(f) }))])));
      if (!found.size) setError(t("shop.supplierSheet.noPictures"));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  const save = (links: Record<string, Link>, stock: unknown[] = []) =>
    readJson<{ saved: number }>("/api/admin/inventory/supplier-sheet", postJson({ supplier_id: supplierId, url: url.trim(), links, stock }));

  const linksNow = () => {
    const links: Record<string, Link> = {};
    for (const [key, l] of Object.entries(saved.links)) {
      const row = rows?.find((r) => r.key === key);
      const cost = row ? costOf(row).trim() : "";
      links[key] = { ...l, cost: cost ? Number(cost) : l.cost };
    }
    return links;
  };

  async function syncStock(links: Record<string, Link>, shop: ShopProduct[]) {
    const { stock, lost } = stockOf(rows ?? [], links, shop);
    if (!stock.length) return 0;
    await save(links, stock);
    setProblems((p) => [...p, ...lost.map((l) => t("shop.supplierSheet.noSize", l))]);
    return stock.reduce((n, s) => n + s.quantity, 0);
  }

  async function updateStock() {
    setBusy(t("shop.supplierSheet.savingStock"));
    setError(null);
    setProblems([]);
    try {
      const n = await syncStock(linksNow(), products);
      setMessage(t("shop.supplierSheet.synced", { n }));
      await load();
      onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  /** One new product with its pictures; returns its id. */
  async function create(r: SheetRow, sportId: string | null): Promise<{ id: string; note?: string }> {
    const title = (draft[r.key]?.title ?? r.title).trim();
    const sizeIds = Object.keys(r.qty).map((k) => shopSize.get(k)?.id).filter((x): x is string => Boolean(x));
    const cat = categories.find((c) => c.id === categoryId);
    // Home / Away / 3rd Kit, when the chosen category has that sub-category.
    const kit = cat && !cat.parent_id ? categories.find((c) => c.parent_id === cat.id && c.slug === r.kit) : undefined;
    const body = await readJson<{ data?: { id?: string } }>(
      "/api/admin/products",
      postJson({
        title,
        slug: slugify(title),
        category_id: cat?.parent_id ?? categoryId,
        sub_category_id: cat?.parent_id ? cat.id : (kit?.id ?? null),
        description: "",
        regular_price: Number(priceOf(r)),
        discount_mode: "none",
        discount_type: "percentage",
        discount_value: 0,
        comparison_price: 0,
        is_featured: false,
        status,
        gender: null,
        specs: {},
        color_ids: [],
        size_ids: sizeIds,
        promotion_ids: [],
        // Our own stock is 0: these are at the supplier.
        variants: sizeIds.map((id) => ({ color_id: null, size_id: id, stock: 0, price_override: null, sku: null, is_active: true })),
        ...(sportId ? { sport_id: sportId } : {}),
      }),
    );
    const id = body.data?.id;
    if (!id) throw new Error("Save failed");
    let note: string | undefined;
    try {
      const files = (pics.get(r.key) ?? []).map((p) => p.file);
      if (files.length) {
        const small: File[] = [];
        for (const f of files) small.push(await optimizeImageFile(f));
        const form = new FormData();
        await appendImageFiles(form, small);
        await readJson(`/api/admin/products/${id}/media`, { method: "POST", body: form });
      }
    } catch (e) {
      note = t("shop.supplierSheet.pictureFailed", { title, error: e instanceof Error ? e.message : String(e) });
    }
    // Same as the product form after a save: search text.
    await fetch(`/api/admin/products/${id}/seo`, postJson({ action: "saved" })).catch(() => undefined);
    return { id, note };
  }

  async function createAll() {
    const noPrice = fresh.filter((r) => !(Number(priceOf(r)) > 0));
    if (noPrice.length) return setError(t("shop.supplierSheet.needPrice", { n: noPrice.length }));
    if (!categoryId) return setError(t("shop.supplierSheet.needCategory"));
    const ok = await confirm({
      title: t("shop.supplierSheet.askTitle", { n: fresh.length }),
      description: t(pics.size ? (status === "draft" ? "shop.supplierSheet.askDraft" : "shop.supplierSheet.askLive") : "shop.supplierSheet.askNoPictures"),
      confirmText: t("shop.supplierSheet.create", { n: fresh.length }),
    });
    if (!ok) return;
    stop.current = false;
    setMaking(true);
    setError(null);
    setMessage(null);
    const failed: string[] = [];
    const links = linksNow();
    let made = 0;
    try {
      const sports = await readJson<{ sports: { id: string; slug: string }[] }>("/api/admin/sports").catch(() => ({ sports: [] }));
      const football = sports.sports.find((s) => s.slug === "football")?.id ?? null;
      for (const [i, r] of fresh.entries()) {
        if (stop.current) break;
        setBusy(t("shop.supplierSheet.creating", { i: i + 1, n: fresh.length, title: draft[r.key]?.title ?? r.title }));
        try {
          const { id, note } = await create(r, football);
          const cost = costOf(r).trim();
          links[r.key] = { product_id: id, cost: cost ? Number(cost) : null };
          if (note) failed.push(note);
          // Kept after each one: a closed tab must not make the same jersey twice.
          await save(links);
          made++;
        } catch (e) {
          failed.push(`${draft[r.key]?.title ?? r.title}: ${e instanceof Error ? e.message : String(e)}`);
        }
      }
      setBusy(t("shop.supplierSheet.savingStock"));
      const { products: shop } = await load();
      setProblems(failed);
      const n = await syncStock(links, shop);
      await load();
      setMessage(`${t("shop.supplierSheet.created", { n: made })} ${t("shop.supplierSheet.synced", { n })}`);
      onChanged();
    } catch (e) {
      setProblems(failed);
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setMaking(false);
      setBusy(null);
    }
  }

  async function setLink(row: SheetRow, productId: string) {
    const links = { ...saved.links };
    if (productId) links[row.key] = { product_id: productId, cost: costOf(row).trim() ? Number(costOf(row)) : null };
    else delete links[row.key];
    const res = await api("/api/admin/inventory/supplier-sheet", { supplier_id: supplierId, url: url.trim(), links });
    if (!res.ok) return setError(res.error);
    setSaved((s) => ({ ...s, links }));
  }

  const edit = (key: string, patch: Draft) => setDraft((d) => ({ ...d, [key]: { ...d[key], ...patch } }));
  const digits = (v: string) => v.replace(/[^\d.]/g, "");
  const linkedCount = shown.filter((r) => linked(r.key)).length;
  const linkable = products.filter((p) => bySize(p));

  return (
    <div className={`${card} p-3 flex flex-col gap-3`}>
      <h3 className="text-sm font-semibold flex items-center gap-2">
        <Link2 className="w-4 h-4" /> {t("shop.supplierSheet.title")}
      </h3>
      <p className="text-xs text-text-muted">{t("shop.supplierSheet.hint")}</p>
      <div className="flex flex-wrap gap-2">
        <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://docs.google.com/spreadsheets/d/…" className={`${field} flex-1 !w-auto min-w-[220px]`} />
        <button className={btnPrimary} disabled={!!busy || !url.trim()} onClick={() => void read()}>
          <RefreshCw className="w-4 h-4" /> {t("shop.supplierSheet.read")}
        </button>
      </div>
      {saved.synced_at && <p className="text-xs text-text-muted">{t("shop.supplierSheet.last", { at: dateTime(saved.synced_at) })}</p>}
      {auto && (
        <p className={`text-xs ${auto.error || auto.missing ? "text-badge-discount" : "text-text-muted"}`}>
          {t("shop.supplierSheet.autoLast", { at: dateTime(auto.checked_at) })}
          {auto.error && ` ${t("shop.supplierSheet.autoError", { error: auto.error })}`}
          {!auto.error && auto.missing > 0 && ` ${t("shop.supplierSheet.autoMissing", { n: auto.missing })}`}
        </p>
      )}
      {busy && (
        <p className="text-sm flex items-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin shrink-0" /> {busy}
        </p>
      )}
      {error && <p className="text-sm text-badge-discount bg-badge-discount/10 rounded p-3">{error}</p>}
      {message && (
        <p className="text-sm text-green-800 bg-green-50 dark:bg-green-900 dark:text-green-200 rounded p-3 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" /> {message}
        </p>
      )}
      {problems.length > 0 && (
        <ul className="text-xs text-amber-800 bg-amber-50 dark:bg-amber-900 dark:text-amber-200 rounded p-3 list-disc pl-6">
          {problems.map((p, i) => (
            <li key={i}>{p}</li>
          ))}
        </ul>
      )}

      {rows && (
        <>
          <p className="text-sm">
            {t("shop.supplierSheet.found", { rows: shown.length, pieces: shown.reduce((n, r) => n + r.total, 0), linked: linkedCount, fresh: fresh.length })}
          </p>
          {gone.length > 0 && (
            <p className="text-xs text-badge-discount flex items-start gap-1.5">
              <AlertTriangle className="w-4 h-4 shrink-0" /> {t("shop.supplierSheet.gone", { n: gone.length, titles: gone.map((k) => linked(k)?.title).join(", ") })}
            </p>
          )}
          {linkedCount + gone.length > 0 && (
            <button className={`${btnPrimary} self-start`} disabled={!!busy} onClick={() => void updateStock()}>
              <RefreshCw className="w-4 h-4" /> {t("shop.supplierSheet.update", { n: linkedCount + gone.length })}
            </button>
          )}

          {fresh.length > 0 && (
            <div className="rounded-lg bg-surface-subtle p-3 flex flex-col gap-3">
              <h4 className="text-sm font-semibold">{t("shop.supplierSheet.newTitle", { n: fresh.length })}</h4>
              <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-2">
                {(["half", "full", "halfCost", "fullCost"] as const).map((k) => (
                  <label key={k} className="text-xs text-text-muted flex flex-col gap-1">
                    {t(`shop.supplierSheet.price.${k}`)}
                    <input value={prices[k]} onChange={(e) => setPrices((p) => ({ ...p, [k]: digits(e.target.value) }))} className={field} inputMode="decimal" placeholder="৳" />
                  </label>
                ))}
                <label className="text-xs text-text-muted flex flex-col gap-1">
                  {t("shop.supplierSheet.category")}
                  <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)} className={field}>
                    <option value="">—</option>
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.parent_id ? `${categories.find((p) => p.id === c.parent_id)?.name ?? ""} › ` : ""}
                        {c.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="text-xs text-text-muted flex flex-col gap-1">
                  {t("shop.supplierSheet.status")}
                  <select value={status} onChange={(e) => setStatus(e.target.value as typeof status)} className={field}>
                    <option value="draft">{t("shop.supplierSheet.draft")}</option>
                    <option value="published">{t("shop.supplierSheet.published")}</option>
                  </select>
                </label>
              </div>
              {missingSizes.length > 0 && (
                <p className="text-xs text-badge-discount flex items-start gap-1.5">
                  <AlertTriangle className="w-4 h-4 shrink-0" /> {t("shop.supplierSheet.missingSizes", { sizes: missingSizes.join(", ") })}
                </p>
              )}
              <div className="flex flex-wrap gap-2 items-center">
                <button className={pics.size ? btnGhost : btnPrimary} disabled={!!busy} onClick={() => void loadPictures()}>
                  <ImageDown className="w-4 h-4" /> {t("shop.supplierSheet.getPictures")}
                </button>
                <label className={`${btnGhost} cursor-pointer`}>
                  {t("shop.supplierSheet.pictureFile")}
                  <input
                    type="file"
                    accept=".xlsx"
                    className="hidden"
                    disabled={!!busy}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = "";
                      if (f) void loadPictures(f);
                    }}
                  />
                </label>
                <button className={`${pics.size ? btnPrimary : btnGhost} ml-auto`} disabled={!!busy} onClick={() => void createAll()}>
                  <PackagePlus className="w-4 h-4" /> {t("shop.supplierSheet.create", { n: fresh.length })}
                </button>
                {making && (
                  <button className={btnGhost} onClick={() => (stop.current = true)}>
                    {t("shop.supplierSheet.stop")}
                  </button>
                )}
              </div>
            </div>
          )}

          <ul className="divide-y divide-border-light border-t border-border-light">
            {shown.map((r) => {
              const product = linked(r.key);
              const d = draft[r.key] ?? {};
              const hint = product ? undefined : lookalike(r, linkable);
              return (
                <li key={r.key} className={`py-3 flex flex-wrap gap-3 text-sm ${d.off && !product ? "opacity-50" : ""}`}>
                  <span className="flex gap-1">
                    {(pics.get(r.key) ?? []).map((p) => (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img key={p.src} src={p.src} alt="" className="w-14 h-14 rounded object-cover bg-white" />
                    ))}
                  </span>
                  <div className="flex-1 min-w-[240px] flex flex-col gap-1.5">
                    {product ? (
                      <p className="font-medium">
                        {product.title} {product.status !== "published" && <span className="text-xs text-text-muted">({product.status})</span>}
                      </p>
                    ) : (
                      <input value={d.title ?? r.title} onChange={(e) => edit(r.key, { title: e.target.value })} className={field} aria-label={t("shop.stock.product")} />
                    )}
                    <p className="flex flex-wrap gap-1 text-xs">
                      {Object.entries(r.qty).map(([size, n]) => (
                        <span key={size} className={`rounded px-1.5 py-0.5 tabular-nums ${n ? "bg-amber-100 text-amber-800 dark:bg-amber-900 dark:text-amber-200" : "text-text-muted"}`}>
                          {size} <b>{n}</b>
                        </span>
                      ))}
                      <span className="px-1.5 py-0.5 font-semibold">= {r.total}</span>
                    </p>
                    {hint && (
                      <p className="text-xs">
                        {t("shop.supplierSheet.maybe", { title: hint.title })}{" "}
                        <button className="underline text-primary font-semibold" disabled={!!busy} onClick={() => void setLink(r, hint.id)}>
                          {t("shop.supplierSheet.same")}
                        </button>
                      </p>
                    )}
                  </div>
                  <div className="flex flex-wrap items-start gap-2">
                    {!product && (
                      <input value={priceOf(r)} onChange={(e) => edit(r.key, { price: digits(e.target.value) })} className={`${field} !w-24`} inputMode="decimal" placeholder={t("shop.supplierSheet.sell")} aria-label={t("shop.supplierSheet.sell")} />
                    )}
                    <input value={costOf(r)} onChange={(e) => edit(r.key, { cost: digits(e.target.value) })} className={`${field} !w-24`} inputMode="decimal" placeholder={t("shop.stock.cost")} aria-label={t("shop.stock.cost")} />
                    <select
                      value={product?.id ?? (d.off ? "off" : "new")}
                      disabled={!!busy}
                      onChange={(e) => {
                        const v = e.target.value;
                        edit(r.key, { off: v === "off" });
                        if (v !== "off" && v !== "new") void setLink(r, v);
                        else if (product) void setLink(r, "");
                      }}
                      className={`${field} !w-48`}
                      aria-label={t("shop.supplierSheet.goesTo")}
                    >
                      <option value="new">{t("shop.supplierSheet.asNew")}</option>
                      <option value="off">{t("shop.supplierSheet.skip")}</option>
                      {linkable.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.title}
                        </option>
                      ))}
                    </select>
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}
