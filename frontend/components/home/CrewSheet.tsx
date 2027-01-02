import { Fragment, useEffect, useRef, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { ChevronDown, ChevronRight, Loader2 } from "lucide-react";
import type { crewing } from "@/client";
import { spareStep, type CrewStep } from "@/components/home/CrewPanels";
import { BAND } from "@/components/home/bands";
import { Button } from "@/components/ui/button";
import { canteenLine, copyLast, detachedLine, gapHints, outWord, seatKey } from "@/lib/crewPicks";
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
// It's set up from here too (Jan 2027): one press fills the crew, and after that
// whatever's pressed, a gap or a name, opens what can be done about it.
//
// This only draws. RollCallHome puts it on Home and does what's pressed, and
// Starting shows the copy kept on the phone when the hub can't be reached.

/** What changes the crew: for a WC or CC, once the hub's answer is in. */
export interface SheetChange {
  /** Opens what can be done about a seat, a name, canteen or who's detached. */
  open: (step: CrewStep) => void;
  /** Fills every seat at once. */
  whole: (how: "fill" | "copy") => void;
  /** Which of those is being saved, for this shift. */
  filling?: "fill" | "copy";
  /** They haven't pressed a name yet, so it's said that they can. */
  hint: boolean;
}

const PUMP = { b10p1: "B10P1", b10p2: "B10P2" } as const;
const LABEL = "w-[5.25rem] shrink-0 text-sm text-muted-foreground";
/** Beside the label, or under it with very large words: a name is never squeezed until it breaks letter by letter. */
const WHO = "min-w-0 flex-[1_1_5rem]";
const SMALL = "text-[13px] leading-snug";
const PRESS = "outline-none transition-colors active:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";
/** Drawn as a button; the whole line is what's pressed. */
const PICK = "ml-auto grid h-10 min-w-[4.5rem] shrink-0 place-items-center rounded-lg border bg-card px-3.5 text-[15px] font-semibold text-foreground";

/** A gap that's been filled is drawn again as a name: by this it's known as the same line, and gets the keyboard back. */
const opener = (label: string, where = "") => `${label} ${where}`;

/** One line: what it is on the left, who on the right. All of it is pressed, if it can be. */
function Line({ label, where, children, onClick, more }: {
  label: string;
  /** "on B10P1", for a screen reader: the eye has the heading above it. */
  where?: string;
  children: ReactNode;
  onClick?: () => void;
  /** Marked as something to press. The crew's names aren't: there are ten of them, to be read out. */
  more?: boolean;
}) {
  const look = "flex min-h-10 w-full flex-wrap items-center gap-x-2 px-4 py-1 text-left";
  const inner = (
    <>
      <span className={LABEL}>{label}{where && <span className="sr-only"> {where}</span>}</span>
      {children}
      {more && <ChevronRight aria-hidden className="h-4 w-4 shrink-0 text-muted-foreground" />}
    </>
  );
  return <li>{onClick ? <button type="button" data-opener={opener(label, where)} onClick={onClick} className={cn(look, PRESS)}>{inner}</button> : <div className={look}>{inner}</div>}</li>;
}

/** A line that wants something done about it. Pressing it asks who, or opens the crewing board on this shift. */
function Gap({ label, where, name, say, press, onClick, to, bad = false }: {
  label: string;
  where?: string;
  name: string;
  say: string;
  press: string;
  onClick?: () => void;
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
      {(to || onClick) && <span className={cn(PICK, bad ? "border-destructive/40" : "border-amber-600/50")}>{press}</span>}
    </>
  );
  const box = cn("flex min-h-[3.25rem] w-full flex-wrap items-center gap-2 rounded-xl px-2 py-1 text-left", bad ? "bg-red-500/10" : "bg-amber-500/10");
  const pressed = cn(box, "outline-none focus-visible:ring-2 focus-visible:ring-ring");
  return (
    <li className="mx-2 my-1 border-0">
      {onClick ? <button type="button" data-gap data-opener={opener(label, where)} onClick={onClick} className={pressed}>{inner}</button>
        : to ? <Link to={to} data-gap className={pressed}>{inner}</Link>
        : <div className={box}>{inner}</div>}
    </li>
  );
}

/** Either BA seat is "BA" to somebody left over. */
const seatOf = (label: string) => label.replace(/\d$/, "");

function PumpLines({ pump, to, change, hints }: { pump: crewing.SheetPump; to?: string; change?: SheetChange; hints?: Map<string, string> }) {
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
      {seats.map((s, n) => {
        const { who } = s;
        const seat = { pump: pump.pump, role: s.role, n: s.n };
        const hint = hints?.get(seatKey(seat));
        const fill = change && (() => change.open({ at: "seat", seat, was: who }));
        return (
          <Fragment key={s.label}>
            {!who ? (
              <Gap label={s.label} where={where} name="Empty" say={hint ?? "Pick who's riding"} press="Fill" onClick={fill} to={to} />
            ) : who.out ? (
              <Gap label={s.label} where={where} name={who.name} say={hint ?? "Not in, needs replacing"} press="Fill" onClick={fill} to={to} bad />
            ) : (
              <Line label={s.label} where={where} onClick={change && (() => change.open({ at: "person", seat, who }))}>
                {/* Their own watch is on the right, or under a long name. */}
                <span className={cn("flex flex-wrap items-center justify-between gap-x-2 leading-snug", WHO)}>
                  <span className="min-w-0 text-[1.0625rem] font-semibold [overflow-wrap:anywhere]">{who.name}</span>
                  {who.from && <span className={cn(SMALL, "text-muted-foreground")}>{who.from}</span>}
                </span>
              </Line>
            )}
            {pump.extra.filter((x) => under(x) === n).map((x, i) => (
              <Gap key={`${x.id ?? x.name}-${i}`} label={`Also ${x.label}`} where={where} name={x.name} say={x.out ? "Not in, and the seat's taken" : "This seat's taken, so move one of them"} press="Move" to={to} bad />
            ))}
          </Fragment>
        );
      })}
    </ul>
  );
}

