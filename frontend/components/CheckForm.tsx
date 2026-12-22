import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { AlertTriangle, CheckCircle2, Loader2, Package, XCircle } from "lucide-react";
import type { appliance } from "@/client";
import { useAuth } from "@/App";
import backend from "@/lib/backend";
import { boardAge, type BoardDefect, type Problem } from "@/lib/j4Board";
import {
  answerOf, answersFor, boardEntries, changedDefects, changedLabel, changesProblem, countFor,
  foundLabel, foundLineIds, type Answer, type BoardEntry,
} from "@/lib/j4Check";
import { kitSections } from "@/lib/kitList";
import { currentDayNight } from "@/lib/shiftRota";
import { cn } from "@/lib/utils";
import { useConfirm } from "@/components/ConfirmBox";
import { EmptyState } from "@/components/EmptyState";
import { ProblemTag, useBoardDefects } from "@/components/J4Board";
import { KitLocker, KitLockers, KitShelf } from "@/components/KitLocker";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { DAY_NIGHT, Segmented } from "@/components/ui/segmented";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/use-toast";

interface CheckItem {
  equipment_item_id: number;
  name: string;
  category: string;
  /** Where it's kept, as the J4 folder has it. */
  locker: string | null;
  shelf: string | null;
  sort_order: number;
  serial_number: string | null;
  expected_quantity: number;
  status: Answer;
  quantity_checked: number;
  notes: string;
  /** Already on the J4 board (since this date): it starts as missing or defective, not OK. */
  onBoardSince?: string;
  /** What the board says is wrong with it. */
  boardProblem?: Problem;
  /** How many the last check counted, when it found some missing or defective. */
  lastCount?: number;
}

/** More kit than this and the check shows one locker at a time. */
const LONG_LIST = 30;

const ANSWER_LOOK = {
  OK: { Icon: CheckCircle2, tone: "success", word: "OK" },
  Defective: { Icon: AlertTriangle, tone: "warning", word: "Defect" },
  Missing: { Icon: XCircle, tone: "danger", word: "Missing" },
} as const;
const TEXT: Record<Answer, string> = { OK: "text-success", Defective: "text-warning", Missing: "text-destructive" };
/** What to write beside something that isn't OK. */
const ASK: Record<Problem, string> = { Defective: "What's wrong with it? (optional)", Missing: "Where is it? (optional)" };

/** The shift this check is for, from the watch's rota (the clock if there's no rota). */
function shiftNow(watch: string | undefined): "Day" | "Night" {
  const h = new Date().getHours();
  return currentDayNight(watch) ?? (h >= 8 && h < 18 ? "Day" : "Night");
}

interface CheckFormProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  applianceId: number;
  applianceName: string;
}

/** An appliance's J4 check: what's on the J4 board for it first, then its kit, locker by locker. */
export default function CheckForm({ open, onOpenChange, applianceId, applianceName }: CheckFormProps) {
  const confirm = useConfirm();
  // A new check each time it opens, never the last one's answers.
  const [round, setRound] = useState(0);
  const [wasOpen, setWasOpen] = useState(open);
  const [marked, setMarked] = useState(false);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) { setRound((r) => r + 1); setMarked(false); }
  }
  // A tap beside the pop-up closes it, so ask before a half-done check goes.
  const leave = async () => {
    if (!marked || (await confirm({ title: "Leave this check?", body: "What you've marked won't be kept.", yes: "Leave it" }))) onOpenChange(false);
  };
  return (
    <Dialog open={open} onOpenChange={(to) => { if (!to) void leave(); }}>
      <DialogContent pinned className="sm:max-w-3xl">
        <Check
          key={`${applianceId}-${round}`}
          applianceId={applianceId}
          callSign={applianceName}
          onMarked={setMarked}
          onLeave={leave}
          onDone={() => onOpenChange(false)}
        />
      </DialogContent>
    </Dialog>
  );
}

interface CheckProps {
  applianceId: number;
  callSign: string;
  /** Whether there's anything to lose by leaving. */
  onMarked: (marked: boolean) => void;
  onLeave: () => void;
  onDone: () => void;
}

