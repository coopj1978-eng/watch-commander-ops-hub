import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { ChevronRight, Loader2, type LucideIcon } from "lucide-react";
import { DialogBody, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

// What the panels that come up over Home on a phone are made of: the day's
// (RollCallHome) and the ones that change the crew (CrewPanels).

export const PRESS = "outline-none transition-colors active:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";
/** Room round the words for the press and the keyboard's outline, without moving them. */
export const ROOM = "-mx-2 w-[calc(100%+1rem)] rounded-lg px-2";
/** A line with a box to tick. */
export const LINE = "flex min-h-[46px] items-center gap-3 py-1.5 text-left leading-snug";

export const Top = ({ title, children }: { title: string; children?: ReactNode }) => (
  <DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription className={children ? undefined : "sr-only"}>{children ?? title}</DialogDescription></DialogHeader>
);
export const Body = ({ children, className }: { children: ReactNode; className?: string }) => <DialogBody className={cn("space-y-0 py-1.5", className)}>{children}</DialogBody>;
export const Choices = ({ children }: { children: ReactNode }) => <ul className="divide-y divide-border">{children}</ul>;

/** Something to choose, with a line under it: a page to open, a number to ring, or something to do. */
export function Choice({ to, href, onClick, more = false, saving = false, icon, Icon, name, about, warn }: {
  to?: string;
  href?: string;
  onClick?: () => void;
  /** There's more to choose after it. */
  more?: boolean;
  /** It's been pressed, and isn't saved yet. */
  saving?: boolean;
  icon?: ReactNode;
  Icon?: LucideIcon;
  name: string;
  about?: string;
  /** It can be done, but. */
  warn?: string;
}) {
  const inner = (
    <>
      {icon}
      {Icon && <Icon aria-hidden className="h-5 w-5 shrink-0 text-muted-foreground" />}
      <span className="min-w-0 flex-1">
        <span className="block text-[1.0625rem] font-semibold [overflow-wrap:anywhere]">{name}</span>
        {(about || warn) && (
          <span className="flex flex-wrap gap-x-2 text-sm">
            {about && <span className="text-muted-foreground">{about}</span>}
            {warn && <span className="text-warning">{warn}</span>}
          </span>
        )}
      </span>
      {saving ? <Loader2 aria-hidden className="h-5 w-5 shrink-0 animate-spin text-muted-foreground" />
        : (to || more) && <ChevronRight aria-hidden className="h-4 w-4 shrink-0 text-muted-foreground" />}
    </>
  );
  const look = "flex min-h-14 items-center gap-3.5 py-2 text-left leading-snug";
  const pressed = cn(look, ROOM, PRESS);
  return (
    <li>
      {to ? <Link to={to} className={pressed}>{inner}</Link>
        : href ? <a href={href} className={pressed}>{inner}</a>
        : onClick ? <button type="button" aria-busy={saving || undefined} onClick={onClick} className={pressed}>{inner}</button>
        : <div className={look}>{inner}</div>}
    </li>
  );
}
