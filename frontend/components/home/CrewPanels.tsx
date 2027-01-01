import { Fragment, useId, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeftRight, Check, Loader2, MapPin, Phone, Search, Thermometer, UserCheck, UserMinus, UserPlus, UserX } from "lucide-react";
import type { crewing } from "@/client";
import { SearchField } from "@/components/SearchField";
import { TickBox } from "@/components/TaskCard";
import { WatchPerson, useWatchRoster } from "@/components/WatchPerson";
import { Body, Choice, Choices, LINE, PRESS, ROOM, Top } from "@/components/home/PanelParts";
import { Button } from "@/components/ui/button";
import { DialogBody, DialogFooter } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { localTodayIso } from "@/lib/absences";
import { seatWarning } from "@/lib/autoCrew";
import backend from "@/lib/backend";
import {
  aboutSpare, bringBack, canteenIs, canteenLine, detach, detachedLine, inOne, lastAway, lastCanteen, markNotIn, officersWhoCouldGo, onCanteen, onlyMarked, outWord, personKey,
  putIn, seatKey, seatOffers, seatsFor, seatsOn, stationsUsed, STATIONS, swapOffers, takeOff, type Offer, type Press,
} from "@/lib/crewPicks";
import { didntLoad, useRefusal } from "@/lib/loads";
import type { SheetShift } from "@/lib/rollCall";
import type { CrewChanging } from "@/lib/useCrewChange";
import { cn } from "@/lib/utils";
import { seatName, type SeatPlace } from "~backend/lib/seats";

// What opens when something on the roll call sheet is pressed (John, Jan 2027:
// a WC or CC sets the whole shift up from their phone). Each panel asks one
// thing and lists the answers, the likeliest first; most are one press, and
// then it closes and says what it did, with Undo. Who's offered, in what order
// and what each press sends are in lib/crewPicks; the saving is in
// lib/useCrewChange.

type Person = crewing.SheetPerson;

/** What's just been done in this panel, that the next press finishes. One Undo takes back both. */
interface Before {
  who: Person;
  said: string;
  undo: crewing.CrewChange;
}

/** What a panel's asking. */
export type CrewStep =
  /** Who should sit here? `before`: whoever had it has just been pressed as not coming in. */
  | { at: "seat" | "else"; seat: SeatPlace; was?: Person; before?: Before }
  | { at: "person" | "swap"; seat: SeatPlace; who: Person }
  | { at: "spare" | "seats" | "station" | "stations" | "out"; who: Person }
  | { at: "spares" | "canteen" | "ticks" | "away" | "others" };

/** Somebody not placed: what to do with them. A typed name can only be given a seat. */
export const spareStep = (who: Person): CrewStep => ({ at: who.id ? "spare" : "seats", who });

interface Doing {
  /** As it was when the panel opened, so nothing moves under a finger. If it's been changed since, the hub says. */
  sheet: crewing.CrewSheet;
  shift: SheetShift;
  /** It's been pressed, and isn't saved yet. */
  saving: (key: string) => boolean;
  go: (to: CrewStep) => void;
  /** Saves it, then closes and says so, or goes on to `next`. */
  press: (key: string, p: Press, more?: { before?: Before; next?: (undo: crewing.CrewChange) => CrewStep }) => void;
  /** Saves it and stays. It's worked out when its turn comes, as there may be other ticks to go in first. */
  tick: (key: string, make: (now: crewing.CrewSheet) => Press) => void;
  onSick: (who: { id: string; name: string }) => void;
}

type Save = Parameters<CrewChanging["save"]>;

/** Longer than a double tap, and no longer than it takes to read a name. */
const SETTLE_MS = 300;

