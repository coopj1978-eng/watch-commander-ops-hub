import { Check } from "lucide-react";
import { cn } from "@/lib/utils";
import type { DriverPathwayStatus } from "~backend/profile/types";

// The driver pathway as the steps it is (Nov 2026), from the medical to
// passed ERD, instead of a status dropdown: where they are, what's done and
// what's next. When editing, tap a step to move them to it.
//
// It's the one place driving is recorded (Dec 2026): after LGV they drive
// about 100 miles in normal conditions, then pass ERD (blue lights, on the
// RRU). Passed LGV = can drive the prime mover; passed ERD = a Driver, who can
// take a pump's Driver seat. The ERD date sets when its refresher is due.

export const DRIVER_STEPS: { value: DriverPathwayStatus; label: string }[] = [
  { value: "medical_due", label: "Medical due" },
  { value: "application_sent", label: "Application sent" },
  { value: "awaiting_theory", label: "Awaiting theory" },
  { value: "awaiting_course", label: "Awaiting course" },
  { value: "passed_LGV", label: "Passed LGV" },
  { value: "awaiting_ERD", label: "Awaiting ERD" },
  { value: "passed", label: "Driver (passed ERD)" },
];

const HINT: Partial<Record<DriverPathwayStatus, string>> = {
  passed_LGV: "Can drive the prime mover, not on blue lights. About 100 miles of normal driving before ERD.",
  awaiting_ERD: "Can drive the prime mover, not on blue lights. Not a Driver until ERD is passed.",
  passed: "A Driver: LGV + ERD (blue lights). Can take a pump's Driver seat.",
};

const longDate = (d: string) => new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

export function DriverPathway({
  status, lgvPassedDate, erdPassedDate, editing, onPick, onDate, onErdDate,
}: {
  status?: DriverPathwayStatus | null;
  lgvPassedDate?: string | null;
  erdPassedDate?: string | null;
  editing: boolean;
  onPick: (s: DriverPathwayStatus) => void;
  onDate: (d: string) => void;
  onErdDate?: (d: string) => void;
}) {
  const at = DRIVER_STEPS.findIndex((s) => s.value === status);
  const lgvDone = at >= 4;

  if (at < 0 && !editing) {
    return <p className="text-sm text-muted-foreground">Not on the driver pathway.</p>;
  }

  return (
    <div className="flex flex-col gap-3">
      <ol className="grid grid-cols-7 gap-1" aria-label="Driver pathway">
        {DRIVER_STEPS.map((s, i) => {
          const done = at >= 0 && i < at;
          const current = i === at;
          const Step = editing ? "button" : "div";
          return (
            <li key={s.value} className="min-w-0">
              <Step
                {...(editing ? { type: "button" as const, onClick: () => onPick(s.value), "aria-pressed": current } : {})}
                aria-current={current ? "step" : undefined}
                className={cn("group flex w-full flex-col items-center gap-1.5 text-center", editing && "cursor-pointer")}
              >
                <span className="relative flex w-full items-center">
                  <span className={cn("h-0.5 flex-1", i === 0 ? "bg-transparent" : done || current ? "bg-foreground" : "bg-border")} />
                  <span
                    className={cn(
                      "grid h-6 w-6 shrink-0 place-items-center rounded-full border-2 text-[10px] font-semibold",
                      done && "border-foreground bg-foreground text-background",
                      current && "border-foreground bg-background text-foreground ring-4 ring-foreground/10",
                      !done && !current && "border-border bg-background text-muted-foreground",
                      editing && !current && "group-hover:border-foreground"
                    )}
                  >
                    {done ? <Check className="h-3 w-3" strokeWidth={3} /> : i + 1}
                  </span>
                  <span className={cn("h-0.5 flex-1", i === DRIVER_STEPS.length - 1 ? "bg-transparent" : done ? "bg-foreground" : "bg-border")} />
                </span>
                <span className={cn("hidden text-[11px] leading-tight sm:block", current ? "font-semibold text-foreground" : "text-muted-foreground")}>
                  {s.label}
                </span>
              </Step>
            </li>
          );
        })}
      </ol>
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <span>
          <span className="text-muted-foreground">Now: </span>
          <span className="font-semibold">{at >= 0 ? DRIVER_STEPS[at].label : "Not started"}</span>
          {at >= 0 && at < DRIVER_STEPS.length - 1 && (
            <span className="text-muted-foreground"> · next: {DRIVER_STEPS[at + 1].label}</span>
          )}
        </span>
        <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
          {lgvDone && (editing ? (
            <label className="flex items-center gap-2 text-xs text-muted-foreground">
              LGV passed
              <input
                type="date"
                value={lgvPassedDate ?? ""}
                onChange={(e) => onDate(e.target.value)}
                className="h-8 rounded-lg border border-border bg-background px-2 text-xs text-foreground"
              />
            </label>
          ) : lgvPassedDate ? (
            <span className="text-xs text-muted-foreground">LGV passed {longDate(lgvPassedDate)}</span>
          ) : null)}
          {status === "passed" && (editing && onErdDate ? (
            <label className="flex items-center gap-2 text-xs text-muted-foreground">
              ERD passed
              <input
                type="date"
                value={erdPassedDate ?? ""}
                onChange={(e) => onErdDate(e.target.value)}
                className="h-8 rounded-lg border border-border bg-background px-2 text-xs text-foreground"
              />
            </label>
          ) : erdPassedDate ? (
            <span className="text-xs text-muted-foreground">ERD passed {longDate(erdPassedDate)}</span>
          ) : null)}
        </span>
      </div>
      {status && HINT[status] && <p className="text-xs text-muted-foreground">{HINT[status]}</p>}
      {editing && (
        <p className="text-[11px] text-muted-foreground">
          Tap a step to move them to it.{status === "passed" ? " The ERD date sets when its refresher is due, on their Skills tab." : ""}
        </p>
      )}
    </div>
  );
}
