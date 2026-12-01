import { create } from "zustand";

/**
 * What a product card already knows, shown the moment it is tapped while the
 * product page loads (components/product/ProductPreview.tsx, drawn by
 * SiteChrome). The picture is the grid thumbnail, already in the browser's
 * cache, so name, price and photo appear at once; the real page replaces it
 * when the address changes.
 */
export interface ProductPreviewData {
  /** Pathname of the product page, e.g. /products/barca-home-2026. */
  href: string;
  title: string;
  /** Small label above the title (sport or category). */
  section?: string;
  image?: string;
  price: number;
  /** Struck-through price, when there is a saving. */
  was?: number;
  offPercent?: number;
}

/** A page that arrives faster than this never shows the preview (no flash). */
const SHOW_AFTER = 80;
/** Give up and show the old page again if the product page never came. */
const MAX_WAIT = 15_000;

interface NavPreviewState {
  preview: ProductPreviewData | null;
  show: (p: ProductPreviewData) => void;
  clear: () => void;
}

let showTimer: ReturnType<typeof setTimeout> | undefined;
let safetyTimer: ReturnType<typeof setTimeout> | undefined;

export const useNavPreview = create<NavPreviewState>((set) => ({
  preview: null,
  show: (p) => {
    clearTimeout(showTimer);
    clearTimeout(safetyTimer);
    showTimer = setTimeout(() => set({ preview: p }), SHOW_AFTER);
    safetyTimer = setTimeout(() => set({ preview: null }), MAX_WAIT);
  },
  clear: () => {
    clearTimeout(showTimer);
    clearTimeout(safetyTimer);
    set((s) => (s.preview ? { preview: null } : s));
  },
}));
