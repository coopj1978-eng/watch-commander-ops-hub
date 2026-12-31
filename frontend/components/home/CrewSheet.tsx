import { Fragment, useRef, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { ChevronDown, ChevronRight } from "lucide-react";
import type { crewing } from "@/client";
import { boardLink, dayWords, emptyBoard, offList, sheetState, type SheetShift } from "@/lib/rollCall";
import { shiftWhen } from "@/lib/shiftStrip";
import { tickTime } from "@/lib/taskUi";
import { cn } from "@/lib/utils";
import { shiftTimes } from "~backend/lib/shiftHours";

// The roll call sheet (John, 31 Dec 2026: "ideally a full list of the crewing,
// full names and positions, canteen, detached"). It's read out from a phone,
// so there's one name to a line, in the order they're called, and everyone on
// the watch is on it, so nobody's forgotten. Who's off is by name only: why is
// a press away, for a WC or CC, and never on the page.
//
// This only draws. RollCallHome puts it on Home, and Starting shows the copy
// kept on the phone when the hub can't be reached.

const PUMP = { b10p1: "B10P1", b10p2: "B10P2" } as const;
const LABEL = "w-[5.25rem] shrink-0 text-sm text-muted-foreground";
/** Beside the label, or under it with very large words: a name is never squeezed until it breaks letter by letter. */
const WHO = "min-w-0 flex-[1_1_5rem]";
const SMALL = "text-[13px] leading-snug";
/** Drawn as a button; the whole line is what's pressed. */
const PICK = "ml-auto grid h-10 min-w-[4.5rem] shrink-0 place-items-center rounded-lg border bg-card px-3.5 text-[15px] font-semibold text-foreground";

/** One line: what it is on the left, who on the right. */
function Line({ label, children, className }: { label: ReactNode; children: ReactNode; className?: string }) {
  return (
    <li className={cn("flex min-h-10 flex-wrap items-center gap-x-2 px-4 py-1", className)}>
      <span className={LABEL}>{label}</span>
      {children}
    </li>
  );
}

/** A line that wants something done about it. Pressing it opens the crewing board on this shift. */
function Gap({ label, where, name, say, press, to, bad = false }: {
  label: string;
  /** "on B10P1", for a screen reader: the eye has the heading above it. */
  where?: string;
  name: string;
  say: string;
  press: string;
  /** Left out on a copy kept on the phone. */
  to?: string;
  /** Somebody who isn't in, or two in one seat: the board's wrong, not only unfinished. */
  bad?: boolean;
}) {
  const inner = (
    <>
      <span className={LABEL}>{label}{where && <span className="sr-only"> {where}</span>}</span>
      <span className={WHO}>
        <span className="block text-[1.0625rem] font-semibold leading-snug [overflow-wrap:anywhere]">{name}</span>
        <span className={cn("block", SMALL, bad ? "text-destructive" : "text-warning")}>{say}</span>
      </span>
      {to && <span className={cn(PICK, bad ? "border-destructive/40" : "border-amber-600/50")}>{press}</span>}
    </>
  );
  const box = cn("flex min-h-[3.25rem] flex-wrap items-center gap-2 rounded-xl px-2 py-1", bad ? "bg-red-500/10" : "bg-amber-500/10");
  return (
    <li className="mx-2 my-1 border-0">
      {to
        ? <Link to={to} data-gap className={cn(box, "outline-none focus-visible:ring-2 focus-visible:ring-ring")}>{inner}</Link>
        : <div className={box}>{inner}</div>}
    </li>
  );
}

/** Either BA seat is "BA" to somebody left over. */
const seatOf = (label: string) => label.replace(/\d$/, "");

function PumpLines({ pump, to }: { pump: crewing.SheetPump; to?: string }) {
  const where = `on ${PUMP[pump.pump]}`;
  const seats = pump.seats.filter((s) => s.required || s.who);
  // Somebody down for a seat that's taken comes under it, under BA2 for a BA, and
  // under the last one if the pump has no such seat: nobody on the board is left off.
  const under = (x: crewing.SheetExtra) => {
    const at = seats.map((s) => seatOf(s.label)).lastIndexOf(seatOf(x.label));
    return at < 0 ? seats.length - 1 : at;
  };
  return (
    <ul className="py-0.5">
      {seats.map((s, n) => (
        <Fragment key={s.label}>
          {!s.who ? (
            <Gap label={s.label} where={where} name="Empty" say="Pick who's riding" press="Fill" to={to} />
          ) : s.who.out ? (
            <Gap label={s.label} where={where} name={s.who.name} say="Not in, needs replacing" press="Fill" to={to} bad />
          ) : (
            <Line label={s.label}>
              {/* Their own watch is on the right, or under a long name. */}
              <span className={cn("flex flex-wrap items-center justify-between gap-x-2 leading-snug", WHO)}>
                <span className="min-w-0 text-[1.0625rem] font-semibold [overflow-wrap:anywhere]">{s.who.name}</span>
                {s.who.from && <span className={cn(SMALL, "text-muted-foreground")}>{s.who.from}</span>}
              </span>
            </Line>
          )}
          {pump.extra.filter((x) => under(x) === n).map((x, i) => (
            <Gap key={`${x.id ?? x.name}-${i}`} label={`Also ${x.label}`} where={where} name={x.name} say={x.out ? "Not in, and the seat's taken" : "This seat's taken, so move one of them"} press="Move" to={to} bad />
          ))}
        </Fragment>
      ))}
    </ul>
  );
}

/** Names one under another, so each is read on its own. */
const Names = ({ children }: { children: ReactNode }) => <span className={cn("py-1 text-[1.0625rem] leading-snug [overflow-wrap:anywhere]", WHO)}>{children}</span>;
const Quiet = ({ children }: { children: ReactNode }) => <span className={cn("text-base text-muted-foreground", WHO)}>{children}</span>;

function RestLines({ sheet, to, onOff }: { sheet: crewing.CrewSheet; to?: string; onOff?: () => void }) {
  const canteenOut = sheet.canteen.filter((c) => c.out);
  const canteenIn = sheet.canteen.filter((c) => !c.out);
  const off = offList(sheet);
  const offNames = off.map((p, i) => <span key={p.id ?? i} className="block font-semibold">{p.name}</span>);
  const pressable = "flex min-h-10 w-full flex-wrap items-center gap-x-2 px-4 py-1 text-left outline-none transition-colors active:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";
  return (
    <ul className="divide-y divide-border border-t border-border">
      {canteenIn.length > 0 && (
        <Line label="Canteen"><Names>{canteenIn.map((p, i) => <span key={p.id ?? i} className="block font-semibold">{p.name}</span>)}</Names></Line>
      )}
      {canteenOut.map((p, i) => <Gap key={p.id ?? i} label="Canteen" name={p.name} say="Not in, pick someone else" press="Pick" to={to} bad />)}
      {sheet.canteen.length === 0 && <Gap label="Canteen" name="Not picked" say="One or two, still riding" press="Pick" to={to} />}
      <Line label="Detached">
        {sheet.detached.length === 0 ? <Quiet>Nobody</Quiet> : (
          <Names>
            {sheet.detached.map((p, i) => (
              <span key={p.id ?? i} className="block">
                <span className="font-semibold">{p.name}</span>
                {p.to && <span className="text-[15px] text-muted-foreground"> to {p.to}</span>}
                {p.out && <span className={cn("block", SMALL, "text-destructive")}>Not in</span>}
              </span>
            ))}
          </Names>
        )}
      </Line>
      {sheet.not_placed.length > 0 && !emptyBoard(sheet) && (
        <Line label="Not placed"><Names>{sheet.not_placed.map((p, i) => <span key={p.id ?? i} className="block font-semibold">{p.name}</span>)}</Names></Line>
      )}
      {off.length === 0 ? <Line label="Off"><Quiet>Nobody</Quiet></Line>
        : !onOff ? <Line label="Off"><Names>{offNames}</Names></Line>
        : (
          <li>
            <button type="button" onClick={onOff} className={pressable}>
              <span className={LABEL}>Off</span>
              <Names>{offNames}</Names>
              <span className="sr-only">, see why</span>
              <ChevronRight aria-hidden className="h-4 w-4 shrink-0 text-muted-foreground" />
            </button>
          </li>
        )}
    </ul>
  );
}

const PILL = "rounded-full px-[11px] py-1 text-sm font-semibold leading-snug whitespace-nowrap";

export function CrewSheet({ shift, now, sheet, old = false, folded = false, onFold, onOff, readOnly = false, heading: Heading = "h1", foot, children }: {
  shift: SheetShift;
  now: Date;
  sheet?: crewing.CrewSheet | null;
  /** The last one that came, not one from just now. It says what time it's from. */
  old?: boolean;
  /** The pumps put away once roll call's over. Who's on canteen, detached and off stays. */
  folded?: boolean;
  onFold?: (folded: boolean) => void;
  /** Says why they're off. Left out when that isn't known: the copy kept on the phone is names only. */
  onOff?: () => void;
  /** Nothing on it to press. */
  readOnly?: boolean;
  heading?: "h1" | "h2";
  /** The buttons along the bottom. */
  foot?: ReactNode;
  /** In place of the crew while it's on its way, or when it didn't come. */
  children?: ReactNode;
}) {
  const box = useRef<HTMLElement>(null);
  const PumpHeading = Heading === "h1" ? "h2" : "h3";
  const ahead = shiftWhen(shift, now) === "ahead";
  const to = readOnly ? undefined : boardLink(shift);
  const blank = !!sheet && emptyBoard(sheet);
  const state = sheet && sheetState(sheet, ahead);

  /** Opens the pumps if they're folded away, then goes to the first gap. */
  const toFirstGap = () => {
    if (folded) onFold?.(false);
    // Once the pumps are drawn.
    requestAnimationFrame(() => {
      const gap = box.current?.querySelector<HTMLElement>("[data-gap]");
      gap?.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
      gap?.focus({ preventScroll: true });
    });
  };

  const small = !sheet || (blank && !old) ? null
    : old ? `From ${tickTime(sheet.at)}`
    : ahead ? null
    : state?.gap ? `${sheet.riding} riding`
    : `as of ${tickTime(sheet.at)}`;

  return (
    <section ref={box} aria-labelledby="crew-sheet-title" className="overflow-hidden rounded-2xl border border-border bg-card shadow-card">
      <div className="flex items-center gap-2 bg-chrome py-2 pl-4 pr-0.5 text-white">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2">
          <div className="min-w-0 flex-[1_1_7rem] py-0.5">
            <Heading id="crew-sheet-title" className="text-lg font-semibold leading-tight text-white">{shift.watch} Watch, <span className="whitespace-nowrap">{shift.label}</span></Heading>
            <p className="text-sm text-white/75">{dayWords(shift, now)}, <span className="whitespace-nowrap">{shiftTimes(shift.date, shift.type)}</span></p>
          </div>
          {state && (
            <div className={cn("ml-auto flex shrink-0 flex-col items-end gap-0.5", !onFold && "pr-3.5")}>
              {!state.gap ? (
                ahead ? <span className={cn(PILL, "bg-emerald-200 text-emerald-950")}>{state.words}</span> : <span className="text-[15px] font-semibold leading-snug">{state.words}</span>
              ) : readOnly ? (
                <span className={cn(PILL, "bg-amber-200 text-amber-950")}>{state.words}</span>
              ) : (
                <button type="button" onClick={toFirstGap} className={cn("tap", PILL, "bg-amber-200 text-amber-950 outline-none focus-visible:ring-2 focus-visible:ring-white")}>
                  {state.words}<span className="sr-only">, {blank ? "go to set it" : "go to the first one"}</span>
                </button>
              )}
              {small && <span className="text-[13px] leading-snug text-white/75">{small}</span>}
            </div>
          )}
        </div>
        {onFold && (
          <button
            type="button"
            onClick={() => onFold(!folded)}
            aria-expanded={!folded}
            aria-label={folded ? "Show the pumps" : "Fold the pumps away"}
            className="grid h-11 w-11 shrink-0 place-items-center rounded-lg text-white/75 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white"
          >
            <ChevronDown aria-hidden className={cn("h-5 w-5 transition-transform", !folded && "rotate-180")} />
          </button>
        )}
      </div>

      {!sheet ? children : (
        <>
          {!folded && (blank ? (
            <div className="px-4 py-4">
              <p className="text-[1.0625rem] font-semibold">Nobody's on the board yet</p>
              <p className="text-base text-muted-foreground">{sheet.short} seats to fill</p>
              {to && (
                <Link to={to} data-gap className="mt-3 grid min-h-11 place-items-center rounded-xl bg-primary px-4 text-[15px] font-semibold text-primary-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
                  Set the crewing
                </Link>
              )}
            </div>
          ) : sheet.pumps.map((p) => (
            <Fragment key={p.pump}>
              <PumpHeading className="bg-accent px-4 py-1 text-base font-semibold">{PUMP[p.pump]}</PumpHeading>
              <PumpLines pump={p} to={to} />
            </Fragment>
          )))}
          <RestLines sheet={sheet} to={to} onOff={onOff} />
        </>
      )}
      {foot && <div className="flex divide-x divide-border border-t border-border">{foot}</div>}
    </section>
  );
}

/** One of the buttons along the bottom of the sheet. */
export const SHEET_FOOT = "grid min-h-[46px] flex-1 place-items-center px-2 text-center text-[15px] font-semibold text-brand outline-none transition-colors active:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";
