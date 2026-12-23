"use client";

import { useState } from "react";
import { thumbUrl } from "@/lib/media/thumb";
import type { LocalIndex } from "@/lib/pos/catalog-store";
import { CategoryArt, artOf, type ArtKind } from "./CategoryArt";

/** A category's picture: `src` a photo, `art` a drawing. */
export type CategoryPicture = { src: string } | { art: ArtKind };

/**
 * A picture for every category (owner, 2026-12-24: staff should know a category by
 * looking at it): the one set for the category, else a drawing for its name, else
 * the photo of its first product, else a box.
 */
export function categoryPictures(categories: { id: string; name: string; image?: string | null }[], index: LocalIndex | null): Map<string, CategoryPicture> {
  return new Map(
    categories.map((c): [string, CategoryPicture] => {
      if (c.image) return [c.id, { src: c.image }];
      const art = artOf(c.name);
      if (art) return [c.id, { art }];
      const photo = index?.all.find((p) => p.image && index.meta.get(p.product_id)?.category_id === c.id)?.image;
      return [c.id, photo ? { src: photo } : { art: "box" }];
    })
  );
}

function Picture({ picture }: { picture: CategoryPicture }) {
  // The small copy, then the full picture, then the box.
  const [step, setStep] = useState(0);
  if ("art" in picture) return <CategoryArt kind={picture.art} />;
  if (step === 2) return <CategoryArt kind="box" />;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={step === 0 ? thumbUrl(picture.src) : picture.src} onError={() => setStep((s) => s + 1)} alt="" loading="lazy" draggable={false} className="w-full h-full object-cover" />
  );
}

/** Four small drawings for "All". */
function AllPicture() {
  return (
    <span className="grid grid-cols-2 grid-rows-2 w-full h-full">
      {(["jersey", "bat", "racket", "football"] as const).map((k) => (
        <CategoryArt key={k} kind={k} />
      ))}
    </span>
  );
}

/** A category button: picture on top, name under it. Without a picture it is "All". */
export function CategoryTile({ name, picture, active, onClick }: { name: string; picture?: CategoryPicture; active: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`shrink-0 snap-start w-[6.75rem] h-[7.25rem] rounded-xl border-2 bg-surface-card overflow-hidden flex flex-col text-on-surface transition active:scale-[0.97] ${active ? "border-primary shadow-md" : "border-border-light hover:border-accent-gold"}`}
    >
      <span className="block w-full h-[4.75rem] flex-shrink-0 overflow-hidden bg-white">{picture ? <Picture picture={picture} /> : <AllPicture />}</span>
      <span className={`flex-1 min-h-0 w-full px-1 flex items-center justify-center text-xs leading-tight font-semibold ${active ? "bg-primary text-white" : ""}`}>
        <span className="line-clamp-2" title={name}>{name}</span>
      </span>
    </button>
  );
}
