import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, History, ListFilter, SearchX } from "lucide-react";
import backend from "@/lib/backend";
import { EmptyState } from "@/components/EmptyState";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { aboutWhat, dayHeading, DONE_CHOICES, everything, KIND_CHOICES, whatHappened } from "@/lib/activityWords";
import { cn } from "@/lib/utils";

const PAGE_SIZE = 50;
const ANY = "any";
const NO_FILTERS = { who: ANY, kind: ANY, done: ANY, from: "", to: "" };
const plural = (n: number, one: string, many: string) => `${n.toLocaleString("en-GB")} ${n === 1 ? one : many}`;
/** Midnight here at the start of a day, `add` days on. */
const midnight = (day: string, add = 0) => {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y, m - 1, d + add).toISOString();
};

/** Admin → Activity log: who did what, and when. A line opens to show everything it recorded. */
export function ActivityLog() {
  const [filters, setFilters] = useState(NO_FILTERS);
  const [page, setPage] = useState(0);
  const [showFilters, setShowFilters] = useState(false); // on a phone; a computer always shows them
  const [openLine, setOpenLine] = useState<number | null>(null);
  const set = (part: Partial<typeof NO_FILTERS>) => { setFilters((f) => ({ ...f, ...part })); setPage(0); };
  const { who, kind, done, from, to } = filters;
  const filtering = [who !== ANY, kind !== ANY, done !== ANY, !!from, !!to].filter(Boolean).length;

  const { data: people = [] } = useQuery({
    queryKey: ["admin-users"],
    queryFn: async () => (await backend.admin.listUsers()).users,
  });
  const names = useMemo(() => new Map(people.map((p) => [p.id, p.name])), [people]);
  const nameOf = (id: string) => names.get(id);

  const { data, isLoading, isError, isFetching, refetch } = useQuery({
    queryKey: ["activity-log", filters, page],
    queryFn: () => backend.admin.getActivityLog({
      limit: PAGE_SIZE,
      offset: page * PAGE_SIZE,
      user_id: who === ANY ? undefined : who,
      entity_type: kind === ANY ? undefined : kind,
      action: done === ANY ? undefined : done,
      start_date: from ? midnight(from) : undefined,
      end_date: to ? midnight(to, 1) : undefined, // the whole of the last day
    }),
    placeholderData: (prev) => prev,
  });
  const total = data?.total ?? 0;
  const logs = data?.logs ?? [];
  const last = Math.min((page + 1) * PAGE_SIZE, total);

  // Newest first, a heading for each day.
  const days: { heading: string; lines: typeof logs }[] = [];
  for (const log of logs) {
    const heading = dayHeading(log.timestamp as unknown as string);
    if (days[days.length - 1]?.heading !== heading) days.push({ heading, lines: [] });
    days[days.length - 1].lines.push(log);
  }

  return (
    <section className="overflow-hidden rounded-2xl border border-border/70 bg-card shadow-card">
      <header className="flex items-center justify-between gap-3 px-4 py-4 sm:px-5">
        <div>
          <h2 className="text-sm font-semibold">Who did what, newest first</h2>
          <p className="mt-0.5 text-xs text-muted-foreground" aria-live="polite">
            {isLoading ? "Loading…" : filtering ? `${plural(total, "line matches", "lines match")}` : plural(total, "line", "lines")}
          </p>
        </div>
        <div className="flex gap-2">
          {filtering > 0 && <Button variant="ghost" onClick={() => { setFilters(NO_FILTERS); setPage(0); }}>Clear</Button>}
          <Button variant="outline" className="md:hidden" aria-expanded={showFilters} onClick={() => setShowFilters((s) => !s)}>
            <ListFilter />Filter{filtering > 0 && ` (${filtering})`}
          </Button>
        </div>
      </header>

      <div className={cn("grid grid-cols-2 gap-3 border-t border-border/60 px-4 py-4 sm:px-5 md:grid-cols-3 lg:grid-cols-[1.2fr_1.2fr_1fr_1fr_1fr]", !showFilters && "max-md:hidden")}>
        <Field label="Who" className="max-md:col-span-2">
          <Select value={who} onValueChange={(v) => set({ who: v })}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={ANY}>Anyone</SelectItem>
              {people.map((p) => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}
            </SelectContent>
          </Select>
        </Field>
        <Field label="About" className="max-md:col-span-2">
          <Select value={kind} onValueChange={(v) => set({ kind: v })}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={ANY}>Anything</SelectItem>
              {KIND_CHOICES.map((k) => <SelectItem key={k.value} value={k.value}>{k.label}</SelectItem>)}
            </SelectContent>
          </Select>
        </Field>
        <Field label="What was done" className="max-md:col-span-2">
          <Select value={done} onValueChange={(v) => set({ done: v })}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={ANY}>Anything</SelectItem>
              {DONE_CHOICES.map((k) => <SelectItem key={k.value} value={k.value}>{k.label}</SelectItem>)}
            </SelectContent>
          </Select>
        </Field>
        <Field label="From" className="max-[359px]:col-span-2"><Input type="date" value={from} max={to || undefined} onChange={(e) => set({ from: e.target.value })} /></Field>
        <Field label="To" className="max-[359px]:col-span-2"><Input type="date" value={to} min={from || undefined} onChange={(e) => set({ to: e.target.value })} /></Field>
      </div>

      {isLoading ? (
        <div className="space-y-2 border-t border-border/60 p-4">
          {[...Array(10)].map((_, i) => <Skeleton key={i} className="h-10 w-full" />)}
        </div>
      ) : isError ? (
        <div className="border-t border-border/60 px-4 py-8 text-center text-sm text-muted-foreground">
          The log didn't load. <button type="button" className="tap font-medium text-brand hover:underline" onClick={() => refetch()}>Try again</button>
        </div>
      ) : logs.length === 0 ? (
        <EmptyState
          variant="plain"
          icon={filtering ? SearchX : History}
          title={filtering ? "Nothing matches" : "Nothing recorded yet"}
          description={filtering ? "Try fewer filters or other dates." : undefined}
          className="border-t border-border/60"
        />
      ) : (
        <div className={cn("transition-opacity", isFetching && "opacity-60")}>
          {days.map((day) => (
            <div key={day.heading}>
              <h3 className="border-y border-border/60 bg-muted/50 px-4 py-1.5 text-xs font-medium text-muted-foreground sm:px-5">{day.heading}</h3>
              <ul className="divide-y divide-border/60">
                {day.lines.map((log) => {
                  const open = openLine === log.id;
                  const about = aboutWhat(log, nameOf);
                  const more = open ? everything(log.details, nameOf) : [];
                  const by = log.user_name || (log.user_id ? "Someone no longer here" : "The hub");
                  return (
                    <li key={log.id}>
                      <button
                        type="button"
                        aria-expanded={open}
                        onClick={() => setOpenLine(open ? null : log.id)}
                        className="grid w-full grid-cols-[3rem_minmax(0,1fr)_1rem] items-baseline gap-x-3 px-4 py-2.5 text-left transition-colors hover:bg-muted/40 focus-visible:outline-offset-[-2px] sm:px-5 md:grid-cols-[3rem_minmax(0,1fr)_12rem_1rem]"
                      >
                        <span className="font-mono text-xs tabular-nums text-muted-foreground">
                          {new Date(log.timestamp).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}
                        </span>
                        <span className="min-w-0 text-sm">
                          <span className="font-medium">{whatHappened(log)}</span>
                          {about && <span className={cn("block text-[13px] text-muted-foreground", !open && "truncate")}>{about}</span>}
                          <span className="block text-xs text-muted-foreground md:hidden">{by}</span>
                        </span>
                        <span className="truncate text-sm text-muted-foreground max-md:hidden">{by}</span>
                        <ChevronDown aria-hidden="true" className={cn("h-4 w-4 self-center text-muted-foreground transition-transform", open && "rotate-180")} />
                      </button>
                      {open && (
                        <dl className="grid grid-cols-[minmax(6rem,auto)_minmax(0,1fr)] gap-x-4 gap-y-1 pb-4 pl-4 pr-4 text-[13px] sm:pl-5 sm:pr-5 md:pl-20">
                          {more.map((line) => (
                            <div key={line.name} className="contents">
                              <dt className="text-muted-foreground">{line.name}</dt>
                              <dd className="min-w-0 break-words">{line.value}</dd>
                            </div>
                          ))}
                          <dt className="text-muted-foreground">In the log as</dt>
                          <dd className="min-w-0 break-words font-mono text-xs leading-5">{log.action}{log.entity_id ? `, ${log.entity_type} ${log.entity_id}` : ""}</dd>
                        </dl>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      )}

      {total > PAGE_SIZE && (
        <footer className="flex items-center justify-between gap-3 border-t border-border/60 px-4 py-3 text-sm text-muted-foreground sm:px-5">
          <span className="tabular-nums">{(page * PAGE_SIZE + 1).toLocaleString("en-GB")} to {last.toLocaleString("en-GB")} of {total.toLocaleString("en-GB")}</span>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" disabled={page === 0 || isFetching} onClick={() => setPage((p) => p - 1)}>Newer</Button>
            <Button variant="outline" size="sm" disabled={last >= total || isFetching} onClick={() => setPage((p) => p + 1)}>Older</Button>
          </div>
        </footer>
      )}
    </section>
  );
}
