import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * The one "nothing here yet" look (Dec 2026, John's UI review): a soft icon,
 * one line saying what's missing, a line on what to do about it, and the
 * next step as a button where there is one.
 *
 * "framed" (the default) stands on its own on a page, in a dashed box;
 * "plain" sits inside a card, a tab or a table that already has a frame.
 */
export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  variant = "framed",
  className,
}: {
  icon: LucideIcon;
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  variant?: "framed" | "plain";
  className?: string;
}) {
  return (
    <div
      role="status"
      className={cn(
        "flex flex-col items-center justify-center text-center",
        variant === "framed"
          ? "rounded-xl border border-dashed border-border bg-card px-6 py-12"
          : "px-4 py-10",
        className,
      )}
    >
      <span className="mb-3 grid h-11 w-11 place-items-center rounded-full bg-muted text-muted-foreground" aria-hidden="true">
        <Icon className="h-5 w-5" />
      </span>
      <p className="font-medium text-foreground">{title}</p>
      {description && <p className="mt-1 max-w-sm text-sm text-muted-foreground">{description}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}
