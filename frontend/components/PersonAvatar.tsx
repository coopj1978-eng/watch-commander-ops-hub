import { initialsOf } from "@/lib/taskUi";
import { cn } from "@/lib/utils";

const SIZE = {
  xs: "h-6 w-6 text-[9px]",
  sm: "h-7 w-7 text-[10px]",
  md: "h-8 w-8 text-xs",
  lg: "h-10 w-10 text-sm",
};

const TONE = {
  /** Anyone. */
  person: "bg-brand-soft text-brand-strong",
  /** The person looking at the page. */
  you: "bg-brand text-brand-foreground",
  /** Not here: on leave, off sick, away on another shift. */
  away: "bg-muted text-muted-foreground",
  /** From another watch or station. */
  visitor: "bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-200",
};

/**
 * Someone's initials in a circle. One look wherever a person is listed (Dec
 * 2026): there were six, in blue, teal, black and three gradients. The name is
 * always beside it, so a screen reader skips this.
 */
export function PersonAvatar({ name, size = "md", tone = "person", className }: {
  name?: string | null;
  size?: keyof typeof SIZE;
  tone?: keyof typeof TONE;
  className?: string;
}) {
  return (
    <span aria-hidden="true" className={cn("grid shrink-0 select-none place-items-center rounded-full font-semibold", SIZE[size], TONE[tone], className)}>
      {initialsOf(name)}
    </span>
  );
}
