"use client";

import { thumbUrl } from "@/lib/media/thumb";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTheme } from "@/lib/theme";
import { useAdminAccess } from "@/components/admin/access";
import { ArrowLeft, Camera, Coins, EllipsisVertical, MapPin, Phone, History, Menu, PauseCircle, Plus, Printer, ScanLine, Search, Shirt, Ticket, Trash2, Upload, X, ShoppingCart, LayoutGrid, LifeBuoy, Monitor, Moon, Sun, Download, Banknote, RotateCw, ChevronLeft, Grid3x3, KeyRound, UserRound, Eye, EyeOff, Pencil, Check, ChevronDown, Store, FolderPlus, PackagePlus, Truck } from "lucide-react";
import { ScrollRow } from "@/components/ui/ScrollRow";
import { useT } from "@/i18n/client";
import { useConfirm } from "@/components/ui/confirm";
import PageSkeleton, { SkeletonRows, SkeletonTiles } from "@/components/ui/PageSkeleton";
import { agreedSplit, lineDiscount, payNow, taka, type CartLine, type PayRow, type PosProduct, type PosVariant, type SaleDetail, type SupplierHas } from "@/lib/pos/types";
import { OFFLINE, REGISTER } from "@/components/admin/nav";
import { LanguageToggle } from "@/components/layout/Preferences";
import { api, btnGhost, btnPrimary, dateTime, field } from "../api";
import { CameraScan } from "../CameraScan";
import { DayTab, LastCloseButton, type SessionInfo } from "../DayTab";
import { CategoryTile, categoryPictures } from "./CategoryTile";
import { CustomRegister } from "./CustomRegister";
import { useUrlState } from "@/lib/url-state";
import { Dialog, OrderPad, SwipeRow, applyKey, cleanAmount, type OrderMode, type PadKey } from "./parts";
import { ONE_CASH, PayBox, PaySummary } from "./PayBox";
import { useFold } from "./use-fold";
import { ModeSwitch } from "../ModeSwitch";
import { DEFAULT_LOYALTY_RULES, maxRedeemable, pointsValue, type LoyaltyRules } from "@/lib/loyalty";
import { OrdersView } from "./OrdersView";
import { NewCategory, NewProduct, ProductEditor } from "@/components/admin/purchases/QuickAdd";
import { searchLocal, useCatalogIndex } from "@/lib/pos/catalog-store";
import { labelRef } from "@/lib/pos/label-code";

interface Held {
  id: string;
  label: string;
  payload: { lines: CartLine[]; phone: string; name: string; address?: string; billDiscount: string; billPct?: string; extraCharge?: string; coupon: string; pays?: PayRow[]; later?: boolean; note?: string };
}

/** Before the session info arrives (or before the points migration): no points. */
const NO_POINTS: LoyaltyRules = { ...DEFAULT_LOYALTY_RULES, enabled: false };

interface KnownCustomer {
  id: string;
  name: string | null;
  marketing_consent: boolean;
  address?: string | null;
  is_blacklisted: boolean;
  /** Loyalty points (from 20261129120000). */
  points_balance?: number;
  /** Still owed on earlier shop bills (20261223100000). */
  due?: number;
  stats: { total_spent: number; last_purchase_at: string | null } | null;
}

interface CustomerSuggestion {
  id: string;
  phone: string;
  name: string | null;
  address: string | null;
  is_blacklisted: boolean;
  last_purchase_at: string | null;
}

interface Done {
  sale_id: string;
  receipt_no: string;
  total: number;
  change_due: number;
  due_amount?: number;
  pickup_status?: string;
  /** Has pieces a supplier must bring first. */
  preorder?: boolean;
  points_used?: number;
  points_earned?: number;
  points_balance?: number | null;
}

interface Listing {
  products: PosProduct[];
  scanned: string | null;
  has_more?: boolean;
  categories?: { id: string; name: string; image?: string | null }[];
  categoriesHasMore?: boolean;
}

type Page = { products: PosProduct[]; hasMore: boolean };

interface PastSale {
  id: string;
  receipt_no: string;
  customer_name: string | null;
  customer_phone: string | null;
  total: number;
  status: string;
  created_at: string;
}

/** Chrome's install prompt, kept so the menu can show "Install app". */
type InstallPromptEvent = Event & { prompt: () => Promise<void> };

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return parts.length > 1 ? parts.map((p) => p[0]).join("").slice(0, 3).toUpperCase() : name;
}

type Popup = "shop" | "customer" | "discount" | "held" | "past" | "custom" | "drawer" | "note" | "menu" | "more" | "newProduct" | "newCategory" | null;
type Mode = OrderMode;

/** A bill parked in another order tab (kept in this browser tab only). */
interface Draft {
  no: number;
  lines: CartLine[];
  selected: string | null;
  phone: string;
  name: string;
  address: string;
  coupon: string;
  couponOff: { code: string; amount: number } | null;
  billDiscount: string;
  billPct: string;
  extraCharge: string;
  note: string;
  pays: PayRow[];
  later: boolean;
  heldId: string | null;
}

/** "Can bring in 1 day", next to "Supplier Stock". Such a piece is sold as a pre-order: advance now, handed over later. */
const bringText = (t: ReturnType<typeof useT>["t"], days: number) => (days > 0 ? t("shop.register.bring", { d: days }) : t("shop.register.bringToday"));

/**
 * The register (roadmap 4.1–4.3), full screen. Left: the bill with its
 * payment (method, amount now, due), number pad and one Save button; there is
 * no second payment page (owner, 2026-12-23). Right: categories and the product
 * grid; a barcode scan goes straight into the bill.
 */
