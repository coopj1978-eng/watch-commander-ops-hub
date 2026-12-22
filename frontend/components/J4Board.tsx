import { useMemo, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { Check, CheckCircle2, ChevronDown, Clock, Link2, MapPin, MoreHorizontal, Package, RotateCcw, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { ToastAction } from "@/components/ui/toast";
import { useToast } from "@/components/ui/use-toast";
import { WatchDot } from "@/components/WatchBadge";
import { useIsCrewCommander } from "@/lib/rbac";
import backend from "@/lib/backend";
import { cn } from "@/lib/utils";
import {
  boardAge, boardGroups, kitMatches, outstanding, problemSummary, type BoardDefect, type BoardLine, type Problem,
} from "@/lib/j4Board";
import { kitSections, whereKept } from "@/lib/kitList";
import type { appliance } from "@/client";

// ──────────────────────────────────────────────────────────────────────────────
// J4Board — the whiteboard in the office, in the app (John, Nov 2026).
//
// One block per appliance (an empty one still shows, as on the wall), then the
// station. Everyone on station can read it and add to it.
//
// Tidier lines (John, Dec 2026): each line is one short row: Missing or
// Defective, the item and its remarks, where it lives, the watch, how long
// it's been up and the J7. On a wide screen the rows line up in columns like
// the wall; on a phone they stack. A WC/CC taps a line for one Update menu:
// tick the J7, mark it ordered, link it to its kit item, or clear it.
// ──────────────────────────────────────────────────────────────────────────────

/** Every line, cleared ones included — the page header and the cards read the same list. */
export function useBoardDefects() {
  return useQuery({
    queryKey: ["defects", "board"],
    queryFn: async () => (await backend.appliance.listDefects({})).defects as unknown as BoardDefect[],
  });
}

type Patch = { status?: "Open" | "Ordered" | "Resolved"; j7_raised?: boolean };
/** A change to a line, what the toast says, and how to undo it (when it can be). */
type Change = { patch: Patch; done: string; undo?: Patch };

// The wall's columns on a wide screen: tag · item · where · watch · up for · J7 (· update).
const COLS_MANAGE = "xl:grid-cols-[4.5rem_minmax(0,1fr)_minmax(0,17rem)_5.5rem_6rem_3.5rem_6.5rem]";
const COLS_VIEW = "xl:grid-cols-[4.5rem_minmax(0,1fr)_minmax(0,17rem)_5.5rem_6rem_3.5rem]";

export default function J4Board() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const canManage = useIsCrewCommander(); // WC or CC
  const [view, setView] = useState<"board" | "cleared">("board");
  // The line being tied to an item on its appliance's kit list.
  const [linking, setLinking] = useState<BoardLine | null>(null);

  const { data: appliancesData, isLoading: loadingAppliances } = useQuery({
    queryKey: ["appliances"],
    queryFn: () => backend.appliance.listAppliances({}),
  });
  const { data: defects = [], isLoading: loadingDefects } = useBoardDefects();

  const onBoard = defects.filter(outstanding);
  const cleared = defects.filter((d) => !outstanding(d));
  const groups = useMemo(
    () => boardGroups(appliancesData?.appliances ?? [], view === "board" ? onBoard : cleared),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [appliancesData, defects, view],
  );
  // Cleared: only the blocks with something in them.
  const shown = view === "board" ? groups : groups.filter((g) => g.lines.length > 0);
  const cols = canManage ? COLS_MANAGE : COLS_VIEW;

  const update = useMutation({
    mutationFn: ({ id, change }: { id: number; item: string; change: Change }) => backend.appliance.updateDefect(id, change.patch),
    onSuccess: (_d, { id, item, change }) => {
      queryClient.invalidateQueries({ queryKey: ["defects"] });
      const undo = change.undo;
      toast({
        title: change.done,
        description: item,
        action: undo ? (
          <ToastAction altText={`Undo: ${change.done}`} onClick={() => update.mutate({ id, item, change: { patch: undo, done: "Put back as it was" } })}>
            Undo
          </ToastAction>
        ) : undefined,
      });
    },
    onError: (e: any) => toast({ title: "Couldn't update the board", description: e?.message, variant: "destructive" }),
  });

  if (loadingAppliances || loadingDefects) {
    return (
      <div className="space-y-3">
        {[...Array(3)].map((_, i) => <Skeleton key={i} className="h-28 w-full rounded-xl" />)}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="tablist" aria-label="Which lines" className="inline-flex rounded-lg border bg-muted/40 p-0.5">
          {([["board", `On the board${onBoard.length ? ` · ${onBoard.length}` : ""}`], ["cleared", "Cleared"]] as const).map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={view === key}
              onClick={() => setView(key)}
              className={cn(
                "min-h-9 rounded-md px-3 text-sm font-medium transition-colors",
                view === key ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {view === "cleared" && shown.length === 0 && (
        <div className="rounded-xl border border-dashed py-12 text-center text-sm text-muted-foreground">
          Nothing has been cleared off the board yet.
        </div>
      )}

      {shown.map((g) => (
        <section key={g.key} aria-label={`${g.heading} board`} className="overflow-hidden rounded-xl border bg-card">
          <header className="flex items-baseline justify-between gap-3 border-b bg-muted/30 px-4 py-2.5">
            <h3 className="min-w-0 truncate text-sm font-semibold">
              {g.heading}
              <span className="ml-2 font-normal text-muted-foreground">{g.sub}</span>
            </h3>
            <span className="shrink-0 text-xs text-muted-foreground">
              {g.lines.length === 0 ? "Nothing outstanding" : view === "board" ? problemSummary(g.lines) : `${g.lines.length} cleared`}
            </span>
          </header>

          {g.lines.length === 0 ? (
            <p className="flex items-center gap-2 px-4 py-4 text-sm text-muted-foreground">
              <CheckCircle2 className="h-4 w-4 text-green-600/70" />
              All kit accounted for.
            </p>
          ) : (
            <>
              {/* Column heads, as on the wall (wide screens only). */}
              <div
                aria-hidden="true"
                className={cn("hidden gap-x-4 border-b px-4 py-1.5 text-[11px] font-medium uppercase tracking-wide text-muted-foreground xl:grid", cols)}
              >
                <span />
                <span>Item and remarks</span>
                <span>Where it lives</span>
                <span>Watch</span>
                <span>{view === "board" ? "Up for" : "Cleared"}</span>
                <span>J7</span>
                {canManage && <span />}
              </div>
              <ul className="divide-y">
                {g.lines.map((line) => (
                  <Line
                    key={line.id}
                    line={line}
                    cols={cols}
                    canManage={canManage}
                    onChange={(change) => update.mutate({ id: line.id, item: line.item, change })}
                    onLink={() => setLinking(line)}
                  />
                ))}
              </ul>
            </>
          )}
        </section>
      ))}

      <p className="text-xs text-muted-foreground">
        Anyone can add a line with "Add to the board". A time in red has been up over 30 days.{" "}
        {canManage
          ? "Tap a line to tick its J7, mark it ordered or clear it when the kit is back, or to link a typed-in line to its kit item so the J4 check starts that item as missing or defective."
          : "A Watch or Crew Commander ticks the J7, marks it ordered and clears it when the kit is back."}
      </p>

      <LinkKitDialog
        line={linking}
        // Kit that already has a line on the board (other than this one).
        taken={new Set(onBoard.filter((d) => d.equipment_item_id && d.id !== linking?.id).map((d) => d.equipment_item_id!))}
        onClose={() => setLinking(null)}
      />
    </div>
  );
}

/**
 * Ties a typed-in line to an item on its appliance's kit list (John, Nov
 * 2026). The J4 check only knows an item is on the board when its line is
 * tied to it; a line typed in by hand isn't until someone says which item.
 */
function LinkKitDialog({ line, taken, onClose }: { line: BoardLine | null; taken: Set<number>; onClose: () => void }) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [picked, setPicked] = useState<number | null>(null);
  const applianceId = line?.applianceId ?? null;

  const { data, isLoading } = useQuery({
    queryKey: ["equipment", applianceId],
    queryFn: () => backend.appliance.listEquipment({ appliance_id: applianceId! }),
    enabled: applianceId !== null,
  });
  const kit = data?.items ?? [];

  const close = () => { setSearch(""); setPicked(null); onClose(); };

  const link = useMutation({
    mutationFn: (itemId: number) => backend.appliance.updateDefect(line!.id, { equipment_item_id: itemId }),
    onSuccess: (_d, itemId) => {
      queryClient.invalidateQueries({ queryKey: ["defects"] });
      toast({ title: `Linked to ${kit.find((i) => i.id === itemId)?.name ?? "the kit item"}`, description: "The J4 check will start it as on the board." });
      close();
    },
    onError: (e: any) => toast({ title: "Couldn't link it", description: e?.message, variant: "destructive" }),
  });

  const q = search.trim().toLowerCase();
  const found = q ? kit.filter((i) => `${i.name} ${i.locker ?? ""} ${i.shelf ?? ""}`.toLowerCase().includes(q)) : kit;
  const likely = q || !line ? [] : kitMatches(line.typed || line.item, kit).slice(0, 4);
  const sections = kitSections(found);

  const row = (item: appliance.EquipmentItem, showWhere: boolean) => {
    const onBoard = taken.has(item.id);
    return (
      <li key={item.id}>
        <button
          type="button"
          role="radio"
          aria-checked={picked === item.id}
          disabled={onBoard}
          onClick={() => setPicked(item.id)}
          className={cn(
            "flex min-h-11 w-full items-center gap-3 px-3 py-1.5 text-left text-sm transition-colors",
            picked === item.id ? "bg-brand-soft text-brand-strong" : "hover:bg-muted",
            onBoard && "cursor-not-allowed opacity-50 hover:bg-transparent",
          )}
        >
          <span className="min-w-0 flex-1">
            <span className="block font-medium">{item.name}{item.quantity > 1 ? ` × ${item.quantity}` : ""}</span>
            {(showWhere || onBoard) && (
              <span className={cn("block text-xs", picked === item.id ? "text-brand-strong/85" : "text-muted-foreground")}>
                {[showWhere ? whereKept(item) : "", onBoard ? "already has a line on the board" : ""].filter(Boolean).join(" · ")}
              </span>
            )}
          </span>
          {picked === item.id && <Check className="h-4 w-4 shrink-0" />}
        </button>
      </li>
    );
  };

  return (
    <Dialog open={!!line} onOpenChange={(o) => !o && close()}>
      <DialogContent className="sm:max-w-lg max-h-[85vh] overflow-y-auto pb-0">
        <DialogHeader className="pr-8 text-left">
          <DialogTitle>{line?.kit === "linked" ? "Change the kit item" : "Link to a kit item"}</DialogTitle>
          <DialogDescription>
            Pick the item on the kit list that "{line?.typed || line?.item}" is about. The J4 check will then start that item as on the board.
          </DialogDescription>
        </DialogHeader>

        <div className="min-w-0 space-y-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              aria-label="Find a kit item"
              placeholder="Find a kit item…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-11 pl-9"
            />
          </div>

          {isLoading ? (
            <Skeleton className="h-40 w-full rounded-xl" />
          ) : kit.length === 0 ? (
            <p className="rounded-xl border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">
              This appliance has no kit list yet. Add its kit from the Appliances tab first.
            </p>
          ) : (
            <div role="radiogroup" aria-label="Kit items" className="space-y-3">
              {likely.length > 0 && (
                <div>
                  <h4 className="mb-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Likely</h4>
                  <ul className="divide-y overflow-hidden rounded-lg border">{likely.map((i) => row(i, true))}</ul>
                </div>
              )}
              {sections.length === 0 && (
                <p className="px-1 py-4 text-sm text-muted-foreground">Nothing on the kit list matches "{search.trim()}".</p>
              )}
              {sections.map((section) => (
                <div key={section.key}>
                  <h4 className="mb-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground">{section.name}</h4>
                  <ul className="divide-y overflow-hidden rounded-lg border">
                    {section.shelves.flatMap((shelf) => shelf.items.map((i) => row(i, false)))}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </div>

        <DialogFooter className="sticky bottom-0 -mx-6 flex-row justify-end gap-2 border-t bg-background px-6 py-3">
          <Button type="button" variant="outline" onClick={close}>Cancel</Button>
          <Button type="button" disabled={picked === null || link.isPending} onClick={() => picked !== null && link.mutate(picked)}>
            {link.isPending ? "Linking…" : "Link"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// Missing: red, the kit isn't there. Defective: amber, it's there but no good.
const TAG: Record<Problem, string> = {
  Missing: "bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300",
  Defective: "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300",
};

/** The board's red Missing / amber Defective tag (the J4 check shows it too). */
export function ProblemTag({ problem, cleared = false }: { problem: Problem; cleared?: boolean }) {
  return (
    <span
      className={cn(
        "inline-flex w-[4.5rem] shrink-0 justify-center rounded-md px-1.5 py-0.5 text-[11px] font-semibold leading-4",
        cleared ? "bg-muted text-muted-foreground" : TAG[problem],
      )}
    >
      {problem}
    </span>
  );
}

/** "13 May" this year, "13 May 25" before it. */
const shortDate = (iso: string) => {
  const d = new Date(iso);
  return format(d, d.getFullYear() === new Date().getFullYear() ? "d MMM" : "d MMM yy");
};

function Line({
  line, cols, canManage, onChange, onLink,
}: {
  line: BoardLine;
  cols: string;
  canManage: boolean;
  onChange: (change: Change) => void;
  onLink: () => void;
}) {
  const isCleared = line.status === "Resolved";
  const since = format(new Date(line.date), "d MMM yyyy");

  // Each bit of the line, drawn once and placed twice: under the item on a
  // phone, in its own column on a wide screen.
  const where = line.where ? (
    <span className="inline-flex min-w-0 items-start gap-1">
      <MapPin className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
      <span className="sr-only">Kept in </span>
      <span className="break-words">{line.where}</span>
    </span>
  ) : null;
  const watch = line.watch ? (
    <span className="inline-flex items-center gap-1.5">
      <WatchDot watch={line.watch} size="sm" />
      {line.watch}
    </span>
  ) : null;
  // A cleared line says who took it off: a WC or CC, or the crew at a J4 check.
  const age = isCleared ? (
    <span className="min-w-0 break-words">
      {line.cleared ? `Cleared ${shortDate(line.cleared)}` : "Cleared"}
      {line.clearedBy && <span className="xl:block"> by {line.clearedBy}</span>}
    </span>
  ) : (
    <span
      title={`On the board since ${since}`}
      className={cn("inline-flex items-center gap-1 tabular-nums", line.overdue && "font-semibold text-red-700 dark:text-red-400")}
    >
      <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
      <span className="sr-only">Up for </span>
      {boardAge(line.date)}
    </span>
  );
  // The J7 tick. "No J7" is a nudge for whoever puts one in, so only they see it.
  const j7 = isCleared ? null : line.j7 ? (
    <span className="inline-flex items-center gap-1 font-medium text-foreground">
      <Check className="h-3 w-3" aria-hidden="true" />
      J7 in
    </span>
  ) : canManage ? <span>No J7</span> : null;
  const ordered = line.status === "Ordered" ? (
    <span className="inline-flex items-center gap-1 font-medium text-foreground">
      <Package className="h-3 w-3" aria-hidden="true" />
      Ordered
    </span>
  ) : null;

  // Phone and tablet: tag and item on top, the rest on one line under the
  // whole row so it has the width. Wide screen: the wall's columns.
  const cells = (trailing?: ReactNode): ReactNode => (
    <>
      <ProblemTag problem={line.problem} cleared={isCleared} />

      <span className="min-w-0">
        <span className="block break-words text-sm leading-snug">
          <span className={cn("font-semibold", isCleared && "text-muted-foreground")}>{line.item}</span>
          {line.remarks && <span className="text-muted-foreground"> – {line.remarks}</span>}
        </span>
        {/* Wide screen: Ordered sits with the item (the J7 column is only the tick). */}
        {ordered && <span className="mt-1 hidden text-xs xl:block">{ordered}</span>}
      </span>

      {trailing}

      <span className="col-span-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground xl:hidden">
        {where}
        {watch}
        {age}
        {j7}
        {ordered}
      </span>

      <span className="hidden min-w-0 text-xs text-muted-foreground xl:block">{where ?? "—"}</span>
      <span className="hidden text-xs text-muted-foreground xl:block">{watch ?? "—"}</span>
      <span className="hidden text-xs text-muted-foreground xl:block">{age}</span>
      <span className="hidden text-xs text-muted-foreground xl:block">{isCleared ? "" : line.j7 ? j7 : "—"}</span>
    </>
  );

  // The Update button has a fixed place (top right on a phone, last column on
  // a wide screen), so the other cells flow around it.
  const row = cn(
    "grid w-full items-start gap-x-3 gap-y-1.5 px-4 py-3 text-left xl:items-center xl:gap-x-4",
    canManage ? "grid-cols-[4.5rem_minmax(0,1fr)_auto]" : "grid-cols-[4.5rem_minmax(0,1fr)]",
    cols,
  );

  if (!canManage) {
    return (
      <li>
        <div className={row}>{cells()}</div>
      </li>
    );
  }

  return (
    <li>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            className={cn(
              row,
              "group transition-colors hover:bg-muted/40 focus-visible:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring data-[state=open]:bg-muted/60",
            )}
          >
            {cells(
              // One Update menu per line: "⋯" on a phone, "Update" on a wider screen.
              <span aria-hidden="true" className="col-start-3 row-start-1 row-end-3 self-center xl:col-start-7 xl:row-end-2 xl:justify-self-end">
                <span className="grid h-8 w-8 place-items-center rounded-md text-muted-foreground group-hover:text-foreground sm:hidden">
                  <MoreHorizontal className="h-4 w-4" />
                </span>
                <span className="hidden h-8 items-center gap-1 rounded-md border bg-background px-2.5 text-xs font-medium text-muted-foreground transition-colors group-hover:text-foreground sm:inline-flex">
                  Update
                  <ChevronDown className="h-3.5 w-3.5" />
                </span>
              </span>,
            )}
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-64">
          <DropdownMenuLabel className="font-normal">
            <span className="block truncate font-semibold">{line.item}</span>
            <span className="block text-xs text-muted-foreground">
              Up since {since}{line.reportedBy ? ` · ${line.reportedBy}` : ""}
            </span>
            {isCleared && line.cleared && (
              <span className="block text-xs text-muted-foreground">
                Cleared {format(new Date(line.cleared), "d MMM yyyy")}{line.clearedBy ? ` · ${line.clearedBy}` : ""}
              </span>
            )}
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          {isCleared ? (
            <DropdownMenuItem className="min-h-10" onSelect={() => onChange({ patch: { status: "Open" }, done: "Back on the board" })}>
              <RotateCcw />
              Put back on the board
            </DropdownMenuItem>
          ) : (
            <>
              <DropdownMenuCheckboxItem
                // An empty box when it isn't ticked, so it reads as a tick box.
                className="min-h-10 before:pointer-events-none before:absolute before:left-[7px] before:top-1/2 before:size-4 before:-translate-y-1/2 before:rounded-[4px] before:border before:border-muted-foreground/60 before:content-['']"
                checked={line.j7}
                onCheckedChange={(on) => onChange({ patch: { j7_raised: !!on }, done: on ? "J7 ticked" : "J7 tick removed" })}
              >
                J7 in
              </DropdownMenuCheckboxItem>
              {line.status === "Open" ? (
                <DropdownMenuItem
                  className="min-h-10"
                  onSelect={() => onChange({ patch: { status: "Ordered" }, done: "Marked as ordered", undo: { status: "Open" } })}
                >
                  <Package />
                  Mark as ordered
                </DropdownMenuItem>
              ) : (
                <DropdownMenuItem className="min-h-10" onSelect={() => onChange({ patch: { status: "Open" }, done: "No longer marked as ordered" })}>
                  <Package />
                  Not ordered after all
                </DropdownMenuItem>
              )}
              {/* A typed-in line isn't tied to the kit list until someone says which item it is. */}
              {line.kit && (
                <DropdownMenuItem className="min-h-10" onSelect={onLink}>
                  <Link2 />
                  {line.kit === "linked" ? "Change kit item…" : "Link to a kit item…"}
                </DropdownMenuItem>
              )}
              <DropdownMenuSeparator />
              <DropdownMenuItem
                className="min-h-10"
                onSelect={() => onChange({ patch: { status: "Resolved" }, done: "Cleared off the board", undo: { status: line.status } })}
              >
                <CheckCircle2 className="text-emerald-600 dark:text-emerald-400" />
                Clear it: the kit's back
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </li>
  );
}
