import { useEffect, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2,
  AlertTriangle,
  XCircle,
  ClipboardCheck,
  ChevronDown,
  Clock,
  MapPin,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/use-toast";
import { useAuth } from "@/App";
import backend from "@/lib/backend";
import { cn } from "@/lib/utils";
import { currentDayNight } from "@/lib/shiftRota";
import { ProblemTag, useBoardDefects } from "@/components/J4Board";
import { boardAge, type Problem } from "@/lib/j4Board";
import {
  answerOf,
  answersFor,
  boardEntries,
  changedDefects,
  changedLabel,
  changesProblem,
  foundLabel,
  foundLineIds,
  type Answer,
  type BoardEntry,
} from "@/lib/j4Check";
import { format } from "date-fns";
import { kitSections } from "@/lib/kitList";

interface CheckItemState {
  equipment_item_id: number;
  name: string;
  category: string;
  /** Where it's kept, as the J4 folder has it. */
  locker: string | null;
  shelf: string | null;
  sort_order: number;
  serial_number: string | null;
  expected_quantity: number;
  status: "OK" | "Defective" | "Missing";
  quantity_checked: number;
  notes: string;
  /** Already on the J4 board (since this date) — it starts as missing or defective, not OK. */
  onBoardSince?: string;
  /** What the board says is wrong with it. */
  boardProblem?: Problem;
  /** How many the last check counted, when it found some missing or defective. */
  lastCount?: number;
}

type ItemStatus = CheckItemState["status"];

// The three answers for each item: labelled, 44px tall (Nov 2026, council
// phone polish — they were bare 32px icons).
const STATUS_BUTTONS: { value: ItemStatus; label: string; Icon: typeof CheckCircle2; on: string }[] = [
  { value: "OK", label: "OK", Icon: CheckCircle2, on: "border-green-600 bg-green-600 text-white" },
  { value: "Defective", label: "Defect", Icon: AlertTriangle, on: "border-amber-600 bg-amber-600 text-white" },
  { value: "Missing", label: "Missing", Icon: XCircle, on: "border-red-600 bg-red-600 text-white" },
];

/** More kit than this and the check shows one locker at a time. */
const LONG_LIST = 30;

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

export default function CheckForm({
  open,
  onOpenChange,
  applianceId,
  applianceName,
}: CheckFormProps) {
  const { toast } = useToast();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [watch, setWatch] = useState<"Day" | "Night">(() => shiftNow(user?.watch_unit));
  useEffect(() => {
    if (open) setWatch(shiftNow(user?.watch_unit));
  }, [open, user?.watch_unit]);
  const [notes, setNotes] = useState("");
  const [checkItems, setCheckItems] = useState<CheckItemState[]>([]);
  const [initialized, setInitialized] = useState(false);
  // Which lockers are open; null until one is opened or closed by hand.
  const [opened, setOpened] = useState<Set<string> | null>(null);
  // What's already on the J4 board for this appliance, shown first; and the
  // answers (and notes) for typed-in lines — kit carries both on its own row.
  const [entries, setEntries] = useState<BoardEntry[]>([]);
  const [lineAnswers, setLineAnswers] = useState<Map<string, Answer>>(() => new Map());
  const [lineNotes, setLineNotes] = useState<Map<string, string>>(() => new Map());

  const { data: equipmentData, isLoading } = useQuery({
    queryKey: ["equipment", applianceId],
    queryFn: async () => {
      const result = await backend.appliance.listEquipment({
        appliance_id: applianceId,
      });
      return result;
    },
    enabled: open,
  });

  // What's already on the J4 board for this appliance: it comes first, and
  // its kit starts as missing or defective, so the check agrees with the board.
  const { data: boardDefects, isLoading: boardLoading } = useBoardDefects();

  // Initialize check items when equipment data loads — only while the check is
  // open. Set up while closed, it kept the last appliance's kit, and the next
  // appliance's check showed (and saved) that kit instead (Dec 2026).
  if (open && equipmentData?.items && boardDefects && !initialized) {
    // The board's lines in walk-round order: locker by locker, as the folder has it.
    const kitOrder = kitSections(equipmentData.items).flatMap((s) => s.shelves.flatMap((sh) => sh.items.map((i) => i.id)));
    const onBoard = boardEntries(boardDefects, applianceId, kitOrder);
    const byKit = new Map(onBoard.filter((e) => e.kitId != null).map((e) => [e.kitId!, e] as const));
    setEntries(onBoard);
    setLineAnswers(new Map());
    setLineNotes(new Map());
    setCheckItems(
      equipmentData.items.map((item) => {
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
          status: entry ? entry.problem : ("OK" as const),
          quantity_checked: missing ? (lastCount ?? 0) : item.quantity,
          notes: "",
          onBoardSince: entry?.since,
          boardProblem: entry?.problem,
          lastCount,
        };
      })
    );
    setInitialized(true);
  }

  // Reset when modal closes
  const handleOpenChange = (isOpen: boolean) => {
    if (!isOpen) {
      setInitialized(false);
      setCheckItems([]);
      setNotes("");
      setOpened(null);
      setEntries([]);
      setLineAnswers(new Map());
      setLineNotes(new Map());
    }
    onOpenChange(isOpen);
  };

  // Each kit item's answer, for the lines from the board.
  const statusById = new Map(checkItems.map((item) => [item.equipment_item_id, item.status] as const));
  const statusOf = (kitId: number) => statusById.get(kitId);
  const answerFor = (entry: BoardEntry) => answerOf(entry, statusOf, lineAnswers);
  // OK: off the board. The other problem: the line changes.
  const foundEntries = entries.filter((e) => answerFor(e) === "OK");
  const changedAnswers = entries.map(answerFor).filter((a, i) => changesProblem(entries[i], a));

  const submitMutation = useMutation({
    mutationFn: async () => {
      return await backend.appliance.startCheck({
        appliance_id: applianceId,
        watch,
        notes: notes || undefined,
        items: checkItems.map((item) => ({
          equipment_item_id: item.equipment_item_id,
          status: item.status,
          quantity_checked: item.quantity_checked,
          notes: item.notes || undefined,
        })),
        // OK: these come off the J4 board.
        found_defect_ids: foundLineIds(entries, statusOf, lineAnswers),
        // Typed-in lines now the other problem (kit says so on its own row).
        changed_defects: changedDefects(entries, lineAnswers, lineNotes),
      });
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["checks"] });
      queryClient.invalidateQueries({ queryKey: ["defects"] });
      // The check ticks its line on this shift's task card.
      queryClient.invalidateQueries({ queryKey: ["tasks"] });
      const added = data.defects_created;
      const cleared = data.defects_cleared ?? 0;
      const changed = data.defects_changed ?? 0;
      const ticked = (data.task_lines_ticked ?? []).length > 0;
      toast({
        title: `J4 check complete · ${applianceName}`,
        description: [
          `${checkItems.length} items checked.`,
          cleared > 0 ? `${cleared} cleared off the J4 board.` : "",
          changed > 0 ? `${changed} changed on the J4 board.` : "",
          added > 0 ? `${added} ${added === 1 ? "item" : "items"} added to the J4 board.` : "",
          ticked ? "Ticked on this shift's task card." : "",
        ].filter(Boolean).join(" "),
      });
      handleOpenChange(false);
    },
    onError: (error) => {
      console.error("Failed to submit check:", error);
      toast({
        title: "Failed to submit check",
        // The hub says why, e.g. kit from another appliance on the check.
        description: error instanceof Error && error.message ? error.message : undefined,
        variant: "destructive",
      });
    },
  });

  const updateItem = (index: number, updates: Partial<CheckItemState>) => {
    setCheckItems((prev) => {
      const next = [...prev];
      next[index] = { ...next[index], ...updates };
      return next;
    });
  };

  // Everything OK — except what's on the J4 board, which stays as it is
  // until someone looks at it and says it's back.
  const markAllOK = () => {
    setCheckItems((prev) =>
      prev.map((item) =>
        item.onBoardSince
          ? item
          : { ...item, status: "OK" as const, quantity_checked: item.expected_quantity, notes: "" }
      )
    );
  };

  // The kit as the J4 folder has it: by locker (or cab), then shelf. Kit with
  // no locker yet is grouped by its type, as before.
  const indexOf = new Map(checkItems.map((item, index) => [item.equipment_item_id, index] as const));

  // OK, Defect or Missing on a line from the board. Kit carries the answer
  // (and what's written about it) on its own row, so the walk-round agrees;
  // a typed-in line has its own.
  const answer = (entry: BoardEntry, to: Answer) => {
    if (answerFor(entry) === to) return;
    if (entry.kitId == null) {
      setLineAnswers((prev) => new Map(prev).set(entry.key, to));
      return;
    }
    const index = indexOf.get(entry.kitId);
    if (index === undefined) return;
    const item = checkItems[index];
    updateItem(index, {
      status: to,
      // All there unless it's missing; still missing starts at what the last check counted.
      quantity_checked: to !== "Missing" ? item.expected_quantity : entry.problem === "Missing" ? (item.lastCount ?? 0) : 0,
    });
  };

  // What the crew writes about a line that changes: the kit's own notes, or the typed-in line's.
  const noteOf = (entry: BoardEntry) =>
    entry.kitId == null ? (lineNotes.get(entry.key) ?? "") : (checkItems[indexOf.get(entry.kitId) ?? -1]?.notes ?? "");
  const writeNote = (entry: BoardEntry, text: string) => {
    if (entry.kitId == null) {
      setLineNotes((prev) => new Map(prev).set(entry.key, text));
      return;
    }
    const index = indexOf.get(entry.kitId);
    if (index !== undefined) updateItem(index, { notes: text });
  };

  const sections = kitSections(checkItems);
  const issuesIn = (items: CheckItemState[]) => items.filter((i) => i.status !== "OK").length;
  // New: missing or defective, and not on the board already.
  const newIssuesIn = (items: CheckItemState[]) => items.filter((i) => i.status !== "OK" && !i.onBoardSince).length;
  // A long list (a whole pump) opens a locker at a time; a short one shows
  // everything. What's on the board is answered first, at the top, so it
  // doesn't open its locker.
  const longList = checkItems.length > LONG_LIST;
  const startsOpen = (key: string) => {
    const section = sections.find((x) => x.key === key);
    return !longList || (!!section && newIssuesIn(section.shelves.flatMap((sh) => sh.items)) > 0);
  };
  const isOpen = (key: string) => (opened ? opened.has(key) : startsOpen(key));
  const toggleSection = (key: string) =>
    setOpened((prev) => {
      const next = new Set(prev ?? sections.filter((x) => startsOpen(x.key)).map((x) => x.key));
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  // The footer: what this check adds to the board, and what it takes off.
  const newIssues = newIssuesIn(checkItems);
  const loading = isLoading || boardLoading;

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      {/* sm:max-w-3xl, not max-w-3xl: the dialog's own sm:max-w-lg would win and
          leave it narrower than its rows, cutting off the right-hand edge. */}
      <DialogContent className="sm:max-w-3xl pb-0">
        <DialogHeader className="pr-8 text-left">
          <DialogTitle className="flex items-start gap-2 leading-snug">
            <ClipboardCheck className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
            <span className="min-w-0 break-words">J4 check · {applianceName}</span>
          </DialogTitle>
          <DialogDescription>
            {entries.length > 0
              ? "Start with what's on the J4 board, then go round the lockers. Finishing the check updates the board and ticks this shift's task card."
              : "Mark each item. Anything defective or missing goes on the J4 board, and finishing the check ticks it off on this shift's task card."}
          </DialogDescription>
        </DialogHeader>

        <div className="min-w-0 space-y-6 py-4">
          {/* What's on the board comes first: OK, the other problem, or still out. */}
          {!loading && entries.length > 0 && (
            <OnTheBoard
              entries={entries}
              answerOf={answerFor}
              itemOf={(entry) => (entry.kitId == null ? undefined : checkItems[indexOf.get(entry.kitId) ?? -1])}
              onAnswer={answer}
              noteOf={noteOf}
              onNote={writeNote}
              onCount={(entry, count) => {
                const index = entry.kitId == null ? undefined : indexOf.get(entry.kitId);
                if (index !== undefined) updateItem(index, { quantity_checked: count });
              }}
            />
          )}

          {/* Shift — from the rota, changeable */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <Label id="j4-shift">Shift</Label>
              <div role="radiogroup" aria-labelledby="j4-shift" className="mt-1.5 flex gap-2">
                {(["Day", "Night"] as const).map((s) => (
                  <button
                    key={s}
                    type="button"
                    role="radio"
                    aria-checked={watch === s}
                    onClick={() => setWatch(s)}
                    className={cn(
                      "h-11 flex-1 rounded-lg border text-sm font-medium transition-colors",
                      watch === s ? "border-foreground bg-foreground text-background" : "border-border hover:bg-muted",
                    )}
                  >
                    {s} shift
                  </button>
                ))}
              </div>
            </div>
            <div className="flex items-end">
              <Button
                variant="outline"
                onClick={markAllOK}
                className="h-11 w-full"
              >
                <CheckCircle2 className="h-4 w-4 mr-2 text-green-600" />
                Mark All OK
              </Button>
            </div>
          </div>

          {/* The kit, locker by locker */}
          {loading ? (
            <p className="text-muted-foreground text-center py-8">
              Loading equipment...
            </p>
          ) : (
            <>
            {longList && (
              <p className="text-sm text-muted-foreground">
                {checkItems.length} items in {sections.length} lockers and cabs. Everything{entries.length > 0 ? " else" : ""} starts
                as OK. Open a locker to mark anything missing or defective.
              </p>
            )}
            {sections.map((section) => {
              const sectionItems = section.shelves.flatMap((sh) => sh.items);
              const issues = issuesIn(sectionItems);
              const open = isOpen(section.key);
              return (
              <section key={section.key} className="rounded-xl border border-border">
                <h3>
                  <button
                    type="button"
                    aria-expanded={open}
                    onClick={() => toggleSection(section.key)}
                    className="flex min-h-12 w-full items-center gap-3 rounded-xl px-3 py-2 text-left hover:bg-muted/50"
                  >
                    <ChevronDown className={cn("h-4 w-4 shrink-0 text-muted-foreground transition-transform", !open && "-rotate-90")} aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold leading-snug">{section.name}</span>
                      <span className="block text-xs text-muted-foreground">
                        {section.count} {section.count === 1 ? "item" : "items"}
                      </span>
                    </span>
                    {issues > 0 ? (
                      <Badge variant="destructive" className="shrink-0">{issues} {issues === 1 ? "issue" : "issues"}</Badge>
                    ) : (
                      <span className="shrink-0 text-xs font-medium text-green-700 dark:text-green-400">All OK</span>
                    )}
                  </button>
                </h3>
                {open && (
                <div className="space-y-3 border-t border-border p-3">
                {section.shelves.map((shelf) => (
                <div key={shelf.name || "_"} className="space-y-3">
                {shelf.name && (
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{shelf.name}</h4>
                )}
                {shelf.items.map((item) => {
                  const globalIdx = indexOf.get(item.equipment_item_id)!;
                  return (
                    <div
                      key={item.equipment_item_id}
                      className={`rounded-lg border p-3 transition-colors ${
                        item.status === "Defective"
                          ? "border-amber-300 bg-amber-50 dark:bg-amber-950/20 dark:border-amber-800"
                          : item.status === "Missing"
                          ? "border-red-300 bg-red-50 dark:bg-red-950/20 dark:border-red-800"
                          : "border-border"
                      }`}
                    >
                      {/* Name and quantity on one line; the three answers
                          underneath on a phone, beside them on a wider screen. */}
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
                        <div className="flex min-w-0 flex-1 items-center justify-between gap-3">
                          <div className="flex min-w-0 flex-wrap items-center gap-2">
                            <span className="font-medium">{item.name}</span>
                            {item.serial_number && (
                              <Badge variant="outline" className="text-xs">
                                S/N: {item.serial_number}
                              </Badge>
                            )}
                          </div>
                          <div className="flex shrink-0 items-center gap-2">
                            <Label htmlFor={`qty-${item.equipment_item_id}`} className="text-xs text-muted-foreground whitespace-nowrap">
                              Qty
                            </Label>
                            <Input
                              id={`qty-${item.equipment_item_id}`}
                              type="number"
                              inputMode="numeric"
                              min={0}
                              value={item.quantity_checked}
                              onChange={(e) =>
                                updateItem(globalIdx, {
                                  quantity_checked: parseInt(e.target.value) || 0,
                                })
                              }
                              className="h-10 w-16 text-center"
                            />
                            <span className="text-xs text-muted-foreground">
                              / {item.expected_quantity}
                            </span>
                          </div>
                        </div>

                        <div role="radiogroup" aria-label={`${item.name}: status`} className="grid grid-cols-3 gap-1.5 sm:flex sm:w-auto">
                          {STATUS_BUTTONS.map(({ value, label, Icon, on }) => (
                            <button
                              key={value}
                              type="button"
                              role="radio"
                              aria-checked={item.status === value}
                              onClick={() => updateItem(globalIdx, { status: value })}
                              className={cn(
                                "flex h-11 items-center justify-center gap-1.5 rounded-lg border px-3 text-sm font-medium transition-colors",
                                item.status === value ? on : "border-border text-foreground hover:bg-muted",
                              )}
                            >
                              <Icon className="h-4 w-4 shrink-0" aria-hidden />
                              {label}
                            </button>
                          ))}
                        </div>
                      </div>

                      {item.onBoardSince && (
                        <p
                          className={cn(
                            "mt-2 text-xs",
                            item.status === "OK"
                              ? "font-medium text-green-700 dark:text-green-400"
                              : item.status !== item.boardProblem
                              ? NOW_TEXT[item.status]
                              : "text-muted-foreground",
                          )}
                        >
                          {item.status === "OK"
                            ? "Marked OK: it comes off the J4 board when you finish the check."
                            : item.status !== item.boardProblem
                            ? `Now ${item.status.toLowerCase()}: its line on the J4 board changes when you finish the check.`
                            : `On the J4 board since ${format(new Date(item.onBoardSince), "d MMM")}. It won't be added again.${
                                item.lastCount !== undefined ? ` Last check: ${item.lastCount} of ${item.expected_quantity}.` : ""
                              }`}
                        </p>
                      )}

                      {/* Notes field for defective/missing items */}
                      {(item.status === "Defective" ||
                        item.status === "Missing") && (
                        <div className="mt-2">
                          <Input aria-label={item.status === "Defective" ? "Defect details" : "Issue details"}
                            placeholder={`Describe the ${item.status === "Defective" ? "defect" : "issue"}...`}
                            value={item.notes}
                            onChange={(e) =>
                              updateItem(globalIdx, { notes: e.target.value })
                            }
                          />
                        </div>
                      )}
                    </div>
                  );
                })}
                </div>
                ))}
                </div>
                )}
              </section>
              );
            })}
            </>
          )}

          {/* Overall notes */}
          <div>
            <Label htmlFor="check-notes">Check Notes (optional)</Label>
            <Textarea
              id="check-notes"
              placeholder="Any general notes about this check…"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={3}
            />
          </div>
        </div>

        {/* Pinned to the bottom of the scrolling form, so it's always in reach. */}
        {/* On a phone the count sits above the two buttons, which share the
            width: side by side all three are wider than the screen, and that
            used to push the whole form off the right-hand edge. */}
        <DialogFooter className="sticky bottom-0 -mx-6 min-w-0 flex-col gap-2 border-t bg-background px-6 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:flex-row sm:items-center sm:justify-between">
          {/* What finishing the check does to the board: new lines on, OK ones off, some changed. */}
          <div className="flex min-w-0 flex-wrap gap-1.5 empty:hidden">
            {newIssues > 0 && (
              <Badge variant="destructive">
                {newIssues} new {newIssues === 1 ? "issue" : "issues"}
              </Badge>
            )}
            {foundEntries.length > 0 && (
              <Badge className="border-transparent bg-green-600 text-white hover:bg-green-600">
                {foundLabel(foundEntries)}
              </Badge>
            )}
            {changedAnswers.length > 0 && (
              <Badge className="border-transparent bg-amber-600 text-white hover:bg-amber-600">
                {changedLabel(changedAnswers)}
              </Badge>
            )}
          </div>
          <div className="flex gap-2 max-sm:[&>*]:flex-1">
            <Button variant="outline" onClick={() => handleOpenChange(false)}>
              Cancel
            </Button>
            <Button
              onClick={() => submitMutation.mutate()}
              disabled={submitMutation.isPending || checkItems.length === 0}
              className="bg-brand text-brand-foreground hover:bg-brand/90"
            >
              {submitMutation.isPending ? "Submitting…" : "Complete check"}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// What the board says now, left as it is: a soft red or amber, so a list of
// lines left as they were stays calm. OK, or the other problem, takes the
// lockers' strong colour: it changes the board.
const STILL: Record<Problem, string> = {
  Missing: "border-red-300 bg-red-50 text-red-700 dark:border-red-800 dark:bg-red-950/30 dark:text-red-300",
  Defective: "border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-300",
};
const ANSWER_STYLE = Object.fromEntries(STATUS_BUTTONS.map((b) => [b.value, b] as const)) as Record<
  ItemStatus,
  (typeof STATUS_BUTTONS)[number]
>;
// Each answer one width beside the item, so the buttons line up down the list.
const ANSWER_WIDTH: Record<Answer, string> = {
  OK: "md:min-w-[5.5rem]",
  Defective: "md:min-w-[9.25rem]",
  Missing: "md:min-w-[8.75rem]",
};
// A line the check changes says so in its new problem's colour.
const NOW_TEXT: Record<Problem, string> = {
  Missing: "font-medium text-red-700 dark:text-red-400",
  Defective: "font-medium text-amber-800 dark:text-amber-300",
};

/** "Up for 15 months", "Up today". */
const upFor = (since: string) => {
  const age = boardAge(since);
  return age === "Today" ? "Up today" : `Up for ${age}`;
};

/**
 * The J4 check's first list (John, Dec 2026): what's already on the board for
 * this appliance, so it gets looked for before the walk-round, each with the
 * lockers' three answers. OK takes the line off the board when the check is
 * finished; the other problem — back, but defective — changes what it says;
 * left as the board says, it stays as it was.
 */
function OnTheBoard({
  entries, answerOf, itemOf, onAnswer, noteOf, onNote, onCount,
}: {
  entries: BoardEntry[];
  answerOf: (entry: BoardEntry) => Answer;
  itemOf: (entry: BoardEntry) => CheckItemState | undefined;
  onAnswer: (entry: BoardEntry, answer: Answer) => void;
  noteOf: (entry: BoardEntry) => string;
  onNote: (entry: BoardEntry, text: string) => void;
  onCount: (entry: BoardEntry, count: number) => void;
}) {
  const answers = entries.map(answerOf);
  const done = answers.filter((a) => a === "OK");
  const changed = answers.filter((a, i) => changesProblem(entries[i], a));
  return (
    <section aria-labelledby="j4-board-first" className="rounded-xl border border-border">
      <div className="flex items-start justify-between gap-3 px-3 py-2.5">
        <div className="min-w-0">
          <h3 id="j4-board-first" className="font-semibold leading-snug">
            Already on the J4 board · {entries.length}
          </h3>
          <p className="text-xs text-muted-foreground">
            Look for these first. OK takes a line off the board when you finish the check.
          </p>
        </div>
        {(done.length > 0 || changed.length > 0) && (
          <div className="flex shrink-0 flex-col items-end gap-1">
            {done.length > 0 && (
              <span className="rounded-md bg-green-100 px-2 py-0.5 text-xs font-semibold text-green-800 dark:bg-green-900/40 dark:text-green-300">
                {foundLabel(done)}
              </span>
            )}
            {changed.length > 0 && (
              <span className="rounded-md bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900 dark:bg-amber-900/40 dark:text-amber-200">
                {changedLabel(changed)}
              </span>
            )}
          </div>
        )}
      </div>
      <ul className="divide-y divide-border border-t border-border">
        {entries.map((entry, i) => {
          const answer = answers[i];
          const isOK = answer === "OK";
          // What the line becomes when the answer is the other problem.
          const changedTo: Problem | null = answer !== "OK" && changesProblem(entry, answer) ? answer : null;
          const item = itemOf(entry);
          // Part of it gone (2 of 4 cylinders): how many are there now.
          const counts = answer === "Missing" && !!item && item.expected_quantity > 1;
          return (
            <li
              key={entry.key}
              className={cn(
                "p-3 transition-colors",
                isOK && "bg-green-50/70 dark:bg-green-950/20",
                changedTo && (changedTo === "Defective" ? "bg-amber-50/70 dark:bg-amber-950/20" : "bg-red-50/70 dark:bg-red-950/20"),
              )}
            >
              <div className="flex flex-col gap-2.5 md:flex-row md:items-center md:gap-4">
                <div className="min-w-0 flex-1">
                  <div className="flex items-start gap-2">
                    {/* As the line will read once the check is finished. */}
                    <ProblemTag problem={isOK ? entry.problem : answer} cleared={isOK} />
                    <p className="min-w-0 break-words text-sm leading-snug">
                      <span className="font-semibold">{entry.item}</span>
                      {entry.remarks && <span className="text-muted-foreground"> – {entry.remarks}</span>}
                    </p>
                  </div>
                  <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                    {entry.where && (
                      <span className="inline-flex min-w-0 items-start gap-1">
                        <MapPin className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
                        <span className="sr-only">Kept in </span>
                        <span className="break-words">{entry.where}</span>
                      </span>
                    )}
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
                      {upFor(entry.since)}
                    </span>
                    {!isOK && item?.lastCount !== undefined && (
                      <span>Last check: {item.lastCount} of {item.expected_quantity}</span>
                    )}
                  </p>
                </div>
                <div role="radiogroup" aria-label={`${entry.item}: OK, defect or missing`} className="grid grid-cols-3 gap-1.5 md:flex md:shrink-0">
                  {answersFor(entry.problem).map(({ value, label }) => {
                    const { Icon, on, label: word } = ANSWER_STYLE[value];
                    const chosen = answer === value;
                    return (
                      <button
                        key={value}
                        type="button"
                        role="radio"
                        aria-checked={chosen}
                        onClick={() => onAnswer(entry, value)}
                        className={cn(
                          "flex h-11 min-w-0 items-center justify-center gap-1.5 rounded-lg border px-2 text-sm font-medium transition-colors sm:px-3",
                          ANSWER_WIDTH[value],
                          chosen ? (value !== "OK" && value === entry.problem ? STILL[value] : on) : "border-border text-foreground hover:bg-muted",
                        )}
                      >
                        <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                        {/* The lockers' word on a phone; "Still missing" where there's room. */}
                        <span className="sm:hidden">{word}</span>
                        <span className="hidden sm:inline">{label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
              {counts && item && (
                <div className="mt-2.5 flex items-center gap-2">
                  <Label htmlFor={`board-qty-${entry.key}`} className="text-xs text-muted-foreground">
                    How many are there?
                  </Label>
                  <Input
                    id={`board-qty-${entry.key}`}
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={item.expected_quantity}
                    value={item.quantity_checked}
                    onChange={(e) => onCount(entry, Math.max(0, parseInt(e.target.value) || 0))}
                    className="h-10 w-16 text-center"
                  />
                  <span className="text-xs text-muted-foreground">/ {item.expected_quantity}</span>
                </div>
              )}
              {isOK && (
                <p className="mt-2 text-xs font-medium text-green-700 dark:text-green-400">
                  Comes off the board when you finish the check.
                </p>
              )}
              {changedTo && (
                <div className="mt-2 space-y-2">
                  <p className={cn("text-xs", NOW_TEXT[changedTo])}>
                    Changes to {changedTo.toLowerCase()} on the board when you finish the check.
                  </p>
                  <Input
                    aria-label={changedTo === "Defective" ? `${entry.item}: what's wrong with it` : `${entry.item}: where it is`}
                    placeholder={changedTo === "Defective" ? "What's wrong with it? (optional)" : "Where is it? (optional)"}
                    value={noteOf(entry)}
                    onChange={(e) => onNote(entry, e.target.value)}
                  />
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