export function Register() {
  const { t } = useT();
  const confirm = useConfirm();
  const searchRef = useRef<HTMLInputElement>(null);
  const [info, setInfo] = useState<SessionInfo | null>(null);
  const [fatal, setFatal] = useState<string | null>(null);
  // The shop chosen on the dashboard card (?shop=), used until a drawer is open.
  const [wantedShop, setWantedShop] = useState("");

  const [serverCategories, setCategories] = useState<{ id: string; name: string; image?: string | null }[]>([]);
  const [category, setCategory] = useState("");
  // Camera scanner panel (QR or barcode read by the phone/PC camera).
  const [camera, setCamera] = useState(false);
  // Small "added" note after a scan, so the cashier sees the new count without looking at the bill.
  const [scanToast, setScanToast] = useState<{ id: number; name: string; qty: number } | null>(null);
  useEffect(() => {
    if (!scanToast) return;
    const timer = setTimeout(() => setScanToast(null), 2200);
    return () => clearTimeout(timer);
  }, [scanToast]);
  const [q, setQ] = useState("");
  const [serverProducts, setProducts] = useState<PosProduct[] | null>(null);
  // Lazy loading: the grid and the category row fetch one screenful at a time.
  const [serverHasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [serverCatsHasMore, setCatsHasMore] = useState(false);
  const [loadingCats, setLoadingCats] = useState(false);
  const gridScroll = useRef<HTMLDivElement>(null);
  const gridEnd = useRef<HTMLDivElement>(null);
  const catScroll = useRef<HTMLDivElement>(null);
  const catEnd = useRef<HTMLDivElement>(null);
  const [picking, setPicking] = useState<PosProduct | null>(null);

  const [lines, setLines] = useState<CartLine[]>([]);
  // For callbacks that must see the newest bill without re-creating themselves.
  const linesRef = useRef<CartLine[]>([]);
  useEffect(() => {
    linesRef.current = lines;
  }, [lines]);
  // The bill line swiped open (shows + / − / delete).
  const [swiped, setSwiped] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>("qty");
  // What has been typed on the pad for the selected line, so "1" then "2" gives 12.
  const [typed, setTyped] = useState<{ key: string; mode: Mode; text: string } | null>(null);

  const [phone, setPhone] = useState("");
  const [name, setName] = useState("");
  // The customer found for a number, kept with that number so a changed number never shows the old match.
  const [lookup, setLookup] = useState<{ phone: string; customer: KnownCustomer | null } | null>(null);
  const known = lookup?.phone === phone ? lookup.customer : null;
  // Customer picker: recent buyers when the box is empty, matches as you type.
  // The list filters by what is typed in the phone box (or the name box when phone is empty).
  // Search box in the customer popup; when empty, the list follows what is typed in the fields.
  const [custSearch, setCustSearch] = useState("");
  const [custSaving, setCustSaving] = useState(false);
  const [custError, setCustError] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<{ q: string; list: CustomerSuggestion[] } | null>(null);
  // For home delivery: kept with the sale and on the customer.
  const [address, setAddress] = useState("");
  const custQuery = custSearch.trim() || phone.trim() || name.trim() || address.trim();
  const [coupon, setCoupon] = useState("");
  const [couponOff, setCouponOff] = useState<{ code: string; amount: number } | null>(null);
  const [billDiscount, setBillDiscount] = useState("");
  // Money taken on top of the goods' price, when the agreed total is higher.
  const [extraCharge, setExtraCharge] = useState("");
  // Bill discount as a % of the goods (whole taka); "" = off. It follows the goods when items change.
  const [billPct, setBillPct] = useState("");
  // Which box under the total the pad types into: "pct" (% off), "agreed" ("taking from customer")
  // or "pay0" / "pay1" (what the customer gives now, one per way of paying).
  const [box, setBox] = useState<"pct" | "agreed" | "pay0" | "pay1" | null>(null);
  const inBox = box !== null;
  // Folded away to leave more room for the items (owner, 2026-12-24).
  const [payFolded, setPayFolded] = useFold("pay");
  const [padFolded, setPadFolded] = useFold("pad");
  const agreeing = box === "agreed";
  const payRow = box === "pay0" ? 0 : box === "pay1" ? 1 : null;
  // The pad's first digit in the % or a payment box starts a new number; later ones add to it.
  const [pctTyped, setPctTyped] = useState(false);
  // `agreedText` = what was typed in the "taking from customer" box.
  const [agreedText, setAgreedText] = useState<string | null>(null);
  // Loyalty points the customer spends on this bill (0 = none).
  const [pointsUse, setPointsUse] = useState(0);
  const [note, setNote] = useState("");

  const [held, setHeld] = useState<Held[]>([]);
  const [heldId, setHeldId] = useState<string | null>(null);
  const [view, setView] = useUrlState<"register" | "orders" | "custom">("type", "register", {
    toUrl: (v) => (v === "custom" ? "custom-jersey" : v),
    fromUrl: (s) => (s === "custom-jersey" ? "custom" : s === "orders" ? "orders" : null),
  });
  const [pays, setPays] = useState<PayRow[]>(ONE_CASH);
  // The goods stay in the shop for now: reserved, or a racket being strung.
  const [later, setLater] = useState(false);
  const [done, setDone] = useState<Done | null>(null);
  // Orders opened from a customer's due: their number, with only open bills listed.
  const [ordersQ, setOrdersQ] = useState("");
  const [popupRaw, setPopupRaw] = useUrlState<NonNullable<Popup> | "">("popup", "", {
    fromUrl: (s) => (["customer", "discount", "held", "past", "drawer", "note", "menu", "more", "newProduct", "newCategory"].includes(s) ? (s as NonNullable<Popup>) : null),
  });
  const popup: Popup = popupRaw || null;
  const setPopup = useCallback((p: Popup) => setPopupRaw(p ?? ""), [setPopupRaw]);
  const [pane, setPane] = useState<"products" | "bill">("products"); // phones show one at a time
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [openShop, setOpenShop] = useState("");
  const [past, setPast] = useState<PastSale[] | null>(null);
  const [pastQ, setPastQ] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [float, setFloat] = useState("");
  // Order tabs: the open bill is `orderNo`; the others wait in `drafts`.
  const [orderNo, setOrderNo] = useState(1001);
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const nextNo = useRef(1002);
  const MAX_ORDERS = 5;
  const atMax = drafts.length + 1 >= MAX_ORDERS;

  const loadInfo = useCallback(async () => {
    const res = await api<SessionInfo>("/api/admin/pos/session");
    if (!res.ok) return setFatal(res.error);
    setFatal(null);
    setInfo(res.data);
  }, []);
  const loadHeld = useCallback(async () => {
    const res = await api<{ held: Held[] }>("/api/admin/pos/held");
    if (res.ok) setHeld(res.data.held);
  }, []);

  const { theme, toggle: toggleTheme } = useTheme();
  const { userName, isStaff } = useAdminAccess();
  // Creating products/categories needs an admin account (the APIs use requireAdmin).
  const canAdd = !isStaff;
  const [newMenu, setNewMenu] = useState(false);
  // "Edit products" mode: tapping a tile opens the full product form instead of adding it to the bill.
  const [editProducts, setEditProducts] = useState(false);
  const [editingProduct, setEditingProduct] = useState<string | null>(null);
  // Same "New" forms as the purchase screen: the full product form and the category form.
  const openAdd = (tab: "product" | "category") => setPopup(tab === "product" ? "newProduct" : "newCategory");
  const router = useRouter();
  const [installPrompt, setInstallPrompt] = useState<InstallPromptEvent | null>(null);
  useEffect(() => {
    const keep = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as InstallPromptEvent);
    };
    window.addEventListener("beforeinstallprompt", keep);
    return () => window.removeEventListener("beforeinstallprompt", keep);
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      setWantedShop(new URLSearchParams(window.location.search).get("shop") ?? "");
      void loadInfo();
      void loadHeld();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadInfo, loadHeld]);

  const sessionOpen = Boolean(info?.session);
  const showroomId = info?.session?.showroom_id ?? info?.showrooms.find((s) => s.id === wantedShop)?.id ?? info?.showrooms[0]?.id ?? "";
  const shopName = info?.showrooms.find((s) => s.id === showroomId)?.name ?? "";
  const maxDiscount = info?.max_discount_percent ?? 0;
  const canManage = info?.can_manage ?? false;
  const loyalty = info?.loyalty ?? NO_POINTS;

  // The catalogue kept on this device (lib/pos/catalog-store.ts). Once it and
  // this shop's stock are here, the grid, categories and scans run locally;
  // until then (first open on a new device) the server answers as before.
  // Opens from the device copy, then checks in the background (see the hook).
  const { catalog, index, check: checkCatalog, loadStock } = useCatalogIndex(showroomId);
  // list() reads the newest index through a ref, so a stock refresh updates
  // the cards without re-running the search (which would scroll to the top).
  const indexRef = useRef(index);
  useEffect(() => {
    indexRef.current = index;
  }, [index]);
  const localReady = index !== null;
  const [localView, setLocalView] = useState({ term: "", cat: "", count: 0 });
  const localAll = useMemo(() => (index ? searchLocal(index, localView.term, localView.cat).products : null), [index, localView.term, localView.cat]);
  const products = localAll ? localAll.slice(0, localView.count || 60) : serverProducts;
  const hasMore = localAll ? localAll.length > (localView.count || 60) : serverHasMore;
  const categories = catalog ? catalog.categories : serverCategories;
  const catPictures = useMemo(() => categoryPictures(categories, index), [categories, index]);
  const catsHasMore = catalog ? false : serverCatsHasMore;

  /**
   * Add one piece. `scan` = the text a scanner typed: a 20-digit label number
   * may carry a lot or piece number (lib/pos/label-code.ts labelRef), which
   * goes with the line so the sale takes from that exact lot / piece.
   */
  const addLine = useCallback((p: PosProduct, v: PosVariant, scan?: string) => {
    const key = `${p.product_id}:${v.variant_id ?? ""}`;
    const name = `${p.title}${v.label ? ` (${v.label})` : ""}`;
    setError(null);
    setCouponOff(null);
    setPicking(null);
    // Nothing on the shelf: only a pre-order of a supplier's piece, picked by hand. A scanned
    // piece is in the shop, so there the count is wrong. Ask for the newest count.
    if (v.available <= 0 && (scan || !v.bring || p.track_units)) {
      setError(`${name}: ${v.bring ? `${t("shop.register.supplierStock", { n: v.bring.n })} (${bringText(t, v.bring.days)})` : t("shop.register.soldOut")}`);
      void loadStock(showroomId);
      return;
    }
    const ref = scan ? labelRef(scan, v.barcode ?? v.sku) : null;
    // Numbered products: only a scan of the piece's own label adds it.
    if (p.track_units && ref?.kind !== "unit") {
      setError(t("shop.register.scanEachPiece", { name }));
      return;
    }
    const current = linesRef.current.find((l) => l.key === key);
    if (ref?.kind === "unit" && current?.unit_nos?.includes(ref.no)) {
      setError(t("shop.register.pieceInBill", { no: ref.no }));
      return;
    }
    setSelected(key);
    setMode("qty");
    setTyped(null);
    setBox(null);
    if (scan) setScanToast({ id: Date.now(), name, qty: (current?.quantity ?? 0) + 1 });
    const lots = ref?.kind === "lot" ? [ref.no] : [];
    const units = ref?.kind === "unit" ? [ref.no] : [];
    setLines((list) => {
      if (list.some((l) => l.key === key)) {
        return list.map((l) =>
          l.key === key
            ? {
                ...l,
                quantity: l.quantity + 1,
                ...(lots.length ? { lot_nos: [...new Set([...(l.lot_nos ?? []), ...lots])] } : {}),
                ...(units.length ? { unit_nos: [...(l.unit_nos ?? []), ...units] } : {}),
              }
            : l
        );
      }
      return [
        ...list,
        {
          key, product_id: p.product_id, variant_id: v.variant_id, title: p.title, label: v.label, price: p.price, available: v.available, quantity: 1, discount: 0,
          ...(lots.length ? { lot_nos: lots } : {}),
          ...(p.track_units ? { track: true, unit_nos: units } : {}),
        },
      ];
    });
  }, [t, loadStock, showroomId]);

  // The grid: the chosen category, or what the search box says. The newest answer wins.
  //
  // Stale-while-revalidate: a list seen before (same shop, category or search)
  // shows at once from `cache`, then the fresh answer replaces it, because
  // stock changes with every sale. The cache lives as long as the register.
  const request = useRef(0);
  const gotCategories = useRef(false);
  const cache = useRef(new Map<string, Page>());
  /** How many tiles fit the grid's visible area (plus one row), so the first load is just a screenful. */
  const screenful = useCallback(() => {
    const el = gridScroll.current;
    const w = (el?.clientWidth ?? window.innerWidth) - 16;
    const h = el?.clientHeight ?? window.innerHeight;
    const cols = Math.max(2, Math.floor((w + 8) / 158)); // 150px tiles + 8px gap
    const rows = Math.ceil(h / 168) + 1; // 160px tiles + 8px gap
    return Math.min(100, cols * rows);
  }, []);
  const catScreenful = useCallback(() => Math.min(60, Math.ceil((catScroll.current?.clientWidth ?? window.innerWidth) / 168) + 2), []);
  const listUrl = useCallback(
    (term: string, cat: string, withCategories: boolean, offset = 0) => {
      const params = new URLSearchParams({ showroom_id: showroomId });
      if (term) params.set("q", term);
      else {
        if (cat) params.set("category_id", cat);
        params.set("limit", String(screenful()));
        params.set("offset", String(offset));
      }
      if (withCategories) {
        params.set("categories", "1");
        params.set("cat_limit", String(catScreenful()));
      }
      return `/api/admin/pos/products?${params}`;
    },
    [showroomId, screenful, catScreenful]
  );
  const list = useCallback(
    async (term: string, submitted: boolean) => {
      if (!showroomId) return;
      const mine = ++request.current;
      const local = indexRef.current;
      if (localReady && local) {
        const found = searchLocal(local, term, category);
        if (submitted && found.scanned) {
          const product = found.products.find((p) => p.variants.some((v) => v.variant_id === found.scanned));
          const variant = product?.variants.find((v) => v.variant_id === found.scanned);
          if (product && variant) {
            addLine(product, variant, term);
            setQ("");
            searchRef.current?.focus();
            return;
          }
        }
        // A scan the device copy doesn't know (a product added a moment ago):
        // ask the server below, and refresh the copy.
        if (!(submitted && term && !found.products.length)) {
          setLocalView({ term, cat: category, count: screenful() });
          gridScroll.current?.scrollTo({ top: 0 });
          return;
        }
        void checkCatalog();
      }
      const key = `${showroomId}|${term ? `q:${term.toLowerCase()}` : `c:${category}`}`;
      const cached = cache.current.get(key);
      // A scan must add the item, so it never answers from the cache.
      if (cached && !submitted) {
        setProducts(cached.products);
        setHasMore(cached.hasMore);
      }
      const res = await api<Listing>(listUrl(term, category, !gotCategories.current));
      const page: Page | null = res.ok ? { products: res.data.products, hasMore: !term && Boolean(res.data.has_more) } : null;
      if (mine !== request.current) {
        if (page) cache.current.set(key, page);
        return;
      }
      if (!res.ok || !page) return setError(res.ok ? null : res.error);
      if (res.data.categories) {
        gotCategories.current = true;
        setCategories(res.data.categories);
        setCatsHasMore(Boolean(res.data.categoriesHasMore));
      }
      cache.current.set(key, page);
      // A barcode scan (the scanner presses Enter): straight into the bill, ready for the next scan.
      if (submitted && res.data.scanned) {
        const product = res.data.products.find((p) => p.variants.some((v) => v.variant_id === res.data.scanned));
        const variant = product?.variants.find((v) => v.variant_id === res.data.scanned);
        if (product && variant) {
          addLine(product, variant, term);
          setQ("");
          searchRef.current?.focus();
          return;
        }
      }
      setProducts(page.products);
      setHasMore(page.hasMore);
      gridScroll.current?.scrollTo({ top: 0 });
    },
    [showroomId, category, addLine, listUrl, localReady, screenful, checkCatalog]
  );

  // Next page of the grid, when the shopper scrolls near its bottom.
  const moreBusy = useRef(false);
  const loadMore = useCallback(async () => {
    if (localAll) return setLocalView((v) => ({ ...v, count: (v.count || 60) + screenful() }));
    if (moreBusy.current || !hasMore || q.trim() || !products) return;
    moreBusy.current = true;
    setLoadingMore(true);
    const mine = request.current;
    const key = `${showroomId}|c:${category}`;
    const res = await api<Listing>(listUrl("", category, false, products.length));
    moreBusy.current = false;
    setLoadingMore(false);
    if (mine !== request.current) return; // the category or search changed meanwhile
    if (!res.ok) {
      setHasMore(false);
      return setError(res.error);
    }
    const seen = new Set(products.map((p) => p.product_id));
    const next = [...products, ...res.data.products.filter((p) => !seen.has(p.product_id))];
    const more = Boolean(res.data.has_more);
    setProducts(next);
    setHasMore(more);
    cache.current.set(key, { products: next, hasMore: more });
  }, [hasMore, q, products, showroomId, category, listUrl, localAll, screenful]);

  useEffect(() => {
    const el = gridEnd.current;
    if (!el || !hasMore) return;
    const io = new IntersectionObserver((e) => e[0]?.isIntersecting && void loadMore(), {
      root: gridScroll.current,
      rootMargin: "0px 0px 400px 0px",
    });
    io.observe(el);
    return () => io.disconnect();
  }, [hasMore, loadMore]);

  // Next page of categories, when the row is scrolled to its right end.
  const catsBusy = useRef(false);
  const loadMoreCats = useCallback(async () => {
    if (catsBusy.current || !catsHasMore || !showroomId) return;
    catsBusy.current = true;
    setLoadingCats(true);
    const params = new URLSearchParams({ showroom_id: showroomId, categories_only: "1", cat_offset: String(categories.length), cat_limit: String(catScreenful()) });
    const res = await api<Listing>(`/api/admin/pos/products?${params}`);
    catsBusy.current = false;
    setLoadingCats(false);
    if (!res.ok) {
      setCatsHasMore(false);
      return setError(res.error);
    }
    const seen = new Set(categories.map((c) => c.id));
    setCategories([...categories, ...(res.data.categories ?? []).filter((c) => !seen.has(c.id))]);
    setCatsHasMore(Boolean(res.data.categoriesHasMore));
  }, [catsHasMore, showroomId, categories, catScreenful]);

  useEffect(() => {
    const el = catEnd.current;
    if (!el || !catsHasMore) return;
    const io = new IntersectionObserver((e) => e[0]?.isIntersecting && void loadMoreCats(), {
      root: catScroll.current,
      rootMargin: "0px 300px 0px 0px",
    });
    io.observe(el);
    return () => io.disconnect();
  }, [catsHasMore, loadMoreCats]);

  // Prefetch: once the categories are known, fill the cache for the first few
  // in the background, one at a time, so the first tap on each is instant.
  useEffect(() => {
    if (!showroomId || !categories.length || catalog) return;
    let stopped = false;
    const timer = setTimeout(async () => {
      for (const c of categories.slice(0, 8)) {
        const key = `${showroomId}|c:${c.id}`;
        if (stopped) return;
        if (cache.current.has(key)) continue;
        const res = await api<Listing>(listUrl("", c.id, false));
        if (res.ok && !cache.current.has(key)) cache.current.set(key, { products: res.data.products, hasMore: Boolean(res.data.has_more) });
      }
    }, 1500);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [showroomId, categories, listUrl, catalog]);

  // A barcode scanner "types" the whole code in a few milliseconds. When the
  // text came in that fast, treat it as a scan and add the item without Enter.
  const typing = useRef({ first: 0, last: 0 });
  useEffect(() => {
    const term = q.trim();
    if (term.length === 1) return;
    const { first, last } = typing.current;
    const scanned = term.length >= 4 && last - first < term.length * 35;
    const timer = setTimeout(() => void list(term, scanned), !term ? 0 : scanned ? 120 : 300);
    return () => clearTimeout(timer);
  }, [q, list]);

  // A scan while nothing is focused (after a tap on the grid or bill) still
  // goes into the search box, so the scanner works from anywhere on the register.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.ctrlKey || e.metaKey || e.altKey || e.key.length !== 1) return;
      const el = document.activeElement as HTMLElement | null;
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
      if (document.querySelector('[role="dialog"]')) return;
      searchRef.current?.focus();
    }
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  useEffect(() => {
    if (popup !== "customer") return;
    const q = custQuery.trim();
    let cancelled = false;
    const timer = setTimeout(() => {
      void api<{ customers: CustomerSuggestion[] }>(`/api/admin/pos/customer?q=${encodeURIComponent(q)}`).then((res) => {
        if (!cancelled && res.ok) setSuggestions({ q, list: res.data.customers ?? [] });
      });
    }, q ? 250 : 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [popup, custQuery]);

  // Phone number -> the customer we already know (website and shop share one list).
  useEffect(() => {
    if (phone.replace(/\D/g, "").length < 11) return;
    let cancelled = false;
    void api<{ customer: KnownCustomer | null }>(`/api/admin/pos/customer?phone=${encodeURIComponent(phone)}`).then((res) => {
      if (cancelled || !res.ok) return;
      setLookup({ phone, customer: res.data.customer });
      if (res.data.customer?.name) setName((n) => n || res.data.customer?.name || "");
      if (res.data.customer?.address) setAddress((a) => a || res.data.customer?.address || "");
    });
    return () => {
      cancelled = true;
    };
  }, [phone]);

  const totals = useMemo(() => {
    const subtotal = lines.reduce((s, l) => s + l.price * l.quantity, 0);
    const lineDiscounts = lines.reduce((s, l) => s + lineDiscount(l), 0);
    const couponAmount = couponOff?.amount ?? 0;
    const afterLines = Math.max(0, subtotal - lineDiscounts - couponAmount);
    const pct = Math.min(100, Math.max(0, Number(billPct) || 0));
    const bill = billPct !== "" ? Math.min(Math.round((afterLines * pct) / 100), afterLines) : Math.min(Math.max(0, Number(billDiscount) || 0), afterLines);
    const extra = lines.length && billPct === "" ? Math.max(0, Number(extraCharge) || 0) : 0;
    const beforePoints = Math.round((afterLines - bill + extra) * 100) / 100;
    // Points come off last and don't count against the discount limit (pos_create_sale).
    const pointsMax = known ? maxRedeemable(beforePoints, known.points_balance ?? 0, loyalty) : 0;
    const points = pointsUse > 0 && pointsUse <= pointsMax ? pointsUse : 0;
    const pointsOff = Math.min(pointsValue(points, loyalty), beforePoints);
    return { subtotal, manual: lineDiscounts + bill, bill, goods: afterLines, extra, agreed: bill > 0 || extra > 0, beforePoints, points, pointsMax, pointsOff, total: Math.round((beforePoints - pointsOff) * 100) / 100, pieces: lines.reduce((s, l) => s + l.quantity, 0) };
  }, [lines, couponOff, billDiscount, billPct, extraCharge, known, pointsUse, loyalty]);
  const pay = payNow(totals.total, pays);
  const overLimit = !canManage && totals.manual > (totals.subtotal * maxDiscount) / 100 + 0.001;

  // Stock: the newest count on this device (refreshed after each sale), else what it was when added.
  const liveStock = useMemo(() => (index ? new Map<string, number>(index.all.flatMap((p) => p.variants.map((v): [string, number] => [`${p.product_id}:${v.variant_id ?? ""}`, v.available]))) : null), [index]);
  const stockOf = (l: CartLine) => liveStock?.get(l.key) ?? l.available;
  // Pre-order: what the shelf does not have comes from a supplier. Pieces with their own number must be here to be scanned.
  const liveBring = useMemo(() => new Map((index?.all ?? []).flatMap((p) => p.variants.flatMap((v): [string, SupplierHas][] => (v.bring ? [[`${p.product_id}:${v.variant_id ?? ""}`, v.bring]] : [])))), [index]);
  const bringOf = (l: CartLine) => (l.track ? undefined : liveBring.get(l.key));
  const overStock = lines.filter((l) => l.quantity > stockOf(l) + (bringOf(l)?.n ?? 0));
  const preorder = lines.some((l) => l.quantity > stockOf(l));
  // Pre-ordered goods are always collected later.
  const collectLater = later || preorder;
  const stockBlock = overStock.length ? t("shop.register.overStock", { items: overStock.map((l) => `${l.title}${l.label ? ` (${l.label})` : ""}: ${stockOf(l) + (bringOf(l)?.n ?? 0)}`).join(", ") }) : null;
  // Paisa: the bill discount that makes the total a whole taka.
  const paisa = Math.round((totals.total - Math.floor(totals.total)) * 100) / 100;
  const roundOff = () => {
    // A % discount becomes a fixed one here: the paisa is added to it.
    if (billPct !== "") {
      setBillPct("");
      return setBillDiscount(String(Math.round((totals.bill + paisa) * 100) / 100));
    }
    if (totals.extra >= paisa) return setExtraCharge(String(Math.round((totals.extra - paisa) * 100) / 100));
    setBillDiscount(String(Math.round(((Number(billDiscount) || 0) + paisa) * 100) / 100));
  };

  // What the customer pays for the whole bill, typed by staff: the difference from the goods'
  // price becomes the bill discount or the extra charge. Items added later go on top of it.
  // What was typed is shown only while it is still the bill's total; else the total itself.
  const typedAgreed = agreedText !== null && (agreedText === "" ? !totals.agreed : Number(agreedText) === totals.beforePoints);
  const agreedShown = typedAgreed ? agreedText : totals.agreed ? String(totals.beforePoints) : "";
  function setAgreed(text: string) {
    const split = text === "" ? { discount: 0, extra: 0 } : agreedSplit(totals.goods, Number(text) || 0);
    setAgreedText(text);
    setBillPct("");
    setBillDiscount(split.discount ? String(split.discount) : "");
    setExtraCharge(split.extra ? String(split.extra) : "");
  }
  // % off the whole bill: replaces a typed "taking from customer" amount or extra charge.
  function setPct(text: string) {
    setBillPct(text !== "" && Number(text) > 100 ? "100" : text);
    setBillDiscount("");
    setExtraCharge("");
    setAgreedText(null);
  }

  function reset() {
    setLines([]);
    setSelected(null);
    setTyped(null);
    setMode("qty");
    setPhone("");
    setName("");
    setLookup(null);
    setAddress("");
    setCoupon("");
    setCouponOff(null);
    setBillDiscount("");
    setBillPct("");
    setExtraCharge("");
    setBox(null);
    setAgreedText(null);
    setPointsUse(0);
    setNote("");
    setPays(ONE_CASH);
    setLater(false);
    setHeldId(null);
    setError(null);
    setPane("products");
    setQ("");
    searchRef.current?.focus();
  }

  const setLine = (key: string, patch: Partial<CartLine>) => {
    const line = lines.find((l) => l.key === key);
    // A numbered product: more pieces only by scanning them; fewer drops the last scanned.
    if (line?.track && patch.quantity !== undefined) {
      if (patch.quantity > (line.unit_nos?.length ?? 0)) {
        setError(t("shop.register.scanEachPiece", { name: `${line.title}${line.label ? ` (${line.label})` : ""}` }));
        return;
      }
      patch = { ...patch, unit_nos: (line.unit_nos ?? []).slice(0, patch.quantity) };
    }
    setCouponOff(null);
    setLines((current) => current.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  };
  const removeLine = (key: string) => {
    setCouponOff(null);
    // The last item is gone: an agreed price must not carry over to the next goods.
    if (lines.length === 1) {
      setAgreed("");
      setPays(ONE_CASH);
    }
    setLines((current) => current.filter((l) => l.key !== key));
    setSelected((s) => (s === key ? null : s));
    setTyped(null);
  };

  function press(key: PadKey) {
    // The first digit starts a new amount; backspace works on the amount already there.
    if (box === "pct") {
      setPctTyped(true);
      return setPct(cleanAmount(applyKey(pctTyped || key === "back" ? billPct : "", key)));
    }
    if (payRow !== null) {
      const row = pays[payRow];
      if (!row) return setBox(null);
      setPctTyped(true);
      const amount = cleanAmount(applyKey(pctTyped || key === "back" ? row.amount : "", key));
      return setPays(pays.map((p, i) => (i === payRow ? { ...p, amount } : p)));
    }
    if (agreeing) return setAgreed(cleanAmount(applyKey(typedAgreed || key === "back" ? agreedShown : "", key)));
    const line = lines.find((l) => l.key === selected);
    if (!line) return;
    const same = typed && typed.key === line.key && typed.mode === mode;
    const current = mode === "qty" ? line.quantity : mode === "disc" ? (line.pct ?? "") : (line.unit ?? line.price);
    // A digit starts a new number; backspace works on the number already there.
    const before = same ? typed.text : key === "back" ? String(current) : "";
    const text = applyKey(before, key);
    if (mode === "qty") {
      const quantity = Math.floor(Number(text) || 0);
      // Clearing the number (backspace to empty) keeps the line: the next digit starts a new
      // quantity, so 100 → ⌫ → 10 or 100 → ⌫⌫⌫ → 5 both work. Removing is the − / bin button.
      if (text === "" || quantity < 1) return setTyped({ key: line.key, mode, text: "" });
      setLine(line.key, { quantity });
    } else if (mode === "disc") {
      setLine(line.key, { pct: text === "" ? undefined : Math.min(100, Number(text) || 0), unit: undefined, discount: 0 });
    } else {
      // Only a lower price can be given: the shop price is checked on the server.
      setLine(line.key, { unit: text === "" ? undefined : Math.min(line.price, Number(text) || 0), pct: undefined, discount: 0 });
    }
    setTyped({ key: line.key, mode, text });
  }

  const snapshot = (): Draft => ({ no: orderNo, lines, selected, phone, name, address, coupon, couponOff, billDiscount, billPct, extraCharge, note, pays, later, heldId });

  function load(d: Draft) {
    reset();
    setLines(d.lines);
    setSelected(d.selected);
    setPhone(d.phone);
    setName(d.name);
    setAddress(d.address ?? "");
    setCoupon(d.coupon);
    setCouponOff(d.couponOff);
    setBillDiscount(d.billDiscount);
    setBillPct(d.billPct ?? "");
    setExtraCharge(d.extraCharge);
    setNote(d.note);
    setPays(d.pays);
    setLater(d.later);
    setHeldId(d.heldId);
    setOrderNo(d.no);
  }

  function switchOrder(no: number) {
    if (no === orderNo) return;
    const target = drafts.find((d) => d.no === no);
    if (!target) return;
    // Keep the current bill as a tab even when it is empty (a counter the cashier opened on purpose).
    setDrafts((list) => [...list.filter((d) => d.no !== no), snapshot()]);
    load(target);
  }

  function newOrder() {
    if (atMax) return setError(t("shop.register.maxOrders"));
    setDrafts((list) => [...list, snapshot()]);
    reset();
    setOrderNo(nextNo.current++);
  }

  /** Close a counter tab. A bill with something on it asks first. The last tab can't be closed. */
  async function closeOrder(no: number) {
    if (!drafts.length) return;
    const d = no === orderNo ? null : drafts.find((x) => x.no === no);
    const hasStuff = d ? d.lines.length > 0 || Boolean(d.phone || d.name) : lines.length > 0 || Boolean(phone || name);
    if (hasStuff && !(await confirm({ title: t("shop.register.closeOrderAsk"), confirmText: t("shop.register.closeOrder"), danger: true }))) return;
    if (d) return setDrafts((list) => list.filter((x) => x.no !== no));
    const [first, ...rest] = [...drafts].sort((x, y) => x.no - y.no);
    setDrafts(rest);
    load(first);
  }

  function menuPick(id: string) {
    if (id === "past") { setPopup(null); return setView("orders"); }
    if (id === "custom") { setPopup(null); return setView("custom"); }
    if (id === "clear") {
      reset();
      return setPopup(null);
    }
    if (id === "help") {
      window.open(`${OFFLINE}/help`, "_blank");
      return setPopup(null);
    }
    setPopup(id as Popup);
  }

  const menuTiles: { id: string; icon: typeof Plus; label: string; danger?: boolean }[] = [
    { id: "full", icon: Monitor, label: t("shop.register.fullScreen") },
    { id: "theme", icon: theme === "dark" ? Sun : Moon, label: theme === "dark" ? t("shop.register.lightMode") : t("shop.register.darkMode") },
    installPrompt ? { id: "install", icon: Download, label: t("shop.register.installApp") } : { id: "help", icon: LifeBuoy, label: t("admin.nav.shopHelp.name") },
    { id: "drawer", icon: Banknote, label: t("shop.register.cashInOut") },
    { id: "reload", icon: RotateCw, label: t("shop.register.reloadData") },
    { id: "product", icon: Plus, label: t("shop.register.createProduct") },
    { id: "backend", icon: ChevronLeft, label: t("shop.register.backend") },
    { id: "held", icon: PauseCircle, label: `${t("shop.pos.heldBills")}${held.length ? ` (${held.length})` : ""}` },
    { id: "past", icon: History, label: t("shop.register.pastSales") },
    { id: "custom", icon: Shirt, label: t("shop.pos.tabs.custom") },
    { id: "closeRegister", icon: KeyRound, label: t("shop.register.closeRegister"), danger: true },
  ];

  async function menuTile(id: string) {
    if (id === "theme") return toggleTheme();
    if (id === "drawer" || id === "closeRegister") return setPopup("drawer");
    if (id === "help" || id === "held" || id === "past" || id === "custom") return menuPick(id);
    if (id === "backend") return router.push(OFFLINE);
    setPopup(null);
    if (id === "full") {
      if (document.fullscreenElement) void document.exitFullscreen();
      else void document.documentElement.requestFullscreen?.().catch(() => {});
    } else if (id === "install" && installPrompt) {
      await installPrompt.prompt();
      setInstallPrompt(null);
    } else if (id === "reload") {
      void loadInfo();
      void loadHeld();
      void checkCatalog(true);
      void loadStock(showroomId);
      void list(q, false);
    } else if (id === "product") {
      window.open(`${OFFLINE}/products`, "_blank");
    }
  }


  /** After a sale: the next waiting order, or a fresh number. */
  function finishOrder() {
    const [first, ...rest] = [...drafts].sort((x, y) => x.no - y.no);
    if (first) {
      setDrafts(rest);
      load(first);
    } else {
      reset();
      setOrderNo(nextNo.current++);
    }
  }

  function nextCustomer() {
    setDone(null);
    finishOrder();
  }

  async function applyCoupon() {
    if (!coupon.trim() || !lines.length) return;
    const res = await api<{ code: string; discount_amount: number }>("/api/admin/pos/sales", { preview: true, coupon_code: coupon, items: lines.map((l) => ({ product_id: l.product_id, variant_id: l.variant_id, quantity: l.quantity })) });
    if (!res.ok) {
      setCouponOff(null);
      return setError(res.error);
    }
    setError(null);
    setCouponOff({ code: res.data.code, amount: res.data.discount_amount });
  }

  async function hold() {
    if (!lines.length) return;
    const res = await api("/api/admin/pos/held", { label: name || phone || "", payload: { lines, phone, name, address, billDiscount, billPct, extraCharge, coupon, pays, later, note } });
    if (!res.ok) return setError(res.error);
    if (heldId) await api(`/api/admin/pos/held?id=${heldId}`, undefined, "DELETE");
    reset();
    void loadHeld();
  }

  function resume(h: Held) {
    reset();
    setLines(h.payload.lines ?? []);
    setPhone(h.payload.phone ?? "");
    setName(h.payload.name ?? "");
    setAddress(h.payload.address ?? "");
    setBillDiscount(h.payload.billDiscount ?? "");
    setBillPct(h.payload.billPct ?? "");
    setExtraCharge(h.payload.extraCharge ?? "");
    setCoupon(h.payload.coupon ?? "");
    setPays(h.payload.pays?.length ? h.payload.pays : ONE_CASH);
    setLater(h.payload.later === true);
    setNote(h.payload.note ?? "");
    setHeldId(h.id);
    setPopup(null);
    setPane("bill");
  }

  async function loadPast(term: string) {
    setPast(null);
    const res = await api<{ sales: PastSale[] }>(`/api/admin/pos/sales?q=${encodeURIComponent(term.trim())}`);
    setPast(res.ok ? res.data.sales : []);
    if (!res.ok) setError(res.error);
  }


  /** Put a past sale's items (at today's price and stock) and customer into a fresh bill. */
  async function copySale(id: string) {
    if (lines.length && !(await confirm({ title: t("shop.register.copyReplace") }))) return;
    setBusy(true);
    setError(null);
    const detail = await api<SaleDetail>(`/api/admin/pos/sales/${id}`);
    if (!detail.ok) {
      setBusy(false);
      return setError(detail.error);
    }
    const ids = [...new Set(detail.data.items.map((i) => i.product_id).filter(Boolean))] as string[];
    // From the device copy when it has every product; else ask the server.
    const local = indexRef.current;
    const fromDevice = local ? ids.map((id) => local.all.find((p) => p.product_id === id)).filter((p): p is PosProduct => Boolean(p)) : [];
    const found =
      ids.length && fromDevice.length < ids.length
        ? await api<Listing>(`/api/admin/pos/products?ids=${encodeURIComponent(ids.join(","))}&showroom_id=${encodeURIComponent(showroomId)}`)
        : null;
    setBusy(false);
    if (found && !found.ok) return setError(found.error);
    const products = found?.ok ? found.data.products : fromDevice;
    const next: CartLine[] = [];
    let missing = 0;
    for (const item of detail.data.items) {
      const p = products.find((x) => x.product_id === item.product_id);
      const v = p?.variants.find((x) => x.variant_id === (item.variant_id ?? null));
      if (!p || !v) {
        missing++;
        continue;
      }
      const key = `${p.product_id}:${v.variant_id ?? ""}`;
      const same = next.find((l) => l.key === key);
      if (same) same.quantity += Number(item.quantity);
      else next.push({ key, product_id: p.product_id, variant_id: v.variant_id, title: p.title, label: v.label, price: p.price, available: v.available, quantity: Number(item.quantity), discount: 0 });
    }
    const sale = detail.data.sale;
    reset();
    setLines(next);
    setPhone(sale.customer_phone ?? "");
    setName(sale.customer_name ?? "");
    setPopup(null);
    setPane("bill");
    setNotice(missing ? t("shop.register.copyMissing", { n: missing }) : null);
  }

  async function dropHeld(id: string) {
    await api(`/api/admin/pos/held?id=${id}`, undefined, "DELETE");
    if (heldId === id) setHeldId(null);
    void loadHeld();
  }

  async function askRemove(l: CartLine) {
    setSwiped(null);
    const ok = await confirm({ title: t("shop.register.removeAsk"), description: `${l.title}${l.label ? ` · ${l.label}` : ""} × ${l.quantity}`, confirmText: t("shop.register.removeLine"), danger: true });
    if (ok) removeLine(l.key);
  }

  /** Save the bill as it stands: paid in full, or a part now and the rest due. */
  function finish() {
    if (busy || done) return;
    setError(null);
    if (stockBlock) {
      setSelected(overStock[0].key);
      setMode("qty");
      setTyped(null);
      setPane("bill");
      return setError(stockBlock);
    }
    if (overLimit) return setError(t("shop.pos.discountLimit", { percent: maxDiscount }));
    if (pay.over) return setPayFolded(false); // PayBox already says why
    // A due or kept goods must have a name on it.
    if ((pay.due > 0 || collectLater) && !phone.trim() && !name.trim()) {
      setCustError(t(pay.due > 0 ? "shop.register.dueNeedsCustomer" : "shop.register.laterNeedsCustomer"));
      return setPopup("customer");
    }
    void complete();
  }

  async function complete() {
    setBusy(true);
    setError(null);
    const res = await api<Done>("/api/admin/pos/sales", {
      items: lines.map((l) => ({ product_id: l.product_id, variant_id: l.variant_id, quantity: l.quantity, discount: lineDiscount(l), label: l.label, lot_nos: l.lot_nos, unit_nos: l.unit_nos })),
      payments: pays.map((p, i) => ({ method: p.method, amount: pay.amounts[i], reference: p.reference })),
      allow_due: pay.due > 0,
      pickup_later: collectLater,
      allow_supplier: preorder,
      customer_phone: phone,
      customer_name: name,
      customer_address: address,
      coupon_code: couponOff ? couponOff.code : "",
      bill_discount: totals.bill,
      extra_charge: totals.extra,
      points: totals.points,
      note,
      held_id: heldId,
    });
    setBusy(false);
    if (!res.ok) return setError(res.error);
    setDone({ ...res.data, preorder });
    void loadHeld();
    // Stock on the cards has changed.
    void loadStock(showroomId);
    if (!localReady) void list(q.trim(), false);
  }

  // Shop chip in the header. The drawer belongs to one shop, so with a drawer
  // open, picking another shop opens the drawer to close it first; the
  // open-register box then starts on the picked shop.
  const pickShop = (id: string) => {
    setWantedShop(id);
    setOpenShop(id);
    const url = new URL(window.location.href);
    url.searchParams.set("shop", id);
    window.history.replaceState(null, "", url.toString());
    if (sessionOpen && id !== showroomId) setPopup("drawer");
    else setPopup(null);
  };

  async function openRegister() {
    setBusy(true);
    const res = await api("/api/admin/pos/session", { action: "open", showroom_id: openShop || showroomId, opening_float: Number(float) || 0 });
    setBusy(false);
    if (!res.ok) return setError(res.error);
    setError(null);
    setFloat("");
    await loadInfo();
  }

  if (fatal) {
    return (
      <div className="h-screen bg-surface flex flex-col items-center justify-center gap-4 p-6">
        <p className="text-sm text-badge-discount bg-badge-discount/10 rounded-lg p-3 max-w-xl">{fatal}</p>
        <Link href={OFFLINE} className={btnGhost}>
          <ArrowLeft className="w-4 h-4" /> {t("shop.register.backToShop")}
        </Link>
      </div>
    );
  }
  if (!info) return <PageSkeleton variant="register" label={t("shop.common.loading")} className="h-screen" />;

  const customerLabel = name || phone || t("shop.register.customer");
  const selectedLine = lines.find((l) => l.key === selected);

  const phoneOk = /^01\d{9}$/.test(phone.replace(/\D/g, ""));
  /** Done in the customer popup: a new number (or a new name/address) is saved to the customer list right away. */
  const saveCustomer = async () => {
    setCustError(null);
    if (!phone.trim()) return setPopup(null);
    if (!phoneOk) return setCustError(t("shop.register.custPhoneBad"));
    const same = known && (known.address ?? "") === address.trim() && (known.name || !name.trim());
    if (same) {
      setCustSearch("");
      return setPopup(null);
    }
    setCustSaving(true);
    const res = await api<{ customer: KnownCustomer | null }>("/api/admin/pos/customer", { phone, name, address });
    setCustSaving(false);
    if (!res.ok) return setCustError(res.error ?? t("shop.register.custSaveFailed"));
    setLookup({ phone, customer: res.data.customer });
    if (res.data.customer?.name && !name.trim()) setName(res.data.customer.name);
    setSuggestions(null);
    setCustSearch("");
    setPopup(null);
  };
  const customerDialog = popup === "customer" && (
    <Dialog title={t("shop.register.customer")} wide onClose={() => { setCustSearch(""); setCustError(null); setPopup(null); }}>
      <div className="grid gap-4 md:grid-cols-[1fr_15rem]">
        <div className="flex flex-col gap-3">
          <label className="flex flex-col gap-1">
            <span className="text-xs font-semibold text-on-surface-variant">{t("shop.register.custPhone")}</span>
            <span className="relative">
              <Phone className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-text-muted" />
              <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="01XXXXXXXXX" className={`${field} h-12 pl-9 text-base tabular-nums w-full`} inputMode="tel" autoFocus />
            </span>
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-xs font-semibold text-on-surface-variant">{t("shop.register.custName")}</span>
            <span className="relative">
              <UserRound className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-text-muted" />
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder={t("shop.pos.customerName")} className={`${field} h-12 pl-9 text-base w-full`} />
            </span>
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-xs font-semibold text-on-surface-variant">{t("shop.register.custAddress")}</span>
            <span className="relative">
              <MapPin className="absolute left-3 top-3 w-4 h-4 text-text-muted" />
              <textarea value={address} onChange={(e) => setAddress(e.target.value.slice(0, 500))} rows={2} placeholder={t("shop.register.custAddressHint")} className={`${field} pl-9 py-2.5 text-base w-full resize-none`} />
            </span>
          </label>
          {custError && <p className="text-sm rounded-md px-3 py-2 bg-badge-discount/10 text-badge-discount">{custError}</p>}
          {phoneOk && (
            <p
              className={`text-sm rounded-md px-3 py-2 ${
                known?.is_blacklisted ? "bg-badge-discount/10 text-badge-discount font-semibold" : known ? "bg-emerald-600/10 text-emerald-700 dark:text-emerald-400" : "bg-surface-subtle text-text-muted"
              }`}
            >
              {known ? (known.is_blacklisted ? t("shop.pos.blacklisted") : t("shop.pos.returning", { amount: taka(known.stats?.total_spent ?? 0) }) + (loyalty.enabled && known.points_balance ? ` · ${t("shop.points.customerHas", { points: known.points_balance })}` : "")) : t("shop.pos.newCustomer")}
            </p>
          )}
          {(known?.due ?? 0) > 0 && (
            <button type="button" onClick={() => { setPopup(null); setOrdersQ(phone); setView("orders"); }} className="text-left text-sm rounded-md px-3 py-2 border border-badge-discount/40 bg-badge-discount/10 text-badge-discount font-semibold">
              {t("shop.due.customerOwes", { amount: taka(known?.due) })}
            </button>
          )}
          <p className="text-xs text-text-muted">{t("shop.register.customerShared")}</p>
        </div>
        <div className="flex flex-col min-h-0">
          <span className="relative mb-2">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-text-muted" />
            <input value={custSearch} onChange={(e) => setCustSearch(e.target.value)} placeholder={t("shop.register.customerSearch")} className={`${field} h-10 pl-9 text-sm w-full`} />
          </span>
          <div className="px-1 pb-1.5 text-xs font-semibold text-text-muted">{custQuery.trim() ? t("shop.register.matches") : t("shop.register.recentCustomers")}</div>
          <div className="flex flex-col max-h-72 overflow-y-auto rounded-md border border-border-light divide-y divide-border-light">
            {suggestions?.q === custQuery.trim() ? (
              suggestions.list.length ? (
                suggestions.list.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      setPhone(c.phone);
                      setName(c.name ?? "");
                      setAddress(c.address ?? "");
                      setCustError(null);
                    }}
                    className={`flex items-center gap-2.5 px-3 py-2 text-left text-sm hover:bg-surface-container ${c.phone === phone ? "bg-primary/10" : ""}`}
                  >
                    <span className="w-8 h-8 shrink-0 rounded-full bg-primary/10 text-primary text-xs font-bold flex items-center justify-center">{(c.name || "#").trim().slice(0, 1).toUpperCase()}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold text-on-surface truncate">{c.name || c.phone}</span>
                      <span className="block text-xs text-text-muted tabular-nums">{c.phone}</span>
                      {c.address && <span className="block text-xs text-text-muted truncate">{c.address}</span>}
                    </span>
                    {c.is_blacklisted && <span className="text-xs text-badge-discount font-semibold shrink-0">{t("shop.pos.blacklisted")}</span>}
                  </button>
                ))
              ) : (
                <div className="px-3 py-3 text-sm text-text-muted">{t("shop.register.noCustomerFound")}</div>
              )
            ) : (
              <div className="px-3 py-3 text-sm text-text-muted">{t("shop.common.loading")}</div>
            )}
          </div>
        </div>
        <div className="md:col-span-2 flex gap-2">
          <button
            type="button"
            className={`${btnGhost} flex-1 h-11`}
            onClick={() => {
              setPhone("");
              setName("");
              setAddress("");
              setCustSearch("");
              setCustError(null);
              setLookup(null);
            }}
          >
            {t("shop.sales.walkIn")}
          </button>
          <button type="button" className={`${btnPrimary} flex-1 h-11`} disabled={custSaving} onClick={() => void saveCustomer()}>
            {custSaving ? t("shop.common.loading") : t("shop.register.done")}
          </button>
        </div>
      </div>
    </Dialog>
  );

  return (
    <div className="h-screen flex flex-col bg-surface overflow-hidden">
      {/* Top bar */}
      <header className="h-14 bg-surface-card border-b border-border-light flex items-center gap-2 px-2 flex-shrink-0">
        <ModeSwitch current="sell" unsaved={lines.length > 0 || drafts.some((d) => d.lines.length > 0)} />
        <div className="hidden sm:flex rounded-md border border-border-light overflow-hidden text-sm font-semibold">
          <button type="button" onClick={() => setView("register")} className={`h-10 px-3 border-r border-border-light ${view === "register" ? "bg-primary/10 text-on-surface" : "text-on-surface-variant hover:bg-surface-subtle"}`}>
            {t("shop.register.registerTab")}
          </button>
          <button type="button" onClick={() => { setOrdersQ(""); setView("orders"); }} className={`h-10 px-3 border-r border-border-light ${view === "orders" ? "bg-primary/10 text-on-surface" : "text-on-surface-variant hover:bg-surface-subtle"}`}>
            {t("shop.register.ordersTab")}
          </button>
          <button type="button" onClick={() => setView("custom")} className={`h-10 px-3 flex items-center gap-1.5 ${view === "custom" ? "bg-primary/10 text-on-surface" : "text-on-surface-variant hover:bg-surface-subtle"}`}>
            <Shirt className="w-4 h-4" /> {t("shop.pos.tabs.custom")}
          </button>
        </div>
        <button type="button" onClick={() => { setView("register"); newOrder(); }} disabled={atMax} className="h-10 w-11 rounded-md border border-border-light text-on-surface-variant hover:bg-surface-subtle disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center flex-shrink-0" title={atMax ? t("shop.register.maxOrders") : t("shop.register.newOrder")} aria-label={t("shop.register.newOrder")}>
          <Plus className="w-5 h-5" />
        </button>
        <div className="flex gap-1 overflow-x-auto no-scrollbar min-w-0 pl-1 border-l border-border-light">
          {[orderNo, ...drafts.map((d) => d.no)]
            .sort((a, b) => a - b)
            .map((no) => (
              <div key={no} className={`h-10 flex items-center rounded-md border text-sm tabular-nums flex-shrink-0 ${no === orderNo ? "border-primary bg-primary/10 text-on-surface font-semibold" : "border-border-light text-on-surface-variant hover:bg-surface-subtle"}`}>
                <button type="button" onClick={() => { setView("register"); switchOrder(no); }} className={`h-full ${drafts.length ? "pl-3 pr-1" : "px-3.5"}`}>
                  {no}
                </button>
                {drafts.length > 0 && (
                  <button type="button" onClick={() => void closeOrder(no)} className="h-full px-1.5 rounded-r-md text-on-surface-variant hover:text-red-600" title={t("shop.register.closeOrder")} aria-label={`${t("shop.register.closeOrder")} ${no}`}>
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ))}
        </div>

        <form
          className="relative ml-auto w-full max-w-[16rem] min-w-[8rem]"
          onSubmit={(e) => {
            e.preventDefault();
            if (q.trim()) void list(q.trim(), true);
          }}
        >
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-text-muted" />
          <input
            ref={searchRef}
            value={q}
            onChange={(e) => {
              const now = performance.now();
              if (!q || !e.target.value) typing.current.first = now;
              typing.current.last = now;
              setQ(e.target.value);
            }}
            onFocus={() => setPane("products")}
            placeholder={t("shop.pos.searchPlaceholder")}
            className="w-full h-10 rounded-md bg-surface-card border border-border-light pl-9 pr-8 text-sm text-on-surface placeholder:text-text-muted focus:outline-none focus:border-primary"
            autoComplete="off"
            autoFocus
          />
          {q && (
            <button type="button" onClick={() => setQ("")} className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-text-muted hover:text-on-surface" aria-label={t("shop.common.cancel")}>
              <X className="w-4 h-4" />
            </button>
          )}
        </form>
        <button type="button" onClick={() => setCamera(true)} className="h-10 w-11 rounded-md border border-border-light text-on-surface-variant hover:bg-surface-subtle flex items-center justify-center flex-shrink-0" title={t("shop.scan.camera")} aria-label={t("shop.scan.camera")}>
          <Camera className="w-5 h-5" />
        </button>
        <button type="button" onClick={() => setPopup("held")} className="relative h-10 w-11 rounded-md border border-border-light text-on-surface-variant hover:bg-surface-subtle flex items-center justify-center flex-shrink-0" title={t("shop.register.draftBills")} aria-label={t("shop.register.draftBills")}>
          <PauseCircle className="w-5 h-5" />
          {held.length > 0 && <span className="absolute -top-1 -right-1 min-w-5 h-5 px-1 rounded-full bg-accent-gold text-white text-[11px] font-bold flex items-center justify-center tabular-nums">{held.length}</span>}
        </button>
        {canAdd && (
          <div className="relative flex-shrink-0">
            <button type="button" onClick={() => setNewMenu((o) => !o)} className="h-10 px-3 rounded-md bg-primary text-primary-foreground hover:opacity-90 flex items-center gap-1.5 text-sm font-semibold" aria-haspopup="menu" aria-expanded={newMenu}>
              <Plus className="w-5 h-5" /> <span className="hidden sm:inline">{t("shop.purchase.newMenu")}</span> <ChevronDown className="w-4 h-4" />
            </button>
            {newMenu && (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setNewMenu(false)} />
                <div role="menu" className="absolute right-0 top-full mt-1 z-50 w-52 rounded-md border border-border-light bg-surface-card shadow-lg py-1">
                  {([
                    ["newCategory", FolderPlus],
                    ["newProduct", PackagePlus],
                  ] as const).map(([key, Icon]) => (
                    <button key={key} type="button" role="menuitem" onClick={() => { setNewMenu(false); setPopup(key); }} className="w-full px-3 py-2 flex items-center gap-2 text-sm text-on-surface hover:bg-surface-subtle text-left">
                      <Icon className="w-4 h-4 text-on-surface-variant" /> {t(`shop.purchase.${key}`)}
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        )}
        {info.showrooms.length > 1 ? (
          <button type="button" onClick={() => setPopup("shop")} className="hidden md:flex h-9 px-3 items-center gap-1.5 rounded-md bg-primary text-primary-foreground text-sm font-bold max-w-[12rem] hover:opacity-90" title={t("shop.register.switchShop")}>
            <span className="truncate">{shopName || "—"}</span>
            <ChevronDown className="w-4 h-4 flex-shrink-0" />
          </button>
        ) : (
          <span className="hidden md:flex h-9 px-3 items-center rounded-md bg-primary text-primary-foreground text-sm font-bold max-w-[10rem] truncate" title={sessionOpen ? t("shop.register.open") : t("shop.register.closed")}>
            {shopName || "—"}
          </span>
        )}
        <button type="button" onClick={() => setPopup("menu")} className="relative h-10 w-10 flex items-center justify-center rounded-md text-on-surface hover:bg-surface-subtle" aria-label={t("shop.register.menu")}>
          <Menu className="w-5 h-5" />
          {held.length > 0 && <span className="absolute top-1 right-1 w-2 h-2 rounded-full bg-accent-gold" />}
        </button>
      </header>

      {view === "custom" ? (
        <CustomRegister />
      ) : view === "orders" ? (
        <OrdersView canManage={canManage} dueOf={ordersQ} onCopy={(id) => { setView("register"); void copySale(id); }} />
      ) : (
        <div className="flex-1 min-h-0 flex">
          {/* The bill */}
          <section className={`${pane === "bill" ? "flex" : "hidden"} lg:flex w-full lg:w-[420px] xl:w-[450px] flex-col bg-surface-card border-r border-border-light flex-shrink-0`}>
            <div className="flex-1 min-h-0 overflow-y-auto">
              {lines.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center gap-2 text-text-muted p-6 text-center">
                  <ShoppingCart className="w-10 h-10 opacity-40" />
                  <p className="text-sm">{t("shop.pos.emptyCart")}</p>
                </div>
              ) : (
                <ul>
                  {lines.map((l) => (
                    <BillLine
                      key={l.key}
                      line={l}
                      stock={stockOf(l)}
                      bring={bringOf(l)}
                      active={l.key === selected && !inBox}
                      open={swiped === l.key}
                      setOpen={(on) => setSwiped(on ? l.key : null)}
                      onSelect={() => {
                        setSelected(l.key);
                        setTyped(null);
                        setBox(null);
                      }}
                      onQty={(n) => {
                        setTyped(null);
                        setBox(null);
                        setSelected(l.key);
                        if (n < 1) return void askRemove(l);
                        setLine(l.key, { quantity: n });
                      }}
                      onRemove={() => void askRemove(l)}
                    />
                  ))}
                </ul>
              )}
            </div>

            <div className="px-2 pb-2 flex flex-col gap-2 flex-shrink-0">
              <div className="px-1 pt-2 border-t border-border-light">
                {totals.subtotal !== totals.total && <p className="flex justify-between text-xs text-text-muted"><span>{t("shop.pos.subtotal")}</span><span className="tabular-nums">{taka(totals.subtotal)}</span></p>}
                {couponOff && <p className="flex justify-between text-xs text-emerald-600"><span>{t("shop.pos.couponOff", { code: couponOff.code })}</span><span>−{taka(couponOff.amount)}</span></p>}
                {totals.manual > 0 && <p className={`flex justify-between text-xs ${overLimit ? "text-badge-discount font-semibold" : "text-text-muted"}`}><span>{t("shop.pos.discount")}</span><span className="tabular-nums">−{taka(totals.manual)}</span></p>}
                {totals.extra > 0 && <p className="flex justify-between text-xs text-text-muted"><span>{t("shop.pos.extraCharge")}</span><span className="tabular-nums">+{taka(totals.extra)}</span></p>}
                {totals.points > 0 && <p className="flex justify-between text-xs text-text-muted"><span>{t("shop.points.receiptUsed", { points: totals.points })}</span><span className="tabular-nums">−{taka(totals.pointsOff)}</span></p>}
                <button
                  type="button"
                  aria-expanded={!payFolded}
                  title={t(payFolded ? "shop.register.unfoldPay" : "shop.register.foldPay")}
                  onClick={() => {
                    setPayFolded(!payFolded);
                    setBox(null); // the pad must not type into a hidden box
                  }}
                  className="w-full flex items-center gap-2 text-left text-on-surface rounded-md hover:bg-surface-subtle"
                >
                  <span className="flex-1 min-w-0 font-bold">{t("shop.register.total")} <span className="text-xs font-normal text-text-muted">· {t("shop.register.pieces", { n: totals.pieces })}</span></span>
                  <span className="text-lg font-bold tabular-nums">{taka(totals.total)}</span>
                  <span className="h-7 w-9 flex-shrink-0 rounded-md border border-border-light bg-surface-subtle flex items-center justify-center">
                    <ChevronDown className={`w-4 h-4 transition-transform ${payFolded ? "rotate-180" : ""}`} />
                  </span>
                </button>
                {payFolded && lines.length > 0 && <PaySummary total={totals.total} rows={pays} />}
                {paisa > 0 && (
                  <button type="button" onClick={roundOff} className="mt-1 ml-auto flex items-center gap-1 rounded-md border border-dashed border-accent-gold/70 px-2 py-1 text-xs font-semibold text-on-surface hover:bg-accent-gold/10" title={t("shop.register.roundOffHint")}>
                    <Coins className="w-3.5 h-3.5 text-accent-gold" /> {t("shop.register.roundOff", { amount: taka(paisa) })}
                  </button>
                )}
                {lines.length > 0 && !payFolded && (
                  <div className="mt-2 grid gap-2 [@media(max-height:820px)]:mt-1 [@media(max-height:820px)]:grid-cols-2">
                  <div className="flex items-center gap-2 text-sm [@media(max-height:820px)]:flex-col [@media(max-height:820px)]:items-stretch [@media(max-height:820px)]:gap-0.5 [@media(max-height:820px)]:text-xs">
                    <label htmlFor="pos-pct" className="flex-1 min-w-0 font-semibold text-on-surface">
                      {t("shop.register.billPct")}
                      {totals.bill > 0 && billPct !== "" && <span className="ml-1 text-xs font-normal text-text-muted tabular-nums">−{taka(totals.bill)}</span>}
                    </label>
                    <div className={`flex items-center h-10 w-36 [@media(max-height:820px)]:h-9 [@media(max-height:820px)]:w-full rounded-md border bg-surface-card ${box === "pct" ? "border-primary ring-1 ring-primary" : billPct !== "" ? "border-primary" : "border-border-light"}`}>
                      <input
                        id="pos-pct"
                        type="text"
                        inputMode="decimal"
                        autoComplete="off"
                        value={billPct}
                        placeholder="0"
                        onFocus={(e) => {
                          setBox("pct");
                          setPctTyped(false);
                          e.currentTarget.select();
                        }}
                        onChange={(e) => {
                          setPctTyped(true);
                          setPct(cleanAmount(e.target.value));
                        }}
                        onKeyDown={(e) => {
                          if (e.key !== "Enter" && e.key !== "Escape") return;
                          e.currentTarget.blur();
                          setBox(null);
                        }}
                        className="w-full min-w-0 h-full bg-transparent px-1.5 text-right text-base font-bold tabular-nums text-on-surface placeholder:font-normal placeholder:text-text-muted focus:outline-none"
                      />
                      <span className="pr-2 text-text-muted">%</span>
                      {billPct !== "" && (
                        <button type="button" onClick={() => setPct("")} className="h-full px-2 text-text-muted hover:text-badge-discount" aria-label={t("shop.common.remove")}>
                          <X className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 text-sm [@media(max-height:820px)]:flex-col [@media(max-height:820px)]:items-stretch [@media(max-height:820px)]:gap-0.5 [@media(max-height:820px)]:text-xs">
                    <label htmlFor="pos-agreed" className="flex-1 min-w-0 font-semibold text-on-surface">{t("shop.register.agreed")}</label>
                    <div className={`flex items-center h-10 w-36 [@media(max-height:820px)]:h-9 [@media(max-height:820px)]:w-full rounded-md border bg-surface-card ${agreeing ? "border-primary ring-1 ring-primary" : totals.agreed ? "border-primary" : "border-border-light"}`}>
                      <span className="pl-2 text-text-muted">৳</span>
                      <input
                        id="pos-agreed"
                        type="text"
                        inputMode="decimal"
                        autoComplete="off"
                        value={agreedShown}
                        placeholder={String(totals.beforePoints)}
                        onFocus={(e) => {
                          setBox("agreed");
                          setAgreedText(null);
                          e.currentTarget.select();
                        }}
                        onChange={(e) => setAgreed(cleanAmount(e.target.value))}
                        onKeyDown={(e) => {
                          if (e.key !== "Enter" && e.key !== "Escape") return;
                          e.currentTarget.blur();
                          setBox(null);
                        }}
                        className="w-full min-w-0 h-full bg-transparent px-1.5 text-right text-base font-bold tabular-nums text-on-surface placeholder:font-normal placeholder:text-text-muted focus:outline-none"
                      />
                      {agreedShown !== "" && (
                        <button type="button" onClick={() => setAgreed("")} className="h-full px-2 text-text-muted hover:text-badge-discount" aria-label={t("shop.common.remove")}>
                          <X className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                  </div>
                )}
                {lines.length > 0 && !payFolded && known && loyalty.enabled && (totals.points > 0 || totals.pointsMax > 0) && (
                  <button type="button" onClick={() => setPointsUse(totals.points > 0 ? 0 : totals.pointsMax)} aria-pressed={totals.points > 0} className="mt-2 w-full h-8 rounded-md border border-dashed border-accent-gold/70 px-2 flex items-center justify-center gap-1 text-xs font-semibold text-on-surface hover:bg-accent-gold/10">
                    <Coins className="w-3.5 h-3.5 text-accent-gold" /> {totals.points > 0 ? t("shop.points.useNone") : t("shop.points.useMax", { points: totals.pointsMax, amount: taka(pointsValue(totals.pointsMax, loyalty)) })}
                  </button>
                )}
                {lines.length > 0 && !payFolded && (
                  <PayBox
                    total={totals.total}
                    rows={pays}
                    setRows={setPays}
                    active={payRow}
                    onFocus={(i) => {
                      setBox(i ? "pay1" : "pay0");
                      setPctTyped(false);
                    }}
                    onDone={() => setBox(null)}
                  />
                )}
              </div>
              {stockBlock && <p className="text-xs text-badge-discount font-semibold">{stockBlock}</p>}
              {overLimit && <p className="text-xs text-badge-discount">{t("shop.pos.discountLimit", { percent: maxDiscount })}</p>}
              {error && <p className="text-sm text-badge-discount bg-badge-discount/10 rounded p-2">{error}</p>}
              {notice && (
                <p className="text-sm text-on-surface-variant bg-surface-subtle rounded p-2 flex items-start gap-2">
                  <span className="flex-1">{notice}</span>
                  <button type="button" onClick={() => setNotice(null)} aria-label={t("shop.common.cancel")}>
                    <X className="w-4 h-4" />
                  </button>
                </p>
              )}

              <div className="flex gap-2 border-t border-border-light pt-2">
                <button type="button" onClick={() => setPopup("customer")} className={`h-10 px-3 rounded-md border text-sm max-w-[35%] truncate ${phone || name ? "border-primary bg-primary/10 text-on-surface font-semibold" : "border-border-light bg-surface-subtle text-on-surface hover:bg-surface-container"}`}>
                  {customerLabel}
                </button>
                <button type="button" onClick={() => setPopup("note")} className={`h-10 px-3 rounded-md border text-sm ${note ? "border-primary bg-primary/10 font-semibold" : "border-border-light bg-surface-subtle hover:bg-surface-container"} text-on-surface`}>
                  {t("shop.common.note")}
                </button>
                <button type="button" onClick={() => !preorder && setLater(!later)} aria-pressed={collectLater} title={t(preorder ? "shop.register.preorderHint" : "shop.register.laterHint")} className={`h-10 px-3 rounded-md border text-sm truncate flex items-center gap-1.5 ${collectLater ? "border-accent-gold bg-accent-gold/20 font-semibold" : "border-border-light bg-surface-subtle hover:bg-surface-container"} text-on-surface`}>
                  {collectLater && <Check className="w-4 h-4 flex-shrink-0" />} {t("shop.register.later")}
                </button>
                <button type="button" onClick={() => setPadFolded(!padFolded)} aria-pressed={!padFolded} title={t(padFolded ? "shop.register.showPad" : "shop.register.hidePad")} aria-label={t(padFolded ? "shop.register.showPad" : "shop.register.hidePad")} className={`ml-auto flex-shrink-0 h-10 w-11 rounded-md border flex items-center justify-center text-on-surface ${padFolded ? "border-border-light bg-surface-subtle hover:bg-surface-container" : "border-primary bg-primary/10"}`}>
                  <Grid3x3 className="w-4 h-4" />
                </button>
                <button type="button" onClick={() => void hold()} disabled={!lines.length} className="flex-shrink-0 h-10 w-11 rounded-md border border-border-light bg-surface-subtle text-on-surface hover:bg-surface-container disabled:opacity-40 flex items-center justify-center" title={t("shop.pos.hold")} aria-label={t("shop.pos.hold")}>
                  <Upload className="w-4 h-4" />
                </button>
                <button type="button" onClick={() => setPopup("more")} className={`h-10 w-11 rounded-md border flex items-center justify-center ${couponOff || totals.bill > 0 ? "border-primary bg-primary/10" : "border-border-light bg-surface-subtle hover:bg-surface-container"} text-on-surface`} title={t("shop.register.more")} aria-label={t("shop.register.more")}>
                  <EllipsisVertical className="w-4 h-4" />
                </button>
              </div>

              {!padFolded && <OrderPad
                onKey={press}
                onSign={() => (box === "pct" ? setPct("") : payRow !== null ? setPays(pays.map((p, i) => (i === payRow ? { ...p, amount: "" } : p))) : agreeing ? setAgreed("") : selectedLine && removeLine(selectedLine.key))}
                mode={inBox ? null : mode}
                setMode={(m) => {
                  setMode(m);
                  setTyped(null);
                  setBox(null);
                }}
                disabled={inBox ? !lines.length : !selectedLine}
                labels={{ qty: t("shop.common.qty"), price: t("shop.register.price"), sign: inBox ? t("shop.common.remove") : t("shop.register.removeLine") }}
              />}

              <button type="button" onClick={finish} disabled={!lines.length || !sessionOpen || busy} className="h-16 [@media(max-height:820px)]:h-12 rounded-md bg-primary text-primary-foreground text-base font-semibold hover:opacity-90 disabled:opacity-50">
                {busy ? t("shop.common.saving") : !lines.length ? t("shop.register.finish") : pay.due > 0 ? t("shop.register.finishDue", { paid: taka(pay.paid), due: taka(pay.due) }) : t("shop.register.finishAmount", { amount: taka(totals.total) })}
              </button>
            </div>
          </section>

          {/* Products */}
          <section className={`${pane === "products" ? "flex" : "hidden"} lg:flex flex-1 min-w-0 flex-col bg-surface`}>
            {canAdd && (
              <div className="flex items-center gap-2 px-2 pt-2 flex-shrink-0">
                {editProducts && <span className="text-xs text-text-muted truncate">{t("shop.common.editProductsHint")}</span>}
                <span className="flex-1" />
                <button type="button" onClick={() => setEditProducts((v) => !v)} aria-pressed={editProducts} className={`shrink-0 h-8 px-3 rounded-md border text-xs font-semibold flex items-center gap-1.5 ${editProducts ? "border-accent-gold bg-accent-gold/15 text-on-surface" : "border-border-light text-on-surface-variant hover:bg-surface-subtle"}`}>
                  <Pencil className="w-3.5 h-3.5" /> {editProducts ? t("shop.common.doneEditing") : t("shop.common.editProducts")}
                </button>
              </div>
            )}
            <div ref={gridScroll} className="flex-1 overflow-y-auto p-2">
              {!q && categories.length > 0 && (
                <ScrollRow ref={catScroll} className="mb-3">
                  {[{ id: "", name: t("shop.register.all") }, ...categories].map((c) => (
                    <CategoryTile key={c.id} name={c.name} active={category === c.id} onClick={() => setCategory(c.id)} picture={catPictures.get(c.id)} />
                  ))}
                  {canAdd && !catsHasMore && !loadingCats && (
                    <button type="button" onClick={() => openAdd("category")} className="shrink-0 snap-start w-[6.75rem] h-[7.25rem] rounded-xl border-2 border-dashed border-accent-gold/60 text-accent-gold hover:bg-accent-gold/10 flex items-center justify-center" title={t("shop.register.saveCategory")} aria-label={t("shop.register.saveCategory")}>
                      <Plus className="w-6 h-6" />
                    </button>
                  )}
                  {loadingCats && Array.from({ length: 3 }).map((_, i) => <span key={`cs${i}`} aria-hidden className="shrink-0 w-[6.75rem] h-[7.25rem] rounded-xl bg-surface-subtle animate-pulse" />)}
                  {catsHasMore && <span ref={catEnd} className="shrink-0 w-px h-[7.25rem]" />}
                </ScrollRow>
              )}
              {products === null ? (
                <SkeletonTiles label={t("shop.common.loading")} />
              ) : products.length === 0 ? (
                <div className="p-4 flex flex-col items-start gap-3">
                  <p className="text-sm text-text-muted">{q ? t("shop.pos.noResults") : t("shop.register.noProducts")}</p>
                  {canAdd && !q && (
                    <button type="button" onClick={() => openAdd("product")} className="w-[150px] h-40 rounded-md border-2 border-dashed border-accent-gold/60 text-accent-gold hover:bg-accent-gold/10 flex flex-col items-center justify-center gap-1 text-sm font-semibold">
                      <Plus className="w-8 h-8" /> {t("shop.register.saveProduct")}
                    </button>
                  )}
                </div>
              ) : (
                <ul className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-2">
                  {products.map((p) => {
                    const stock = p.variants.reduce((s, v) => s + v.available, 0);
                    const bring = p.variants.flatMap((v) => (v.bring ? [v.bring] : []));
                    const bringLabel = bring.length ? t("shop.register.supplierStock", { n: bring.reduce((s, b) => s + b.n, 0) }) : null;
                    const inBill = lines.filter((l) => l.product_id === p.product_id).reduce((s, l) => s + l.quantity, 0);
                    return (
                      <li key={p.product_id} className="relative">
                        <button
                          type="button"
                          disabled={stock <= 0 && !bringLabel && !editProducts}
                          onClick={() => (editProducts ? setEditingProduct(p.product_id) : p.variants.length === 1 && stock > 0 ? addLine(p, p.variants[0]) : setPicking(p))}
                          title={`${p.title} · ${taka(p.price)}`}
                          className={`group relative w-full h-40 flex flex-col text-left rounded-md border bg-surface-card overflow-hidden border-b-4 transition active:scale-[0.98] ${editProducts ? "border-dashed border-accent-gold" : inBill ? "border-accent-gold" : "border-border-light border-b-accent-gold/60 hover:border-accent-gold"} ${stock > 0 || bringLabel || editProducts ? "" : "opacity-60 cursor-not-allowed"}`}
                        >
                          {editProducts && <span className="absolute bottom-1.5 left-1.5 z-10 w-7 h-7 rounded-md bg-accent-gold text-white flex items-center justify-center"><Pencil className="w-3.5 h-3.5" /></span>}
                          {p.image ? (
                            <span className="relative flex-1 min-h-0 bg-surface-subtle">
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                src={thumbUrl(p.image)}
                                alt=""
                                loading="lazy"
                                decoding="async"
                                // No thumbnail yet (older upload): show the original.
                                onError={(e) => {
                                  const img = e.currentTarget;
                                  if (!p.image || img.dataset.fallback) return;
                                  img.dataset.fallback = "1";
                                  img.src = p.image;
                                }}
                                className="absolute inset-0 w-full h-full object-cover"
                              />
                            </span>
                          ) : null}
                          <span className={`px-2 py-1.5 text-sm text-on-surface leading-snug line-clamp-2 ${p.image ? "pr-8" : "flex-1 flex items-center justify-center text-center"}`}>{p.title}</span>
                          <span className="absolute top-1 right-1 rounded bg-surface-card/90 text-on-surface text-[11px] font-semibold px-1.5 py-0.5 tabular-nums">{taka(p.price)}</span>
                          {stock <= 0 && bringLabel ? (
                            <span className="absolute top-1 left-1 max-w-[60%] rounded bg-sky-700 text-white text-[11px] leading-tight font-semibold px-1.5 py-0.5 flex items-center gap-1">
                              <Truck className="w-3 h-3 shrink-0" /> {bringLabel}
                            </span>
                          ) : stock <= 0 ? (
                            <span className="absolute top-1 left-1 rounded bg-badge-discount text-white text-[11px] font-semibold px-1.5 py-0.5">{t("shop.register.soldOut")}</span>
                          ) : (
                            <span className={`absolute top-1 left-1 rounded text-[11px] font-semibold px-1.5 py-0.5 tabular-nums ${stock <= 3 ? "bg-amber-500 text-white" : "bg-neutral-900/80 text-white"}`} title={t("shop.pos.left", { n: stock })}>
                              {t("shop.register.ready", { n: stock })}
                            </span>
                          )}
                          {inBill > 0 && <span className="absolute bottom-1.5 right-1.5 min-w-6 h-6 px-1.5 rounded-md bg-neutral-900 text-white text-xs font-bold flex items-center justify-center tabular-nums">{inBill}</span>}
                        </button>
                        <TileCostPeek product={p} />
                      </li>
                    );
                  })}
                  {canAdd && !hasMore && !loadingMore && !q && (
                    <li>
                      <button type="button" onClick={() => openAdd("product")} className="w-full h-40 rounded-md border-2 border-dashed border-accent-gold/60 text-accent-gold hover:bg-accent-gold/10 flex flex-col items-center justify-center gap-1 text-sm font-semibold">
                        <Plus className="w-8 h-8" /> {t("shop.register.saveProduct")}
                      </button>
                    </li>
                  )}
                  {loadingMore && Array.from({ length: 6 }).map((_, k) => <li key={`sk${k}`} aria-hidden className="h-40 rounded-md border border-border-light bg-surface-subtle animate-pulse" />)}
                </ul>
              )}
              {hasMore && !q && <div ref={gridEnd} className="h-px" />}
            </div>
          </section>
        </div>
      )}


      {/* Phones: switch between the products and the bill. */}
      {!done && (
        <div className="lg:hidden grid grid-cols-2 border-t border-border-light bg-surface-card flex-shrink-0">
          <button type="button" onClick={() => setPane("products")} className={`h-12 flex items-center justify-center gap-2 text-sm font-semibold ${pane === "products" ? "text-accent-gold" : "text-on-surface-variant"}`}>
            <LayoutGrid className="w-4 h-4" /> {t("shop.register.products")}
          </button>
          <button type="button" onClick={() => setPane("bill")} className={`h-12 flex items-center justify-center gap-2 text-sm font-semibold ${pane === "bill" ? "text-accent-gold" : "text-on-surface-variant"}`}>
            <ShoppingCart className="w-4 h-4" /> {t("shop.pos.cart")} · {taka(totals.total)}
            {totals.pieces > 0 && <span className="min-w-5 h-5 px-1 rounded-full bg-accent-gold text-white text-[11px] font-bold flex items-center justify-center">{totals.pieces}</span>}
          </button>
        </div>
      )}

      {/* Size / colour of the tapped product */}
      {picking && (
        <Dialog title={picking.title} onClose={() => setPicking(null)}>
          <p className="text-sm text-text-muted mb-3">
            {t("shop.register.chooseVariant")} · <b className="text-on-surface">{taka(picking.price)}</b>
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {picking.variants.map((v) => (
              <button key={v.variant_id ?? "one"} type="button" disabled={v.available <= 0 && (!v.bring || picking.track_units)} onClick={() => addLine(picking, v)} title={v.sku ?? v.barcode ?? undefined} className={`rounded-xl border p-3 text-left ${v.available > 0 || (v.bring && !picking.track_units) ? "border-border-light hover:border-accent-gold" : `border-border-light cursor-not-allowed ${v.bring ? "" : "opacity-50"}`}`}>
                <span className="block text-sm font-bold text-on-surface">{v.label || t("shop.common.add")}</span>
                {v.available > 0 && <span className="block text-xs font-semibold text-green-700 dark:text-green-400">{t("shop.register.ready", { n: v.available })}</span>}
                {v.available <= 0 && !v.bring && <span className="block text-xs text-badge-discount">{t("shop.register.soldOut")}</span>}
                {v.bring && (
                  <span className="block text-xs font-semibold text-sky-700 dark:text-sky-400" title={bringText(t, v.bring.days)}>
                    {t("shop.register.supplierStock", { n: v.bring.n })}
                  </span>
                )}
              </button>
            ))}
          </div>
        </Dialog>
      )}

      {scanToast && (
        <div key={scanToast.id} role="status" aria-live="polite" className="fixed top-16 left-1/2 -translate-x-1/2 z-[60] pointer-events-none flex items-center gap-2 rounded-full bg-surface-card border border-border-light shadow-lg pl-2 pr-4 py-1.5 text-sm text-on-surface animate-in fade-in slide-in-from-top-2 max-w-[90vw]">
          <span className="w-6 h-6 rounded-full bg-green-600 text-white flex items-center justify-center flex-shrink-0"><Check className="w-4 h-4" /></span>
          <span className="truncate">{t("shop.register.scanAdded", { name: scanToast.name })}</span>
          <span className="font-bold tabular-nums flex-shrink-0">× {scanToast.qty}</span>
        </div>
      )}

      {camera && (
        <CameraScan
          onCode={(text) => {
            setQ(text);
            void list(text, true);
          }}
          onClose={() => {
            setCamera(false);
            searchRef.current?.focus();
          }}
        />
      )}

      {editingProduct && (
        <ProductEditor
          productId={editingProduct}
          onClose={() => setEditingProduct(null)}
          onSaved={() => {
            setEditingProduct(null);
            cache.current.clear();
            void checkCatalog(true);
            void loadStock(showroomId);
            void list(q, false);
          }}
        />
      )}

      {popup === "newProduct" && (
        <NewProduct
          onClose={() => setPopup(null)}
          onSaved={() => {
            setPopup(null);
            cache.current.clear();
            gotCategories.current = false;
            void checkCatalog(true);
            void loadStock(showroomId);
            void list(q, false);
          }}
        />
      )}

      {popup === "newCategory" && (
        <Dialog title={t("shop.purchase.newCategory")} onClose={() => setPopup(null)}>
          <NewCategory
            onCancel={() => setPopup(null)}
            onSaved={() => {
              setPopup(null);
              cache.current.clear();
              gotCategories.current = false;
              void checkCatalog();
              void list(q, false);
            }}
          />
        </Dialog>
      )}

      {popup === "note" && (
        <Dialog title={t("shop.common.note")} onClose={() => setPopup(null)}>
          <div className="flex flex-col gap-3">
            <textarea value={note} onChange={(e) => setNote(e.target.value)} className={`${field} min-h-24`} maxLength={500} placeholder={t("shop.register.noteHint")} autoFocus />
            <button type="button" className={btnPrimary} onClick={() => setPopup(null)}>
              {t("shop.register.done")}
            </button>
          </div>
        </Dialog>
      )}

      {done && (
        <Dialog title={t("shop.pos.saleDone", { no: done.receipt_no })} onClose={nextCustomer}>
          <div className="text-center flex flex-col gap-3">
            <p className="text-4xl font-bold tabular-nums">{taka(done.total)}</p>
            {done.change_due > 0 && <p className="text-lg font-semibold text-badge-discount">{t("shop.pos.changeToGive", { amount: taka(done.change_due) })}</p>}
            {(done.due_amount ?? 0) > 0 && <p className="text-lg font-semibold text-badge-discount">{t("shop.register.dueLeft", { amount: taka(done.due_amount) })}</p>}
            {done.pickup_status === "waiting" && <p className="text-sm font-semibold text-on-surface">{t(done.preorder ? "shop.due.preorder" : "shop.due.waiting")}</p>}
            {((done.due_amount ?? 0) > 0 || done.pickup_status === "waiting") && <p className="text-xs text-text-muted">{t("shop.due.findHint")}</p>}
            {(done.points_earned ?? 0) + (done.points_used ?? 0) > 0 && (
              <p className="text-sm text-text-muted">
                {[
                  done.points_used ? t("shop.points.usedLine", { points: done.points_used }) : "",
                  done.points_earned ? t("shop.points.earnedLine", { points: done.points_earned }) : "",
                  done.points_balance != null ? t("shop.points.balanceLine", { points: done.points_balance }) : "",
                ].filter(Boolean).join(" · ")}
              </p>
            )}
            <div className="grid grid-cols-2 gap-2">
              <a className={btnGhost} href={`${REGISTER}/receipt/${done.sale_id}?size=thermal`} target="_blank" rel="noreferrer">
                <Printer className="w-4 h-4" /> {t("shop.pos.printThermal")}
              </a>
              <a className={btnGhost} href={`${REGISTER}/receipt/${done.sale_id}`} target="_blank" rel="noreferrer">
                <Printer className="w-4 h-4" /> {t("shop.pos.printA4")}
              </a>
            </div>
            <button
              type="button"
              className="h-14 rounded-xl bg-accent-gold text-white text-lg font-bold hover:opacity-90"
              autoFocus
              onClick={nextCustomer}
            >
              {t("shop.pos.newSale")}
            </button>
          </div>
        </Dialog>
      )}

      {popup === "more" && (
        <Dialog title={t("shop.register.more")} onClose={() => setPopup(null)}>
          <div className="flex flex-col divide-y divide-border-light -my-2">
            {[
              { id: "discount", icon: Ticket, label: t("shop.register.offers") },
              { id: "custom", icon: Shirt, label: t("shop.pos.tabs.custom") },
              { id: "clear", icon: Trash2, label: t("shop.register.clearBill") },
            ].map((item) => (
              <button key={item.id} type="button" disabled={item.id === "clear" && !lines.length} onClick={() => menuPick(item.id)} className="flex items-center gap-3 py-3 text-left text-sm font-semibold text-on-surface hover:text-primary disabled:opacity-40">
                <item.icon className="w-4 h-4 text-text-muted" /> {item.label}
              </button>
            ))}
          </div>
        </Dialog>
      )}

      {popup === "menu" && (
        <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 p-4 sm:pt-10" onClick={() => setPopup(null)} role="dialog" aria-modal="true" aria-label={t("shop.register.menu")}>
          <div className="w-full max-w-4xl rounded-lg bg-surface-card border border-border-light shadow-xl p-4" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between gap-3 mb-4">
              <span className="inline-flex items-center gap-2 h-10 px-3 rounded-md border border-primary/60 text-primary text-sm font-semibold max-w-[60%] truncate">
                <UserRound className="w-4 h-4 flex-shrink-0" /> {initials(userName)}
              </span>
              <div className="flex items-center gap-2">
                <LanguageToggle />
                <button type="button" onClick={() => setPopup(null)} className="p-2 rounded-md text-text-muted hover:bg-surface-subtle" aria-label="Close">
                  <X className="w-6 h-6" />
                </button>
              </div>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {menuTiles.map((tile) => (
                <button
                  key={tile.id}
                  type="button"
                  onClick={() => void menuTile(tile.id)}
                  className={`h-28 sm:h-40 flex flex-col items-center justify-center gap-3 rounded-md border text-sm sm:text-base font-medium transition-colors ${
                    tile.danger
                      ? "border-transparent bg-gradient-to-br from-red-400 to-red-600 text-white hover:from-red-500 hover:to-red-700"
                      : "border-border-light bg-surface-subtle text-on-surface hover:bg-surface-container"
                  }`}
                >
                  <tile.icon className={`w-6 h-6 ${tile.danger ? "text-white/80" : "text-text-muted"}`} />
                  <span className="px-2 text-center">{tile.label}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {customerDialog}

      {popup === "discount" && (
        <Dialog title={t("shop.register.offers")} onClose={() => setPopup(null)}>
          <div className="flex flex-col gap-3">
            <label className="text-sm font-semibold flex flex-col gap-1">
              {t("shop.pos.coupon")}
              <span className="flex gap-2">
                <input
                  value={coupon}
                  onChange={(e) => {
                    setCoupon(e.target.value.toUpperCase());
                    setCouponOff(null);
                  }}
                  className={`${field} font-normal`}
                />
                <button type="button" className={btnGhost} onClick={applyCoupon} disabled={!coupon.trim() || !lines.length}>
                  {t("shop.pos.apply")}
                </button>
              </span>
            </label>
            {couponOff && <p className="text-sm text-emerald-600">{t("shop.pos.couponOff", { code: couponOff.code })}: −{taka(couponOff.amount)}</p>}
            <label className="text-sm font-semibold flex flex-col gap-1">
              {t("shop.pos.billDiscount")}
              <span className="flex gap-2">
                <input
                  value={billPct !== "" ? String(totals.bill) : billDiscount}
                  onChange={(e) => {
                    setBillPct("");
                    setBillDiscount(e.target.value);
                  }} className={`${field} font-normal flex-1`} inputMode="decimal" />
                {paisa > 0 && (
                  <button type="button" className={btnGhost} onClick={roundOff} title={t("shop.register.roundOffHint")}>
                    <Coins className="w-4 h-4" /> {t("shop.register.roundOff", { amount: taka(paisa) })}
                  </button>
                )}
              </span>
            </label>
            {!canManage && <p className="text-xs text-text-muted">{t("shop.pos.discountLimit", { percent: maxDiscount })}</p>}
            <label className="text-sm font-semibold flex flex-col gap-1">
              {t("shop.common.note")}
              <input value={note} onChange={(e) => setNote(e.target.value)} className={`${field} font-normal`} maxLength={500} />
            </label>
            {error && <p className="text-sm text-badge-discount">{error}</p>}
            <button type="button" className={btnPrimary} onClick={() => setPopup(null)}>
              {t("shop.register.done")}
            </button>
          </div>
        </Dialog>
      )}

      {popup === "held" && (
        <Dialog title={t("shop.pos.heldBills")} onClose={() => setPopup(null)}>
          {held.length === 0 ? (
            <p className="text-sm text-text-muted">{t("shop.register.noHeld")}</p>
          ) : (
            <ul className="divide-y divide-border-light">
              {held.map((h) => {
                const sum = (h.payload.lines ?? []).reduce((s, l) => s + l.price * l.quantity - lineDiscount(l), 0);
                return (
                  <li key={h.id} className="flex items-center gap-2 py-2">
                    <button type="button" className="flex-1 text-left min-w-0" onClick={() => resume(h)}>
                      <span className="block text-sm font-semibold truncate">{h.label || t("shop.sales.walkIn")}</span>
                      <span className="block text-xs text-text-muted">
                        {t("shop.register.pieces", { n: (h.payload.lines ?? []).reduce((s, l) => s + l.quantity, 0) })} · {taka(sum)}
                      </span>
                    </button>
                    <button type="button" className={btnPrimary} onClick={() => resume(h)}>
                      {t("shop.register.resume")}
                    </button>
                    <button type="button" className="p-2 text-text-muted hover:text-badge-discount" onClick={() => void dropHeld(h.id)} aria-label={t("shop.common.remove")}>
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </Dialog>
      )}

      {popup === "past" && (
        <Dialog title={t("shop.register.pastSales")} onClose={() => setPopup(null)} wide>
          <form
            className="flex gap-2 mb-3"
            onSubmit={(e) => {
              e.preventDefault();
              void loadPast(pastQ);
            }}
          >
            <input className={`${field} flex-1`} value={pastQ} onChange={(e) => setPastQ(e.target.value)} placeholder={t("shop.register.pastSearch")} autoFocus />
            <button type="submit" className={btnGhost}>
              <ScanLine className="w-4 h-4" />
            </button>
          </form>
          {error && <p className="text-sm text-badge-discount mb-2">{error}</p>}
          {past === null ? (
            <SkeletonRows count={5} className="py-2" label={t("shop.common.loading")} />
          ) : past.length === 0 ? (
            <p className="text-sm text-text-muted">{t("shop.register.noPastSales")}</p>
          ) : (
            <ul className="divide-y divide-border-light max-h-[60vh] overflow-y-auto">
              {past.map((s) => (
                <li key={s.id} className="flex items-center gap-2 py-2">
                  <div className="flex-1 min-w-0">
                    <span className="block text-sm font-semibold truncate">
                      {s.receipt_no} · {s.customer_name || s.customer_phone || t("shop.sales.walkIn")}
                    </span>
                    <span className="block text-xs text-text-muted">
                      {dateTime(s.created_at)} · {taka(s.total)}
                    </span>
                  </div>
                  <a className={`${btnGhost} !px-2`} href={`${REGISTER}/receipt/${s.id}?size=thermal`} target="_blank" rel="noreferrer" aria-label={t("shop.sales.reprint")}>
                    <Printer className="w-4 h-4" />
                  </a>
                  <button type="button" className={btnPrimary} disabled={busy} onClick={() => void copySale(s.id)}>
                    {t("shop.register.copyToBill")}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Dialog>
      )}

      {popup === "shop" && (
        <Dialog title={t("shop.register.switchShop")} onClose={() => setPopup(null)}>
          {sessionOpen && <p className="mb-3 text-sm text-text-muted">{t("shop.register.switchShopHint", { shop: shopName })}</p>}
          <ul className="flex flex-col gap-1">
            {info.showrooms.map((r) => {
              const current = r.id === showroomId;
              return (
                <li key={r.id}>
                  <button
                    type="button"
                    onClick={() => pickShop(r.id)}
                    className={`w-full flex items-center gap-3 rounded-lg border px-3 py-3 text-left text-sm font-semibold ${current ? "border-primary bg-primary/10 text-on-surface" : "border-border-light text-on-surface hover:bg-surface-subtle"}`}
                  >
                    <Store className="w-4 h-4 text-text-muted flex-shrink-0" />
                    <span className="flex-1 truncate">{r.name}</span>
                    {current && <Check className="w-4 h-4 text-primary flex-shrink-0" />}
                  </button>
                </li>
              );
            })}
          </ul>
        </Dialog>
      )}

      {popup === "drawer" && sessionOpen && (
        <Dialog title={t("shop.register.cashDrawer")} onClose={() => setPopup(null)} wide>
          <DayTab info={info} reload={loadInfo} />
        </Dialog>
      )}

      {/* Nothing can be sold until the drawer is counted and opened. */}
      {!sessionOpen && (
        <Dialog title={t("shop.day.openTitle")}>
          <div className="flex flex-col gap-3">
            <p className="text-sm text-text-muted">{t("shop.register.openHint")}</p>
            {info.showrooms.length === 0 && <p className="text-sm text-badge-discount">{t("admin.store.noShops")}</p>}
            {info.showrooms.length > 1 && (
              <select value={openShop || showroomId} onChange={(e) => setOpenShop(e.target.value)} className={`${field} py-3 text-base`}>
                {info.showrooms.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
            )}
            <label className="text-sm font-semibold flex flex-col gap-1">
              {t("shop.day.openingFloat")}
              <input value={float} onChange={(e) => setFloat(e.target.value)} className={`${field} py-3 text-lg font-normal`} inputMode="decimal" placeholder="0" autoFocus />
            </label>
            <LastCloseButton info={info} showroomId={openShop || showroomId} onUse={setFloat} />
            {error && <p className="text-sm text-badge-discount">{error}</p>}
            <button type="button" className="h-12 rounded-xl bg-accent-gold text-white font-bold hover:opacity-90 disabled:opacity-40" disabled={busy || info.showrooms.length === 0} onClick={openRegister}>
              {t("shop.register.openRegister")}
            </button>
            <Link href={OFFLINE} className={btnGhost}>
              <ArrowLeft className="w-4 h-4" /> {t("shop.register.backToShop")}
            </Link>
          </div>
        </Dialog>
      )}
    </div>
  );
}

/**
 * One bill line. Swipe it to the right (finger or mouse) to show delete (leftmost,
 * asks first) and + / − (one piece more / less). A line with more pieces
 * than the shop has is red, and Payment stays closed until it is fixed.
 */
function BillLine({ line: l, stock, bring, active, open, setOpen, onSelect, onQty, onRemove }: {
  line: CartLine;
  stock: number;
  /** What a supplier has: pieces the shelf lacks are pre-ordered. */
  bring?: SupplierHas;
  active: boolean;
  open: boolean;
  setOpen: (on: boolean) => void;
  onSelect: () => void;
  onQty: (n: number) => void;
  onRemove: () => void;
}) {
  const { t } = useT();
  const off = lineDiscount(l);
  const over = l.quantity > stock + (bring?.n ?? 0);
  const fromSupplier = over ? 0 : Math.max(0, l.quantity - stock);
  const cost = useCostPeek(l);

  return (
    <>
    <SwipeRow
      open={open}
      setOpen={setOpen}
      onSelect={onSelect}
      onPlus={() => onQty(l.quantity + 1)}
      onMinus={() => onQty(l.quantity - 1)}
      onRemove={onRemove}
      className={`border-l-4 ${over ? "border-badge-discount bg-badge-discount/10" : "border-transparent"}`}
    >
        {/* Tint sits on an inner layer so the row stays opaque and the swipe buttons don't show through. */}
        <span className={`block px-3 py-2 ${over ? "bg-badge-discount/10" : active ? "bg-primary/10" : "hover:bg-surface-subtle"}`}>
        <span className="flex items-baseline gap-3">
          <b className={`tabular-nums ${over ? "text-badge-discount" : "text-on-surface"}`}>{l.quantity}</b>
          <span className="flex-1 min-w-0 truncate text-on-surface">{l.title}</span>
          {cost.button}
          <b className="whitespace-nowrap tabular-nums text-on-surface">{taka(Math.max(0, l.price * l.quantity - off))}</b>
        </span>
        {cost.detail}
        {(l.label || off > 0 || over || fromSupplier > 0 || l.lot_nos?.length || l.unit_nos?.length) && (
          <span className="block text-xs text-text-muted mt-0.5 pl-6">
            {l.label}
            {!!l.unit_nos?.length && (
              <span className="tabular-nums">{l.label && " · "}{t("shop.register.pieceTag")} {l.unit_nos.map((n) => `#${n}`).join(", ")}</span>
            )}
            {!!l.lot_nos?.length && !l.unit_nos?.length && (
              <span className="tabular-nums">{l.label && " · "}{t("shop.register.lotTag")} {l.lot_nos.join(", ")}</span>
            )}
            {off > 0 && (
              <span className="text-emerald-600">
                {l.label && " · "}
                {l.pct != null ? `${l.pct}% ` : ""}−{taka(off)} ({t("shop.register.price")} {taka(l.price)})
              </span>
            )}
            {over && <span className="text-badge-discount font-semibold"> · {stock + (bring?.n ?? 0) > 0 ? t("shop.register.onlyLeft", { n: stock + (bring?.n ?? 0) }) : t("shop.register.soldOut")}</span>}
            {fromSupplier > 0 && bring && <span className="text-sky-700 dark:text-sky-400 font-semibold">{l.label && " · "}{t("shop.register.preorderLine", { n: fromSupplier })} · {bringText(t, bring.days)}</span>}
          </span>
        )}
        </span>
    </SwipeRow>
    {active && <QtyEdit value={l.quantity} onChange={onQty} label={t("shop.common.qty")} />}
    </>
  );
}

/** Type the quantity straight in (keyboard or touch), plus −/+ buttons, for the selected line. */
function QtyEdit({ value, onChange, label }: { value: number; onChange: (n: number) => void; label: string }) {
  const [text, setText] = useState(String(value));
  const [focus, setFocus] = useState(false);
  useEffect(() => {
    if (!focus) setText(String(value));
  }, [value, focus]);
  const commit = () => {
    const n = Math.floor(Number(text));
    if (Number.isFinite(n) && n >= 1) onChange(n);
    else setText(String(value));
  };
  return (
    <li className="flex items-center gap-2 px-3 py-1.5 bg-primary/5 text-sm">
      <span className="text-text-muted">{label}</span>
      <button type="button" onClick={() => onChange(value - 1)} className="w-9 h-9 rounded-lg border border-border-light flex items-center justify-center text-on-surface active:bg-surface-subtle" aria-label="-1">−</button>
      <input
        type="text"
        inputMode="numeric"
        value={text}
        onFocus={(e) => {
          setFocus(true);
          e.currentTarget.select();
        }}
        onBlur={() => {
          setFocus(false);
          commit();
        }}
        onChange={(e) => setText(e.target.value.replace(/\D/g, "").slice(0, 5))}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") {
            setText(String(value));
            setFocus(false);
            e.currentTarget.blur();
          }
        }}
        className="w-20 h-9 rounded-lg border border-border-light bg-surface-card text-center font-semibold tabular-nums text-on-surface"
        aria-label={label}
      />
      <button type="button" onClick={() => onChange(value + 1)} className="w-9 h-9 rounded-lg border border-border-light flex items-center justify-center text-on-surface active:bg-surface-subtle" aria-label="+1">+</button>
    </li>
  );
}

/** Buying prices already read on this device, "<product>:<variant>" → ৳ (null = not set). */
const costCache = new Map<string, number | null>();

/** Buying prices for these "<product>:<variant>" keys, from the cache or api/admin/pos/cost. */
async function readCosts(keys: string[]): Promise<{ ok: true } | { ok: false; error: string }> {
  const missing = keys.filter((k) => !costCache.has(k));
  if (!missing.length) return { ok: true };
  const res = await api<{ costs: Record<string, number | null> }>(`/api/admin/pos/cost?items=${encodeURIComponent(missing.join(","))}`);
  if (!res.ok) return res;
  for (const k of missing) costCache.set(k, res.data.costs[k] ?? null);
  return { ok: true };
}

/**
 * Eye on a product tile (sits over the tile, outside its button, so a tap
 * never adds to the bill). Shows the buying price, or the range when the
 * sizes/colours differ. Hidden until tapped.
 */
function TileCostPeek({ product: p }: { product: PosProduct }) {
  const { t } = useT();
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const keys = p.variants.map((v) => `${p.product_id}:${v.variant_id ?? ""}`);
  const costs = keys.map((k) => costCache.get(k)).filter((c): c is number => c != null && c > 0);
  const lo = costs.length ? Math.min(...costs) : null;
  const hi = costs.length ? Math.max(...costs) : null;

  const toggle = async () => {
    if (open) return setOpen(false);
    setOpen(true);
    setLoading(true);
    const res = await readCosts(keys);
    setLoading(false);
    setError(res.ok ? null : /permission|not allowed/i.test(res.error) ? t("shop.register.costNotAllowed") : res.error);
  };

  const label = open ? t("shop.register.hideBuying") : t("shop.register.showBuying");
  return (
    <>
      <button
        type="button"
        onClick={() => void toggle()}
        aria-label={label}
        aria-pressed={open}
        title={label}
        className={`absolute top-7 right-1 w-7 h-7 rounded bg-surface-card/90 flex items-center justify-center shadow-sm ${open ? "text-primary" : "text-text-muted hover:text-primary"}`}
      >
        {open ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
      </button>
      {open && (
        <span className="absolute top-[3.75rem] right-1 max-w-[calc(100%-0.5rem)] rounded bg-on-surface text-surface-card text-[11px] font-semibold px-1.5 py-0.5 tabular-nums pointer-events-none shadow">
          {loading
            ? "…"
            : error
              ? error
              : lo == null
                ? t("shop.register.costNotSet")
                : `${t("shop.register.buyingPrice")} ${lo === hi ? taka(lo) : `${taka(lo)}–${taka(hi!)}`}`}
        </span>
      )}
    </>
  );
}

/**
 * Buying price of one bill line: an eye in the row, hidden until tapped so a
 * customer at the counter does not read it off the screen. Read from
 * api/admin/pos/cost (needs a cost permission; a cashier without one sees
 * "not allowed"). Shows the unit cost and what the line earns after its discount.
 * The row itself is a <button> (SwipeRow), so the eye is a span that keeps the
 * tap and swipe to itself.
 */
function useCostPeek(l: CartLine): { button: React.ReactNode; detail: React.ReactNode } {
  const { t } = useT();
  const key = `${l.product_id}:${l.variant_id ?? ""}`;
  const [open, setOpen] = useState(false);
  const [cost, setCost] = useState<number | null | undefined>(() => costCache.get(key));
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const toggle = async () => {
    if (open) return setOpen(false);
    setOpen(true);
    setLoading(true);
    const res = await readCosts([key]);
    setLoading(false);
    if (!res.ok) return setError(/permission|not allowed/i.test(res.error) ? t("shop.register.costNotAllowed") : res.error);
    setCost(costCache.get(key) ?? null);
    setError(null);
  };

  const label = open ? t("shop.register.hideBuying") : t("shop.register.showBuying");
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();
  const button = (
    <span
      role="button"
      tabIndex={0}
      aria-label={label}
      aria-pressed={open}
      title={label}
      onPointerDown={stop}
      onPointerUp={stop}
      onClick={(e) => {
        e.stopPropagation();
        e.preventDefault();
        void toggle();
      }}
      onKeyDown={(e) => {
        if (e.key !== "Enter" && e.key !== " ") return;
        e.stopPropagation();
        e.preventDefault();
        void toggle();
      }}
      className={`shrink-0 self-center -my-1 p-1.5 rounded-md ${open ? "text-primary" : "text-text-muted hover:text-primary"} active:bg-surface-subtle`}
    >
      {open ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
    </span>
  );

  const net = Math.max(0, l.price * l.quantity - lineDiscount(l));
  const profit = cost != null && cost > 0 ? net - cost * l.quantity : null;
  const detail = open ? (
    <span className="block text-xs mt-0.5 pl-6">
      {loading ? (
        <span className="text-text-muted">…</span>
      ) : error ? (
        <span className="text-badge-discount">{error}</span>
      ) : cost != null && cost > 0 ? (
        <>
          <span className="text-on-surface">
            {t("shop.register.buyingPrice")} <b className="tabular-nums">{taka(cost)}</b>
            {l.quantity > 1 && <span className="text-text-muted tabular-nums"> × {l.quantity} = {taka(cost * l.quantity)}</span>}
          </span>
          {profit != null && (
            <span className={`tabular-nums ${profit < 0 ? "text-badge-discount" : "text-emerald-600"}`}>
              {" · "}
              {profit < 0 ? t("shop.register.lineLoss") : t("shop.register.lineProfit")} {taka(Math.abs(profit))}
            </span>
          )}
        </>
      ) : (
        <span className="text-text-muted">{t("shop.register.costNotSet")}</span>
      )}
    </span>
  ) : null;

  return { button, detail };
}
