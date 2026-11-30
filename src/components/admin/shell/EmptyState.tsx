import type { ReactNode } from "react";

/**
 * An empty list that teaches (Odoo style): a drawn icon, a headline that says what
 * the page is for, one line on what to do, and a button. With `sample`, faded
 * example rows sit behind it so the person sees what will appear here.
 */
export function EmptyState({
  icon: Icon,
  title,
  text,
  action,
  sample,
  className = "",
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  text?: string;
  action?: ReactNode;
  sample?: ReactNode;
  className?: string;
}) {
  return (
    <div className={`relative overflow-hidden rounded-lg border border-border-light bg-surface-card ${className}`}>
      {sample && (
        <div aria-hidden className="pointer-events-none select-none opacity-[0.18] blur-[0.5px]">
          {sample}
        </div>
      )}
      <div className={`${sample ? "absolute inset-0" : ""} flex flex-col items-center justify-center text-center px-6 py-12`}>
        <div className="relative mb-4">
          <span className="absolute inset-0 -m-3 rounded-full bg-accent-gold/10" aria-hidden />
          <span className="absolute inset-0 -m-6 rounded-full bg-accent-gold/5" aria-hidden />
          <span className="relative flex h-14 w-14 items-center justify-center rounded-2xl bg-surface-card border border-border-light shadow-sm text-gold-ink">
            <Icon className="w-7 h-7" />
          </span>
        </div>
        <p className="text-base font-bold text-on-surface">{title}</p>
        {text && <p className="mt-1 max-w-md text-sm text-text-muted">{text}</p>}
        {action && <div className="mt-4 flex flex-wrap items-center justify-center gap-2">{action}</div>}
      </div>
    </div>
  );
}
