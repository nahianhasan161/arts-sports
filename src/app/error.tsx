"use client";

import { STORE_PHONE, STORE_PHONE_SHOWN } from "@/lib/nav";
import { useErrorRecovery } from "@/lib/use-error-recovery";
import { useT } from "@/i18n/client";

/**
 * Error screen for the customer site (the header and footer stay).
 *
 * Nearly always a file that did not arrive: a weak connection, or a tab from
 * before a deploy. So it loads the page again once by itself, and the button is
 * a real reload too: `reset` would only draw the same failed page again.
 */
export default function StorefrontError({ error }: { error: Error & { digest?: string } }) {
  const { t } = useT();
  const { waiting, retry } = useErrorRecovery(error);

  if (waiting) {
    return (
      <div role="status" className="flex min-h-[60vh] flex-col items-center justify-center gap-4 px-space-base text-sm text-on-surface-variant">
        <span className="h-10 w-10 animate-spin rounded-full border-4 border-border-light border-t-primary" aria-hidden="true" />
        {t("site.crash.waiting")}
      </div>
    );
  }

  return (
    <div className="min-h-[60vh] flex items-center justify-center px-space-base py-space-3xl">
      <div className="max-w-md w-full text-center flex flex-col gap-4">
        <h1 className="font-display text-xl font-bold text-on-surface">{t("site.crash.title")}</h1>
        <p className="text-sm text-on-surface-variant">{t("site.crash.text")}</p>

        <div className="flex flex-col sm:flex-row gap-3 justify-center pt-2">
          <button onClick={retry} className="sp-btn sp-whistle py-3 text-sm font-bold">
            {t("site.crash.retry")}
          </button>
          {/* A plain <a>: a full page load fetches the newest files. */}
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
          <a href="/" className="sp-btn sp-flag py-3 text-sm font-bold">
            {t("site.crash.home")}
          </a>
        </div>

        <a href={`tel:${STORE_PHONE}`} className="text-sm text-on-surface font-semibold hover:underline pt-2">
          {t("site.crash.call", { phone: STORE_PHONE_SHOWN })}
        </a>
        {error?.digest && <p className="text-xs text-text-muted font-mono">Ref: {error.digest}</p>}
      </div>
    </div>
  );
}
