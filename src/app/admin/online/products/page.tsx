"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Search,
  Plus,
  Edit,
  Trash2,
  Image as ImageIcon,
  Filter,
  X,
  ChevronLeft,
  ChevronRight,
  RotateCcw,
  FileSpreadsheet,
  Eye,
  EyeOff,
  Truck,
  Sparkles,
} from "lucide-react";
import { ProductFormModal } from "@/components/admin/products/ProductFormModal";
import { ProductImport } from "@/components/admin/products/ProductImport";
import { LIST_VIEWS, Thumb, UpdatedAgo, ViewToggle, type ListView } from "@/components/admin/list/ViewBits";
import { useUrlState } from "@/lib/url-state";
import { flattenCategoryTree } from "@/lib/utils";
import { Skeleton } from "@/components/ui/skeleton";
import { useConfirm } from "@/components/ui/confirm";
import { useT } from "@/i18n/client";
import { AllCheck, BulkBar, RowCheck, bulkBtn, isLimit, send, useBulkRunner, useIds, useSelection } from "@/components/admin/bulk/Bulk";
import {
  PRODUCT_GENDERS,
  PRODUCT_GENDER_LABELS,
  type Category,
  type ColorOption,
  type Product,
  type ProductGender,
  type ProductStatus,
  type Promotion,
  type SizeLabel,
} from "@/types";

/**
 * Every filter the table offers, in one object.
 *
 * Grouped like this rather than as a dozen separate useState hooks because
 * they travel together: they all belong in the same query string, they all
 * reset together when the filters are cleared, and the reset button is only
 * correct if "cleared" means one assignment.
 */
interface Filters {
  search: string;
  gender: string;
  category_id: string;
  sub_category_id: string;
  status: string;
  featured: string;
  stock_state: string;
  min_price: string;
  max_price: string;
}

const EMPTY_FILTERS: Filters = {
  search: "",
  gender: "",
  category_id: "",
  sub_category_id: "",
  status: "",
  featured: "",
  stock_state: "",
  min_price: "",
  max_price: "",
};

/** Sort keys, matching the allow-list the API route enforces. */
const SORT_OPTIONS = [
  { value: "newest", label: "Newest first" },
  { value: "oldest", label: "Oldest first" },
  { value: "updated", label: "Recently updated" },
  { value: "title_asc", label: "Title A–Z" },
  { value: "title_desc", label: "Title Z–A" },
  { value: "price_asc", label: "Price low–high" },
  { value: "price_desc", label: "Price high–low" },
  { value: "stock_asc", label: "Stock low–high" },
  { value: "stock_desc", label: "Stock high–low" },
] as const;

const PAGE_SIZE = 20;

/** Must match LOW_STOCK in the API route, or the label and the filter disagree. */
const LOW_STOCK = 5;

const STATUS_STYLES: Record<ProductStatus, string> = {
  published: "bg-green-100 text-green-700",
  draft: "bg-surface-container text-text-muted",
  archived: "bg-surface-container text-text-muted",
};

interface ApiResponse<T> {
  data: T[];
  pagination: { page: number; limit: number; total: number; pages: number };
  sort?: string;
  error?: string;
}

/** Pieces a supplier can still give, beside our own (ready) number. Nothing when none. */
function SupplierStock({ n }: { n?: number }) {
  if (!n) return null;
  return (
    <span title="At a supplier: takes time to bring" className="inline-flex items-center justify-center gap-1 px-1.5 h-6 text-xs rounded-full font-semibold bg-amber-100 text-amber-800">
      <Truck className="w-3 h-3" /> {n}
    </span>
  );
}

