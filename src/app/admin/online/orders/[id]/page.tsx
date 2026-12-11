import { OrderRecord } from "@/components/admin/orders/OrderRecord";

/** One website order: where it stands, the customer, items, money, messages and its history. */
export default async function OrderPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <OrderRecord id={decodeURIComponent(id)} />;
}
