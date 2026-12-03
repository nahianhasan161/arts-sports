"use client";

import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useAuth } from "@/components/auth/AuthProvider";
import { Skeleton } from "@/components/ui/skeleton";

/**
 * Sends signed-out visitors to sign-in, then back here.
 *
 * The account pages are saved files served by the guard Worker (shoppers never
 * wake the Next.js Worker), so the middleware no longer guards them. The pages
 * hold no personal data themselves: everything is loaded after sign-in from
 * APIs that check the session.
 */
export function AccountGate({ children }: { children: React.ReactNode }) {
  const { user, loading, configured } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const out = configured && !loading && !user;

  useEffect(() => {
    if (out) router.replace(`/sign-in?next=${encodeURIComponent(pathname || "/account")}`);
  }, [out, pathname, router]);

  if (loading || out) {
    return (
      <div className="max-w-container-max mx-auto px-space-base py-space-xl space-y-4" aria-busy="true">
        <Skeleton className="h-10 w-48" />
        <Skeleton className="h-40 w-full rounded-xl" />
      </div>
    );
  }
  return <>{children}</>;
}
