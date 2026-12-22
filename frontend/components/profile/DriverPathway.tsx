import { Check } from "lucide-react";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import type { DriverPathwayStatus } from "~backend/profile/types";

// The driver pathway as the steps it is (Nov 2026), from the medical to
// passed ERD, instead of a status dropdown: where they are, what's done and
// what's next. When editing, tap a step to move them to it: on a phone they're
// a list then, because seven numbered dots don't say which is which.
//
// It's the one place driving is recorded (Dec 2026): after LGV they drive
// about 100 miles in normal conditions, then pass ERD (blue lights, on the
// RRU). Passed ERD = a Driver, who can take a pump's Driver seat and drive the
// prime mover; before that they're on the pathway. The ERD date sets when its
// refresher is due.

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
  passed_LGV: "Not a Driver yet. About 100 miles of normal driving, then ERD.",
  awaiting_ERD: "Not a Driver until ERD is passed.",
  passed: "A Driver: passed ERD (blue lights). Can take a pump's Driver seat and drive the prime mover.",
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
      {editing && <p className="text-[13px] text-muted-foreground">Pick the step they're on.</p>}
      <ol className={cn("grid grid-cols-7 gap-1", editing && "max-sm:grid-cols-1 max-sm:gap-0")} aria-label="Driver pathway">
        {DRIVER_STEPS.map((s, i) => {
          const done = at >= 0 && i < at;
          const current = i === at;
          const Step = editing ? "button" : "div";
          return (
            <li key={s.value} className="min-w-0">
              <Step
                {...(editing ? { type: "button" as const, onClick: () => onPick(s.value), "aria-pressed": current } : {})}
                aria-current={current ? "step" : undefined}
                className={cn(
                  "group flex w-full flex-col items-center gap-1.5 rounded-lg text-center",
                  editing && "cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-ring max-sm:min-h-11 max-sm:flex-row max-sm:gap-3 max-sm:text-left"
                )}
              >
                <span className={cn("relative flex w-full items-center", editing && "max-sm:w-auto")}>
                  <span className={cn("h-0.5 flex-1", editing && "max-sm:hidden", i === 0 ? "bg-transparent" : done || current ? "bg-brand" : "bg-border")} />
                  <span
                    className={cn(
                      "grid h-6 w-6 shrink-0 place-items-center rounded-full border-2 text-[10px] font-semibold",
                      done && "border-brand bg-brand text-brand-foreground",
                      current && "border-brand bg-background text-brand ring-4 ring-brand/15",
                      !done && !current && "border-border bg-background text-muted-foreground",
                      editing && !current && "group-hover:border-brand"
                    )}
                  >
                    {done ? <Check className="h-3 w-3" strokeWidth={3} /> : i + 1}
                  </span>
                  <span className={cn("h-0.5 flex-1", editing && "max-sm:hidden", i === DRIVER_STEPS.length - 1 ? "bg-transparent" : done ? "bg-brand" : "bg-border")} />
                </span>
                <span className={cn("text-[11px] leading-tight", editing ? "max-sm:text-sm" : "max-sm:sr-only", current ? "font-semibold text-foreground" : "text-muted-foreground")}>
                  {s.label}
                </span>
              </Step>
            </li>
          );
        })}
      </ol>
      {!editing && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <span>
            <span className="text-muted-foreground">Now: </span>
            <span className="font-semibold">{DRIVER_STEPS[at].label}</span>
            {at < DRIVER_STEPS.length - 1 && <span className="text-muted-foreground">. Next: {DRIVER_STEPS[at + 1].label}</span>}
          </span>
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
            {lgvDone && lgvPassedDate && <span>LGV passed {longDate(lgvPassedDate)}</span>}
            {status === "passed" && erdPassedDate && <span>ERD passed {longDate(erdPassedDate)}</span>}
          </span>
        </div>
      )}
      {status && HINT[status] && <p className="text-[13px] text-muted-foreground">{HINT[status]}</p>}
      {editing && lgvDone && (
        <div className="mt-1 grid gap-4 sm:grid-cols-2">
          <Field label="LGV passed" optional><Input type="date" value={lgvPassedDate ?? ""} onChange={(e) => onDate(e.target.value)} /></Field>
          {status === "passed" && onErdDate && (
            <Field label="ERD passed" optional hint="Sets when the refresher is due, on their Skills tab.">
              <Input type="date" value={erdPassedDate ?? ""} onChange={(e) => onErdDate(e.target.value)} />
            </Field>
          )}
        </div>
      )}
    </div>
  );
}