function Check(props: CheckProps) {
  const kit = useQuery({
    queryKey: ["equipment", props.applianceId],
    queryFn: () => backend.appliance.listEquipment({ appliance_id: props.applianceId }),
  });
  const board = useBoardDefects();
  // The kit and the board are both needed before the first answer is set.
  if (kit.data && kit.data.items.length > 0 && board.data) return <WalkRound {...props} kit={kit.data.items} board={board.data} />;

  const failed = kit.isError || board.isError;
  return (
    <>
      <DialogHeader>
        <DialogTitle>{props.callSign} J4 check</DialogTitle>
        <DialogDescription className={cn(!failed && !kit.data && "sr-only")}>
          {failed ? "The kit list didn't load." : kit.data ? "There's nothing to check on it yet." : "Loading the kit list"}
        </DialogDescription>
      </DialogHeader>
      <DialogBody>
        {failed ? (
          <p className="py-6 text-center text-sm text-muted-foreground">
            Check your connection, then <button type="button" className="tap font-medium text-brand hover:underline" onClick={() => { kit.refetch(); board.refetch(); }}>try again</button>.
          </p>
        ) : kit.data && kit.data.items.length === 0 ? (
          <EmptyState icon={Package} variant="plain" title="No kit on its list" description="A Watch or Crew Commander adds it with the button beside Start J4 check." />
        ) : (
          <div className="space-y-2">{[...Array(7)].map((_, i) => <Skeleton key={i} className="h-12 w-full" />)}</div>
        )}
      </DialogBody>
      <DialogFooter><Button variant="outline" onClick={props.onLeave}>Close</Button></DialogFooter>
    </>
  );
}

/** The kit as it starts: all there and OK, except what the board already says. */
function startingItems(kit: appliance.EquipmentItem[], entries: BoardEntry[]): CheckItem[] {
  const byKit = new Map(entries.filter((e) => e.kitId != null).map((e) => [e.kitId!, e] as const));
  return kit.map((item) => {
    const entry = byKit.get(item.id);
    const missing = entry?.problem === "Missing";
    // Part of it still missing (1 of 2 cylinders): start at what the last
    // check counted, not 0. None, or all of it, says nothing: older checks
    // left the count full when they marked an item missing.
    const lastCount =
      missing && item.last_status === "Missing" && item.last_quantity != null &&
      item.last_quantity > 0 && item.last_quantity < item.quantity
        ? item.last_quantity
        : undefined;
    return {
      equipment_item_id: item.id,
      name: item.name,
      category: item.category,
      locker: item.locker ?? null,
      shelf: item.shelf ?? null,
      sort_order: item.sort_order ?? 0,
      serial_number: item.serial_number,
      expected_quantity: item.quantity,
      status: entry?.problem ?? "OK",
      quantity_checked: missing ? (lastCount ?? 0) : item.quantity,
      notes: "",
      onBoardSince: entry?.since,
      boardProblem: entry?.problem,
      lastCount,
    };
  });
}