/** Names one under another, so each is read on its own. */
const Names = ({ children }: { children: ReactNode }) => <span className={cn("py-1 text-[1.0625rem] leading-snug [overflow-wrap:anywhere]", WHO)}>{children}</span>;
const Quiet = ({ children }: { children: ReactNode }) => <span className={cn("text-base text-muted-foreground", WHO)}>{children}</span>;

const nameLines = (people: crewing.SheetPerson[]) => <Names>{people.map((p, i) => <span key={p.id ?? i} className="block font-semibold">{p.name}</span>)}</Names>;

function RestLines({ sheet, to, change, onOff, apart }: {
  sheet: crewing.CrewSheet;
  to?: string;
  change?: SheetChange;
  onOff?: () => void;
  /** There's something above them that they aren't part of: without the strip, Canteen read as one more seat on B10P2. */
  apart: boolean;
}) {
  const canteenOut = sheet.canteen.filter((c) => c.out);
  const canteenIn = sheet.canteen.filter((c) => !c.out);
  const off = offList(sheet);
  const nextUp = change && canteenLine(sheet)[0];
  const nextAway = change && detachedLine(sheet)[0];
  const spares = emptyBoard(sheet) ? [] : sheet.not_placed;
  const open = (step: CrewStep) => change && (() => change.open(step));
  return (
    <ul className={cn("divide-y divide-border", apart && "border-t-8 border-t-(color:--pp-slate-bg)")}>
      {canteenIn.length > 0 && <Line label="Canteen" onClick={open({ at: "ticks" })} more={!!change}>{nameLines(canteenIn)}</Line>}
      {canteenOut.map((p, i) => <Gap key={p.id ?? i} label="Canteen" name={p.name} say={`${outWord(sheet, p)}, pick someone else`} press="Pick" onClick={open({ at: "canteen" })} to={to} bad />)}
      {sheet.canteen.length === 0 && <Gap label="Canteen" name="Not picked" say={nextUp ? `Next: ${nextUp.name}` : "One or two, still riding"} press="Pick" onClick={open({ at: "canteen" })} to={to} />}
      {sheet.detached.length > 0 ? (
        <Line label="Detached" onClick={open({ at: "away" })} more={!!change}>
          <Names>
            {sheet.detached.map((p, i) => (
              <span key={p.id ?? i} className="block">
                <span className="font-semibold">{p.name}</span>
                {p.to && <span className="text-[15px] text-muted-foreground"> to {p.to}</span>}
                {p.out && <span className={cn("block", SMALL, "text-destructive")}>Not in</span>}
              </span>
            ))}
          </Names>
        </Line>
      ) : (
        <Line label="Detached" onClick={open({ at: "away" })}>
          <span className={WHO}>
            <span className="block text-base text-muted-foreground">Nobody</span>
            {nextAway && <span className={cn("block", SMALL, "text-muted-foreground")}>Next in line: {nextAway.name}</span>}
          </span>
          {change && <span className={PICK}>Add</span>}
        </Line>
      )}
      {spares.length > 0 && <Line label="Not placed" onClick={open(spares.length === 1 ? spareStep(spares[0]) : { at: "spares" })} more={!!change}>{nameLines(spares)}</Line>}
      {off.length === 0 ? <Line label="Off"><Quiet>Nobody</Quiet></Line>
        : <Line label="Off" onClick={onOff} more={!!onOff}>{nameLines(off)}{onOff && <span className="sr-only">, see why</span>}</Line>}
    </ul>
  );
}

