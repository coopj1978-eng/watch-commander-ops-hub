import { useEffect, useRef, useState, type ReactNode } from "react";
import { Check, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { ReferenceHolder } from "@/components/references/ReferenceHolder";
import { didntLoad, type Asked } from "@/lib/loads";
import { PACE_LABEL, type Pace, type PaceState } from "@/lib/quarters";

// Shared pieces for the Targets page cards: the progress ring with a pace
// marker, the status pill, and the card frame. One set of status colours,
// used the same way on the Home rings, the quarter bars and the pills:
// brand blue on pace, green done, amber a little behind, red late or missed,
// grey not started.

const RING_COLOUR: Record<PaceState, string> = {
  done: "text-success",
  ahead: "text-brand",
  on: "text-brand",
  behind: "text-warning",
  late: "text-destructive",
  missed: "text-destructive",
  upcoming: "text-muted-foreground/40",
  none: "text-muted-foreground/40",
};

// The unfilled part of the ring takes a faint wash of the same colour, so a
// target that is behind with nothing done yet still reads as behind (it used
// to be a plain grey ring).
const TRACK_COLOUR: Record<PaceState, string> = {
  done: "text-success/15",
  ahead: "text-brand/15",
  on: "text-brand/15",
  behind: "text-warning/25",
  late: "text-destructive/20",
  missed: "text-destructive/20",
  upcoming: "text-muted-foreground/15",
  none: "text-muted-foreground/15",
};

const PILL: Record<PaceState, string> = {
  done: "bg-emerald-500/10 text-success",
  ahead: "bg-brand/10 text-brand dark:bg-brand/20",
  on: "bg-brand/10 text-brand dark:bg-brand/20",
  behind: "bg-amber-500/10 text-warning",
  late: "bg-red-500/10 text-destructive",
  missed: "bg-red-500/10 text-destructive",
  upcoming: "bg-muted text-muted-foreground",
  none: "bg-muted text-muted-foreground",
};

export const BAR_COLOUR: Record<PaceState, string> = {
  done: "bg-emerald-500",
  ahead: "bg-brand",
  on: "bg-brand",
  behind: "bg-amber-500",
  late: "bg-red-500",
  missed: "bg-red-500",
  upcoming: "bg-muted-foreground/30",
  none: "bg-muted-foreground/30",
};

/** Text colour for a pace word: "21 behind", "On pace", "Done". */
export const PACE_TEXT: Record<PaceState, string> = {
  done: "text-success",
  ahead: "text-brand",
  on: "text-brand",
  behind: "text-warning",
  late: "text-destructive",
  missed: "text-destructive",
  upcoming: "text-muted-foreground",
  none: "text-muted-foreground",
};

/** Whether the ring draws its "where we should be by today" tick. */
export function showsPaceTick(pace: Pace, target: number) {
  return target > 0 && pace.expected > 0 && (pace.state === "behind" || pace.state === "late" || pace.state === "on" || pace.state === "ahead");
}

/** The ring's tick drawn inline, so text can point at it: "▍ should be 30 by today". */
export function PaceTick({ className }: { className?: string }) {
  return <span aria-hidden className={cn("inline-block h-3 w-[3px] shrink-0 rounded-full bg-foreground/60 align-[-1px]", className)} />;
}

export function PacePill({ state, label }: { state: PaceState; label?: string }) {
  return (
    <span className={cn("inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold", PILL[state])}>
      {label ?? PACE_LABEL[state]}
    </span>
  );
}

/** A progress ring; the small tick marks where the count should be by today
 *  (PaceTick draws the same mark inline for the text that explains it). */
export function TargetRing({
  actual, target, pace, size = 116, stroke = 10, children,
}: {
  actual: number; target: number; pace: Pace; size?: number; stroke?: number; children?: ReactNode;
}) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const pct = target > 0 ? Math.min(1, actual / target) : 0;
  const showTick = showsPaceTick(pace, target);
  const tickAngle = (Math.min(1, pace.expected / Math.max(1, target)) * 360 - 90) * (Math.PI / 180);
  const inner = r - stroke / 2 - 2;
  const outer = r + stroke / 2 + 2;

  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} aria-hidden className="block">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="currentColor" strokeWidth={stroke} className={TRACK_COLOUR[pace.state]} />
        <circle
          cx={size / 2} cy={size / 2} r={r} fill="none" stroke="currentColor" strokeWidth={stroke} strokeLinecap="round"
          strokeDasharray={c} strokeDashoffset={c * (1 - pct)}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
          className={cn("transition-[stroke-dashoffset] duration-700 ease-out", RING_COLOUR[pace.state])}
        />
        {showTick && (
          <line
            x1={size / 2 + inner * Math.cos(tickAngle)} y1={size / 2 + inner * Math.sin(tickAngle)}
            x2={size / 2 + outer * Math.cos(tickAngle)} y2={size / 2 + outer * Math.sin(tickAngle)}
            stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" className="text-foreground/60"
          />
        )}
      </svg>
      <div className="absolute inset-0 grid place-items-center text-center">{children}</div>
    </div>
  );
}

/** The count in the middle of a card's ring. Until it's in there's a dash or "…", never a 0 that's only missing. */
export function RingCount({ of: q, done, target }: { of: Asked; done: number; target: number }) {
  return (
    <div>
      <div className="font-mono text-3xl font-semibold tabular-nums leading-none">{q.data !== undefined ? done : didntLoad(q) ? "–" : "…"}</div>
      {target > 0 && <div className="mt-1 text-xs text-muted-foreground">of {target}</div>}
    </div>
  );
}

