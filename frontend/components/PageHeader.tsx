import type { ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";
import { ChevronLeft } from "lucide-react";
import { menuEntryFor } from "@/lib/navigation";
import { cn } from "@/lib/utils";

/**
 * The top of every page: its name, one plain line about it, and its buttons on
 * the right. One of these replaced four different styles of heading (Dec 2026).
 *
 * On a phone the bar across the top of the screen already says which page this
 * is, so the name isn't said twice: it stays for screen readers and the page
 * starts straight away. A page whose name isn't the one in the bar (Driver
 * pathway, under People) still shows it.
 */
export function PageHeader({
  title,
  children,
  aside,
  actions,
  back,
  nameInTabs = false,
  className,
}: {
  title: string;
  /** One plain line under the name: what the page is for, or how much is on it. */
  children?: ReactNode;
  /** Beside the name: a switch or a year picker that changes the whole page. */
  aside?: ReactNode;
  /** The page's buttons. The main one goes last. */
  actions?: ReactNode;
  /** The page this one belongs under. */
  back?: { to: string; label: string };
  /** The page is one of a row of tabs that already name it (the Library). */
  nameInTabs?: boolean;
  className?: string;
}) {
  const { pathname } = useLocation();
  const saidAlready = nameInTabs || menuEntryFor(pathname)?.name === title;
  return (
    <header className={cn("flex flex-wrap items-center justify-between gap-x-6 gap-y-3 md:items-end", className)}>
      <div className="min-w-0 flex-[1_1_10rem]">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          {back && (
            <span className={cn(saidAlready && aside ? "mr-auto md:basis-full" : "basis-full", "md:-mb-1")}>
              <Link to={back.to} className="tap -ml-1 inline-flex items-center gap-0.5 rounded-md pr-1 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground">
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                {back.label}
              </Link>
            </span>
          )}
          <h1 className={cn("text-[1.625rem] font-semibold leading-9 tracking-tight text-foreground md:text-[1.75rem]", saidAlready && "max-md:sr-only")}>
            {title}
          </h1>
          {aside}
        </div>
        {children && <p className={cn("max-w-3xl text-pretty text-sm text-muted-foreground md:mt-0.5", (back || aside) && "max-md:mt-2")}>{children}</p>}
      </div>
      {/* max-w-full: without it a long row of buttons ran past a phone's edge instead of wrapping. */}
      {actions && <div className="flex max-w-full shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}
