import { useEffect, useRef, useState, type ReactNode } from "react";
import { useParams, Link } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Check, CheckCircle2, ClipboardList, Clock, Loader2, Plus, Printer, Trash2 } from "lucide-react";
import backend from "@/lib/backend";
import type { quarterly_report } from "@/client";
import { didntLoad, useRefusal } from "@/lib/loads";
import { useIsCrewCommander } from "@/lib/rbac";
import { fyQuarter, type QuarterNo } from "@/lib/quarters";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/use-toast";
import { useConfirm } from "@/components/ConfirmBox";
import { DidntLoad } from "@/components/DidntLoad";
import { EmptyState } from "@/components/EmptyState";
import { PageHeader } from "@/components/PageHeader";

// One quarter's checklist: tick what was met, say why something wasn't, add
// what the Station Commander set, then print it. Everything saves as you go.

type Report = quarterly_report.QuarterlyReport;
type Target = quarterly_report.QuarterlyReportItem;
type Action = quarterly_report.QuarterlyReportCustomItem;
type TargetChange = Parameters<typeof backend.quarterly_report.updateItem>[2];
type ActionChange = Parameters<typeof backend.quarterly_report.updateCustomItem>[2];

/** Sends a change and says whether it was saved. */
type Save<T> = (change: T) => Promise<boolean>;

/**
 * What a box says while it's typed in. It saves on leaving the box, or the page,
 * and only if it changed. What was typed stays in the box until it's saved, so a
 * lost connection doesn't lose it.
 */
function useSavedOnLeaving(saved: string, save: Save<string>) {
  const [typed, setTyped] = useState<string | null>(null);
  const now = useRef({ typed, saved, save });
  now.current = { typed, saved, save };
  const saveIt = () => {
    const { typed, saved, save } = now.current;
    if (typed === null || typed === saved) return;
    void save(typed).then((ok) => { if (ok) setTyped((t) => (t === typed ? null : t)); });
  };
  useEffect(() => saveIt, []); // eslint-disable-line react-hooks/exhaustive-deps
  return { value: typed ?? saved, onChange: (e: { target: { value: string } }) => setTyped(e.target.value), onBlur: saveIt };
}

/** What `change` is about to replace, to put back if it doesn't save. */
const heldBefore = <T extends object>(was: T, change: Partial<T>) =>
  Object.fromEntries(Object.keys(change).map((k) => [k, was[k as keyof T]])) as Partial<T>;

/** Met or not, for someone who can't change it. */
function MetMark({ met }: { met: boolean }) {
  return (
    <span className={cn("grid size-5 shrink-0 place-items-center rounded-md border", met ? "border-emerald-600 bg-emerald-600 text-white" : "border-border-strong")}>
      {met && <Check className="h-3.5 w-3.5" strokeWidth={3} aria-hidden="true" />}
      <span className="sr-only">{met ? "Met" : "Not met"}</span>
    </span>
  );
}

/** A line of the checklist: the tick, what it is, its target, and why it wasn't met. */
function Row({ tick, what, target, children }: { tick: ReactNode; what: ReactNode; target: ReactNode; children?: ReactNode }) {
  return (
    <li className="flex gap-3.5 px-4 py-3.5 sm:px-5">
      <span className="flex h-6 shrink-0 items-center">{tick}</span>
      <div className="min-w-0 flex-1">
        <div className="sm:flex sm:items-start sm:gap-6">
          <div className="min-w-0 flex-1">{what}</div>
          <div className="mt-2.5 sm:mt-0 sm:w-44 sm:shrink-0">{target}</div>
        </div>
        {children}
      </div>
    </li>
  );
}

/** Why a target wasn't met. Out of the way until there's something to say. */
function Reason({ saved, onSave, open }: { saved: string; onSave: Save<string>; open: boolean }) {
  const box = useSavedOnLeaving(saved, onSave);
  return (
    <Field label="Why it wasn't met" className="mt-3">
      <Textarea {...box} rows={2} autoFocus={open} />
    </Field>
  );
}

