import { useMemo, useState, type ReactNode } from "react";
import type { crewing } from "@/client";
import { cn } from "@/lib/utils";
import { qualifiesFor, type SeatRole } from "@/lib/autoCrew";
import { drivingShort } from "@/lib/qualifications";
import { PersonAvatar } from "@/components/PersonAvatar";
import { SearchField } from "@/components/SearchField";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { AlertTriangle } from "lucide-react";

type RosterMember = crewing.RosterMember;

// Who should sit in this seat? One tap assigns. Qualified people first;
// people without the seat's qualification next (with a warning — acting up
// happens, so it isn't blocked); then everyone who can't ride, with why
// (already on a pump, off sick, H4H…). A name from outside at the foot.

const SEAT: Record<SeatRole, { needs: string; without: string }> = {
  oic: { needs: "Needs someone OIC qualified, or a WC or CC.", without: "Not OIC qualified" },
  driver: { needs: "Needs a Driver, who has passed ERD.", without: "Not a Driver (hasn't passed ERD)" },
  ba: { needs: "Needs a BA wearer.", without: "Not BA qualified" },
  baeco: { needs: "Needs a BA wearer.", without: "Not BA qualified" },
};

/** What they can do, on the line under the name. */
function about(m: RosterMember, role: SeatRole) {
  const driving = drivingShort(m) ?? (role === "driver" && m.driver_lgv ? "passed LGV, not ERD yet" : null);
  return [m.rank || m.system_role, m.oic && "OIC", driving, m.ba && "BA"].filter(Boolean).join(", ");
}

function Group({ title, warn, children }: { title: string; warn?: boolean; children: ReactNode }) {
  return (
    <section>
      <h3 className={cn(
        // web-design-ok: sticks to the top of the pop-up's own list, not the screen
        "sticky top-0 z-10 flex items-center gap-1.5 border-b border-border/60 bg-muted px-5 py-1.5 text-xs font-medium",
        warn ? "text-warning" : "text-muted-foreground",
      )}>
        {warn && <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />}
        {title}
      </h3>
      <ul className="divide-y divide-border/60">{children}</ul>
    </section>
  );
}

function PersonRow({ name, line, tone = "person", tags, reason, busy, onPick }: {
  name: string;
  line: string;
  tone?: "person" | "visitor" | "away";
  tags?: ReactNode;
  /** Why they can't take the seat. */
  reason?: string;
  busy?: boolean;
  onPick?: () => void;
}) {
  const words = (
    <>
      <PersonAvatar name={name} tone={tone} />
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <span className={cn("min-w-0 truncate text-sm font-medium", !onPick && "text-muted-foreground")}>{name}</span>
          {tags}
        </span>
        <span className="block truncate text-[13px] text-muted-foreground">{line}</span>
      </span>
      {reason && <span className="shrink-0 text-[13px] text-muted-foreground">{reason}</span>}
    </>
  );
  const shape = "flex min-h-14 w-full items-center gap-3 px-5 py-2 text-left";
  return (
    <li>
      {onPick ? (
        <button
          type="button"
          disabled={busy}
          onClick={onPick}
          className={cn(shape, "outline-none transition-colors hover:bg-muted/50 active:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset disabled:opacity-60")}
        >
          {words}
        </button>
      ) : (
        <div className={shape}>{words}</div>
      )}
    </li>
  );
}

export function PersonPicker({
  open, title, role, roster, problem, loading, notes, externals, unavailable, suggestedId, busy, onPick, onExternal, onClose,
}: {
  open: boolean;
  title: string;
  role: SeatRole;
  roster: RosterMember[];
  /** Said first when the watch, or who's off, didn't load. */
  problem?: ReactNode;
  /** They're still on their way. */
  loading?: boolean;
  /** People who aren't on the watch → where they're from ("Green Watch", "H4H cover"). */
  notes?: Map<string, string>;
  /** Names added with External / CoS (other stations, agency) not on a seat yet. */
  externals?: string[];
  /** People who can't take this seat → why (e.g. "On B10P2", "Off sick"). */
  unavailable: Map<string, string>;
  suggestedId?: string;
  busy?: boolean;
  onPick: (userId: string) => void;
  onExternal: (name: string) => void;
  onClose: () => void;
}) {
  const [q, setQ] = useState("");
  const [ext, setExt] = useState("");
  const wanted = q.trim().toLowerCase();

  const { qualified, other, away } = useMemo(() => {
    const match = (m: RosterMember) => !wanted || m.name.toLowerCase().includes(wanted);
    const free = roster.filter((m) => !unavailable.has(m.id) && match(m));
    const byName = (a: RosterMember, b: RosterMember) =>
      a.id === suggestedId ? -1 : b.id === suggestedId ? 1 : a.name.localeCompare(b.name);
    return {
      qualified: free.filter((m) => qualifiesFor(m, role)).sort(byName),
      other: free.filter((m) => !qualifiesFor(m, role)).sort(byName),
      away: roster.filter((m) => unavailable.has(m.id) && match(m)).sort((a, b) => a.name.localeCompare(b.name)),
    };
  }, [roster, unavailable, wanted, role, suggestedId]);
  const outside = (externals ?? []).filter((n) => !wanted || n.toLowerCase().includes(wanted));

  const row = (m: RosterMember) => (
    <PersonRow
      key={m.id}
      name={m.name}
      line={about(m, role)}
      busy={busy}
      onPick={() => onPick(m.id)}
      tags={<>
        {m.id === suggestedId && <Badge variant="success">Suggested</Badge>}
        {notes?.get(m.id) && <Badge variant="warning">{notes.get(m.id)}</Badge>}
      </>}
    />
  );

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent pinned className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{SEAT[role].needs} Tap someone to put them in.</DialogDescription>
          <SearchField
            className="mt-2 -mr-7 w-auto"
            aria-label="Search the watch"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search by name"
          />
        </DialogHeader>
        <DialogBody className="space-y-0 p-0">
          {problem && <div className="border-b border-border/60 px-5 py-3 last:border-b-0">{problem}</div>}
          {outside.length > 0 && (
            <Group title="Added with External / CoS">
              {outside.map((n) => (
                <PersonRow key={n} name={n} line="Not in the hub, so nor are their qualifications" tone="visitor" busy={busy} onPick={() => onExternal(n)} />
              ))}
            </Group>
          )}
          {qualified.length > 0 && <Group title="Qualified">{qualified.map(row)}</Group>}
          {other.length > 0 && <Group title={SEAT[role].without} warn>{other.map(row)}</Group>}
          {away.length > 0 && (
            <Group title="Can't ride this shift">
              {away.map((m) => <PersonRow key={m.id} name={m.name} line={about(m, role)} tone="away" reason={unavailable.get(m.id)} />)}
            </Group>
          )}
          {!qualified.length && !other.length && !away.length && !outside.length && (loading || !problem) && (
            <p className="px-5 py-10 text-center text-sm text-muted-foreground">
              {loading ? "Loading…" : wanted ? `Nobody here is called "${q.trim()}".` : "Nobody is on this watch yet."}
            </p>
          )}
        </DialogBody>
        <DialogFooter>
          <form
            className="flex w-full items-center gap-2"
            onSubmit={(e) => { e.preventDefault(); if (ext.trim() && !busy) onExternal(ext.trim()); }}
          >
            <Input
              aria-label="Name of someone who isn't listed"
              value={ext}
              onChange={(e) => setExt(e.target.value)}
              placeholder="Not listed? Type a name"
              autoComplete="off"
              className="flex-1"
            />
            <Button type="submit" variant="outline" disabled={!ext.trim() || busy}>Add</Button>
          </form>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
