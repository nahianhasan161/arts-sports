import PageSkeleton from "@/components/ui/PageSkeleton";

/**
 * Shown under the shop menu bar (it stays) while the next shop page loads.
 * The register and the buy screen have their own (pos/, purchases/).
 */
export default function OfflineAdminLoading() {
  return <PageSkeleton />;
}
