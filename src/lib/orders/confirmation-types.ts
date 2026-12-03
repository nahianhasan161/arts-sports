/** Shapes of the order confirmation (lib/orders/confirmation.ts), shared with the page. */
export interface ConfirmedItem {
  title: string;
  size: string | null;
  color: string | null;
  quantity: number;
  unit_price: number;
  base_price: number;
  image: string | null;
}

export interface OrderConfirmation {
  order_id: string;
  status: string;
  created_at: string;
  payment_method: string;
  city: string;
  subtotal: number;
  discount_total: number;
  coupon_code: string | null;
  coupon_discount_total: number;
  shipping_fee: number;
  total_amount: number;
  items: ConfirmedItem[];
}

export interface ReturnedPayment {
  status: string;
  gateway_status: string | null;
  amount: number;
  checkout_url: string | null;
}

export interface OrderExtras {
  confirmation_status: string;
  payment_plan: string;
  advance_amount: number;
  items: { product_id: string; title: string; quantity: number; unit_price: number }[];
  /** Loyalty points spent on the order (20261129120000; 0 before it). */
  points_used: number;
  points_discount: number;
}


export interface ConfirmationData {
  order: OrderConfirmation;
  extras: OrderExtras | null;
  payment: ReturnedPayment | null;
}