export default function AdminProducts() {
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [total, setTotal] = useState(0);
  const [pages, setPages] = useState(1);
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState<string>("newest");

  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
  // What the search box holds, and what has been sent to the server. Searching
  // on every keystroke fires a query per character; this waits for a pause.
  const [searchDraft, setSearchDraft] = useState("");
  const [view, setView] = useUrlState<ListView>("view", "cards", { fromUrl: (v) => (LIST_VIEWS.includes(v as ListView) ? (v as ListView) : null) });

  const [categories, setCategories] = useState<Category[]>([]);
  const [categoriesLoading, setCategoriesLoading] = useState(true);
  const [colors, setColors] = useState<ColorOption[]>([]);
  const [colorsLoading, setColorsLoading] = useState(true);
  const [sizes, setSizes] = useState<SizeLabel[]>([]);
  const [sizesLoading, setSizesLoading] = useState(true);
  const [promotions, setPromotions] = useState<Promotion[]>([]);
  const [promotionsLoading, setPromotionsLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);

  // quiet = refresh without the loading skeleton (after the form made a category).
  const fetchCategories = async (quiet = false) => {
    if (!quiet) setCategoriesLoading(true);
    try {
      const response = await fetch("/api/admin/categories?limit=100");
      const data: ApiResponse<Category> = await response.json();
      if (response.ok) {
        setCategories(flattenCategoryTree(data.data ?? []));
      }
    } catch {
      // Ignore category fetch errors
    } finally {
      setCategoriesLoading(false);
    }
  };

  const fetchColors = async (quiet = false) => {
    if (!quiet) setColorsLoading(true);
    try {
      const response = await fetch("/api/admin/colors?limit=100");
      const data: ApiResponse<ColorOption> = await response.json();
      if (response.ok) {
        setColors(data.data ?? []);
      }
    } catch {
      // Ignore color fetch errors
    } finally {
      setColorsLoading(false);
    }
  };

  const fetchSizes = async (quiet = false) => {
    if (!quiet) setSizesLoading(true);
    try {
      const response = await fetch("/api/admin/sizes?limit=100");
      const data: ApiResponse<SizeLabel> = await response.json();
      if (response.ok) {
        setSizes(data.data ?? []);
      }
    } catch {
      // Ignore size fetch errors
    } finally {
      setSizesLoading(false);
    }
  };

  const fetchPromotions = async (quiet = false) => {
    if (!quiet) setPromotionsLoading(true);
    try {
      const response = await fetch("/api/admin/promotions?limit=100");
      const data: ApiResponse<Promotion> = await response.json();
      if (response.ok) {
        setPromotions(data.data);
      }
    } catch {
      // Ignore promotion fetch errors
    } finally {
      setPromotionsLoading(false);
    }
  };

  /**
   * The whole filtering and sorting story is this query string.
   *
   * It used to fetch one page of 100 and filter that page in the browser, on
   * title and slug only. So a product could not be found by SKU, category or
   * audience, and anything past the hundredth was unreachable by any search at
   * all. Building the query here means the server decides what matches, and
   * the count that comes back is the count of everything that matches.
   *
   * Empty values are omitted rather than sent as blanks, so the URL stays
   * readable and an unset filter cannot be mistaken for a filter on "".
   */
  const fetchProducts = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      params.set("page", String(page));
      params.set("limit", String(PAGE_SIZE));
      params.set("sort", sort);
      for (const [key, value] of Object.entries(filters)) {
        if (value !== "") params.set(key, value);
      }

      const response = await fetch(`/api/admin/products?${params.toString()}`);
      const data: ApiResponse<Product> = await response.json();

      if (!response.ok) {
        throw new Error(data.error ?? "Failed to load products");
      }

      setProducts(data.data ?? []);
      setTotal(data.pagination?.total ?? 0);
      setPages(data.pagination?.pages ?? 1);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load products"
      );
    } finally {
      setLoading(false);
    }
  }, [filters, page, sort]);

  useEffect(() => {
    fetchProducts();
  }, [fetchProducts]);

  // Debounce the search box into the filters object.
  useEffect(() => {
    const t = setTimeout(() => {
      setFilters((f) => (f.search === searchDraft ? f : { ...f, search: searchDraft }));
    }, 300);
    return () => clearTimeout(t);
  }, [searchDraft]);

  const setFilter = <K extends keyof Filters>(key: K, value: Filters[K]) => {
    setFilters((f) => ({ ...f, [key]: value }));
    // Any filter change invalidates the current page number: page 7 of the
    // old result set is meaningless against the new one, and leaving it there
    // is how a filtered table ends up showing an empty page with rows in it.
    setPage(1);
  };

  // The option lists are reference data, not a function of the filters, so
  // they are loaded once rather than on every keystroke.
  useEffect(() => {
    fetchCategories();
    fetchColors();
    fetchSizes();
    fetchPromotions();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Bulk AI writing for ticked products, one product per request.
  const { t } = useT();
  const ask = useConfirm();
  const ids = useIds(products);
  const sel = useSelection(ids);
  const runner = useBulkRunner();
  const overwriteRef = useRef(false);
  const picked = () => products.filter((p) => sel.has(p.id));

  const bulkSeo = async () => {
    const list = picked();
    overwriteRef.current = false;
    const ok = await ask({
      title: t("admin.bulk.ai.seoAsk", { n: list.length }),
      description: (
        <>
          {t("admin.bulk.ai.seoText")}
          <label className="mt-3 flex items-center gap-2 text-sm text-on-surface">
            <input type="checkbox" onChange={(e) => (overwriteRef.current = e.target.checked)} /> {t("admin.bulk.ai.seoOverwrite")}
          </label>
        </>
      ),
      confirmText: t("admin.bulk.ai.seo"),
    });
    if (!ok) return;
    const overwrite = overwriteRef.current;
    await runner.run(t("admin.bulk.ai.seoLabel"), list, (p) => p.title, async (p, stopped) => {
      const r = await send(`/api/admin/products/${encodeURIComponent(p.id)}/seo`, { action: "write", overwrite }, "POST", { retryBusy: true, stopped });
      if (!r.ok) return { error: r.error, stop: isLimit(r) || r.status === 409 };
      return r.data.skipped ? "skipped" : "ok";
    });
    sel.clear();
  };

  const bulkDescribe = async () => {
    const list = picked();
    if (!(await ask({ title: t("admin.bulk.ai.descAsk", { n: list.length }), description: t("admin.bulk.ai.descText"), confirmText: t("admin.bulk.ai.desc") }))) return;
    await runner.run(t("admin.bulk.ai.descLabel"), list, (p) => p.title, async (p, stopped) => {
      const r = await send(`/api/admin/products/${encodeURIComponent(p.id)}/describe`, { save: true }, "POST", { retryBusy: true, stopped });
      if (!r.ok) return { error: r.error, stop: isLimit(r) };
      return r.data.skipped ? "skipped" : "ok";
    });
    sel.clear();
    void fetchProducts();
  };

  const parents = useMemo(() => categories.filter((c) => !c.parent_id), [categories]);
  const subCategories = useMemo(
    () => categories.filter((c) => !!c.parent_id && c.parent_id === filters.category_id),
    [categories, filters.category_id]
  );

  const activeFilterCount = useMemo(
    () => Object.entries(filters).filter(([key, v]) => v !== "" && key !== "search").length,
    [filters]
  );

  const clearFilters = () => {
    setFilters(EMPTY_FILTERS);
    setSearchDraft("");
    setPage(1);
  };

  const openCreateModal = () => {
    setEditingProduct(null);
    setShowModal(true);
  };

  const openEditModal = (product: Product) => {
    setEditingProduct(product);
    setShowModal(true);
  };

  const closeModal = () => {
    setShowModal(false);
    setEditingProduct(null);
  };

  const deleteProduct = async (id: string) => {
    setSubmitting(true);
    try {
      const response = await fetch(`/api/admin/products?id=${id}`, {
        method: "DELETE",
      });
      const data: { error?: string } = await response.json();

      if (!response.ok) {
        throw new Error(data.error ?? "Failed to delete product");
      }

      setDeleteConfirmId(null);
      // Reloaded rather than spliced out of local state: the row is still there,
      // marked retired, and it leaves the list because of the deleted_at filter
      // the server applies. Removing it client-side too would make the row
      // disappear before the count could update.
      fetchProducts();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to delete product"
      );
    } finally {
      setSubmitting(false);
    }
  };

  const from = total === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const to = Math.min(page * PAGE_SIZE, total);

  const filterControl =
    "h-9 px-3 text-sm border border-border-light rounded-lg bg-surface-card focus:outline-none focus:ring-1 focus:ring-primary/20";

  return (
    <div className="space-y-4">
      {/* Toolbar: search, sort, filters, add */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-text-muted" />
          <input
            type="text"
            placeholder="Search title, slug, SKU, category…"
            value={searchDraft}
            onChange={(e) => setSearchDraft(e.target.value)}
            className="w-full h-9 pl-9 pr-3 text-sm border border-border-light rounded-lg focus:outline-none focus:ring-1 focus:ring-primary/20 transition-colors"
          />
        </div>

        <select
          value={sort}
          onChange={(e) => setSort(e.target.value)}
          aria-label="Sort products"
          className={filterControl}
        >
          {SORT_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>

        <button
          onClick={() => setFiltersOpen((v) => !v)}
          aria-expanded={filtersOpen}
          className={`inline-flex items-center gap-2 h-9 px-3 text-sm font-semibold border rounded-lg transition-colors ${
            activeFilterCount > 0
              ? "border-primary text-primary bg-primary/5"
              : "border-border-light text-text-muted hover:bg-surface-subtle"
          }`}
        >
          <Filter className="w-4 h-4" />
          Filters
          {activeFilterCount > 0 && (
            <span className="px-1.5 rounded-full bg-primary text-primary-foreground text-[11px] leading-4">
              {activeFilterCount}
            </span>
          )}
        </button>

        <div className="ml-auto">
          <ViewToggle value={view} onChange={setView} />
        </div>
        <button
          onClick={() => setShowImport(true)}
          className="inline-flex items-center gap-2 px-3 h-9 text-sm font-semibold border border-border-light rounded-lg text-on-surface hover:bg-surface-subtle transition-colors"
        >
          <FileSpreadsheet className="w-4 h-4" />
          Import
        </button>
        <button
          onClick={openCreateModal}
          className="inline-flex items-center gap-2 px-4 h-9 bg-primary text-white rounded-lg font-semibold text-sm hover:bg-primary-container transition-colors"
        >
          <Plus className="w-4 h-4" />
          Add Product
        </button>
      </div>

      {/* Filter panel */}
      {filtersOpen && (
        <div className="bg-surface-card border border-border-light rounded-xl p-4">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            <div>
              <label className="block text-xs font-semibold text-text-muted uppercase tracking-wider mb-1.5">
                Gender / Age
              </label>
              <select
                value={filters.gender}
                onChange={(e) => setFilter("gender", e.target.value)}
                className={`${filterControl} w-full`}
              >
                <option value="">Any</option>
                {PRODUCT_GENDERS.map((g) => (
                  <option key={g} value={g}>
                    {PRODUCT_GENDER_LABELS[g]}
                  </option>
                ))}
                {/* A bucket of its own: "not assigned" is a real state and the
                    only way to find the products an admin still needs to sort. */}
                <option value="none">Not assigned</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-text-muted uppercase tracking-wider mb-1.5">
                Category
              </label>
              <select
                value={filters.category_id}
                onChange={(e) => {
                  // Clearing the parent clears the child with it. Left alone,
                  // a sub-category from the previous parent would stay selected
                  // and match nothing, and the table would look broken.
                  setFilters((f) => ({
                    ...f,
                    category_id: e.target.value,
                    sub_category_id: "",
                  }));
                  setPage(1);
                }}
                disabled={categoriesLoading}
                className={`${filterControl} w-full`}
              >
                <option value="">Any</option>
                {parents.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-text-muted uppercase tracking-wider mb-1.5">
                Sub-category
              </label>
              <select
                value={filters.sub_category_id}
                onChange={(e) => setFilter("sub_category_id", e.target.value)}
                disabled={!filters.category_id || categoriesLoading}
                className={`${filterControl} w-full disabled:bg-surface-subtle disabled:text-text-muted`}
              >
                <option value="">
                  {filters.category_id ? "Any" : "Choose a category first"}
                </option>
                {subCategories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-text-muted uppercase tracking-wider mb-1.5">
                Status
              </label>
              <select
                value={filters.status}
                onChange={(e) => setFilter("status", e.target.value)}
                className={`${filterControl} w-full`}
              >
                <option value="">Any</option>
                <option value="draft">Draft</option>
                <option value="published">Published</option>
                <option value="archived">Archived</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-text-muted uppercase tracking-wider mb-1.5">
                Stock
              </label>
              <select
                value={filters.stock_state}
                onChange={(e) => setFilter("stock_state", e.target.value)}
                className={`${filterControl} w-full`}
              >
                <option value="">Any</option>
                <option value="in">In stock</option>
                <option value="low">Low ({`1–${LOW_STOCK}`})</option>
                <option value="out">Out of stock</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-text-muted uppercase tracking-wider mb-1.5">
                Featured
              </label>
              <select
                value={filters.featured}
                onChange={(e) => setFilter("featured", e.target.value)}
                className={`${filterControl} w-full`}
              >
                <option value="">Any</option>
                <option value="1">Featured only</option>
                <option value="0">Not featured</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-text-muted uppercase tracking-wider mb-1.5">
                Min price
              </label>
              <input
                type="number"
                min={0}
                value={filters.min_price}
                onChange={(e) => setFilter("min_price", e.target.value)}
                placeholder="0"
                className={`${filterControl} w-full`}
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-text-muted uppercase tracking-wider mb-1.5">
                Max price
              </label>
              <input
                type="number"
                min={0}
                value={filters.max_price}
                onChange={(e) => setFilter("max_price", e.target.value)}
                placeholder="Any"
                className={`${filterControl} w-full`}
              />
            </div>
          </div>

          <div className="flex items-center justify-between mt-4 pt-3 border-t border-border-light">
            <p className="text-xs text-text-muted">
              {loading ? "Searching…" : `Showing ${from}–${to} of ${total}`}
            </p>
            <button
              onClick={clearFilters}
              disabled={activeFilterCount === 0 && searchDraft === ""}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-text-muted hover:text-primary disabled:opacity-40 disabled:hover:text-text-muted transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Clear all filters
            </button>
          </div>
        </div>
      )}

      {/* Result count, visible whether or not the panel is open */}
      {!filtersOpen && (
        <div className="flex items-center justify-between">
          <p className="flex items-center gap-2 text-xs text-text-muted">
            {view === "cards" && products.length > 0 && !loading && (
              <label className="inline-flex items-center gap-1.5 pr-2 mr-1 border-r border-border-light cursor-pointer">
                <AllCheck sel={sel} /> {t("admin.bulk.selectAll")}
              </label>
            )}
            {loading ? (
              "Loading…"
            ) : (
              <>
                Showing <span className="font-semibold text-on-surface">{from}–{to}</span> of{" "}
                <span className="font-semibold text-on-surface">{total}</span>{" "}
                {total === 1 ? "product" : "products"}
                {activeFilterCount > 0 && (
                  <span className="ml-2">({activeFilterCount} filter{activeFilterCount === 1 ? "" : "s"} applied)</span>
                )}
              </>
            )}
          </p>
          {(activeFilterCount > 0 || searchDraft !== "") && (
            <button
              onClick={clearFilters}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-text-muted hover:text-primary transition-colors"
            >
              <X className="w-3.5 h-3.5" />
              Clear
            </button>
          )}
        </div>
      )}

      {/* Error */}
      {error && (
        <div className="bg-badge-discount/10 border border-badge-discount/30 rounded-lg p-3">
          <p className="text-badge-discount text-sm">{error}</p>
        </div>
      )}

      {/* Table */}
      <div className="bg-surface-card border border-border-light rounded-xl overflow-hidden">
        {view === "cards" ? (
          loading ? (
            <ul className="grid grid-cols-[repeat(auto-fill,minmax(170px,1fr))] gap-3 p-3">
              {Array.from({ length: 8 }).map((_, i) => <li key={i}><Skeleton className="h-60 rounded-lg" /></li>)}
            </ul>
          ) : products.length === 0 ? (
            <p className="text-center py-12 text-text-muted text-sm">{total === 0 && activeFilterCount > 0 ? "No products match these filters." : "No products yet."}</p>
          ) : (
            <ul className="grid grid-cols-[repeat(auto-fill,minmax(170px,1fr))] gap-3 p-3">
              {products.map((product) => {
                const stock = product.stock || 0;
                return (
                  <li key={product.id} className={`group relative flex flex-col rounded-lg border bg-surface-card overflow-hidden hover:border-primary/40 ${sel.has(product.id) ? "border-primary ring-1 ring-primary" : "border-border-light"}`}>
                    <span className="absolute left-1.5 top-1.5 z-10 flex rounded bg-surface-card/90 p-1">
                      <RowCheck checked={sel.has(product.id)} onChange={() => sel.toggle(product.id)} label={t("admin.bulk.select", { name: product.title })} className="block" />
                    </span>
                    <button type="button" onClick={() => openEditModal(product)} className="text-left flex flex-col flex-1" aria-label={`Edit ${product.title}`}>
                      <span className="relative block aspect-square">
                        <Thumb src={product.images?.[0]} className="absolute inset-0 w-full h-full" />
                        <span className={`absolute top-1.5 left-9 inline-block px-2 py-0.5 rounded-full text-[11px] font-semibold ${STATUS_STYLES[product.status ?? "draft"]}`}>{product.status ?? "draft"}</span>
                        <span className="absolute top-1.5 right-1.5 flex flex-col items-end gap-1">
                          <span title="Our own stock" className={`min-w-7 px-1.5 h-6 text-xs rounded-full flex items-center justify-center font-semibold ${stock > LOW_STOCK ? "bg-green-100 text-green-700" : stock > 0 ? "bg-orange-100 text-orange-700" : "bg-red-100 text-red-700"}`}>{stock}</span>
                          <SupplierStock n={product.supplier_stock} />
                        </span>
                      </span>
                      <span className="p-2.5 flex flex-col gap-0.5 flex-1">
                        <span className="text-sm font-medium text-on-surface line-clamp-2">{product.title}</span>
                        <span className="text-xs text-text-muted truncate">{product.category || "—"}</span>
                        <span className="text-sm font-semibold text-on-surface tabular-nums pr-6">৳ {Number(product.price || 0).toLocaleString("en-US")}</span>
                        <span className="text-xs mt-auto pt-1"><UpdatedAgo at={product.updated_at} inline /></span>
                      </span>
                    </button>
                    <span className="absolute right-2 bottom-[2.1rem]">
                      <CostPeek cost={product.cost_price} />
                    </span>
                    <a
                      href={`/preview/product/${product.id}`}
                      target="_blank"
                      rel="noopener"
                      className="absolute bottom-2 right-10 p-1.5 rounded bg-surface-card/90 text-text-muted hover:text-primary opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity"
                      aria-label={`Preview ${product.title}`}
                      title="Preview on the website"
                    >
                      <Eye className="w-4 h-4" />
                    </a>
                    <button
                      onClick={() => setDeleteConfirmId(product.id)}
                      className="absolute bottom-2 right-2 p-1.5 rounded bg-surface-card/90 text-text-muted hover:text-badge-discount opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity"
                      aria-label={`Remove ${product.title}`}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )
        ) : (
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="bg-surface-subtle">
              <tr>
                <th className="w-10 pl-4 py-3">
                  <AllCheck sel={sel} />
                </th>
                <th className="text-left text-xs font-semibold text-text-muted uppercase tracking-wider px-4 py-3">
                  Product
                </th>
                <th className="text-left text-xs font-semibold text-text-muted uppercase tracking-wider px-4 py-3">
                  Gender / Age
                </th>
                <th className="text-left text-xs font-semibold text-text-muted uppercase tracking-wider px-4 py-3">
                  Category
                </th>
                <th className="text-right text-xs font-semibold text-text-muted uppercase tracking-wider px-4 py-3">
                  Price
                </th>
                <th className="text-center text-xs font-semibold text-text-muted uppercase tracking-wider px-4 py-3">
                  Stock
                </th>
                <th className="text-center text-xs font-semibold text-text-muted uppercase tracking-wider px-4 py-3">
                  Status
                </th>
                <th className="text-left text-xs font-semibold text-text-muted uppercase tracking-wider px-4 py-3">
                  Updated
                </th>
                <th className="text-center text-xs font-semibold text-text-muted uppercase tracking-wider px-4 py-3">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                Array.from({ length: 8 }).map((_, i) => (
                  <tr key={i} className="border-b border-border-light last:border-b-0">
                    <td className="pl-4 py-3">
                      <Skeleton className="h-4 w-4" />
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <Skeleton className="w-10 h-10 rounded-lg" />
                        <div className="space-y-1.5">
                          <Skeleton className="h-4 w-32" />
                          <Skeleton className="h-3 w-20" />
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <Skeleton className="h-4 w-16" />
                    </td>
                    <td className="px-4 py-3">
                      <Skeleton className="h-4 w-24" />
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Skeleton className="h-4 w-16 ml-auto" />
                    </td>
                    <td className="px-4 py-3 text-center">
                      <Skeleton className="h-6 w-14 rounded-full mx-auto" />
                    </td>
                    <td className="px-4 py-3 text-center">
                      <Skeleton className="h-5 w-16 rounded-full mx-auto" />
                    </td>
                    <td className="px-4 py-3">
                      <Skeleton className="h-4 w-20" />
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-center gap-1.5">
                        <Skeleton className="h-7 w-7 rounded" />
                        <Skeleton className="h-7 w-7 rounded" />
                        <Skeleton className="h-7 w-7 rounded" />
                      </div>
                    </td>
                  </tr>
                ))
              ) : products.length === 0 ? (
                <tr>
                  <td colSpan={9} className="text-center py-12">
                    <p className="text-text-muted text-sm">
                      {total === 0 && activeFilterCount > 0
                        ? "No products match these filters."
                        : "No products yet."}
                    </p>
                    {(activeFilterCount > 0 || searchDraft !== "") && (
                      <button
                        onClick={clearFilters}
                        className="mt-3 text-sm font-semibold text-primary hover:underline"
                      >
                        Clear filters
                      </button>
                    )}
                  </td>
                </tr>
              ) : (
                products.map((product) => (
                  <tr
                    key={product.id}
                    className={`border-b border-border-light last:border-b-0 hover:bg-surface-subtle/40 ${sel.has(product.id) ? "bg-primary/5" : ""}`}
                  >
                    <td className="pl-4 py-3">
                      <RowCheck checked={sel.has(product.id)} onChange={() => sel.toggle(product.id)} label={t("admin.bulk.select", { name: product.title })} />
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        {product.images?.[0] ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={product.images[0]}
                              alt=""
                              className="w-10 h-10 rounded object-cover shrink-0"
                            />
                        ) : (
                          <div className="w-10 h-10 bg-surface-subtle rounded flex items-center justify-center shrink-0">
                            <ImageIcon className="w-4 h-4 text-text-muted" />
                          </div>
                        )}
                        <div className="min-w-0">
                          <p className="font-medium text-on-surface text-sm truncate">
                            {product.title}
                          </p>
                          <p className="text-xs text-text-muted truncate">
                            {product.slug}
                          </p>
                          {/* Secondary facts that used to be invisible: an admin
                              could not tell a draft from a live product, nor
                              see whether a badge, promotion or variant matrix
                              existed, because none of it was in the table. */}
                          <div className="flex flex-wrap items-center gap-1 mt-1">
                            {product.is_featured && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-accent-gold/20 text-accent-gold font-semibold">
                                Featured
                              </span>
                            )}
                            {product.badge && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-surface-container text-text-muted">
                                {product.badge}
                              </span>
                            )}
                            {(product.variants?.length ?? 0) > 0 && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-surface-container text-text-muted">
                                {product.variants!.length} variant
                                {product.variants!.length === 1 ? "" : "s"}
                              </span>
                            )}
                            {(product.promotion_ids?.length ?? 0) > 0 && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-surface-container text-text-muted">
                                {product.promotion_ids!.length} promo
                                {product.promotion_ids!.length === 1 ? "" : "s"}
                              </span>
                            )}
                            {(product.tags?.length ?? 0) > 0 && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-surface-container text-text-muted">
                                {product.tags!.join(", ")}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    </td>

                    <td className="px-4 py-3">
                      {product.gender ? (
                        <span className="inline-block px-2 py-0.5 rounded-full text-xs font-semibold bg-primary/10 text-primary">
                          {PRODUCT_GENDER_LABELS[product.gender as ProductGender]}
                        </span>
                      ) : (
                        // Deliberately visible rather than blank. A dash would
                        // read as "not applicable"; this reads as "an admin has
                        // not decided yet", which is what it is, and it is
                        // filterable through the "Not assigned" option.
                        <span className="text-xs text-text-muted italic">
                          Not assigned
                        </span>
                      )}
                    </td>

                    <td className="px-4 py-3 text-sm text-on-surface">
                      <div>{product.category || "—"}</div>
                      {product.sub_category && (
                        <div className="text-xs text-text-muted">
                          {product.sub_category}
                        </div>
                      )}
                    </td>

                    <td className="px-4 py-3 text-sm text-on-surface text-right whitespace-nowrap">
                      <div className="flex items-center justify-end gap-1">
                        <CostPeek cost={product.cost_price} />
                        <span>৳ {Number(product.price || 0).toLocaleString("en-US", { minimumFractionDigits: 2 })}</span>
                      </div>
                      {/* A discount that is entered but not visible is a
                          discount an admin cannot check, so it is shown as the
                          struck-through original next to the real price. */}
                      {Number(product.original_price || 0) > Number(product.price || 0) && (
                        <div className="text-xs text-text-muted line-through">
                          ৳ {Number(product.original_price).toLocaleString("en-US", { minimumFractionDigits: 2 })}
                        </div>
                      )}
                    </td>

                    <td className="px-4 py-3 text-center">
                      <span
                        className={`inline-block min-w-7 px-1.5 h-6 text-xs rounded-full flex items-center justify-center font-semibold ${
                          (product.stock || 0) > LOW_STOCK
                            ? "bg-green-100 text-green-700"
                            : (product.stock || 0) > 0
                            ? "bg-orange-100 text-orange-700"
                            : "bg-red-100 text-red-700"
                        }`}
                      >
                        {product.stock || 0}
                      </span>
                      <SupplierStock n={product.supplier_stock} />
                    </td>

                    <td className="px-4 py-3 text-center">
                      <span
                        className={`inline-block px-2 py-0.5 rounded-full text-xs font-semibold ${
                          STATUS_STYLES[product.status ?? "draft"]
                        }`}
                      >
                        {product.status ?? "draft"}
                      </span>
                    </td>

                    <td className="px-4 py-3 text-sm whitespace-nowrap">
                      <UpdatedAgo at={product.updated_at} />
                    </td>

                    <td className="px-4 py-3 text-center">
                      <div className="flex items-center justify-center gap-1.5">
                        <a
                          href={`/preview/product/${product.id}`}
                          target="_blank"
                          rel="noopener"
                          className="p-1.5 text-text-muted hover:text-primary rounded transition-colors"
                          aria-label={`Preview ${product.title}`}
                          title="Preview on the website"
                        >
                          <Eye className="w-4 h-4" />
                        </a>
                        <button
                          onClick={() => openEditModal(product)}
                          className="p-1.5 text-text-muted hover:text-primary rounded transition-colors"
                          aria-label={`Edit ${product.title}`}
                        >
                          <Edit className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => setDeleteConfirmId(product.id)}
                          className="p-1.5 text-text-muted hover:text-badge-discount rounded transition-colors"
                          aria-label={`Remove ${product.title}`}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        )}

        {/* Pagination */}
        {pages > 1 && (
          <div className="flex items-center justify-between px-4 py-3 border-t border-border-light">
            <p className="text-xs text-text-muted">
              Page {page} of {pages}
            </p>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={page <= 1 || loading}
                className="inline-flex items-center gap-1 px-3 h-8 text-sm font-semibold border border-border-light rounded-lg text-text-muted hover:bg-surface-subtle disabled:opacity-40 transition-colors"
              >
                <ChevronLeft className="w-4 h-4" />
                Previous
              </button>
              <button
                onClick={() => setPage((p) => Math.min(pages, p + 1))}
                disabled={page >= pages || loading}
                className="inline-flex items-center gap-1 px-3 h-8 text-sm font-semibold border border-border-light rounded-lg text-text-muted hover:bg-surface-subtle disabled:opacity-40 transition-colors"
              >
                Next
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Product Form Modal */}
      {showModal && (
        <ProductFormModal
          product={editingProduct}
          categories={categories}
          categoriesLoading={categoriesLoading}
          colors={colors}
          colorsLoading={colorsLoading}
          sizes={sizes}
          sizesLoading={sizesLoading}
          promotions={promotions}
          promotionsLoading={promotionsLoading}
          onClose={closeModal}
          onCreated={(kind) => {
            // Refresh quietly: the form already shows what it made.
            const refetch = { category: fetchCategories, color: fetchColors, size: fetchSizes, promotion: fetchPromotions }[kind];
            void refetch(true);
          }}
          onSuccess={() => {
            closeModal();
            fetchProducts();
          }}
        />
      )}

      {showImport && (
        <ProductImport
          categories={categories}
          colors={colors}
          sizes={sizes}
          onClose={() => setShowImport(false)}
          onDone={() => fetchProducts()}
        />
      )}

      {/* Delete Confirmation */}
      {deleteConfirmId && (
        <DeleteConfirmationModal
          productName={
            products.find((p) => p.id === deleteConfirmId)?.title || "this product"
          }
          onCancel={() => setDeleteConfirmId(null)}
          onConfirm={() => deleteProduct(deleteConfirmId)}
          submitting={submitting}
        />
      )}

      {sel.count > 0 && <div className="h-24" aria-hidden />}
      <BulkBar sel={sel} runner={runner}>
        <button type="button" onClick={() => void bulkSeo()} disabled={runner.busy} className={bulkBtn}>
          <Sparkles className="w-3.5 h-3.5" /> {t("admin.bulk.ai.seo")}
        </button>
        <button type="button" onClick={() => void bulkDescribe()} disabled={runner.busy} className={bulkBtn}>
          <Sparkles className="w-3.5 h-3.5" /> {t("admin.bulk.ai.desc")}
        </button>
      </BulkBar>
    </div>
  );
}

/**
 * Buying price, hidden until asked for. Hover shows it on a mouse; a click
 * (or tap) keeps it shown, so it works on a phone too. Hidden by default so a
 * customer standing at the counter does not read the cost off the screen.
 */
function CostPeek({ cost }: { cost: number | null | undefined }) {
  const [open, setOpen] = useState(false);
  const value = Number(cost || 0);
  return (
    <span className="relative inline-flex items-center group/cost">
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          e.preventDefault();
          setOpen((v) => !v);
        }}
        className={`p-1 rounded transition-colors ${open ? "text-primary" : "text-text-muted hover:text-primary"}`}
        aria-label={open ? "Hide buying price" : "Show buying price"}
        aria-pressed={open}
      >
        {open ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
      </button>
      <span
        className={`absolute right-full mr-1 top-1/2 -translate-y-1/2 whitespace-nowrap rounded-md bg-on-surface px-2 py-1 text-xs font-medium text-surface-card shadow-md pointer-events-none z-10 ${open ? "block" : "hidden group-hover/cost:block"}`}
        role="status"
      >
        Buying: {value > 0 ? `৳ ${value.toLocaleString("en-US")}` : "not set"}
      </span>
    </span>
  );
}

function DeleteConfirmationModal({
  productName,
  onCancel,
  onConfirm,
  submitting,
}: {
  productName: string;
  onCancel: () => void;
  onConfirm: () => void;
  submitting: boolean;
}) {
  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="confirm-delete-heading"
        className="bg-surface-card rounded-xl shadow-xl w-full max-w-md p-6"
      >
        <div className="flex items-center gap-3 mb-4">
          <div className="w-10 h-10 bg-badge-discount/10 rounded-full flex items-center justify-center">
            <Trash2 className="w-5 h-5 text-badge-discount" />
          </div>
          <h3
            id="confirm-delete-heading"
            className="font-display text-lg font-bold text-primary"
          >
            Remove Product
          </h3>
        </div>
        <p className="text-sm text-on-surface-variant mb-6">
          Remove {productName} from the storefront?
        </p>
        {/* The wording is deliberately not "this cannot be undone". DELETE is a
            soft delete: the row, its variants, its media and its promotion
            links are all kept, and the product can be restored to draft. */}
        <p className="text-xs text-text-muted mb-6">
          The product is retired rather than erased. Its images, variants and
          past orders stay intact, and an administrator can restore it.
        </p>
        <div className="flex items-center justify-end gap-3">
          <button
            onClick={onCancel}
            className="px-4 py-2 border border-border-light rounded-lg text-sm font-semibold text-text-muted hover:bg-surface-subtle transition-colors"
          >
            Cancel
          </button>
          <button
            onClick={onConfirm}
            disabled={submitting}
            className="inline-flex items-center gap-2 px-4 py-2 bg-badge-discount text-white rounded-lg font-semibold text-sm hover:bg-badge-discount/90 transition-colors disabled:opacity-50"
          >
            {submitting ? "Removing..." : "Remove"}
          </button>
        </div>
      </div>
    </div>
  );
}
