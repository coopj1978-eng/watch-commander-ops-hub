import { createContext, useContext, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { differenceInCalendarDays, parseISO } from "date-fns";
import { ChefHat, Plus, X } from "lucide-react";
import backend from "@/lib/backend";
import type { crewing } from "@/client";
import { didntLoad } from "@/lib/loads";
import { CREW_SHEET_KEY } from "@/lib/useCrewSheet";
import { cn } from "@/lib/utils";
import { useToast } from "@/components/ui/use-toast";
import { DidntLoad } from "@/components/DidntLoad";
import { PersonAvatar } from "@/components/PersonAvatar";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

// Canteen duty on the crewing board (John, Nov 2026): one or two people per
// shift, any firefighter on the watch (not a WC or CC), and they still ride. Tick the chef's hat on a
// crewed name, or use this card — its suggestion is whoever has gone longest
// without canteen (the same fairness idea as the detachment rota).

type ShiftType = crewing.ShiftType;
const MAX = 2;

export function sinceLabel(date: string | null): string {
  if (!date) return "never";
  const d = differenceInCalendarDays(new Date(), parseISO(date));
  if (d < 0) return d === -1 ? "tomorrow" : `in ${-d} days`; // planned ahead
  return d === 0 ? "today" : d === 1 ? "yesterday" : `${d} days ago`;
}

/** Canteen for one shift + the watch's rota, with add/remove. */
export function useCanteen(watch: string, shiftDate: string, shiftType: ShiftType) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const key = ["canteen", watch, shiftDate, shiftType];
  const dutiesQ = useQuery({
    queryKey: key,
    queryFn: () => backend.crewing.listCanteen({ watch, shift_date: shiftDate, shift_type: shiftType }),
    enabled: !!watch,
  });
  const rotaQ = useQuery({
    queryKey: ["canteen-rota", watch],
    queryFn: () => backend.crewing.canteenRota({ watch }),
    enabled: !!watch,
  });
  const refresh = () => {
    qc.invalidateQueries({ queryKey: key });
    qc.invalidateQueries({ queryKey: ["canteen-rota", watch] });
    qc.invalidateQueries({ queryKey: [CREW_SHEET_KEY] });
  };
  const add = useMutation({
    mutationFn: (userId: string) => backend.crewing.addCanteen({ watch, shift_date: shiftDate, shift_type: shiftType, user_id: userId }),
    onSuccess: refresh,
    onError: (e: unknown) =>
      toast({ title: "Couldn't add to canteen", description: e instanceof Error ? e.message : undefined, variant: "destructive" }),
  });
  const remove = useMutation({
    mutationFn: (id: number) => backend.crewing.removeCanteen(id),
    onSuccess: refresh,
    onError: () => toast({ title: "Couldn't take them off canteen", variant: "destructive" }),
  });
  const duties = dutiesQ.data?.duties ?? [];
  const byUser = new Map(duties.map((d) => [d.user_id, d.id]));
  const toggle = (userId: string) => {
    const id = byUser.get(userId);
    if (id) return remove.mutate(id);
    if (duties.length >= MAX) {
      toast({ variant: "info", title: `Canteen already has ${MAX}`, description: "Take someone off first." });
      return;
    }
    add.mutate(userId);
  };
  return { duties, byUser, rota: rotaQ.data?.members ?? [], dutiesQ, rotaQ, add, remove, toggle, busy: add.isPending || remove.isPending };
}

/** Lets each crewed name on the board show / toggle its chef's hat. */
export const CanteenContext = createContext<{ byUser: Map<string, number>; toggle: (userId: string) => void; canEdit: boolean } | null>(null);

export function CanteenToggle({ userId, role }: { userId?: string | null; role?: string | null }) {
  const ctx = useContext(CanteenContext);
  if (!ctx || !userId) return null;
  const on = ctx.byUser.has(userId);
  if (!ctx.canEdit && !on) return null;
  // Watch and Crew Commanders don't do canteen (John, 17 Nov 2026): no hat to
  // tick — unless one is already on, so it can be taken off.
  if ((role === "WC" || role === "CC") && !on) return null;
  return (
    <button
      type="button"
      onPointerDown={(e) => e.stopPropagation()} // don't start a drag
      onClick={(e) => { e.stopPropagation(); if (ctx.canEdit) ctx.toggle(userId); }}
      disabled={!ctx.canEdit}
      title={on ? "On canteen. Tap to take off." : "Put on canteen"}
      aria-pressed={on}
      aria-label={on ? "On canteen" : "Put on canteen"}
      className={cn(
        "tap grid h-6 w-6 shrink-0 place-items-center rounded-md transition-colors",
        on
          ? "bg-amber-500/10 text-warning"
          : "text-muted-foreground/70 hover:bg-muted hover:text-foreground focus-visible:opacity-100 sm:opacity-0 sm:group-hover:opacity-100 print:hidden",
      )}
    >
      <ChefHat className="h-3.5 w-3.5" />
    </button>
  );
}

