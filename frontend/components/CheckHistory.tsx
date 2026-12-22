import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import { CheckCircle2, ChevronDown, ChevronRight, ClipboardCheck, SearchX } from "lucide-react";
import type { appliance } from "@/client";
import backend from "@/lib/backend";
import { problemSummary, type Problem } from "@/lib/j4Board";
import { kitSections, whereKept } from "@/lib/kitList";
import { cn } from "@/lib/utils";
import { EmptyState } from "@/components/EmptyState";
import { ProblemTag } from "@/components/J4Board";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DAY_NIGHT, Segmented } from "@/components/ui/segmented";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";

type Check = appliance.EquipmentCheck;
const MOST = 100;

/** J4 Checks → History: every check done, newest first. One opens to show what it found. */
export default function CheckHistory({ appliances }: { appliances: { id: number; call_sign: string }[] }) {
  const [applianceId, setApplianceId] = useState("all");
  const [shift, setShift] = useState<"all" | "Day" | "Night">("all");
  const [open, setOpen] = useState(false);
  const [check, setCheck] = useState<Check | null>(null); // kept while the pop-up closes
  const filtering = applianceId !== "all" || shift !== "all";
  const callSign = (id: number) => appliances.find((a) => a.id === id)?.call_sign ?? "An appliance no longer here";

  const { data, isLoading, isError, isFetching, refetch } = useQuery({
    queryKey: ["checks", "history", applianceId, shift],
    queryFn: () => backend.appliance.listChecks({
      limit: MOST,
      appliance_id: applianceId === "all" ? undefined : Number(applianceId),
      watch: shift === "all" ? undefined : shift,
    }),
    placeholderData: (prev) => prev,
  });
  const months: { name: string; checks: Check[] }[] = [];
  for (const c of data?.checks ?? []) {
    const name = format(new Date(c.started_at), "MMMM yyyy");
    if (months[months.length - 1]?.name !== name) months.push({ name, checks: [] });
    months[months.length - 1].checks.push(c);
  }

  return (
    <section className="overflow-hidden rounded-2xl border border-border/70 bg-card shadow-card">
      <header className="flex flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-5">
        <div>
          <h2 className="text-sm font-semibold">Checks done, newest first</h2>
          <p className="mt-0.5 text-xs text-muted-foreground" aria-live="polite">
            {!data ? "Loading…" : data.total > MOST ? `The last ${MOST} of ${data.total}` : `${data.total} ${data.total === 1 ? "check" : "checks"}`}
          </p>
        </div>
        <div className="flex items-center gap-2 max-sm:w-full">
          <Select value={applianceId} onValueChange={setApplianceId}>
            <SelectTrigger aria-label="Which appliance" className="w-44 max-sm:flex-1"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Every appliance</SelectItem>
              {appliances.map((a) => <SelectItem key={a.id} value={String(a.id)}>{a.call_sign}</SelectItem>)}
            </SelectContent>
          </Select>
          <Segmented label="Which shift" value={shift} onChange={setShift} options={[{ value: "all", label: "All" }, ...DAY_NIGHT]} />
        </div>
      </header>

      {isLoading ? (
        <div className="space-y-2 border-t border-border/60 p-4">{[...Array(6)].map((_, i) => <Skeleton key={i} className="h-10 w-full" />)}</div>
      ) : isError ? (
        <p className="border-t border-border/60 px-4 py-8 text-center text-sm text-muted-foreground">
          The checks didn't load. <button type="button" className="tap font-medium text-brand hover:underline" onClick={() => refetch()}>Try again</button>
        </p>
      ) : months.length === 0 ? (
        <EmptyState
          variant="plain"
          icon={filtering ? SearchX : ClipboardCheck}
          title={filtering ? "No checks match" : "No checks yet"}
          description={filtering ? undefined : "Start one from the Appliances tab."}
          className="border-t border-border/60"
        />
      ) : (
        <div className={cn("transition-opacity", isFetching && "opacity-60")}>
          {months.map((month) => (
            <div key={month.name}>
              <h3 className="border-y border-border/60 bg-muted/50 px-4 py-1.5 text-xs font-medium text-muted-foreground sm:px-5">{month.name}</h3>
              <ul className="divide-y divide-border/60">
                {month.checks.map((c) => (
                  <li key={c.id}>
                    <button
                      type="button"
                      onClick={() => { setCheck(c); setOpen(true); }}
                      className="grid min-h-12 w-full grid-cols-[minmax(0,1fr)_auto_1rem] items-center gap-x-3 px-4 py-2 text-left text-sm transition-colors hover:bg-muted/40 focus-visible:outline-offset-[-2px] sm:grid-cols-[10rem_7rem_minmax(0,1fr)_auto_1rem] sm:px-5"
                    >
                      <span className="font-medium tabular-nums">{format(new Date(c.started_at), "EEE d MMM, HH:mm")}</span>
                      <span className="text-muted-foreground max-sm:col-start-1 max-sm:row-start-2 max-sm:text-[13px]">
                        <span className="font-medium text-foreground max-sm:text-muted-foreground">{callSign(c.appliance_id)}</span>
                        <span className="sm:hidden">, {c.watch.toLowerCase()} shift</span>
                      </span>
                      <span className="min-w-0 truncate text-muted-foreground max-sm:hidden">{c.watch} shift{c.notes && `. ${c.notes}`}</span>
                      <span className="max-sm:col-start-2 max-sm:row-span-2 max-sm:row-start-1">{c.status !== "Complete" && <Badge variant="warning">Not finished</Badge>}</span>
                      <ChevronRight aria-hidden="true" className="h-4 w-4 text-muted-foreground max-sm:col-start-3 max-sm:row-span-2 max-sm:row-start-1" />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent pinned className="sm:max-w-lg">
          {check && <CheckFound check={check} callSign={callSign(check.appliance_id)} />}
        </DialogContent>
      </Dialog>
    </section>
  );
}

/** What one check found: anything wrong first, the rest behind a tap. */
function CheckFound({ check, callSign }: { check: Check; callSign: string }) {
  const [showOk, setShowOk] = useState(false);
  const { data, isError, refetch } = useQuery({
    queryKey: ["check-detail", check.id],
    queryFn: () => backend.appliance.getCheck(check.id),
  });
  const items = data?.items ?? [];
  const wrong = items.filter((i) => i.status !== "OK");
  // In the kit list's own order, as the server sends it.
  const ok = items.filter((i) => i.status === "OK").map((i, n) => ({
    id: i.id, name: i.equipment_name, quantity: i.quantity_checked, category: i.equipment_category,
    locker: i.equipment_locker, shelf: i.equipment_shelf, sort_order: n,
  }));

  return (
    <>
      <DialogHeader>
        <DialogTitle>{callSign} J4 check</DialogTitle>
        <DialogDescription>
          {format(new Date(check.started_at), "EEE d MMM yyyy, HH:mm")}, {check.watch.toLowerCase()} shift{data && `, by ${data.checked_by_name}`}
        </DialogDescription>
      </DialogHeader>
      <DialogBody>
        {isError ? (
          <p className="py-6 text-center text-sm text-muted-foreground">
            The check didn't load. <button type="button" className="tap font-medium text-brand hover:underline" onClick={() => refetch()}>Try again</button>
          </p>
        ) : !data ? (
          <div className="space-y-2">{[...Array(5)].map((_, i) => <Skeleton key={i} className="h-11 w-full" />)}</div>
        ) : (
          <>
            {data.check.notes && <p className="whitespace-pre-wrap rounded-xl bg-muted/60 px-4 py-3 text-sm">{data.check.notes}</p>}

            {wrong.length === 0 ? (
              <p className="flex items-center gap-2.5 text-sm">
                <CheckCircle2 className="h-5 w-5 shrink-0 text-success" aria-hidden="true" />
                Everything was there and working.
              </p>
            ) : (
              <section>
                <h3 className="mb-2 text-sm font-semibold">{problemSummary(wrong.map((i) => ({ problem: i.status as Problem })))}</h3>
                <ul className="divide-y divide-border/60 overflow-hidden rounded-xl border border-border/70">
                  {wrong.map((i) => (
                    <li key={i.id} className="flex items-start gap-3 px-3.5 py-2.5 text-sm">
                      <ProblemTag problem={i.status as Problem} />
                      <div className="min-w-0 flex-1">
                        <p className="font-medium">{i.equipment_name}{i.quantity_checked > 1 && <span className="font-normal text-muted-foreground"> × {i.quantity_checked}</span>}</p>
                        {i.notes?.trim() && <p>{i.notes.trim()}</p>}
                        <p className="text-xs text-muted-foreground">
                          {[whereKept({ locker: i.equipment_locker, shelf: i.equipment_shelf }), i.equipment_serial && `Serial ${i.equipment_serial}`].filter(Boolean).join(", ")}
                        </p>
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {ok.length > 0 && (
              <section>
                <button
                  type="button"
                  aria-expanded={showOk}
                  onClick={() => setShowOk((s) => !s)}
                  className="tap flex items-center gap-1.5 text-sm font-semibold"
                >
                  {ok.length} OK
                  <ChevronDown aria-hidden="true" className={cn("h-4 w-4 text-muted-foreground transition-transform", showOk && "rotate-180")} />
                </button>
                {showOk && (
                  <div className="mt-3 space-y-4">
                    {kitSections(ok).map((s) => (
                      <div key={s.key}>
                        <h4 className="mb-1 text-xs font-medium text-muted-foreground">{s.name}</h4>
                        <ul className="text-sm">
                          {s.shelves.flatMap((shelf) => shelf.items).map((i) => (
                            <li key={i.id} className="py-0.5">{i.name}{i.quantity > 1 && <span className="text-muted-foreground"> × {i.quantity}</span>}</li>
                          ))}
                        </ul>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            )}
          </>
        )}
      </DialogBody>
    </>
  );
}