export function CrewPanel({ first, sheet: opened, shift, crew, open, close, onSick }: {
  first: CrewStep;
  sheet: crewing.CrewSheet;
  shift: SheetShift;
  crew: CrewChanging;
  /** Not while it slides away. */
  open: boolean;
  close: () => void;
  /** Books them off sick. */
  onSick: (who: { id: string; name: string }) => void;
}) {
  const [steps, setSteps] = useState([first]);
  const [sheet, setSheet] = useState(opened);
  const step = steps[steps.length - 1];
  const mine = useId();

  const save = async (key: string, change: Save[2], words?: Save[3]) => {
    const done = await crew.save(shift, `${mine} ${key}`, change, words);
    if (done === "stopped") close();
    return typeof done === "string" ? null : done;
  };
  const busy = crew.saving.some((key) => key.startsWith(`${mine} `));
  const answered = useRef(false);
  const doing: Doing = {
    sheet, shift, onSick,
    saving: (key) => crew.saving.includes(`${mine} ${key}`),
    go: (to) => setSteps((all) => [...all, to]),
    press: async (key, p, { before, next } = {}) => {
      if (answered.current) return; // one answer to each question
      answered.current = true;
      const done = await save(key, p.change, ({ undo, sheet: now }) => ({
        said: p.change.canteen ? onCanteen(now.canteen) : p.said, // somebody else may have changed it too
        also: [before?.said, p.also].filter(Boolean).join(". ") || undefined,
        undo: before ? inOne(undo, before.undo) : undo,
      }));
      answered.current = false;
      if (!done) return;
      if (!next) return close();
      setSheet(done.sheet);
      setSteps([next(done.undo)]);
    },
    tick: async (key, make) => {
      const done = await save(key, (now) => make(now ?? sheet).change);
      if (!done) return;
      setSheet(done.sheet);
      setSteps((all) => all.slice(-1)); // there's no going back to before it
    },
  };

  // The second tap of a double tap would land on whatever's come up under the finger.
  const settled = useRef(0);
  useLayoutEffect(() => { settled.current = performance.now() + SETTLE_MS; }, [step]);
  const steady = (e: MouseEvent) => {
    const keyboard = e.detail === 0;
    if (open && (keyboard || performance.now() > settled.current)) return;
    e.preventDefault();
    e.stopPropagation();
  };
  // Once something's been pressed it's being saved, and the panel's about to close or go on.
  const back = steps.length > 1 ? <Button type="button" variant="outline" disabled={busy} onClick={() => setSteps((all) => all.slice(0, -1))}>Back</Button> : null;

  return (
    <div className="contents" onClickCapture={steady}>
      {/* Each starts at its top, however far down the one before was. */}
      <Fragment key={step.at}>
        {step.at === "else" ? <ElseStep {...doing} {...step} back={back} /> : (
          <>
            <Step step={step} {...doing} />
            {step.at === "ticks" && !back ? <DialogFooter><Button type="button" variant="outline" onClick={close}>Done</Button></DialogFooter>
              : back && <DialogFooter>{back}</DialogFooter>}
          </>
        )}
      </Fragment>
    </div>
  );
}

function Step({ step, ...doing }: Doing & { step: CrewStep }) {
  switch (step.at) {
    case "seat": return <SeatStep {...doing} {...step} />;
    case "person": return <PersonStep {...doing} {...step} />;
    case "swap": return <SwapStep {...doing} {...step} />;
    case "spares": return <SparesStep {...doing} />;
    case "spare": return <SpareStep {...doing} {...step} />;
    case "seats": return <Offers {...doing} title={`Where should ${step.who.name} sit?`} offers={seatsFor(doing.sheet, step.who)} />;
    case "out": return <OutStep {...doing} {...step} />;
    case "canteen": return <CanteenStep {...doing} />;
    case "ticks": return <TicksStep {...doing} />;
    case "away": return <AwayStep {...doing} />;
    case "others": return <OthersStep {...doing} />;
    case "station": return <StationStep {...doing} {...step} all={stationsUsed(doing.sheet).length === 0} />;
    case "stations": return <StationStep {...doing} {...step} all />;
  }
}

// ── Pieces of a panel ───────────────────────────────────────────────────────

/** "Evan", or the whole of a name typed in as "J Park". Only under their full name: a watch can have two of them. */
function firstName(p: Person): string {
  const [first] = p.name.trim().split(/\s+/);
  return first.replace(/\W/g, "").length > 2 ? first : p.name;
}
const capital = (words: string) => words.charAt(0).toUpperCase() + words.slice(1);

const Nobody = ({ children }: { children: ReactNode }) => <li className="py-3 text-base text-muted-foreground">{children}</li>;