/** Nobody on it yet: one press fills it from who's in, or puts the watch back where they were last time. */
function Blank({ sheet, shift, to, change }: { sheet: crewing.CrewSheet; shift: SheetShift; to?: string; change?: SheetChange }) {
  const button = (how: "fill" | "copy", words: string) => (
    <Button
      type="button" size="lg" variant={how === "fill" ? "default" : "outline"} data-gap={how === "fill" || undefined}
      aria-busy={change!.filling === how || undefined} onClick={() => change!.whole(how)} className="h-auto min-h-11 flex-[1_1_9rem] whitespace-normal rounded-xl px-3 text-[15px] font-semibold"
    >
      {change!.filling === how && <Loader2 className="animate-spin" />}{words}
    </Button>
  );
  return (
    <div className="px-4 py-4">
      <p className="text-[1.0625rem] font-semibold">Nobody's on the board yet</p>
      <p className="text-base text-muted-foreground">{sheet.short} seats to fill</p>
      {change ? (
        <div className="mt-3 flex flex-wrap gap-2">
          {button("fill", "Fill the crew")}
          {copyLast(sheet) && button("copy", `Copy last ${shift.label}`)}
        </div>
      ) : to && (
        <Link to={to} data-gap className="mt-3 grid min-h-11 place-items-center rounded-xl bg-primary px-4 text-[15px] font-semibold text-primary-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
          Set the crewing
        </Link>
      )}
    </div>
  );
}

const PILL = "rounded-full px-[11px] py-1 text-sm font-semibold leading-snug whitespace-nowrap";

export function CrewSheet({ shift, now, sheet, old = false, folded = false, onFold, onOff, change, readOnly = false, heading: Heading = "h1", foot, children }: {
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
  /** Left out, the gaps go to the crewing board. */
  change?: SheetChange;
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
  const hints = sheet && change ? gapHints(sheet) : undefined;

  // The button that filled it has gone, and the keyboard with it: the sheet has it now.
  const wasBlank = useRef(blank);
  useEffect(() => {
    if (wasBlank.current && !blank && change && document.activeElement === document.body) box.current?.focus({ preventScroll: true });
    wasBlank.current = blank;
  }, [blank, change]);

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
    // web-design-ok: it's only somewhere for the keyboard to carry on from, and a ring round all of it would look as if it had been picked
    <section ref={box} tabIndex={-1} aria-labelledby="crew-sheet-title" className="overflow-hidden rounded-2xl border border-border bg-card shadow-card outline-none">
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
          {!folded && (blank ? <Blank sheet={sheet} shift={shift} to={to} change={change} /> : sheet.pumps.map((p) => (
            <Fragment key={p.pump}>
              <PumpHeading className={cn("px-4 py-1 text-base font-semibold", BAND[p.pump])}>{PUMP[p.pump]}</PumpHeading>
              <PumpLines pump={p} to={to} change={change} hints={hints} />
            </Fragment>
          )))}
          <RestLines sheet={sheet} to={to} change={change} onOff={onOff} apart={!folded} />
          {change?.hint && !blank && !folded && <p className="border-t border-border px-4 py-2 text-center text-[13px] text-muted-foreground">Press a name to change it</p>}
        </>
      )}
      {foot && <div className="flex divide-x divide-border border-t border-border">{foot}</div>}
    </section>
  );
}

/** One of the buttons along the bottom of the sheet. */
export const SHEET_FOOT = "grid min-h-[46px] flex-1 place-items-center px-2 text-center text-[15px] font-semibold text-brand outline-none transition-colors active:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";
