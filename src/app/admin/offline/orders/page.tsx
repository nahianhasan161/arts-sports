import { BillsList } from "@/components/admin/pos/bills/BillsList";

/**
 * Past bills as a list: search, filter, group, totals. A row opens the bill's page.
 * A scanned receipt QR opens this page with ?receipt=<sale id>; old ?sale= links go to the bill page.
 */
export default function ShopOrdersPage() {
  return <BillsList />;
}