function WalkRound({ applianceId, callSign, kit, board, onMarked, onLeave, onDone }: CheckProps & { kit: appliance.EquipmentItem[]; board: BoardDefect[] }) {
  const { toast } = useToast();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [shift, setShift] = useState<"Day" | "Night">(() => shiftNow(user?.watch_unit));
  const [notes, setNotes] = useState("");
  // The board's lines in walk-round order: locker by locker, as the folder has it.
  const [entries] = useState(() => boardEntries(board, applianceId, kitSections(kit).flatMap((s) => s.shelves.flatMap((sh) => sh.items.map((i) => i.id)))));
  const [items, setItems] = useState(() => startingItems(kit, entries));
  // Answers and notes for lines typed in on the board. Kit carries both on its own row.
  const [lineAnswers, setLineAnswers] = useState<ReadonlyMap<string, Answer>>(() => new Map());
  const [lineNotes, setLineNotes] = useState<ReadonlyMap<string, string>>(() => new Map());
  // Which lockers are open; null until one is opened or closed by hand.
  const [opened, setOpened] = useState<ReadonlySet<string> | null>(null);

  const byId = new Map(items.map((item) => [item.equipment_item_id, item] as const));
  const itemOf = (entry: BoardEntry) => (entry.kitId == null ? undefined : byId.get(entry.kitId));
  const statusOf = (kitId: number) => byId.get(kitId)?.status;
  const answerFor = (entry: BoardEntry) => answerOf(entry, statusOf, lineAnswers);

  const update = (item: CheckItem, changes: Partial<CheckItem>) =>
    setItems((all) => all.map((i) => (i.equipment_item_id === item.equipment_item_id ? { ...i, ...changes } : i)));
  const mark = (item: CheckItem, to: Answer) => { if (item.status !== to) update(item, { status: to, quantity_checked: countFor(item, to) }); };

  // A line from the board: kit is answered on its own row, so the walk-round agrees.
  const answer = (entry: BoardEntry, to: Answer) => {
    const item = itemOf(entry);
    if (item) mark(item, to);
    else if (entry.kitId == null) setLineAnswers((was) => new Map(was).set(entry.key, to));
  };
  const noteOf = (entry: BoardEntry) => (entry.kitId == null ? (lineNotes.get(entry.key) ?? "") : (itemOf(entry)?.notes ?? ""));
  const writeNote = (entry: BoardEntry, text: string) => {
    const item = itemOf(entry);
    if (item) update(item, { notes: text });
    else if (entry.kitId == null) setLineNotes((was) => new Map(was).set(entry.key, text));
  };

  // What finishing does to the board: new lines on, OK ones off, some changed.
  const fresh = items.filter((i) => i.status !== "OK" && !i.onBoardSince).length;
  const found = entries.filter((e) => answerFor(e) === "OK");
  const changed = entries.map(answerFor).filter((a, i) => changesProblem(entries[i], a));

  // Kit that isn't as it started, apart from what's on the board.
  const touched = items.some((i) => !i.onBoardSince && (i.status !== "OK" || i.quantity_checked !== i.expected_quantity || i.notes));
  const marked = touched || !!notes.trim() || found.length > 0 || changed.length > 0;
  useEffect(() => onMarked(marked), [marked, onMarked]);
  const markAllOK = () =>
    setItems((all) => all.map((i) => (i.onBoardSince ? i : { ...i, status: "OK", quantity_checked: i.expected_quantity, notes: "" })));

  const finish = useMutation({
    mutationFn: () => backend.appliance.startCheck({
      appliance_id: applianceId,
      watch: shift,
      notes: notes || undefined,
      items: items.map((item) => ({
        equipment_item_id: item.equipment_item_id,
        status: item.status,
        quantity_checked: item.quantity_checked,
        // A remark goes when its box does: nothing's wrong with it any more.
        notes: (item.status !== "OK" && item.notes) || undefined,
      })),
      // OK: these come off the J4 board.
      found_defect_ids: foundLineIds(entries, statusOf, lineAnswers),
      // Typed-in lines now the other problem (kit says so on its own row).
      changed_defects: changedDefects(entries, lineAnswers, lineNotes),
    }),
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["checks"] });
      queryClient.invalidateQueries({ queryKey: ["defects"] });
      // The check ticks its line on this shift's task card.
      queryClient.invalidateQueries({ queryKey: ["tasks"] });
      const added = data.defects_created, off = data.defects_cleared ?? 0, now = data.defects_changed ?? 0;
      toast({
        title: `${callSign} J4 check done`,
        description: [
          `${items.length} ${items.length === 1 ? "item" : "items"} checked.`,
          off > 0 && `${off} cleared off the J4 board.`,
          now > 0 && `${now} changed on the J4 board.`,
          added > 0 && `${added} ${added === 1 ? "item" : "items"} added to the J4 board.`,
          (data.task_lines_ticked ?? []).length > 0 && "Ticked on this shift's task card.",
        ].filter(Boolean).join(" "),
      });
      onDone();
    },
    onError: (error) => {
      console.error("Failed to submit check:", error);
      toast({
        title: "The check didn't save",
        // The hub says why, e.g. kit from another appliance on the check.
        description: error instanceof Error && error.message ? error.message : "Check your connection and try again.",
        variant: "destructive",
      });
    },
  });

  // The kit as the J4 folder has it: by locker (or cab), then shelf. Kit with
  // no locker yet is grouped by its type.
  const sections = kitSections(items);
  // A long list (a whole pump) opens a locker at a time; a short one shows
  // everything. What's on the board is answered first, at the top, so it
  // doesn't open its locker.
  const longList = items.length > LONG_LIST;
  const isOpen = (key: string) => (opened ? opened.has(key) : !longList);
  const toggle = (key: string) =>
    setOpened((was) => {
      const next = new Set(was ?? (longList ? [] : sections.map((s) => s.key)));
      if (!next.delete(key)) next.add(key);
      return next;
    });

  return (
    <>
      <DialogHeader>
        <DialogTitle>{callSign} J4 check</DialogTitle>
        <DialogDescription>
          {shift} shift. {entries.length > 0 ? "Start with what's on the J4 board, then go round the lockers." : "Mark anything that's missing or defective."}
        </DialogDescription>
      </DialogHeader>

      <DialogBody className="space-y-7">
        {entries.length > 0 && (
          <section aria-labelledby="j4-board-first">
            <div className="mb-2.5">
              <h3 id="j4-board-first" className="text-sm font-semibold">
                On the J4 board already <span className="font-normal tabular-nums text-muted-foreground">{entries.length}</span>
              </h3>
              <p className="text-xs text-muted-foreground">Look for these first. OK takes a line off the board when you finish.</p>
            </div>
            <ul className="divide-y divide-border/60 overflow-clip rounded-xl border border-border/70">
              {entries.map((entry) => (
                <BoardRow
                  key={entry.key}
                  entry={entry}
                  answer={answerFor(entry)}
                  item={itemOf(entry)}
                  onAnswer={(to) => answer(entry, to)}
                  note={noteOf(entry)}
                  onNote={(text) => writeNote(entry, text)}
                  onCount={(n) => { const item = itemOf(entry); if (item) update(item, { quantity_checked: n }); }}
                />
              ))}
            </ul>
          </section>
        )}

        <section aria-labelledby="j4-kit">
          <div className="mb-2.5 flex min-h-9 items-center justify-between gap-3">
            <div className="min-w-0">
              <h3 id="j4-kit" className="text-sm font-semibold">
                {sections.some((s) => s.isLocker) ? "Locker by locker" : "The kit"} <span className="font-normal tabular-nums text-muted-foreground">{items.length} {items.length === 1 ? "item" : "items"}</span>
              </h3>
              <p className="text-xs text-muted-foreground">
                Everything{entries.length > 0 && " else"} starts as OK. {longList ? "Open a locker to mark anything missing or defective." : "Mark anything missing or defective."}
              </p>
            </div>
            {touched && <Button type="button" variant="outline" onClick={markAllOK}>Mark all OK</Button>}
          </div>
          <KitLockers>
            {sections.map((section) => {
              const inIt = section.shelves.flatMap((shelf) => shelf.items);
              const news = inIt.filter((i) => i.status !== "OK" && !i.onBoardSince).length;
              const onBoard = inIt.filter((i) => i.status !== "OK" && i.onBoardSince).length;
              return (
                <KitLocker
                  key={section.key}
                  name={section.name}
                  about={`${section.count} ${section.count === 1 ? "item" : "items"}${onBoard > 0 ? `, ${onBoard} on the J4 board` : ""}`}
                  open={isOpen(section.key)}
                  onToggle={() => toggle(section.key)}
                  aside={news > 0 ? <Badge variant="danger">{news} new</Badge> : onBoard === 0 && <span className="shrink-0 text-xs text-muted-foreground">All OK</span>}
                >
                  {section.shelves.map((shelf) => (
                    <KitShelf key={shelf.name || "_"} name={shelf.name}>
                      {shelf.items.map((item) => (
                        <KitRow
                          key={item.equipment_item_id}
                          item={item}
                          onAnswer={(to) => mark(item, to)}
                          onCount={(n) => update(item, { quantity_checked: n })}
                          onNote={(text) => update(item, { notes: text })}
                        />
                      ))}
                    </KitShelf>
                  ))}
                </KitLocker>
              );
            })}
          </KitLockers>
        </section>

        <div className="grid gap-5 sm:grid-cols-[13rem_minmax(0,1fr)]">
          <Field label="Which shift is it for?" group>
            <Segmented value={shift} onChange={setShift} options={DAY_NIGHT} />
          </Field>
          <Field label="Notes" optional hint="Finishing updates the J4 board and ticks the check on this shift's task card.">
            <Textarea placeholder="Anything else about this check" value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} />
          </Field>
        </div>
      </DialogBody>

      <DialogFooter>
        <div aria-live="polite" className="flex flex-wrap items-center gap-1.5 empty:hidden max-sm:min-w-full max-sm:justify-center sm:mr-auto">
          {fresh > 0 && <Badge variant="danger">{fresh} new</Badge>}
          {found.length > 0 && <Badge variant="success">{foundLabel(found)}</Badge>}
          {changed.length > 0 && <Badge variant="warning">{changedLabel(changed)}</Badge>}
        </div>
        <Button type="button" variant="outline" onClick={onLeave}>Cancel</Button>
        <Button type="button" onClick={() => finish.mutate()} disabled={finish.isPending}>
          {finish.isPending && <Loader2 className="animate-spin" />}Complete check
        </Button>
      </DialogFooter>
    </>
  );
}

