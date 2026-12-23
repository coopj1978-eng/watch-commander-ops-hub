import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * The frame every page sits in: the bar across the top, edge to edge, and
 * under it the page itself. One width and one set of margins for all of them
 * (Dec 2026), so the left edge stays put as you move between pages; the bar
 * lines its contents up with the same edges.
 */
export const PAGE_WIDTH = "mx-auto w-full max-w-[90rem] px-4 md:px-8";

export function PageContainer({ bar, children, sidebarExpanded = false }: {
  bar?: ReactNode;
  children: ReactNode;
  sidebarExpanded?: boolean;
}) {
  return (
    <div
      className={cn(
        "min-h-dvh bg-page transition-[margin] duration-300 ease-in-out print:ml-0 print:bg-white",
        sidebarExpanded ? "md:ml-56" : "md:ml-20",
      )}
    >
      {bar}
      {/* The page itself, past the bar: where a screen reader's "skip to main" lands. On a phone
          there's room to scroll the last card clear of the bottom bar and the "+" above it.
          Paper has its own margins (@page), and that room ran onto a second, empty sheet. */}
      <main className={cn(PAGE_WIDTH, "space-y-5 pb-[calc(10rem+env(safe-area-inset-bottom))] pt-4 md:space-y-6 md:pb-10 md:pt-7 print:max-w-none print:p-0")}>
        {children}
      </main>
    </div>
  );
}

export default PageContainer;
