import { AlertTriangle, CheckCircle2, Info } from "lucide-react";

/** One line of the "check before printing" list. */
export function Line({ tone, children }: { tone: "warn" | "good" | "info"; children: React.ReactNode }) {
  const Icon = tone === "warn" ? AlertTriangle : tone === "good" ? CheckCircle2 : Info;
  const colour = tone === "warn" ? "text-amber-600 dark:text-amber-400" : tone === "good" ? "text-emerald-600 dark:text-emerald-400" : "text-text-muted";
  return (
    <p className={`flex items-start gap-2 ${tone === "info" ? "text-text-muted" : "text-on-surface"}`}>
      <Icon className={`h-4 w-4 mt-0.5 shrink-0 ${colour}`} />
      <span>{children}</span>
    </p>
  );
}
