export interface StockRow {
  variant_id: string;
  product_id: string;
  title: string;
  label: string;
  /** The product's first picture (cards view). */
  image?: string | null;
  /** Product page slug, for the QR on labels. */
  slug?: string | null;
  sku: string | null;
  barcode: string | null;
  stock: number;
  cost_price: number | null;
  low_stock_threshold: number | null;
  is_active: boolean;
  quantity: number;
  reserved: number;
  threshold: number;
  low: boolean;
  /** What suppliers can still give; `held` = open orders already wait for it. */
  suppliers: { supplier_id: string; quantity: number; held: number; lead_days: number | null }[];
  /** Selling price (register price), for labels. */
  price?: number | null;
  /** Buying price for labels: the variant's, else the product's. */
  buying_price?: number | null;
}

export interface Supplier {
  id: string;
  name: string;
  phone: string | null;
  address: string | null;
  notes: string | null;
  lead_days: number;
  is_active: boolean;
}

export interface Showroom {
  id: string;
  name: string;
}
