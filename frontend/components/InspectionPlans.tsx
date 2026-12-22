import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, Building2, Loader2, MoreHorizontal, Pencil, Plus, Trash2 } from "lucide-react";
import { watchInPlan, watchInYear } from "~backend/lib/multistoryProgramme";
import backend from "@/lib/backend";
import { invalidateTargetViews } from "@/lib/targetsCache";
import { useCanManageInspections } from "@/lib/rbac";
import { cn } from "@/lib/utils";
import { useConfirm } from "@/components/ConfirmBox";
import { EmptyState } from "@/components/EmptyState";
import { WatchBadge } from "@/components/WatchBadge";
import { WATCHES } from "@/components/WatchPerson";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/use-toast";

// Admin → Inspection plans: the sites behind the inspection targets. Three
// lists that differ only in what goes with an address: a watch a quarter for
// a multi-storey, a UPRN and one watch for an operational inspection, nothing
// for a care home (every watch goes). One list and one box do all three.

type Watch = "Red" | "White" | "Green" | "Blue" | "Amber";
type Plan = "multistory" | "care" | "operational";
/** A site, the same shape whichever list it's on. `watches` holds four (one a quarter), one, or none. */
interface Site { id: number; position: number; address: string; uprn: string; watches: (Watch | null)[] }
type Draft = Pick<Site, "address" | "uprn" | "watches">;

const QUARTERS = [["Q1", "Jan to Mar"], ["Q2", "Apr to Jun"], ["Q3", "Jul to Sep"], ["Q4", "Oct to Dec"]] as const;
const w = (x: unknown) => (x ?? null) as Watch | null;

const PLANS: Record<Plan, {
  name: string; about: string; one: string; queryKey: string; watches: number; uprn: boolean;
  list: () => Promise<Site[]>;
  add: (d: Draft) => Promise<unknown>;
  change: (id: number, d: Draft) => Promise<unknown>;
  move: (id: number, position: number) => Promise<unknown>;
  remove: (id: number) => Promise<unknown>;
}> = {
  multistory: {
    name: "Multi-storey", one: "multi-storey", queryKey: "inspection-plans-multistory", watches: 4, uprn: false,
    about: "One watch each quarter. The watches move along one place every January.",
    list: async () => (await backend.inspection_plans.listMultistory()).items.map((i) => ({
      id: i.id, position: i.position, address: i.address, uprn: "", watches: [w(i.q1_watch), w(i.q2_watch), w(i.q3_watch), w(i.q4_watch)],
    })),
    add: ({ address, watches: [q1, q2, q3, q4] }) => backend.inspection_plans.createMultistory({
      address, q1_watch: q1 ?? undefined, q2_watch: q2 ?? undefined, q3_watch: q3 ?? undefined, q4_watch: q4 ?? undefined,
    }),
    change: (id, { address, watches: [q1_watch, q2_watch, q3_watch, q4_watch] }) => backend.inspection_plans.updateMultistory(id, { address, q1_watch, q2_watch, q3_watch, q4_watch }),
    move: (id, position) => backend.inspection_plans.updateMultistory(id, { position }),
    remove: (id) => backend.inspection_plans.deleteMultistory(id),
  },
  care: {
    name: "Care homes", one: "care home", queryKey: "inspection-plans-care-homes", watches: 0, uprn: false,
    about: "Every watch visits each one once a year.",
    list: async () => (await backend.inspection_plans.listCareHomes()).items.map((i) => ({ id: i.id, position: i.position, address: i.address, uprn: "", watches: [] })),
    add: ({ address }) => backend.inspection_plans.createCareHome({ address }),
    change: (id, { address }) => backend.inspection_plans.updateCareHome(id, { address }),
    move: (id, position) => backend.inspection_plans.updateCareHome(id, { position }),
    remove: (id) => backend.inspection_plans.deleteCareHome(id),
  },
  operational: {
    name: "Operational", one: "operational inspection", queryKey: "inspection-plans-operational", watches: 1, uprn: true,
    about: "Once a year, one watch for each.",
    list: async () => (await backend.inspection_plans.listOperational()).items.map((i) => ({ id: i.id, position: i.position, address: i.address, uprn: i.uprn, watches: [w(i.watch)] })),
    add: ({ address, uprn, watches: [watch] }) => backend.inspection_plans.createOperational({ address, uprn, watch: watch ?? undefined }),
    change: (id, { address, uprn, watches: [watch] }) => backend.inspection_plans.updateOperational(id, { address, uprn, watch }),
    move: (id, position) => backend.inspection_plans.updateOperational(id, { position }),
    remove: (id) => backend.inspection_plans.deleteOperational(id),
  },
};

const Whose = ({ watch }: { watch: Watch | null }) => (watch ? <WatchBadge watch={watch} /> : <span className="text-muted-foreground">Nobody</span>);

