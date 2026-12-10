"use client";

import { useState } from "react";
import { EyeOff, ImagePlus, Loader2, Trash2 } from "lucide-react";
import "@/i18n/admin-messages";
import { useT } from "@/i18n/client";
import { api } from "@/components/admin/pos/api";
import { PublishSite } from "@/components/admin/PublishSite";
import { usePasteDrop } from "@/components/custom-jersey/usePasteDrop";
import { uploadStaffImage } from "@/lib/custom-jersey/staff-upload";
import { LOWEST_FROM, lowestPrice, normalizeFabricTiers } from "@/lib/custom-jersey/pricing";
import { OTHER_CATEGORY, categoryName, designImages, type DesignCategoryRow, type DesignRow } from "@/lib/custom-jersey/designs";
import { FABRIC_CATEGORIES, type Fabric } from "@/lib/custom-jersey/types";

/*
 * In-place editors for the staff "Edit page" mode on /custom-jersey
 * (lib/custom-jersey/edit-mode.ts). Each one takes the place of the card it
 * edits; `null` = the + card's "add new" form. They save through the same
 * admin APIs as the admin screens, which return the saved row, so the card
 * shows the change at once. Customers see it after the next publish.
 * Loaded with next/dynamic: shoppers never download this file.
 */

const DESIGNS_API = "/api/admin/custom-jersey/designs";
const SETUP_API = "/api/admin/custom-jersey";

const input =
  "w-full h-9 rounded-lg border border-border-light bg-surface-card px-2.5 text-sm text-on-surface placeholder:text-text-muted focus:outline-none focus:border-accent-gold focus:ring-2 focus:ring-accent-gold/25";
const labelCls = "flex flex-col gap-1 text-xs font-semibold text-on-surface-variant";
const box = "rounded-xl border-2 border-accent-gold bg-surface-card text-on-surface p-2.5 flex flex-col gap-2.5 shadow-lg";
const btn = "h-9 px-3 rounded-lg text-sm font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50";

const firstImage = (list: FileList | File[] | null) => [...(list ?? [])].find((f) => f.type.startsWith("image/")) ?? null;
const nameFromFile = (f: File) => f.name.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ").trim().slice(0, 120);

/**
 * Enter in a one-line box saves (and must not submit the order form the
 * fabric cards sit in); Escape cancels.
 */
function keys(save: () => void, cancel: () => void) {
  return (e: React.KeyboardEvent) => {
    if (e.key === "Escape") { e.preventDefault(); cancel(); }
    if (e.key === "Enter" && e.target instanceof HTMLInputElement && e.target.type !== "checkbox") { e.preventDefault(); save(); }
  };
}

/** A picture area: shows the current picture, click / paste / drop to replace. */
function PictureField({ src, uploading, onFile, onRemove, className }: {
  src: string | null;
  uploading: boolean;
  onFile: (f: File) => void;
  onRemove?: () => void;
  className: string;
}) {
  const { t } = useT();
  const { dragging, dropProps } = usePasteDrop((l) => { const f = firstImage(l); if (f) onFile(f); }, !uploading);
  return (
    <div className="flex flex-col gap-1">
      <label {...dropProps} className={`relative block overflow-hidden rounded-lg bg-surface-subtle cursor-pointer ${dragging ? "ring-2 ring-accent-gold" : ""} ${className}`}>
        {src ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={src} alt="" className="absolute inset-0 w-full h-full object-cover" />
        ) : null}
        <span className={`absolute inset-0 flex flex-col items-center justify-center gap-1 text-center px-2 text-xs font-semibold ${src ? "bg-black/0 hover:bg-black/45 text-transparent hover:text-white" : "text-gold-ink"} transition`}>
          {uploading ? <Loader2 className="w-6 h-6 animate-spin text-white drop-shadow" /> : <ImagePlus className="w-6 h-6" />}
          {uploading ? t("admin.pageEdit.inline.uploading") : src ? t("admin.pageEdit.inline.changePicture") : t("admin.pageEdit.inline.addPicture")}
        </span>
        <input type="file" accept="image/*" className="sr-only" disabled={uploading} onChange={(e) => { const f = firstImage(e.target.files); e.target.value = ""; if (f) onFile(f); }} />
      </label>
      {src && onRemove && !uploading && (
        <button type="button" onClick={onRemove} className="self-start text-xs text-text-muted underline">{t("admin.pageEdit.inline.removePicture")}</button>
      )}
    </div>
  );
}

