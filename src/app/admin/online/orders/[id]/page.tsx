"use client";

import { OrderRecord } from "@/components/admin/orders/OrderRecord";
import { useAddressId } from "@/lib/admin/use-address-id";

/**
 * One website order: where it stands, the customer, items, money, messages and its history.
 * The id comes from the address: every order shares one saved page (see useAddressId).
 */
export default function OrderPage() {
  const id = useAddressId();
  return <OrderRecord key={id} id={id} />;
}
