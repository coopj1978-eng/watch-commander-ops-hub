import { useEffect, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2,
  AlertTriangle,
  XCircle,
  ClipboardCheck,
  ChevronDown,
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
import { useBoardDefects } from "@/components/J4Board";
import { outstanding } from "@/lib/j4Board";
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

  // What's already on the J4 board for this appliance's kit: those items
  // start as missing or defective, so the check agrees with the board.
  const { data: boardDefects, isLoading: boardLoading } = useBoardDefects();

  // Initialize check items when equipment data loads
  if (equipmentData?.items && boardDefects && !initialized) {
    const onBoard = new Map(
      boardDefects
        .filter((d) => outstanding(d) && d.defect_type === "equipment" && d.appliance_id === applianceId)
        .map((d) => [d.equipment_item_id, d] as const),
    );
    setCheckItems(
      equipmentData.items.map((item) => {
        const line = onBoard.get(item.id);
        const missing = !!line && /missing/i.test(`${line.title ?? ""} ${line.description}`);
        // Still missing: start at what the last check counted (1 of 2), not 0.
        const lastCount =
          line && item.last_status && item.last_status !== "OK" && item.last_quantity != null
            ? Math.min(Math.max(item.last_quantity, 0), item.quantity)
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
          status: line ? (missing ? ("Missing" as const) : ("Defective" as const)) : ("OK" as const),
          quantity_checked: line && missing ? (lastCount ?? 0) : item.quantity,
          notes: "",
          onBoardSince: line?.reported_at,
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
    }
    onOpenChange(isOpen);
  };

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
      });
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["checks"] });
      queryClient.invalidateQueries({ queryKey: ["defects"] });
      // The check ticks its line on this shift's task card.
      queryClient.invalidateQueries({ queryKey: ["tasks"] });
      const added = data.defects_created;
      const ticked = (data.task_lines_ticked ?? []).length > 0;
      toast({
        title: `J4 check complete · ${applianceName}`,
        description: [
          `${checkItems.length} items checked.`,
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
  const sections = kitSections(checkItems);
  const issuesIn = (items: CheckItemState[]) => items.filter((i) => i.status !== "OK").length;
  // A long list (a whole pump) opens a locker at a time; a short one shows
  // everything. Lockers with something missing or defective start open.
  const longList = checkItems.length > LONG_LIST;
  const startsOpen = (key: string) => {
    const section = sections.find((x) => x.key === key);
    return !longList || (!!section && issuesIn(section.shelves.flatMap((sh) => sh.items)) > 0);
  };
  const isOpen = (key: string) => (opened ? opened.has(key) : startsOpen(key));
  const toggleSection = (key: string) =>
    setOpened((prev) => {
      const next = new Set(prev ?? sections.filter((x) => startsOpen(x.key)).map((x) => x.key));
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const defectiveCount = checkItems.filter(
    (i) => i.status === "Defective" || i.status === "Missing"
  ).length;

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
            Mark each item. Anything defective or missing goes on the J4 board, and finishing the check ticks it off on this shift's task card.
          </DialogDescription>
        </DialogHeader>

        <div className="min-w-0 space-y-6 py-4">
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
          {isLoading || boardLoading ? (
            <p className="text-muted-foreground text-center py-8">
              Loading equipment...
            </p>
          ) : (
            <>
            {longList && (
              <p className="text-sm text-muted-foreground">
                {checkItems.length} items in {sections.length} lockers and cabs. Everything starts as OK — open a locker to mark
                anything missing or defective.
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
                        <p className="mt-2 text-xs text-muted-foreground">
                          {item.status === "OK"
                            ? "This is on the J4 board. If it's back, tell your Watch or Crew Commander so they can clear it."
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
          <div className="min-w-0 empty:hidden">
            {defectiveCount > 0 && (
              <Badge variant="destructive">
                {defectiveCount} issue{defectiveCount !== 1 ? "s" : ""} found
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