/** A list where each line is done in one press. */
function Offers({ title, children, offers, saving, press }: Pick<Doing, "saving" | "press"> & { title: string; children?: ReactNode; offers: Offer[] }) {
  return (
    <>
      <Top title={title}>{children}</Top>
      <Body>
        <Choices>{offers.map((o) => <Choice key={o.key} name={o.name} about={o.about} warn={o.warn} saving={saving(o.key)} onClick={() => press(o.key, o)} />)}</Choices>
      </Body>
    </>
  );
}

/** Their number, to ring. It's only fetched once their name's been pressed. */
function Ring({ who }: { who: Person & { id: string } }) {
  const q = useQuery({ queryKey: ["profile", who.id], queryFn: () => backend.profile.getByUser(who.id), meta: { extra: true } });
  const refused = useRefusal(q);
  const phone = q.data?.phone?.trim();
  const name = `Ring ${firstName(who)}`;
  if (phone) return <Choice Icon={Phone} name={name} about={phone} href={`tel:${phone.replace(/[^\d+]/g, "")}`} />;
  if (q.data || refused) return <Choice Icon={Phone} name={name} about="There's no number on their page yet" to={`/people/${encodeURIComponent(who.id)}`} />;
  if (didntLoad(q)) return <Choice Icon={Phone} name={name} about={q.isFetching ? "Trying…" : "Their number didn't load. Press to try again."} onClick={() => void q.refetch()} />;
  return <Choice Icon={Phone} name={name} about="Finding their number…" />;
}
const hasPage = (p: Person): p is Person & { id: string } => !!p.id;

// ── A seat ──────────────────────────────────────────────────────────────────