export function TargetCard({
  icon, title, subtitle, pill, ring, children, footer, reference, id,
}: {
  icon: ReactNode; title: string; subtitle?: ReactNode; pill?: ReactNode; ring: ReactNode; children?: ReactNode; footer?: ReactNode;
  /** The station reference that covers this work — shows who holds it. */
  reference?: number;
  /** Anchor for the phone jump buttons on the Targets page. */
  id?: string;
}) {
  return (
    <section id={id} aria-label={title} className="flex min-w-0 scroll-mt-32 flex-col rounded-2xl border border-border/70 bg-card shadow-card">
      <header className="flex items-start justify-between gap-3 px-4 pt-4 sm:px-5 sm:pt-5">
        <div className="flex min-w-0 items-center gap-3">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-muted text-foreground/80">{icon}</span>
          <div className="min-w-0">
            <h2 className="truncate text-[15px] font-semibold leading-tight">{title}</h2>
            {subtitle && <p className="mt-0.5 truncate text-xs text-muted-foreground">{subtitle}</p>}
            {reference !== undefined && <ReferenceHolder refNo={reference} className="mt-1.5" />}
          </div>
        </div>
        <div className="shrink-0">{pill}</div>
      </header>
      <div className="flex flex-1 flex-col gap-5 p-4 sm:flex-row sm:items-start sm:p-5">
        {ring}
        <div className="min-w-0 flex-1">{children}</div>
      </div>
      {footer && <footer className="flex flex-wrap items-center gap-2 border-t border-border/60 px-4 py-3 sm:px-5">{footer}</footer>}
    </section>
  );
}

/** "7 behind · ▍should be 12 by today" / "31 to go · 17 Blue shifts left ≈ 2 a shift". */
export function PaceLines({
  pace, noun, shifts, watch,
}: { pace: Pace; noun: string; shifts: number | null; watch: string }) {
  const perShift = shifts && shifts > 0 && pace.remaining > 0 ? pace.remaining / shifts : null;
  return (
    <div className="space-y-1 text-sm">
      {(pace.state === "behind" || pace.state === "late") && (
        <p>
          <span className={cn("font-semibold", PACE_TEXT[pace.state])}>{pace.behindBy} behind</span>
          <span className="text-muted-foreground"> · <PaceTick className="mr-1" />should be {pace.expected} by today</span>
        </p>
      )}
      {(pace.state === "on" || pace.state === "ahead") && (
        <p>
          <span className={cn("font-semibold", PACE_TEXT[pace.state])}>{pace.state === "ahead" ? "Ahead of pace" : "On pace"}</span>
          <span className="text-muted-foreground"> · <PaceTick className="mr-1" />{pace.expected} expected by today</span>
        </p>
      )}
      {pace.state === "missed" && <p className={cn("font-semibold", PACE_TEXT.missed)}>Missed by {pace.behindBy}</p>}
      {pace.state === "done" && <p className={cn("font-semibold", PACE_TEXT.done)}>Target reached</p>}
      {pace.remaining > 0 && pace.state !== "missed" && (
        <p className="text-muted-foreground">
          <span className="font-mono tabular-nums text-foreground">{pace.remaining}</span> {pace.remaining === 1 ? noun.replace(/s$/, "") : noun} to go
          {shifts !== null && pace.state !== "upcoming" && (
            <>
              {" · "}
              <span className="font-mono tabular-nums text-foreground">{shifts}</span> {watch} shift{shifts === 1 ? "" : "s"} left
              {perShift !== null && (
                <span className="text-foreground"> ≈ {perShift < 1 ? "1 every " + Math.round(1 / perShift) + " shifts" : `${Math.ceil(perShift)} a shift`}</span>
              )}
            </>
          )}
        </p>
      )}
    </div>
  );
}

/** "November so far: 5 visits · 12 a month keeps pace" — shown while the quarter is running. */
export function MonthLine({ month, count, pace, noun }: { month: string; count: number; pace: number; noun: [string, string] }) {
  return (
    <p className="mb-2 text-sm text-muted-foreground">
      <span className="font-medium text-foreground">{month} so far:</span>{" "}
      <span className="font-mono tabular-nums text-foreground">{count}</span> {count === 1 ? noun[0] : noun[1]}
      {" · "}{pace} a month keeps pace
    </p>
  );
}

/**
 * The frame round a card's checklist. Once every item is done the list folds
 * to one line, "All 6 buildings done · Show", so finished work stops taking up
 * the page. A list that gets finished while it's on screen stays open, so the
 * item just ticked doesn't vanish under the person's finger.
 */
export function TargetList({ finished, count, noun, children }: { finished: boolean; count: number; noun: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const seen = useRef<boolean | null>(null); // finished-ness when the data first arrived
  useEffect(() => {
    if (count === 0) return;
    if (seen.current === false && finished) setOpen(true);
    seen.current = finished;
  }, [finished, count]);

  return (
    <div className="mt-4 border-t border-border/60 pt-3">
      {finished ? (
        <>
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen((o) => !o)}
            className="flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-sm transition-colors hover:bg-muted/60 pointer-coarse:min-h-11"
          >
            <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-emerald-600 text-white">
              <Check className="h-3.5 w-3.5" strokeWidth={3} />
            </span>
            <span className="font-medium">All {count} {noun} done</span>
            <span className="ml-auto flex items-center gap-1 text-xs text-muted-foreground">
              {open ? "Hide" : "Show"}
              <ChevronDown className={cn("h-4 w-4 transition-transform", open && "rotate-180")} />
            </span>
          </button>
          {open && <div className="mt-1">{children}</div>}
        </>
      ) : (
        children
      )}
    </div>
  );
}