function TargetRow({ item, canChange, onChange }: { item: Target; canChange: boolean; onChange: Save<TargetChange> }) {
  const [asked, setAsked] = useState(false);
  const target = useSavedOnLeaving(item.target_text, (target_text) => onChange({ target_text }));
  const id = `target-${item.id}`;
  const reason = item.rationale ?? "";
  const kind = (
    <span className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
      <span className="font-mono">{item.kpi_code}</span>
      <span className="inline-flex items-center gap-1.5">
        {/* The colour this group has on the paper form. */}
        <span aria-hidden="true" className="size-2.5 rounded-[3px]" style={{ backgroundColor: `#${item.row_color}` }} />
        {item.category}
      </span>
      {canChange && !item.met && !reason && !asked && (
        <button type="button" onClick={() => setAsked(true)} className="tap rounded-md font-medium text-foreground underline-offset-4 hover:underline">
          Say why not
        </button>
      )}
    </span>
  );

  if (!canChange) {
    return (
      <Row
        tick={<MetMark met={item.met} />}
        what={<><p className="text-pretty text-sm font-medium leading-6">{item.description}</p>{kind}</>}
        target={<p className="text-sm leading-6"><span className="text-muted-foreground sm:sr-only">Target: </span>{item.target_text}</p>}
      >
        {!item.met && reason && <p className="mt-2 whitespace-pre-wrap text-sm text-muted-foreground">{reason}</p>}
      </Row>
    );
  }

  return (
    <Row
      // web-design-ok: tiny-target: the words beside it tick it too, and it's 44px to hit on a phone
      tick={<Checkbox id={id} className="size-5" checked={item.met} onCheckedChange={(met) => onChange({ met: met === true })} />}
      what={<><label htmlFor={id} className="block cursor-pointer text-pretty text-sm font-medium leading-6">{item.description}</label>{kind}</>}
      target={(
        <span className="flex items-center gap-3">
          <span aria-hidden="true" className="text-xs text-muted-foreground sm:hidden">Target</span>
          <Input {...target} aria-label={`Target for ${item.kpi_code}`} autoComplete="off" />
        </span>
      )}
    >
      {!item.met && (asked || reason) && <Reason saved={reason} onSave={(rationale) => onChange({ rationale })} open={asked} />}
    </Row>
  );
}

function ActionRow({
  item, canChange, isNew, deleting, onChange, onDelete,
}: {
  item: Action;
  canChange: boolean;
  isNew: boolean;
  deleting: boolean;
  onChange: Save<ActionChange>;
  onDelete: () => void;
}) {
  const [asked, setAsked] = useState(false);
  const what = useSavedOnLeaving(item.description, (description) => onChange({ description }));
  const target = useSavedOnLeaving(item.target_text ?? "", (target_text) => onChange({ target_text }));
  const reason = item.rationale ?? "";
  const name = item.description || "this action";

  if (!canChange) {
    return (
      <Row
        tick={<MetMark met={item.met} />}
        what={<p className="text-pretty text-sm font-medium leading-6">{item.description || "Nothing written yet"}</p>}
        target={item.target_text && <p className="text-sm leading-6"><span className="text-muted-foreground sm:sr-only">Target: </span>{item.target_text}</p>}
      >
        {!item.met && reason && <p className="mt-2 whitespace-pre-wrap text-sm text-muted-foreground">{reason}</p>}
      </Row>
    );
  }

  return (
    <Row
      // web-design-ok: tiny-target: nothing else within 14px of it, and it's 44px to hit on a phone
      tick={<Checkbox className="size-5 sm:mt-3" checked={item.met} onCheckedChange={(met) => onChange({ met: met === true })} aria-label={`Met: ${name}`} />}
      what={(
        <>
          <Input {...what} autoFocus={isNew} aria-label="What was set" placeholder="e.g. Driving licence checks" autoComplete="off" />
          {!item.met && !reason && !asked && (
            <button type="button" onClick={() => setAsked(true)} className="tap mt-1.5 rounded-md text-xs font-medium underline-offset-4 hover:underline">
              Say why not
            </button>
          )}
        </>
      )}
      target={(
        <span className="flex items-center gap-3 sm:gap-1">
          <span aria-hidden="true" className="text-xs text-muted-foreground sm:hidden">Target</span>
          <Input {...target} aria-label={`Target for ${name}`} autoComplete="off" />
          <Button type="button" variant="ghost" size="icon" className="shrink-0 text-muted-foreground sm:-mr-2" aria-label={`Delete ${name}`} onClick={onDelete} disabled={deleting}>
            {deleting ? <Loader2 className="animate-spin" /> : <Trash2 />}
          </Button>
        </span>
      )}
    >
      {!item.met && (asked || reason) && <Reason saved={reason} onSave={(rationale) => onChange({ rationale })} open={asked} />}
    </Row>
  );
}

const CARD = "overflow-hidden rounded-2xl border border-border/70 bg-card shadow-card";

/** The column names, once there's room for columns. */
const Columns = ({ first }: { first: string }) => (
  <div aria-hidden="true" className="hidden gap-6 border-y border-border/60 bg-muted/50 px-5 py-1.5 text-xs font-medium text-muted-foreground sm:flex">
    <span className="flex-1">{first}</span>
    <span className="w-44">Target</span>
  </div>
);