function SeatStep({ seat, was, before, sheet, saving, press, go }: Doing & { seat: SeatPlace; was?: Person; before?: Before }) {
  const offers = seatOffers(sheet, seat, was);
  return (
    <>
      <Top title={seatName(seat)}>{was && `${was.name} isn't in. `}Who should sit here?</Top>
      <Body>
        <Choices>
          {offers.map((o) => (
            <Choice key={o.key} Icon={UserPlus} name={o.name} about={o.about} warn={o.warn} saving={saving(o.key)} onClick={() => press(o.key, o, { before })} />
          ))}
          {offers.length === 0 && <Nobody>Nobody who's in is free</Nobody>}
          <Choice Icon={Search} name="Someone else" about="Another watch, or from outside" more onClick={() => go({ at: "else", seat, was, before })} />
        </Choices>
        {was && (
          <section>
            <h3 className="border-t border-border pb-1 pt-4 text-[13px] font-medium text-muted-foreground">{was.name}</h3>
            <Choices>
              {hasPage(was) && onlyMarked(sheet, was) && <Choice Icon={UserCheck} name="In after all" about="Keeps the seat" saving={saving("in")} onClick={() => press("in", markNotIn(was, false))} />}
              {hasPage(was) && <Ring who={was} />}
              <Choice Icon={UserMinus} name="Take off the seat" about="Leaves it empty for now" saving={saving("off")} onClick={() => press("off", takeOff(seat, was), { before })} />
            </Choices>
          </section>
        )}
      </Body>
    </>
  );
}

/** Somebody who isn't on the sheet: on another watch, or not on the hub at all. */
function ElseStep({ seat, was, before, sheet, shift, saving, press, back }: Doing & { seat: SeatPlace; was?: Person; before?: Before; back: ReactNode }) {
  const [how, setHow] = useState<"watch" | "name">("watch");
  const [watch, setWatch] = useState("");
  const [person, setPerson] = useState("");
  const [name, setName] = useState("");
  const member = useWatchRoster(watch).data?.members.find((m) => m.id === person);
  const who: Person | undefined = how === "name" ? (name.trim() ? { name: name.trim() } : undefined) : member && { id: member.id, name: member.name };
  const warn = how === "watch" && member ? seatWarning(member, seat.role) : null;
  // The same one after all: then they aren't marked, or off the board, any more.
  const again = before && who && personKey(before.who) === personKey(who);
  const add = () => { if (who) press("else", putIn(sheet, seat, was, who), { before: again ? undefined : before }); };
  return (
    <form className="flex min-h-0 flex-1 flex-col" onSubmit={(e) => { e.preventDefault(); add(); }}>
      <Top title={seatName(seat)}>Who should sit here?</Top>
      <DialogBody>
        <Segmented label="Where they're from" value={how} onChange={setHow} options={[{ value: "watch", label: "Another watch" }, { value: "name", label: "Type a name" }]} />
        {how === "watch" ? (
          <Field label="Who" group>
            <WatchPerson label="Who" watch={watch} onWatch={setWatch} person={person} onPerson={setPerson} without={shift.watch} />
            {warn && <p role="status" className="text-sm text-warning">{warn}</p>}
          </Field>
        ) : (
          <Field label="Name" hint="For another station or agency staff, who aren't in the hub.">
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. FF Jones, Maryhill" autoComplete="off" />
          </Field>
        )}
      </DialogBody>
      <DialogFooter>
        {back}
        <Button type="submit" disabled={!who || saving("else")}>{saving("else") && <Loader2 className="animate-spin" />}Put them in</Button>
      </DialogFooter>
    </form>
  );
}

// ── Somebody with a seat ────────────────────────────────────────────────────

function PersonStep({ seat, who, sheet, saving, press, go }: Doing & { seat: SeatPlace; who: Person }) {
  const at = seatName(seat);
  const needed = seatsOn(sheet).some((s) => s.required && seatKey(s) === seatKey(seat));
  // A name that isn't on the hub can't be marked, so they only come off the seat.
  const gone: Press = {
    ...(hasPage(who) ? markNotIn(who) : { ...takeOff(seat, who), said: `${who.name} is off the board` }),
    also: needed ? `${at} still needs somebody` : undefined,
  };
  return (
    <>
      <Top title={who.name}>{[at, who.from].filter(Boolean).join(", ")}</Top>
      <Body>
        <Choices>
          {hasPage(who) && <Ring who={who} />}
          <Choice
            Icon={UserX} name="Not coming in" about={`${hasPage(who) ? "Marks the seat" : "Empties the seat"}, then shows who can take it`}
            saving={saving("out")}
            onClick={() => press("out", gone, { next: (undo) => ({ at: "seat", seat, before: { who, said: gone.said, undo }, ...(hasPage(who) && { was: { ...who, out: true } }) }) })}
          />
          <Choice Icon={ArrowLeftRight} name="Swap seats" about="With somebody else, or into an empty one" more onClick={() => go({ at: "swap", seat, who })} />
          {hasPage(who) && <Choice Icon={UserMinus} name="Take off the seat" about={`Leaves ${at} empty`} saving={saving("off")} onClick={() => press("off", takeOff(seat, who))} />}
        </Choices>
      </Body>
    </>
  );
}

const SwapStep = ({ seat, who, ...doing }: Doing & { seat: SeatPlace; who: Person }) => (
  <Offers {...doing} title="Swap seats" offers={swapOffers(doing.sheet, seat, who)}>{who.name} is {seatName(seat)}. Who should they swap with?</Offers>
);

// ── Somebody without one ────────────────────────────────────────────────────

function SparesStep({ sheet, go }: Doing) {
  return (
    <>
      <Top title="Not placed">In, but not on a pump</Top>
      <Body><Choices>{sheet.not_placed.map((p) => <Choice key={personKey(p)} name={p.name} about={aboutSpare(sheet, p)} more onClick={() => go(spareStep(p))} />)}</Choices></Body>
    </>
  );
}

function SpareStep({ who, sheet, saving, press, go }: Doing & { who: Person }) {
  const turn = detachedLine(sheet).find((t) => t.id === who.id);
  const couldGo = !!turn || officersWhoCouldGo(sheet).some((p) => p.id === who.id);
  return (
    <>
      <Top title={who.name}>{["Not placed yet", aboutSpare(sheet, who)].filter(Boolean).join(". ")}</Top>
      <Body>
        <Choices>
          <Choice Icon={UserPlus} name={`Give ${firstName(who)} a seat`} about="An empty one, or somebody else's" more onClick={() => go({ at: "seats", who })} />
          {couldGo && <Choice Icon={MapPin} name={`Detach ${firstName(who)}`} about={turn && capital(lastAway(sheet, turn))} more onClick={() => go({ at: "station", who })} />}
          {hasPage(who) && <Ring who={who} />}
          {hasPage(who) && <Choice Icon={UserX} name="Not coming in" about="Takes them off the list" saving={saving("out")} onClick={() => press("out", markNotIn(who))} />}
        </Choices>
      </Body>
    </>
  );
}

/** Somebody who's been marked as not in, from the list of who's off. */
function OutStep({ who, sheet, shift, saving, press, onSick }: Doing & { who: Person }) {
  const seat = seatsOn(sheet).find((s) => s.who?.id === who.id);
  if (!hasPage(who)) return null;
  return (
    <>
      <Top title={who.name}>Marked as not in, for this shift only</Top>
      <Body>
        <Choices>
          <Choice Icon={UserCheck} name="In after all" about={seat ? `Back as ${seatName(seat)}` : "They can be given a seat again"} saving={saving("in")} onClick={() => press("in", markNotIn(who, false))} />
          <Ring who={who} />
          {/* Sickness is only ever booked up to today. */}
          {shift.date <= localTodayIso() && <Choice Icon={Thermometer} name={`Book ${firstName(who)} off sick`} about="Puts it on their record" more onClick={() => onSick(who)} />}
        </Choices>
      </Body>
    </>
  );
}

// ── Canteen ─────────────────────────────────────────────────────────────────

function CanteenStep({ sheet, saving, press, go }: Doing) {
  // Somebody on it who isn't in gives way. Anyone else stays on.
  const on = sheet.canteen.filter((p) => !p.out);
  const line = canteenLine(sheet).filter((t) => !sheet.canteen.some((p) => p.id === t.id));
  const [next, after] = line;
  const pair = next && after && on.length === 0 ? [next, after] : null;
  return (
    <>
      <Top title="Canteen">One or two, still riding</Top>
      <Body>
        <Choices>
          {next && <Choice Icon={Check} name={next.name} about={`Next in line, ${lastCanteen(sheet, next)}`} saving={saving(next.id)} onClick={() => press(next.id, canteenIs(sheet, [...on, next]))} />}
          {pair && <Choice Icon={Check} name={`${next.name} and ${after.name}`} about="The next two in line" saving={saving("pair")} onClick={() => press("pair", canteenIs(sheet, pair))} />}
          {!next && <Nobody>Nobody who's in can do it yet</Nobody>}
          {after && <Choice Icon={Search} name="Someone else" about="Everyone who's in, longest wait first" more onClick={() => go({ at: "ticks" })} />}
        </Choices>
      </Body>
    </>
  );
}

/** Everyone who could do it, to tick. Whoever's on is at the top, and nobody moves while it's open. */
function TicksStep({ sheet, saving, tick }: Doing) {
  const on = sheet.canteen;
  const [order] = useState(() => [...on, ...canteenLine(sheet).filter((t) => !on.some((p) => p.id === t.id))]);
  const turns = new Map(canteenLine(sheet).map((t) => [t.id, t]));
  const isOn = (p: Person, now: crewing.CrewSheet) => now.canteen.some((x) => x.id === p.id);
  /** Once what's been pressed is saved. */
  const willBeOn = order.filter((p) => isOn(p, sheet) !== saving(personKey(p)));
  const press = (p: Person, off: boolean) => {
    if (saving(personKey(p))) return;
    tick(personKey(p), (now) => canteenIs(now, [...now.canteen.filter((x) => x.id !== p.id), ...(off ? [] : [p])]));
  };
  return (
    <>
      <Top title="Canteen">One or two, still riding</Top>
      <Body>
        <Choices>
          {order.map((p) => {
            const ticked = isOn(p, sheet);
            const turn = turns.get(p.id ?? "");
            const full = willBeOn.length >= 2 && !willBeOn.includes(p) && !ticked;
            const about = on.find((x) => x.id === p.id)?.out ? <span className="text-destructive">{outWord(sheet, p)}</span>
              : ticked ? "On canteen this shift" : turn && (turn.from ?? capital(lastCanteen(sheet, turn)));
            return (
              <li key={personKey(p)}>
                <button
                  type="button" role="checkbox" aria-checked={ticked} aria-busy={saving(personKey(p)) || undefined} disabled={full}
                  onClick={() => press(p, ticked)}
                  className={cn(LINE, "min-h-14", ROOM, PRESS, full && "opacity-60")}
                >
                  <TickBox done={ticked} shut={full} size={26} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[1.0625rem] font-semibold [overflow-wrap:anywhere]">{p.name}</span>
                    {about && <span className="block text-sm text-muted-foreground">{about}</span>}
                  </span>
                  {saving(personKey(p)) && <Loader2 aria-hidden className="h-5 w-5 shrink-0 animate-spin text-muted-foreground" />}
                </button>
              </li>
            );
          })}
        </Choices>
      </Body>
    </>
  );
}

// ── Detached ────────────────────────────────────────────────────────────────

function AwayStep({ sheet, saving, press, go }: Doing) {
  const [next, ...rest] = detachedLine(sheet);
  return (
    <>
      <Top title="Detached">{sheet.detached.length ? "Bring somebody back, or send another" : "Who's going?"}</Top>
      <Body>
        <Choices>
          {sheet.detached.map((p) => (
            <Choice
              key={personKey(p)} Icon={UserCheck} name={p.out ? `Take ${p.name} off` : `Bring ${p.name} back`} about={p.to ? `Detached to ${p.to}` : "Detached"}
              saving={saving(personKey(p))} onClick={() => press(personKey(p), bringBack(sheet, p))}
            />
          ))}
          {next && <Choice Icon={UserPlus} name={next.name} about={`Next in line, ${lastAway(sheet, next)}`} more onClick={() => go({ at: "station", who: next })} />}
          {rest.length + officersWhoCouldGo(sheet).length > 0
            ? <Choice Icon={Search} name="Someone else" about="Longest wait first" more onClick={() => go({ at: "others" })} />
            : !next && <Nobody>Nobody who's in can go</Nobody>}
        </Choices>
      </Body>
    </>
  );
}

function OthersStep({ sheet, go }: Doing) {
  const rest = detachedLine(sheet).slice(1);
  return (
    <>
      <Top title="Detached">Who's going?</Top>
      <Body>
        <Choices>
          {rest.map((t) => <Choice key={t.id} name={t.name} about={capital(lastAway(sheet, t))} more onClick={() => go({ at: "station", who: t })} />)}
          {officersWhoCouldGo(sheet).map((p) => <Choice key={personKey(p)} name={p.name} about={`${aboutSpare(sheet, p, "oic")}, not on the rota`} more onClick={() => go({ at: "station", who: p })} />)}
        </Choices>
      </Body>
    </>
  );
}

/** The ones the watch sends people to, or `all` of them with a box to search or type in. */
function StationStep({ who, all, sheet, saving, press, go }: Doing & { who: Person; all: boolean }) {
  const [typed, setTyped] = useState("");
  const words = typed.trim();
  const from = seatsOn(sheet).find((s) => s.who && personKey(s.who) === personKey(who));
  const cooking = sheet.canteen.some((p) => personKey(p) === personKey(who));
  const found = STATIONS.filter((s) => s.toLowerCase().includes(words.toLowerCase()));
  const other = words && !found.some((s) => s.toLowerCase() === words.toLowerCase()) ? words : null;
  const send = (to: string) => press(to, detach(sheet, who, to));
  const row = (s: string, about?: string) => <Choice key={s} Icon={MapPin} name={s} about={about} saving={saving(s)} onClick={() => send(s)} />;
  return (
    <>
      <Top title={`Where is ${who.name} going?`}>{[from && `This takes them off ${seatName(from)}`, cooking && "They're on canteen too"].filter(Boolean).join(". ")}</Top>
      <Body className={all ? "min-h-72" : undefined}>
        {all && (
          <form className="py-2" onSubmit={(e) => { e.preventDefault(); const only = [...found, ...(other ? [other] : [])]; if (words && only.length === 1) send(only[0]); }}>
            <SearchField aria-label="Station" placeholder="Search or type a station" value={typed} onChange={(e) => setTyped(e.target.value)} />
          </form>
        )}
        <Choices>
          {(all ? found : stationsUsed(sheet).slice(0, 6)).map((s) => row(s))}
          {all ? other && row(other, "As you've typed it") : <Choice Icon={Search} name="Another station" more onClick={() => go({ at: "stations", who })} />}
        </Choices>
      </Body>
    </>
  );
}
