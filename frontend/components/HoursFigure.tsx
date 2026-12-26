import { cn } from "@/lib/utils";
import { hoursShort, hoursWords } from "~backend/lib/hoursMinutes";

/** A big figure in hours and minutes, "38h 30m", with its units small so the numbers are read first. Give it a size. */
export function HoursFigure({ hours, className }: { hours: number; className?: string }) {
  return (
    <span className={cn("whitespace-nowrap font-semibold tabular-nums tracking-tight", className)}>
      <span aria-hidden="true">
        {hoursShort(hours).split(/([hm])/).map((part, i) =>
          part === "h" || part === "m" ? <span key={i} className="ml-px text-[0.6em] font-medium">{part}</span> : part)}
      </span>
      <span className="sr-only">{hoursWords(hours)}</span>
    </span>
  );
}