function Actions({ busy, canDelete, onSave, onCancel, onDelete }: { busy: boolean; canDelete: boolean; onSave: () => void; onCancel: () => void; onDelete: () => void }) {
  const { t } = useT();
  return (
    <div className="flex items-center gap-1.5 pt-1">
      {canDelete && (
        <button type="button" onClick={onDelete} disabled={busy} aria-label={t("admin.pageEdit.inline.delete")} title={t("admin.pageEdit.inline.delete")} className={`${btn} px-2 text-badge-discount hover:bg-badge-discount/10`}>
          <Trash2 className="w-4 h-4" />
        </button>
      )}
      <button type="button" onClick={onCancel} disabled={busy} className={`${btn} ml-auto border border-border-light hover:bg-surface-subtle`}>{t("admin.pageEdit.inline.cancel")}</button>
      <button type="button" onClick={onSave} disabled={busy} className={`${btn} bg-primary text-primary-foreground hover:opacity-90`}>
        {busy && <Loader2 className="w-4 h-4 animate-spin" />}
        {t("admin.pageEdit.inline.save")}
      </button>
    </div>
  );
}

/** Edit (or, with `design = null`, add) one catalogue design in place of its card. */
export function DesignInlineEditor({ design, categories, onSaved, onDeleted, onCancel }: {
  design: DesignRow | null;
  categories: Pick<DesignCategoryRow, "slug" | "name_en" | "name_bn">[];
  onSaved: (d: DesignRow) => void;
  onDeleted: (id: string) => void;
  onCancel: () => void;
}) {
  const { t, locale } = useT();
  const [title, setTitle] = useState(design?.title ?? "");
  const [category, setCategory] = useState(design?.category ?? OTHER_CATEGORY);
  const [caption, setCaption] = useState(design?.caption ?? "");
  const [shown, setShown] = useState(design?.is_published !== false);
  const [cover, setCover] = useState<{ src: string; path?: string } | null>(design ? { src: design.image_url } : null);
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const extra = design ? designImages(design).length - 1 : 0;

  const pick = async (f: File) => {
    setErr(null);
    setUploading(true);
    try {
      const path = await uploadStaffImage(f, "gallery");
      setCover({ src: URL.createObjectURL(f), path });
      if (!title.trim()) setTitle(nameFromFile(f));
    } catch (x) {
      setErr(x instanceof Error ? x.message : "Upload failed");
    }
    setUploading(false);
  };

  const save = async () => {
    if (busy || uploading) return;
    if (!cover) return setErr(t("admin.pageEdit.inline.needPicture"));
    // A new picture replaces the cover; the design's other pictures stay.
    const images = cover.path
      ? [cover.path, ...(design ? designImages(design).filter((u) => u !== design.image_url) : [])]
      : design ? designImages(design) : [];
    setBusy(true);
    setErr(null);
    const res = await api<{ design: DesignRow }>(DESIGNS_API, {
      entity: "design",
      id: design?.id,
      images,
      title,
      caption,
      category,
      is_published: shown,
      display_order: design?.display_order ?? 0,
    });
    setBusy(false);
    if (!res.ok) return setErr(res.error);
    onSaved(res.data.design);
  };

  const remove = async () => {
    if (!design || !confirm(t("admin.pageEdit.inline.deleteConfirm", { name: design.title || design.caption || "" }))) return;
    setBusy(true);
    const res = await api(`${DESIGNS_API}?entity=design&id=${encodeURIComponent(design.id)}`, undefined, "DELETE");
    setBusy(false);
    if (!res.ok) return setErr(res.error);
    onDeleted(design.id);
  };

  // The category this design is in may be switched off (not in the public list): keep it choosable.
  const options = categories.some((c) => c.slug === category) ? categories : [...categories, { slug: category, name_en: category, name_bn: null }];

  return (
    <div className={box} onKeyDown={keys(() => void save(), onCancel)}>
      <PictureField src={cover?.src ?? null} uploading={uploading} onFile={(f) => void pick(f)} className="aspect-[4/5]" />
      {extra > 0 && <p className="text-[11px] text-text-muted -mt-1">{t("admin.pageEdit.inline.pictures", { n: extra + 1 })}</p>}
      <label className={labelCls}>{t("admin.pageEdit.inline.title")}
        <input className={input} value={title} maxLength={120} autoFocus={!!design} onChange={(e) => setTitle(e.target.value)} />
      </label>
      <label className={labelCls}>{t("admin.pageEdit.inline.category")}
        <select className={input} value={category} onChange={(e) => setCategory(e.target.value)}>
          {options.map((c) => <option key={c.slug} value={c.slug}>{categoryName(c, locale)}</option>)}
        </select>
      </label>
      <label className={labelCls}>{t("admin.pageEdit.inline.caption")}
        <textarea className={`${input} h-auto py-2 resize-none`} rows={2} maxLength={200} value={caption} onChange={(e) => setCaption(e.target.value)} />
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={shown} onChange={(e) => setShown(e.target.checked)} />
        {t("admin.pageEdit.inline.show")}
        {!shown && <EyeOff className="w-3.5 h-3.5 text-text-muted" />}
      </label>
      {err && <p className="text-xs text-badge-discount">{err}</p>}
      <Actions busy={busy || uploading} canDelete={!!design} onSave={() => void save()} onCancel={onCancel} onDelete={() => void remove()} />
    </div>
  );
}

