import { type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

/** The lockers and cabs of an appliance, one under the other. */
export function KitLockers({ children }: { children: ReactNode }) {
  // Clip, not hidden: hidden would make this the box the headings stick to.
  return <div className="divide-y divide-border/60 overflow-clip rounded-xl border border-border/70">{children}</div>;
}

/**
 * One locker (or cab): its name opens what's in it, and stays at the top
 * while you go down a long one. The J4 check and the kit list both use it.
 */
export function KitLocker({ name, about, open, onToggle, aside, menu, children }: {
  name: string;
  /** Under the name: "26 items, 6 on the board". */
  about: ReactNode;
  open: boolean;
  onToggle: () => void;
  /** At the end of the row, part of what you tap. */
  aside?: ReactNode;
  /** A button of its own at the end of the row. */
  menu?: ReactNode;
  /** One KitShelf for each shelf. */
  children: ReactNode;
}) {
  return (
    <section>
      {/* -top-5: the pop-up's body starts 1.25rem down, and it should stick to the very top. */}
      <div className={cn("flex items-center bg-background", open && "sticky -top-5 z-10 border-b border-border/60")}>
        <h4 className="min-w-0 flex-1">
          <button
            type="button"
            aria-expanded={open}
            onClick={(e) => {
              const row = e.currentTarget;
              onToggle();
              // Closing a long one from its foot: stay with it, not three lockers on.
              if (open) requestAnimationFrame(() => row.scrollIntoView({ block: "nearest" }));
            }}
            className="flex min-h-12 w-full items-center gap-3 px-4 py-2.5 text-left transition-colors hover:bg-muted/40 focus-visible:outline-offset-[-2px]"
          >
            <ChevronDown className={cn("h-4 w-4 shrink-0 text-muted-foreground transition-transform", !open && "-rotate-90")} aria-hidden="true" />
            <span className="min-w-0 flex-1">
              <span className="block break-words text-sm font-semibold leading-snug">{name}</span>
              <span className="block text-xs text-muted-foreground">{about}</span>
            </span>
            {aside}
          </button>
        </h4>
        {menu && <div className="shrink-0 pr-2">{menu}</div>}
      </div>
      {open && <div className="divide-y divide-border/60">{children}</div>}
    </section>
  );
}

/** A shelf of a locker: its name (when it has one), then its items as a list. */
export function KitShelf({ name, menu, children }: { name?: string; menu?: ReactNode; children: ReactNode }) {
  return (
    <div>
      {name && (
        <div className="flex min-h-8 items-center justify-between gap-2 border-b border-border/60 bg-muted/50 pl-4 pr-2">
          <h5 className="min-w-0 break-words py-1.5 text-xs font-medium text-muted-foreground">{name}</h5>
          {menu}
        </div>
      )}
      <ul className="divide-y divide-border/60">{children}</ul>
    </div>
  );
}
