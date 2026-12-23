import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Check, PackageOpen } from "lucide-react";
import type { appliance } from "@/client";
import backend from "@/lib/backend";
import { kitMatches } from "@/lib/j4Board";
import { kitSections, whereKept } from "@/lib/kitList";
import { didntLoad } from "@/lib/loads";
import { cn } from "@/lib/utils";
import { DidntLoad } from "@/components/DidntLoad";
import { EmptyState } from "@/components/EmptyState";
import { SearchField } from "@/components/SearchField";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";

type Item = appliance.EquipmentItem;

/**
 * Finds one item on an appliance's kit list: by typing part of its name, or
 * by locker, the way the J4 folder has it. With an `action` ("Link") it's
 * picked first and then confirmed; without one, tapping an item picks it.
 */
export function KitItemDialog({ open, onClose, applianceId, title, about, like, onBoard, blockOnBoard = false, action, busy = false, onPick }: {
  open: boolean;
  onClose: () => void;
  applianceId: number | null;
  title: string;
  about: string;
  /** What was typed on the board: kit that sounds like it comes first. */
  like?: string;
  /** Kit that already has a line on the board. It says so, and can't be picked if `blockOnBoard`. */
  onBoard: Set<number>;
  blockOnBoard?: boolean;
  action?: string;
  busy?: boolean;
  onPick: (item: Item) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent pinned className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{about}</DialogDescription>
        </DialogHeader>
        <Finder {...{ applianceId, like, onBoard, blockOnBoard, action, busy, onPick, onClose }} />
      </DialogContent>
    </Dialog>
  );
}

/** Mounted with the pop-up, so the search and the pick start afresh each time. */
function Finder({ applianceId, like, onBoard, blockOnBoard, action, busy, onPick, onClose }: {
  applianceId: number | null; like?: string; onBoard: Set<number>; blockOnBoard: boolean; action?: string; busy: boolean;
  onPick: (item: Item) => void; onClose: () => void;
}) {
  const [search, setSearch] = useState("");
  const [picked, setPicked] = useState<Item | null>(null);
  const kitQ = useQuery({
    queryKey: ["equipment", applianceId],
    queryFn: () => backend.appliance.listEquipment({ appliance_id: applianceId! }),
    enabled: applianceId !== null,
  });
  const kit = kitQ.data?.items ?? [];
  const words = search.trim().toLowerCase();
  const found = words ? kit.filter((i) => `${i.name} ${i.locker ?? ""} ${i.shelf ?? ""}`.toLowerCase().includes(words)) : kit;
  const likely = words || !like ? [] : kitMatches(like, kit).slice(0, 4);

  const row = (item: Item, showWhere: boolean) => {
    const listed = onBoard.has(item.id);
    const mine = picked?.id === item.id;
    const note = [showWhere ? whereKept(item) : "", listed ? "Already has a line on the board" : ""].filter(Boolean).join(". ");
    return (
      <li key={item.id}>
        <button
          type="button"
          role={action ? "radio" : undefined}
          aria-checked={action ? mine : undefined}
          disabled={listed && blockOnBoard}
          onClick={() => (action ? setPicked(item) : onPick(item))}
          className={cn(
            "flex min-h-11 w-full items-center gap-3 px-3.5 py-2 text-left text-sm transition-colors focus-visible:outline-offset-[-2px] disabled:cursor-not-allowed disabled:opacity-50",
            mine ? "bg-brand-soft text-brand-strong" : "enabled:hover:bg-muted/60",
          )}
        >
          <span className="min-w-0 flex-1">
            <span className="block font-medium">{item.name}{item.quantity > 1 && <span className="font-normal"> × {item.quantity}</span>}</span>
            {note && <span className={cn("block text-xs", mine ? "text-brand-strong/85" : "text-muted-foreground")}>{note}</span>}
          </span>
          {mine && <Check className="h-4 w-4 shrink-0" aria-hidden="true" />}
        </button>
      </li>
    );
  };
  const group = (key: string, name: string, items: Item[], showWhere: boolean) => (
    <section key={key}>
      <h3 className="mb-1.5 text-xs font-medium text-muted-foreground">{name}</h3>
      <ul className="divide-y divide-border/60 overflow-hidden rounded-xl border border-border/70">{items.map((i) => row(i, showWhere))}</ul>
    </section>
  );

  return (
    <>
      <div className="shrink-0 border-b border-border px-5 py-3">
        <SearchField aria-label="Find a kit item" placeholder="Name or locker" value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>
      <DialogBody>
        {didntLoad(kitQ) ? (
          <DidntLoad what="The kit list" of={kitQ} variant="plain" />
        ) : !kitQ.data ? (
          <div className="space-y-2">{[...Array(6)].map((_, i) => <Skeleton key={i} className="h-11 w-full" />)}</div>
        ) : kit.length === 0 ? (
          <EmptyState variant="plain" icon={PackageOpen} title="No kit list yet" description="A Watch or Crew Commander adds it from the Appliances tab." />
        ) : found.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">Nothing on the kit list matches “{search.trim()}”.</p>
        ) : (
          <div role={action ? "radiogroup" : undefined} aria-label={action ? "Kit items" : undefined} className="space-y-5">
            {likely.length > 0 && group("likely", "Sounds like it", likely, true)}
            {kitSections(found).map((s) => group(s.key, s.name, s.shelves.flatMap((shelf) => shelf.items), false))}
          </div>
        )}
      </DialogBody>
      {action && (
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
          <Button type="button" disabled={!picked || busy} onClick={() => picked && onPick(picked)}>{action}</Button>
        </DialogFooter>
      )}
    </>
  );
}