/** Edit (or, with `fabric = null`, add) one fabric in place of its card in the order form. */
export function FabricInlineEditor({ fabric, nextOrder, onSaved, onDeleted, onCancel }: {
  fabric: Fabric | null;
  /** display_order for a new fabric (after the last one). */
  nextOrder: number;
  onSaved: (f: Fabric) => void;
  onDeleted: (id: string) => void;
  onCancel: () => void;
}) {
  const { t } = useT();
  const low = fabric ? lowestPrice(fabric) : { price: 0, from: 1 };
  const lowFrom = low.from > 1 ? low.from : LOWEST_FROM;
  const [f, setF] = useState({
    name_en: fabric?.name_en ?? "",
    name_bn: fabric?.name_bn ?? "",
    description_en: fabric?.description_en ?? "",
    description_bn: fabric?.description_bn ?? "",
    price: fabric ? String(fabric.price_per_piece) : "",
    // Empty when the quantity does not change this fabric's price.
    lowest: fabric && low.from > 1 ? String(low.price) : "",
    category: fabric?.category ?? "",
    is_active: fabric?.is_active !== false,
  });
  const [picture, setPicture] = useState<{ src: string | null; path?: string; removed?: boolean }>({ src: fabric?.image_url ?? null });
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
    setF((v) => ({ ...v, [k]: e.target instanceof HTMLInputElement && e.target.type === "checkbox" ? e.target.checked : e.target.value }));

  const pick = async (file: File) => {
    setErr(null);
    setUploading(true);
    try {
      setPicture({ src: URL.createObjectURL(file), path: await uploadStaffImage(file, "fabric") });
    } catch (x) {
      setErr(x instanceof Error ? x.message : "Upload failed");
    }
    setUploading(false);
  };

  const save = async () => {
    if (busy || uploading) return;
    const price = Number(f.price);
    if (!f.name_en.trim()) return setErr(t("admin.pageEdit.inline.needName"));
    if (f.price.trim() === "" || !Number.isFinite(price) || price < 0) return setErr(t("admin.pageEdit.inline.needPrice"));
    setBusy(true);
    setErr(null);
    const res = await api<{ row: Fabric }>(SETUP_API, {
      entity: "fabric",
      id: fabric?.id,
      name_en: f.name_en,
      name_bn: f.name_bn,
      description_en: f.description_en,
      description_bn: f.description_bn,
      price_per_piece: price,
      lowest_price: f.lowest.trim(),
      category: f.category || null,
      display_order: fabric?.display_order ?? nextOrder,
      is_active: f.is_active,
      ...(picture.path ? { image_path: picture.path } : picture.removed ? { image_url: null } : {}),
    });
    setBusy(false);
    if (!res.ok) return setErr(res.error);
    const row = res.data.row;
    onSaved({ ...row, price_per_piece: Number(row.price_per_piece), price_tiers: normalizeFabricTiers(row.price_tiers) });
  };

  const remove = async () => {
    if (!fabric || !confirm(t("admin.pageEdit.inline.deleteConfirm", { name: fabric.name_en }))) return;
    setBusy(true);
    const res = await api(`${SETUP_API}?entity=fabric&id=${encodeURIComponent(fabric.id)}`, undefined, "DELETE");
    setBusy(false);
    if (!res.ok) return setErr(res.error);
    onDeleted(fabric.id);
  };

  return (
    <div className={`${box} sm:col-span-2`} onKeyDown={keys(() => void save(), onCancel)}>
      <div className="grid sm:grid-cols-[8rem_1fr] gap-3">
        <PictureField
          src={picture.src}
          uploading={uploading}
          onFile={(file) => void pick(file)}
          onRemove={() => setPicture({ src: null, removed: true })}
          className="aspect-square w-32 sm:w-full"
        />
        <div className="grid sm:grid-cols-2 gap-2.5">
          <label className={labelCls}>{t("admin.pageEdit.inline.nameEn")}
            <input className={input} value={f.name_en} maxLength={80} autoFocus onChange={set("name_en")} />
          </label>
          <label className={labelCls}>{t("admin.pageEdit.inline.nameBn")}
            <input className={input} value={f.name_bn} maxLength={80} onChange={set("name_bn")} />
          </label>
          <label className={labelCls}>{t("admin.pageEdit.inline.descEn")}
            <textarea className={`${input} h-auto py-2 resize-none`} rows={2} maxLength={400} value={f.description_en} onChange={set("description_en")} />
          </label>
          <label className={labelCls}>{t("admin.pageEdit.inline.descBn")}
            <textarea className={`${input} h-auto py-2 resize-none`} rows={2} maxLength={400} value={f.description_bn} onChange={set("description_bn")} />
          </label>
          <label className={labelCls}>{t("admin.pageEdit.inline.priceOne")}
            <input type="number" min={0} inputMode="numeric" className={input} value={f.price} onChange={set("price")} />
          </label>
          <label className={labelCls}>{t("admin.pageEdit.inline.lowest", { n: lowFrom })}
            <input type="number" min={0} inputMode="numeric" className={input} value={f.lowest} onChange={set("lowest")} />
          </label>
          <p className="sm:col-span-2 text-xs text-text-muted">{t("admin.pageEdit.inline.lowestHint", { n: lowFrom })}</p>
          <label className={labelCls}>{t("admin.pageEdit.inline.group")}
            <select className={input} value={f.category} onChange={set("category")}>
              <option value="">{t("admin.pageEdit.inline.noGroup")}</option>
              {FABRIC_CATEGORIES.map((c) => (
                <option key={c} value={c}>{t(`customJersey.fabric.cat.${c}.name`)}</option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-2 text-sm sm:pt-5">
            <input type="checkbox" checked={f.is_active} onChange={set("is_active")} />
            {t("admin.pageEdit.inline.show")}
          </label>
        </div>
      </div>
      {err && <p className="text-xs text-badge-discount">{err}</p>}
      <Actions busy={busy || uploading} canDelete={!!fabric} onSave={() => void save()} onCancel={onCancel} onDelete={() => void remove()} />
    </div>
  );
}

/** The "Publish site" card, shown under the edit bar while edit mode is on. */
export function EditModePublish() {
  return <PublishSite />;
}
