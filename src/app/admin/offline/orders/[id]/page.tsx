import { BillRecord } from "@/components/admin/pos/bills/BillRecord";

/** One shop bill (id or receipt number, e.g. R-1014): lines, payments, returns, history; reprint or take goods back. */
export default async function ShopBillPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <BillRecord id={decodeURIComponent(id)} />;
}
