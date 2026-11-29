import { Suspense } from "react";
import { Trace } from "@/components/admin/inventory/Trace";

/** Find a piece: scan a label, see its lot / numbered piece and history. */
export default function TracePage() {
  return (
    <Suspense>
      <Trace />
    </Suspense>
  );
}