/** OK, Defect or Missing. What it was already is only tinted; an answer that changes that fills its tile. */
function Answers({ label, value, was, spellOut, onChange }: {
  label: string;
  value: Answer;
  was: Answer;
  /** "Still missing" for what it was already, where there's room. */
  spellOut?: boolean;
  onChange: (to: Answer) => void;
}) {
  const words = new Map((was === "OK" ? [] : answersFor(was)).map((a) => [a.value, a.label] as const));
  return (
    <Segmented
      label={label}
      value={value}
      onChange={onChange}
      className={cn("shrink-0", spellOut ? "md:w-[25.5rem]" : "sm:w-[17.5rem]")}
      options={(["OK", "Defective", "Missing"] as const).map((v) => {
        const { Icon, tone, word } = ANSWER_LOOK[v];
        return {
          value: v,
          tone,
          strong: v !== was,
          label: (
            <span className="flex items-center justify-center gap-1.5">
              <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              {spellOut ? <><span className="sm:hidden">{word}</span><span className="max-sm:hidden">{words.get(v) ?? word}</span></> : word}
            </span>
          ),
        };
      })}
    />
  );
}

/** How many are there, of how many there should be. */
function Count({ label, value, of, onChange }: { label: string; value: number; of: number; onChange: (n: number) => void }) {
  return (
    <span className="flex shrink-0 items-center gap-2 text-sm text-muted-foreground">
      <Input
        type="number"
        inputMode="numeric"
        min={0}
        aria-label={label}
        value={value}
        onFocus={(e) => e.target.select()}
        onChange={(e) => onChange(Math.max(0, parseInt(e.target.value) || 0))}
        className="w-14 px-1 text-center tabular-nums"
      />
      of {of}
    </span>
  );
}