export default function QuarterlyReportPage() {
  const reportId = Number(useParams<{ id: string }>().id);
  const { toast } = useToast();
  const confirm = useConfirm();
  const queryClient = useQueryClient();
  const canChange = useIsCrewCommander();
  const [added, setAdded] = useState<number | null>(null);

  const key = ["quarterly-report", reportId];
  const reportQ = useQuery({
    queryKey: key,
    queryFn: async () => backend.quarterly_report.get(reportId),
    enabled: !!reportId,
  });
  const gone = !!useRefusal(reportQ) || !reportId;
  const report = reportQ.data?.report;

  // A change shows at once and is sent behind it, one after another. If it
  // doesn't save, the page says so and puts that one thing back.
  const put = (to: (r: Report) => Report) => queryClient.setQueryData<typeof reportQ.data>(key, (was) => was && { ...was, report: to(was.report) });
  const listChanged = () => queryClient.invalidateQueries({ queryKey: ["quarterly-reports"] });
  const change = useMutation({
    scope: { id: `quarterly-report-${reportId}` },
    mutationFn: (c: { to: (r: Report) => Report; back: (r: Report) => Report; send: () => Promise<unknown>; done?: string }) => c.send(),
    onMutate: async (c) => {
      await queryClient.cancelQueries({ queryKey: key });
      put(c.to);
    },
    onSuccess: (_, c) => {
      if (c.done) toast({ title: c.done });
      listChanged();
    },
    onError: (_, c) => {
      put(c.back);
      toast({ title: "That change wasn't saved", description: "Check your connection and try again.", variant: "destructive" });
    },
  });
  const save = (c: Parameters<typeof change.mutateAsync>[0]) => change.mutateAsync(c).then(() => true, () => false);

  const changeTarget = (item: Target, to: TargetChange) => {
    const set = (c: Partial<Target>) => (r: Report) => ({ ...r, items: r.items.map((i) => (i.id === item.id ? { ...i, ...c } : i)) });
    return save({ to: set(to), back: set(heldBefore(item, to)), send: () => backend.quarterly_report.updateItem(reportId, item.id, to) });
  };
  const changeAction = (item: Action, to: ActionChange) => {
    const set = (c: Partial<Action>) => (r: Report) => ({ ...r, custom_items: r.custom_items.map((i) => (i.id === item.id ? { ...i, ...c } : i)) });
    return save({ to: set(to), back: set(heldBefore(item, to)), send: () => backend.quarterly_report.updateCustomItem(reportId, item.id, to) });
  };
  const changeReport = (was: Report, to: { notes?: string; status?: Report["status"] }, done?: string) => save({
    to: (r) => ({ ...r, ...to }),
    back: (r) => ({ ...r, ...heldBefore(was, to) }),
    send: () => backend.quarterly_report.updateReport(reportId, to),
    done,
  });

  const add = useMutation({
    mutationFn: () => backend.quarterly_report.addCustomItem(reportId, { description: "", target_text: "" }),
    onSuccess: (r) => {
      setAdded(r.item.id);
      put((was) => ({ ...was, custom_items: [...was.custom_items, r.item] }));
      listChanged();
    },
    onError: () => toast({ title: "It wasn't added", description: "Check your connection and try again.", variant: "destructive" }),
  });

  const remove = useMutation({
    mutationFn: (id: number) => backend.quarterly_report.deleteCustomItem(reportId, id),
    onSuccess: (_, id) => {
      put((was) => ({ ...was, custom_items: was.custom_items.filter((i) => i.id !== id) }));
      listChanged();
    },
    onError: () => toast({ title: "It wasn't deleted", description: "Check your connection and try again.", variant: "destructive" }),
  });
  const deleteAction = async (item: Action) => {
    const empty = !item.description && !item.target_text && !item.rationale;
    if (!empty && !(await confirm({ title: `Delete “${item.description || "this action"}”?`, body: "It comes off the report. It can't be brought back.", yes: "Delete" }))) return;
    remove.mutate(item.id);
  };

  if (gone || didntLoad(reportQ)) {
    return (
      <div className="space-y-6">
        <PageHeader title="Quarterly report" back={{ to: "/reports", label: "Reports" }} />
        {gone
          ? <EmptyState icon={ClipboardList} title="There's no report here" description="It may have been deleted." />
          : <DidntLoad what="The report" of={reportQ} variant="card" />}
      </div>
    );
  }

  if (!report) {
    return (
      <div className="space-y-6" aria-busy="true" aria-label="Loading the report">
        <Skeleton className="h-16 w-full max-w-md" />
        <Skeleton className="h-20 w-full rounded-2xl" />
        <Skeleton className="h-96 w-full rounded-2xl" />
      </div>
    );
  }

  const period = fyQuarter(report.financial_year, report.quarter as QuarterNo);
  const all = [...report.items, ...report.custom_items];
  const met = all.filter((i) => i.met).length;
  const sent = report.status === "submitted";

  return (
    <div className="space-y-6">
      <PageHeader
        title={`${report.watch} Watch, ${period.label}`}
        back={{ to: "/reports", label: "Reports" }}
        aside={(
          <Badge variant={sent ? "success" : "warning"}>
            {sent ? <CheckCircle2 /> : <Clock />}
            {sent ? "Submitted" : "Draft"}
          </Badge>
        )}
        actions={(
          <Button variant="outline" asChild>
            <Link to={`/reports/quarterly/${reportId}/print`}><Printer />Print or save as PDF</Link>
          </Button>
        )}
      >
        {period.months}, {report.station_name}. Watch commander: {report.watch_commander_name}.
      </PageHeader>

      <section className="rounded-2xl border border-border/70 bg-card p-4 shadow-card sm:p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2 className="text-sm font-semibold">{met} of {all.length} met</h2>
          {canChange && <p className="text-[13px] text-muted-foreground">Everything saves as you go.</p>}
        </div>
        <Progress className="mt-3" value={all.length ? (met / all.length) * 100 : 0} aria-label={`${met} of ${all.length} met`} />
      </section>

      <section className={CARD}>
        <div className="px-4 py-4 sm:px-5">
          <h2 className="text-sm font-semibold">Watch based quarterly checklist</h2>
          <p className="mt-0.5 text-[13px] text-muted-foreground">City of Glasgow LSO area performance{canChange && ". Tick what was met"}.</p>
        </div>
        <Columns first="What's measured" />
        <ul className="divide-y divide-border/60 max-sm:border-t max-sm:border-border/60">
          {report.items.map((item) => (
            <TargetRow key={item.id} item={item} canChange={canChange} onChange={(to) => changeTarget(item, to)} />
          ))}
        </ul>
      </section>

      <section className={CARD}>
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-5">
          <div className="min-w-0 flex-[1_1_12rem]">
            <h2 className="text-sm font-semibold">Other actions</h2>
            <p className="mt-0.5 text-[13px] text-muted-foreground">Set by the station commander, such as CybSafe modules or driving licence checks.</p>
          </div>
          {canChange && (
            <Button size="sm" variant="outline" onClick={() => add.mutate()} disabled={add.isPending}>
              {add.isPending ? <Loader2 className="animate-spin" /> : <Plus />}Add an action
            </Button>
          )}
        </div>
        {report.custom_items.length === 0 ? (
          <p className="border-t border-border/60 px-4 py-4 text-sm text-muted-foreground sm:px-5">None this quarter.</p>
        ) : (
          <>
            <Columns first="What was set" />
            <ul className="divide-y divide-border/60 max-sm:border-t max-sm:border-border/60">
              {report.custom_items.map((item) => (
                <ActionRow
                  key={item.id}
                  item={item}
                  canChange={canChange}
                  isNew={item.id === added}
                  deleting={remove.isPending && remove.variables === item.id}
                  onChange={(to) => changeAction(item, to)}
                  onDelete={() => deleteAction(item)}
                />
              ))}
            </ul>
          </>
        )}
      </section>

      <section className="rounded-2xl border border-border/70 bg-card p-4 shadow-card sm:p-5">
        {canChange
          ? <Notes saved={report.notes ?? ""} onSave={(notes) => changeReport(report, { notes })} />
          : (
            <>
              <h2 className="text-sm font-semibold">Notes</h2>
              <p className="mt-2 whitespace-pre-wrap text-sm text-muted-foreground">{report.notes || "None."}</p>
            </>
          )}
      </section>

      {canChange && (
        <section className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 rounded-2xl border border-border/70 bg-card p-4 shadow-card sm:p-5">
          <div className="min-w-0 flex-[1_1_14rem]">
            <h2 className="text-sm font-semibold">{sent ? "Marked as submitted" : "Finished?"}</h2>
            <p className="mt-0.5 text-[13px] text-muted-foreground">
              {sent ? "You can still change anything above." : "Marking it only changes the list here. To hand it in, print it or save it as a PDF."}
            </p>
          </div>
          {sent
            ? <Button variant="outline" className="max-sm:w-full" onClick={() => changeReport(report, { status: "draft" }, "Back to a draft")}>Back to a draft</Button>
            : <Button className="max-sm:w-full" onClick={() => changeReport(report, { status: "submitted" }, "Marked as submitted")}>Mark as submitted</Button>}
        </section>
      )}
    </div>
  );
}

function Notes({ saved, onSave }: { saved: string; onSave: Save<string> }) {
  const box = useSavedOnLeaving(saved, onSave);
  return (
    <Field label="Notes" hint="They go at the end of the printed form.">
      <Textarea {...box} rows={4} />
    </Field>
  );
}
