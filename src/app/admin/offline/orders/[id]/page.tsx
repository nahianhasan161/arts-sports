"use client";

import { BillRecord } from "@/components/admin/pos/bills/BillRecord";
import { useAddressId } from "@/lib/admin/use-address-id";

/**
 * One shop bill (id or receipt number, e.g. R-1014): lines, payments, returns, history; reprint or take goods back.
 * The id comes from the address: every bill shares one saved page (see useAddressId).
 */
export default function ShopBillPage() {
  const id = useAddressId();
  return <BillRecord key={id} id={id} />;
}