/** "Up for 15 months", "Up today". */
const upFor = (since: string) => {
  const age = boardAge(since);
  return age === "Today" ? "Up today" : `Up for ${age}`;
};

/**
 * A line that's on the board for this appliance (John, Dec 2026), so it gets
 * looked for before the walk-round. OK takes it off the board when the check
 * is finished; the other problem (it's back, but defective) changes what it
 * says; left as the board says, it stays as it was.
 */
function BoardRow({ entry, answer, item, onAnswer, note, onNote, onCount }: {
  entry: BoardEntry;
  answer: Answer;
  item?: CheckItem;
  onAnswer: (to: Answer) => void;
  note: string;
  onNote: (text: string) => void;
  onCount: (n: number) => void;
}) {
  const isOK = answer === "OK";
  // What the line becomes when the answer is the other problem.
  const changedTo: Problem | null = answer !== "OK" && changesProblem(entry, answer) ? answer : null;
  return (
    <li className={cn("space-y-2.5 px-4 py-3", isOK && "bg-emerald-500/5", changedTo && (changedTo === "Defective" ? "bg-amber-500/5" : "bg-red-500/5"))}>
      <div className="flex flex-col gap-2.5 md:flex-row md:items-center md:gap-4">
        <div className="flex min-w-0 flex-1 items-start gap-2.5">
          {/* As the line will read once the check is finished. */}
          <ProblemTag problem={isOK ? entry.problem : answer} cleared={isOK} />
          <div className="min-w-0">
            <p className="break-words text-sm leading-snug">
              <span className="font-semibold">{entry.item}</span>
              {entry.remarks && <span className="text-muted-foreground"> – {entry.remarks}</span>}
            </p>
            <p className="mt-0.5 flex flex-wrap gap-x-3 text-xs text-muted-foreground">
              {entry.where && <span className="break-words"><span className="sr-only">Kept in </span>{entry.where}</span>}
              <span>{upFor(entry.since)}</span>
              {!isOK && item?.lastCount !== undefined && <span>Last check: {item.lastCount} of {item.expected_quantity}</span>}
            </p>
          </div>
        </div>
        <Answers spellOut label={`${entry.item}: OK, defect or missing`} value={answer} was={entry.problem} onChange={onAnswer} />
      </div>
      {/* Part of it gone (2 of 4 cylinders): how many are there now. */}
      {answer === "Missing" && item && item.expected_quantity > 1 && (
        <div className="flex items-center gap-2 text-sm">
          <span aria-hidden="true">How many are there?</span>
          <Count label={`${entry.item}: how many are there?`} value={item.quantity_checked} of={item.expected_quantity} onChange={onCount} />
        </div>
      )}
      {isOK && <p className="text-xs font-medium text-success">Comes off the board when you finish.</p>}
      {changedTo && (
        <>
          <p className={cn("text-xs font-medium", TEXT[changedTo])}>Changes to {changedTo.toLowerCase()} on the board when you finish.</p>
          <Input
            aria-label={changedTo === "Defective" ? `${entry.item}: what's wrong with it` : `${entry.item}: where it is`}
            placeholder={ASK[changedTo]}
            value={note}
            onChange={(e) => onNote(e.target.value)}
          />
        </>
      )}
    </li>
  );
}

