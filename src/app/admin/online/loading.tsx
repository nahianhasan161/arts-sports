import PageSkeleton from "@/components/ui/PageSkeleton";

/**
 * Shown in the content area (the sidebar stays) while the next admin page
 * loads. Without it a click on the menu showed nothing until the page came.
 */
export default function OnlineAdminLoading() {
  return <PageSkeleton />;
}