export function CanteenCard({
  canteen, offDuty, canEdit, onOpenRota,
}: {
  /** Opens the Canteen rota & history (Rotas tab). */
  onOpenRota?: () => void;
  canteen: ReturnType<typeof useCanteen>;
  /** People who aren't working this shift → why (sick, leave, H4H…). */
  offDuty: Map<string, string>;
  canEdit: boolean;
}) {
  const [picking, setPicking] = useState(false);
  const { duties, rota, dutiesQ, rotaQ, add, remove, busy } = canteen;
  const lastOf = new Map(rota.map((m) => [m.user_id, m.last_date]));
  const free = rota.filter((m) => !offDuty.has(m.user_id) && !canteen.byUser.has(m.user_id));
  const next = free[0];

  return (
    <section className="rounded-xl border border-border/70 bg-card">
      <header className="flex items-center justify-between gap-3 px-4 pt-4">
        <div className="flex items-center gap-2">
          <ChefHat className="h-4 w-4 text-muted-foreground" />
          <h3 className="text-sm font-semibold">Canteen</h3>
          <span className="text-xs text-muted-foreground max-sm:hidden print:hidden">1–2 per shift, still riding</span>
        </div>
        <div className="flex shrink-0 items-center gap-3">
          {onOpenRota && (
            <button onClick={onOpenRota} className="tap whitespace-nowrap text-xs font-medium text-brand hover:underline print:hidden">
              Rota &amp; history →
            </button>
          )}
          <span className="font-mono text-xs tabular-nums text-muted-foreground">{dutiesQ.data ? duties.length : "–"}/{MAX}</span>
        </div>
      </header>
      {/* Phones: the note gets its own line, so the heading isn't squeezed. */}
      <p className="px-4 pt-1 text-xs text-muted-foreground sm:hidden print:hidden">1–2 per shift, still riding</p>

      <div className="flex flex-wrap items-center gap-2 p-4">
        {duties.map((d) => (
          <span key={d.id} className="inline-flex items-center gap-2 rounded-full bg-amber-500/10 py-1 pl-3 pr-1 text-sm font-medium text-foreground">
            <ChefHat className="h-3.5 w-3.5" />
            {d.user_name ?? "Unknown"}
            {canEdit && offDuty.has(d.user_id) && <span className="text-xs font-semibold text-destructive">{offDuty.get(d.user_id)}</span>}
            {canEdit && (
              <button
                onClick={() => remove.mutate(d.id)}
                disabled={busy}
                className="grid h-6 w-6 place-items-center rounded-full hover:bg-amber-500/20 pointer-coarse:min-h-11 pointer-coarse:min-w-11 print:hidden"
                aria-label={`Take ${d.user_name ?? "them"} off canteen`}
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </span>
        ))}

        {didntLoad(dutiesQ) && <DidntLoad what="Who's on canteen" of={dutiesQ} />}
        {canEdit && dutiesQ.data && duties.length < MAX && (
          <>
            {next && (
              <button
                onClick={() => add.mutate(next.user_id)}
                disabled={busy}
                className="tap-chip inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-sm text-foreground transition-colors hover:bg-emerald-500/20 print:hidden"
                title="Longest since canteen"
              >
                <Plus className="h-3.5 w-3.5" />
                <span className="font-semibold">{next.name}</span>
                <span className="text-xs text-muted-foreground">
                  {next.last_date ? `last canteen ${sinceLabel(next.last_date)}` : "not done canteen yet"}
                </span>
              </button>
            )}
            <button
              onClick={() => setPicking(true)}
              className="tap-chip rounded-full border border-dashed border-border px-3 py-1 text-sm text-muted-foreground hover:border-foreground/30 hover:text-foreground print:hidden"
            >
              {next ? "Someone else" : "Choose someone"}
            </button>
          </>
        )}
        {dutiesQ.data && !duties.length && <span className={cn("text-sm text-muted-foreground", canEdit && "hidden print:inline")}>Nobody on canteen yet.</span>}
      </div>

      <Dialog open={picking} onOpenChange={setPicking}>
        <DialogContent pinned className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Who's on canteen?</DialogTitle>
            <DialogDescription>Whoever has gone longest without it is at the top. Tap a name to put them on.</DialogDescription>
          </DialogHeader>
          <DialogBody className="p-0">
            {didntLoad(rotaQ) && <DidntLoad what="The watch" of={rotaQ} variant="plain" />}
            <ul className="divide-y divide-border/60">
              {rota.map((m) => {
                const reason = canteen.byUser.has(m.user_id) ? "On canteen" : offDuty.get(m.user_id);
                const last = lastOf.get(m.user_id);
                const words = (
                  <>
                    <PersonAvatar name={m.name} tone={reason ? "away" : "person"} />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2">
                        <span className={cn("truncate text-sm font-medium", reason && "text-muted-foreground")}>{m.name}</span>
                        {m.user_id === next?.user_id && <Badge variant="success">Next</Badge>}
                      </span>
                      <span className="block text-[13px] text-muted-foreground">
                        {last ? `Last canteen ${sinceLabel(last)}` : "Not done canteen yet"}
                        {m.recent_count > 0 && `, ${m.recent_count} in the last 90 days`}
                      </span>
                    </span>
                    {reason && <span className="shrink-0 text-[13px] text-muted-foreground">{reason}</span>}
                  </>
                );
                const shape = "flex min-h-14 w-full items-center gap-3 px-5 py-2 text-left";
                return (
                  <li key={m.user_id}>
                    {reason ? <div className={shape}>{words}</div> : (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => { add.mutate(m.user_id); setPicking(false); }}
                        className={cn(shape, "outline-none transition-colors hover:bg-muted/50 active:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset disabled:opacity-60")}
                      >
                        {words}
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          </DialogBody>
        </DialogContent>
      </Dialog>
    </section>
  );
}