/** One item in its locker. */
function KitRow({ item, onAnswer, onCount, onNote }: {
  item: CheckItem;
  onAnswer: (to: Answer) => void;
  onCount: (n: number) => void;
  onNote: (text: string) => void;
}) {
  const { status } = item;
  const was = item.boardProblem ?? "OK";
  // "BA Set 1029" says its number already.
  const serial = item.serial_number && !item.name.includes(item.serial_number) ? item.serial_number : null;
  return (
    <li className={cn("space-y-2.5 px-4 py-3", status === "Defective" && "bg-amber-500/5", status === "Missing" && "bg-red-500/5")}>
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:gap-4">
        <div className="flex min-w-0 flex-1 items-center justify-between gap-3">
          <p className="min-w-0 break-words text-sm font-medium">
            {item.name}
            {serial && <span className="block text-xs font-normal text-muted-foreground">Serial {serial}</span>}
          </p>
          {item.expected_quantity > 1 && (
            <Count label={`${item.name}: how many are there?`} value={item.quantity_checked} of={item.expected_quantity} onChange={onCount} />
          )}
        </div>
        <Answers label={`${item.name}: status`} value={status} was={was} onChange={onAnswer} />
      </div>
      {item.onBoardSince && (
        <p className={cn("text-xs", status === was ? "text-muted-foreground" : cn("font-medium", TEXT[status]))}>
          {status === "OK"
            ? "Comes off the J4 board when you finish."
            : status !== was
              ? `Changes to ${status.toLowerCase()} on the J4 board when you finish.`
              : `On the J4 board since ${format(new Date(item.onBoardSince), "d MMM")}. It won't be added again.${item.lastCount !== undefined ? ` Last check: ${item.lastCount} of ${item.expected_quantity}.` : ""}`}
        </p>
      )}
      {status !== "OK" && (
        <Input
          aria-label={status === "Defective" ? `${item.name}: what's wrong with it` : `${item.name}: where it is`}
          placeholder={ASK[status]}
          value={item.notes}
          onChange={(e) => onNote(e.target.value)}
        />
      )}
    </li>
  );
}