export function InspectionPlans() {
  const canEdit = useCanManageInspections();
  const [plan, setPlan] = useState<Plan>("multistory");
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Segmented<Plan>
          label="Which plan"
          value={plan}
          onChange={setPlan}
          options={(Object.keys(PLANS) as Plan[]).map((value) => ({ value, label: PLANS[value].name }))}
          className="max-sm:w-full"
        />
        <p className="text-sm text-muted-foreground">
          Hydrants come from the route sheets. <Link to="/hydrants" className="tap font-medium text-brand hover:underline">Open Hydrants →</Link>
        </p>
      </div>
      {!canEdit && <p className="text-sm text-muted-foreground">Only a Watch or Crew Commander can change these.</p>}
      <SiteList key={plan} plan={plan} canEdit={canEdit} />
    </div>
  );
}

function SiteList({ plan, canEdit }: { plan: Plan; canEdit: boolean }) {
  const { name, about, one, queryKey, watches, uprn, list, add, change, move, remove } = PLANS[plan];
  const { toast } = useToast();
  const confirm = useConfirm();
  const qc = useQueryClient();
  // The site being changed, or null for a new one; undefined while the box is shut.
  const [editing, setEditing] = useState<Site | null | undefined>(undefined);

  // The plan stores one year's watches and the programme moves along each
  // January, so the list shows them for the year picked and turns any change
  // back into the plan's.
  const thisYear = new Date().getFullYear();
  const [year, setYear] = useState(thisYear);
  const quarterly = watches === 4;
  const shown = (site: Site): Site => (quarterly ? { ...site, watches: site.watches.map((x) => x && watchInYear(x, year)) } : site);
  const stored = (d: Draft): Draft => (quarterly ? { ...d, watches: d.watches.map((x) => x && watchInPlan(x, year)) } : d);

  const { data: sites, isError, refetch } = useQuery({ queryKey: [queryKey], queryFn: list });

  const save = useMutation({
    mutationFn: ({ run }: { run: () => Promise<unknown>; done?: string }) => run(),
    onSuccess: (_r, { done }) => {
      if (done) toast({ title: done });
      setEditing(undefined);
      qc.invalidateQueries({ queryKey: [queryKey] });
      invalidateTargetViews(qc);
    },
    onError: (e: unknown) => {
      toast({ title: "That didn't save", description: e instanceof Error ? e.message : "Please try again.", variant: "destructive" });
      qc.invalidateQueries({ queryKey: [queryKey] });
    },
  });
  /** Swaps places with the one above or below. */
  const swap = (at: number, to: number) => {
    const a = sites![at], b = sites![to];
    save.mutate({ run: async () => { await move(a.id, b.position); await move(b.id, a.position); } });
  };
  const askDelete = async (site: Site) => {
    if (await confirm({ title: `Delete ${site.address}?`, body: "It comes off this plan. Visits already on a watch's list for this year stay there.", yes: "Delete" })) {
      save.mutate({ run: () => remove(site.id), done: `${site.address} deleted` });
    }
  };

  const cols = quarterly
    ? "md:grid-cols-[minmax(0,1fr)_repeat(4,5.5rem)_2.25rem]"
    : uprn ? "md:grid-cols-[minmax(0,1fr)_9rem_5.5rem_2.25rem]" : "md:grid-cols-[minmax(0,1fr)_2.25rem]";

  return (
    <section className="overflow-hidden rounded-2xl border border-border/70 bg-card shadow-card">
      <header className={cn("flex items-center justify-between gap-3 px-4 py-4 sm:px-5", quarterly && "max-sm:flex-wrap")}>
        <div className="min-w-0">
          <h2 className="text-sm font-semibold">{name}{sites && <span className="ml-1.5 font-normal tabular-nums text-muted-foreground">{sites.length}</span>}</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">{about}</p>
        </div>
        <div className={cn("flex shrink-0 items-center gap-2", quarterly && "max-sm:w-full max-sm:justify-between")}>
          {quarterly && (
            <Segmented
              label="Which year"
              value={String(year)}
              onChange={(y) => setYear(Number(y))}
              options={[thisYear, thisYear + 1].map((y) => ({ value: String(y), label: String(y) }))}
            />
          )}
          {canEdit && <Button onClick={() => setEditing(null)}><Plus />Add</Button>}
        </div>
      </header>

      {isError ? (
        <p className="border-t border-border/60 px-4 py-8 text-center text-sm text-muted-foreground">
          The list didn't load. <button type="button" className="tap font-medium text-brand hover:underline" onClick={() => refetch()}>Try again</button>
        </p>
      ) : !sites ? (
        <div className="space-y-2 border-t border-border/60 p-4">{[...Array(6)].map((_, i) => <Skeleton key={i} className="h-10 w-full" />)}</div>
      ) : sites.length === 0 ? (
        <EmptyState variant="plain" icon={Building2} title="No addresses yet" description={canEdit ? "Add the first one." : undefined} className="border-t border-border/60" />
      ) : (
        <>
          {watches > 0 && (
            <div aria-hidden="true" className={cn("hidden gap-x-4 border-t border-border/60 py-2 pl-5 pr-3 text-xs font-medium text-muted-foreground md:grid", cols)}>
              <span>Address</span>
              {uprn && <span>UPRN</span>}
              {quarterly ? QUARTERS.map(([q, months]) => <span key={q}>{q}<span className="block text-[11px] font-normal">{months}</span></span>) : <span>Watch</span>}
              <span />
            </div>
          )}
          <ul className="divide-y divide-border/60 border-t border-border/60">
            {sites.map((raw, i) => {
              const site = shown(raw);
              return (
                <li key={site.id} className={cn("grid min-h-12 grid-cols-[minmax(0,1fr)_2.75rem] items-center gap-x-4 gap-y-1 py-1.5 pl-4 pr-2 sm:pl-5 sm:pr-3", cols)}>
                  <span className="min-w-0 text-sm font-medium">{site.address}</span>
                  {uprn && <span className="font-mono text-xs text-muted-foreground max-md:hidden">{site.uprn}</span>}
                  {quarterly ? (
                    <span className="contents max-md:col-span-2 max-md:row-start-2 max-md:flex max-md:flex-wrap max-md:gap-x-4 max-md:gap-y-1">
                      {QUARTERS.map(([q, months], n) => (
                        <span key={q} className="text-[13px]">
                          <span className="mr-1.5 text-xs text-muted-foreground md:sr-only">{q}<span className="sr-only">, {months}:</span></span>
                          <Whose watch={site.watches[n]} />
                        </span>
                      ))}
                    </span>
                  ) : watches === 1 && (
                    <span className="flex items-center gap-3 text-[13px] max-md:col-span-2 max-md:row-start-2">
                      <Whose watch={site.watches[0]} />
                      <span className="font-mono text-xs text-muted-foreground md:hidden"><span className="sr-only">UPRN </span>{site.uprn}</span>
                    </span>
                  )}
                  {canEdit && (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon" className="text-muted-foreground max-md:col-start-2 max-md:row-start-1" aria-label={`Change or move ${site.address}`}><MoreHorizontal /></Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onSelect={() => setEditing(site)}><Pencil />Change</DropdownMenuItem>
                        <DropdownMenuItem disabled={i === 0 || save.isPending} onSelect={() => swap(i, i - 1)}><ArrowUp />Move up</DropdownMenuItem>
                        <DropdownMenuItem disabled={i === sites.length - 1 || save.isPending} onSelect={() => swap(i, i + 1)}><ArrowDown />Move down</DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem variant="destructive" onSelect={() => askDelete(site)}><Trash2 />Delete…</DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      )}

      <SiteDialog
        key={editing === undefined ? "shut" : editing?.id ?? "new"}
        open={editing !== undefined}
        site={editing ?? null}
        plan={plan}
        note={quarterly ? `These are the watches for ${year}.` : undefined}
        title={editing ? "Change this address" : `Add ${plan === "operational" ? "an" : "a"} ${one}`}
        saving={save.isPending}
        onClose={() => setEditing(undefined)}
        onSave={(d) => save.mutate(editing
          ? { run: () => change(editing.id, stored(d)), done: "Saved" }
          : { run: () => add(stored(d)), done: `${d.address} added` })}
      />
    </section>
  );
}

function SiteDialog({ open, site, plan, title, note, saving, onClose, onSave }: {
  open: boolean; site: Site | null; plan: Plan; title: string; note?: string; saving: boolean;
  onClose: () => void; onSave: (d: Draft) => void;
}) {
  const { watches: count, uprn: hasUprn } = PLANS[plan];
  const [address, setAddress] = useState(site?.address ?? "");
  const [uprn, setUprn] = useState(site?.uprn ?? "");
  const [watches, setWatches] = useState<(Watch | null)[]>(site?.watches ?? Array(count).fill(null));
  const ready = !!address.trim() && (!hasUprn || !!uprn.trim());
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent pinned className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription className={cn(!note && "sr-only")}>{note ?? "The address and what goes with it."}</DialogDescription>
        </DialogHeader>
        <form
          className="flex min-h-0 flex-1 flex-col"
          onSubmit={(e) => { e.preventDefault(); if (ready) onSave({ address: address.trim(), uprn: uprn.trim(), watches }); }}
        >
          <DialogBody>
            <Field label="Address"><Input value={address} onChange={(e) => setAddress(e.target.value)} /></Field>
            {hasUprn && <Field label="UPRN" hint="The property's reference number."><Input inputMode="numeric" value={uprn} onChange={(e) => setUprn(e.target.value)} /></Field>}
            {count > 0 && (
              <div className={cn(count === 4 && "grid grid-cols-2 gap-4")}>
                {watches.map((watch, i) => (
                  <Field key={i} label={count === 4 ? QUARTERS[i].join(", ") : "Watch"}>
                    <Select value={watch ?? "none"} onValueChange={(v) => setWatches((all) => all.map((x, n) => (n === i ? (v === "none" ? null : (v as Watch)) : x)))}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">Nobody</SelectItem>
                        {WATCHES.map((x) => <SelectItem key={x} value={x}><WatchBadge watch={x} /></SelectItem>)}
                      </SelectContent>
                    </Select>
                  </Field>
                ))}
              </div>
            )}
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={!ready || saving}>{saving && <Loader2 className="animate-spin" />}{site ? "Save" : "Add"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
