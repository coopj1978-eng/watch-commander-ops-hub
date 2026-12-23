import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { useActiveTabInView } from "@/lib/useActiveTabInView";

export interface PageTab<K extends string> {
  key: K;
  label: ReactNode;
  icon?: ReactNode;
  /** A number beside the name. Nothing shows for 0. */
  count?: number;
  /** The number is waiting on you, so it's amber rather than grey. */
  waiting?: boolean;
}

/**
 * The underlined row of tabs under a page's heading: Shift, Flexi & H4H,
 * Bulletins, Training, Reports and a person's profile (Dec 2026; each page had
 * made its own). On a phone the icons go, so the names fit; a longer row scrolls
 * sideways and keeps the open tab in view.
 * For a choice inside a page use the .seg switch instead.
 */
export function PageTabs<K extends string>({
  tabs, value, onChange, label, ready, className,
}: {
  tabs: PageTab<K>[];
  value: K;
  onChange: (key: K) => void;
  /** Says what the row is for to a screen reader, e.g. "Shift". */
  label: string;
  /** Changes when the row's width does (counts arriving), so the open tab is brought into view again. */
  ready?: unknown;
  className?: string;
}) {
  const row = useActiveTabInView<HTMLElement>(`${value}-${ready}`);
  return (
    <nav
      ref={row}
      aria-label={label}
      className={cn("-mx-4 flex gap-1 overflow-x-auto border-b border-border px-4 [scrollbar-width:none] print:hidden sm:mx-0 sm:px-0", className)}
    >
      {tabs.map((t) => {
        const on = t.key === value;
        return (
          <button
            key={t.key}
            type="button"
            aria-current={on ? "page" : undefined}
            onClick={() => onChange(t.key)}
            className={cn(
              "flex shrink-0 items-center gap-2 whitespace-nowrap rounded-t-md border-b-2 px-3 py-2.5 text-sm font-medium transition-colors focus-visible:outline-offset-[-2px] max-sm:[&_svg]:hidden sm:px-4 [&_svg]:size-4",
              on ? "border-brand text-brand" : "border-transparent text-muted-foreground hover:border-border-strong hover:text-foreground",
            )}
          >
            {t.icon}
            {t.label}
            {!!t.count && (
              <span className={cn(
                "rounded-full px-1.5 text-xs font-semibold tabular-nums",
                t.waiting ? "bg-amber-400 text-neutral-950" : "bg-track text-muted-foreground",
              )}>
                {t.count}
              </span>
            )}
          </button>
        );
      })}
    </nav>
  );
}
