import { useState, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { invalidateTargetViews } from "@/lib/targetsCache";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/use-toast";
import { useConfirm } from "@/components/ConfirmBox";
import { DidntLoad } from "@/components/DidntLoad";
import { useAuth } from "@/App";
import backend from "@/lib/backend";
import {
  Home, Droplets, Building2, Shield, HeartPulse, CalendarPlus,
  ChevronRight, Loader2, Trash2, type LucideIcon,
} from "lucide-react";
import { format } from "date-fns";
import { refreshCalendar } from "@/lib/calendarQueries";
import { didntLoad } from "@/lib/loads";
import { cn } from "@/lib/utils";

// ── Year / quarter helpers ────────────────────────────────────────────────────

/** Financial year (April-start) — used for HFSV / hydrant / community activity_records. */
function currentFinancialYear(): number {
  const now = new Date();
  return now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
}

/** Financial quarter (1=Apr–Jun, 2=Jul–Sep, 3=Oct–Dec, 4=Jan–Mar). */
function currentFinancialQuarter(): number {
  const m = new Date().getMonth();
  return Math.floor(((m - 3 + 12) % 12) / 3) + 1;
}

/** Calendar year — used for inspection_assignments (multistory / OI / care home). */
function currentCalendarYear(): number {
  return new Date().getFullYear();
}

/** Calendar quarter (1=Jan–Mar, 2=Apr–Jun, 3=Jul–Sep, 4=Oct–Dec). */
function currentCalendarQuarter(): number {
  return Math.ceil((new Date().getMonth() + 1) / 3);
}

// ── Types ─────────────────────────────────────────────────────────────────────
type TemplateType = "hfsv" | "hydrant" | "multistory" | "operational" | "care_home" | "activity";

interface Template {
  type: TemplateType;
  /** Its name here, and the start of the calendar entry's title. */
  label: string;
  /** One line under it on the list. */
  about: string;
  icon: LucideIcon;
  tile: string;
  eventColor: string;
}

/** Minimal shape of an existing CalendarEvent passed in for editing. */
export interface ExistingInspectionEvent {
  id: number;
  title: string;
  source_type?: string | null;
  source_id?: number | null;
  location?: string | null;
  start_time: string; // ISO
  end_time: string;   // ISO
  calendar_visibility: string;
  color?: string | null;
}

// web-design-palette: each event type's calendar colour
const TEMPLATES: Template[] = [
  { type: "hfsv",        label: "HFSV",                   about: "A home fire safety visit, on the next free slot",      icon: Home,         tile: "bg-orange-500/10 text-orange-700 dark:text-orange-400", eventColor: "#f97316" },
  { type: "hydrant",     label: "Hydrant inspection",     about: "From your watch's hydrant list",                       icon: Droplets,     tile: "bg-blue-500/10 text-blue-700 dark:text-blue-400",       eventColor: "#3b82f6" },
  { type: "multistory",  label: "Multi-storey inspection", about: "A high-rise that's due this quarter",                 icon: Building2,    tile: "bg-purple-500/10 text-purple-700 dark:text-purple-400", eventColor: "#8b5cf6" },
  { type: "operational", label: "Operational inspection", about: "An OI, including care home OIs and other risk premises", icon: Shield,     tile: "bg-indigo-500/10 text-indigo-700 dark:text-indigo-400", eventColor: "#6366f1" },
  { type: "care_home",   label: "Care home validation",   about: "The yearly validation, separate from an OI",           icon: HeartPulse,   tile: "bg-teal-500/10 text-teal-700 dark:text-teal-400",       eventColor: "#14b8a6" },
  { type: "activity",    label: "Something else",         about: "Any other job, with your own title",                   icon: CalendarPlus, tile: "bg-muted text-muted-foreground",                         eventColor: "#6b7280" },
];

function KindIcon({ kind }: { kind: Template }) {
  return <span aria-hidden="true" className={cn("grid size-9 shrink-0 place-items-center rounded-lg", kind.tile)}><kind.icon className="size-4" /></span>;
}

/** The slot or place this is booked against: a fact, not something to fill in. */
function Linked({ title, children }: { title: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="rounded-xl bg-muted px-3.5 py-3">
      <p className="text-sm font-medium">{title}</p>
      {children && <p className="mt-0.5 text-[13px] leading-snug text-muted-foreground">{children}</p>}
    </div>
  );
}

interface Props {
  open: boolean;
  onClose: () => void;
  defaultDate?: Date;
  /** When provided, the modal opens in edit mode for this existing event. */
  editingEvent?: ExistingInspectionEvent | null;
}

export default function InspectionEventModal({ open, onClose, defaultDate, editingEvent }: Props) {
  const { user } = useAuth();
  const { toast } = useToast();
  const confirm = useConfirm();
  const queryClient = useQueryClient();
  const watch = user?.watch_unit ?? "";
  // HFSV / hydrant / community use financial year + financial quarter (April-based)
  const fy = currentFinancialYear();
  const fq = currentFinancialQuarter();
  // inspection_assignments (multistory / OI / care_home) use calendar year + calendar quarter
  const calYear = currentCalendarYear();
  const calQuarter = currentCalendarQuarter();

  const isEditing = !!editingEvent;
  const savedVisibility = editingEvent?.calendar_visibility === "station" ? "station" : "watch";

  const [step, setStep] = useState<1 | 2>(1);
  const [template, setTemplate] = useState<Template | null>(null);

  // Step 2 form state
  const [selectedAssignmentId, setSelectedAssignmentId] = useState<number | null>(null);
  const [customTitle, setCustomTitle] = useState("");
  const [address, setAddress] = useState("");
  const [date, setDate] = useState(defaultDate ? format(defaultDate, "yyyy-MM-dd") : format(new Date(), "yyyy-MM-dd"));
  const [startTime, setStartTime] = useState("09:00");
  const [endTime, setEndTime] = useState("11:00");
  const [visibility, setVisibility] = useState<"watch" | "station">("watch");

  // ── Reset / pre-fill when opened ─────────────────────────────────────────
  useEffect(() => {
    if (!open) {
      // Full reset on close
      setStep(1);
      setTemplate(null);
      setSelectedAssignmentId(null);
      setCustomTitle("");
      setAddress("");
      setDate(defaultDate ? format(defaultDate, "yyyy-MM-dd") : format(new Date(), "yyyy-MM-dd"));
      setStartTime("09:00");
      setEndTime("11:00");
      setVisibility("watch");
      return;
    }

    if (editingEvent) {
      // Edit mode — pre-fill everything from the existing event
      const srcType = (editingEvent.source_type ?? "activity") as TemplateType;
      setTemplate(TEMPLATES.find((t) => t.type === srcType) ?? TEMPLATES[TEMPLATES.length - 1]);
      setStep(2); // skip template picker

      setAddress(editingEvent.location ?? "");

      const st = new Date(editingEvent.start_time);
      const et = new Date(editingEvent.end_time);
      setDate(format(st, "yyyy-MM-dd"));
      setStartTime(format(st, "HH:mm"));
      setEndTime(format(et, "HH:mm"));
      setVisibility(editingEvent.calendar_visibility === "station" ? "station" : "watch");
    }
  }, [open, editingEvent?.id]);

  // ── HFSV: query next available slot (create mode) — uses FINANCIAL year/quarter ─
  const hfsvQuery = useQuery({
    queryKey: ["hfsv-pending", watch, fy, fq],
    queryFn: async () => {
      const r = await backend.activity.list({ type: "hfsv", watch, financial_year: fy, quarter: fq });
      return r.items.filter((i) => !i.completed && !i.scheduled).sort((a, b) => (a.item_number ?? 999) - (b.item_number ?? 999));
    },
    enabled: open && template?.type === "hfsv" && !isEditing && !!watch,
  });

  // ── HFSV: query existing slot in edit mode ───────────────────────────────
  const hfsvEditQuery = useQuery({
    queryKey: ["hfsv-slot", editingEvent?.source_id],
    queryFn: async () => {
      const r = await backend.activity.list({ type: "hfsv", watch, financial_year: fy });
      return r.items.find((i) => i.id === editingEvent!.source_id) ?? null;
    },
    enabled: open && isEditing && template?.type === "hfsv" && !!editingEvent?.source_id && !!watch,
  });

  // Auto-fill address from HFSV slot (create mode only)
  const nextHfsv = !isEditing ? (hfsvQuery.data?.[0] ?? null) : null;
  useEffect(() => {
    if (!isEditing && template?.type === "hfsv" && nextHfsv) {
      setSelectedAssignmentId(nextHfsv.id);
      if (nextHfsv.address) setAddress(nextHfsv.address);
    }
  }, [template?.type, nextHfsv?.id]);

  // ── Inspection assignments (create mode) ─────────────────────────────────
  // Multi-storey: calendar year + quarter (Q1 = Jan–Mar). Annual items
  // (care homes, hydrants, operational): calendar year.
  const assignmentQuery = useQuery({
    queryKey: ["inspection-assignments-pending", template?.type, watch, calYear, calQuarter],
    queryFn: async () => {
      if (!template || template.type === "hfsv" || template.type === "activity") return { items: [] };
      const params = {
        plan_type: template.type as any,
        watch,
        status: "pending" as const,
        ...(template.type === "multistory" ? { year: calYear, quarter: calQuarter } : { year: calYear, quarter: 0 }),
      };
      const r = await backend.inspection_plans.listAssignments(params);
      return r;
    },
    enabled: open && !isEditing && !!template && template.type !== "hfsv" && template.type !== "activity" && !!watch,
  });

  const assignments = (assignmentQuery.data?.items ?? []) as any[];

  // Auto-fill address when assignment selected (create mode)
  useEffect(() => {
    if (!isEditing && selectedAssignmentId && assignments.length) {
      const a = assignments.find((x: any) => x.id === selectedAssignmentId);
      if (a) setAddress(a.label ?? "");
    }
  }, [selectedAssignmentId]);

  // ── Create mutation ──────────────────────────────────────────────────────
  const createMutation = useMutation({
    mutationFn: async () => {
      const t = template!;
      const startDt = new Date(`${date}T${startTime}:00`);
      const endDt   = new Date(`${date}T${endTime}:00`);

      const sourceType: string | null = t.type === "activity" ? null : t.type;
      let sourceId: number | null = selectedAssignmentId;

      let title = "";
      if (t.type === "hfsv") {
        title = nextHfsv
          ? `HFSV #${nextHfsv.item_number} — ${address || "Address TBC"}`
          : `HFSV — ${address || "Additional Visit"}`;
      } else if (t.type === "activity") {
        title = customTitle;
        sourceId = null;
      } else {
        const sel = selectedAssignmentId ? assignments.find((x: any) => x.id === selectedAssignmentId) : null;
        title = sel
          ? `${t.label} — ${sel.label ?? address}`
          : `${t.label} — ${address || "Additional"}`;
      }

      return backend.calendar.createInspectionEvent({
        source_type: sourceType as any,
        source_id: sourceId,
        title,
        location: address || undefined,
        start_time: startDt.toISOString() as any,
        end_time: endDt.toISOString() as any,
        calendar_visibility: visibility,
        watch,
        color: t.eventColor,
        assigned_by: user?.id ?? "",
        assigned_to: user?.id ?? "",
        due_date: startDt.toISOString() as any,
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["tasks"] });
      refreshCalendar(queryClient);
      toast({ title: "Added", description: "It's on the calendar and the task board." });
      onClose();
    },
    onError: (err: any) => toast({ title: "Couldn't add it", description: err?.message ?? String(err), variant: "destructive" }),
  });

  // ── Update mutation (edit mode) ──────────────────────────────────────────
  const updateMutation = useMutation({
    mutationFn: async () => {
      const startDt = new Date(`${date}T${startTime}:00`);
      const endDt   = new Date(`${date}T${endTime}:00`);

      // Rebuild title to include updated address for HFSV
      let newTitle: string | undefined;
      if (template?.type === "hfsv" && editingEvent) {
        const slotMatch = editingEvent.title.match(/^(HFSV #\d+)/);
        const prefix = slotMatch ? slotMatch[1] : "HFSV";
        newTitle = address ? `${prefix} — ${address}` : prefix;
      }

      // 1. Update the calendar event
      await backend.calendar.update(editingEvent!.id, {
        user_id: user?.id ?? "",
        updates: {
          ...(newTitle ? { title: newTitle } : {}),
          location: address || undefined,
          start_time: startDt.toISOString() as any,
          end_time: endDt.toISOString() as any,
          // Only when it's been switched: the rest of the entry stays as it was.
          ...(visibility !== savedVisibility ? { calendar_visibility: visibility } : {}),
        },
      });

      // 2. For HFSV: also update the linked activity_record address. Only WCs
      //    and CCs may change target records — for anyone else the event
      //    itself is saved and the slot's address is left alone.
      if (template?.type === "hfsv" && editingEvent?.source_id && address) {
        await backend.activity.update(editingEvent.source_id, { address }).catch(() => undefined);
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["tasks"] });
      refreshCalendar(queryClient);
      invalidateTargetViews(queryClient);
      toast({ title: "Saved" });
      onClose();
    },
    onError: (err: any) => toast({ title: "Couldn't save it", description: err?.message ?? String(err), variant: "destructive" }),
  });

  const deleteMutation = useMutation({
    mutationFn: async () => {
      await backend.calendar.deleteEvent(editingEvent!.id, { user_id: user?.id ?? "" });
    },
    onSuccess: () => {
      toast({ title: "Inspection deleted" });
      refreshCalendar(queryClient);
      queryClient.invalidateQueries({ queryKey: ["tasks"] });
      queryClient.invalidateQueries({ queryKey: ["hfsv-pending"] });
      onClose();
    },
    onError: (err: any) => toast({ title: "Couldn't delete it", description: err?.message ?? String(err), variant: "destructive" }),
  });

  const isPending = isEditing ? updateMutation.isPending : createMutation.isPending;

  // One date for both times, so it can't run past midnight.
  const endsFirst = !!startTime && !!endTime && endTime <= startTime;
  // Until the list is in there's no telling what this one is for, and with
  // nothing picked it goes on as an extra.
  const listQ = isEditing ? null : template?.type === "hfsv" ? hfsvQuery : template && template.type !== "activity" ? assignmentQuery : null;
  const listIn = !listQ || !watch || !!listQ.data;
  const canSubmit =
    !!template && !!date && !!startTime && !!endTime && !endsFirst && listIn &&
    (isEditing || template.type !== "activity" || customTitle.trim().length > 0);

  const quarter = `Q${fq} ${fy}/${String(fy + 1).slice(2)}`;
  const slotsLeft = hfsvQuery.data?.length ?? 0;
  const fromList = !!template && template.type !== "hfsv" && template.type !== "activity";

  const askDelete = async () => {
    if (await confirm({
      title: "Delete this inspection?",
      body: `It comes off the calendar, and its task goes too.${template?.type === "hfsv" ? " The HFSV slot is free to book again." : ""}`,
      yes: "Delete",
    })) deleteMutation.mutate();
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent pinned>
        <DialogHeader>
          <DialogTitle>{isEditing ? "Change this inspection" : step === 2 && template ? template.label : "Plan an inspection"}</DialogTitle>
          <DialogDescription>
            {isEditing ? "Move it, or put its address right." : "It goes on the calendar and the task board."}
          </DialogDescription>
        </DialogHeader>

        {/* Step 1: what kind (new ones only) */}
        {step === 1 && !isEditing && (
          <DialogBody className="px-2 py-2">
            <ul>
              {TEMPLATES.map((t) => (
                <li key={t.type}>
                  <button
                    type="button"
                    onClick={() => { setTemplate(t); setStep(2); }}
                    className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <KindIcon kind={t} />
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium">{t.label}</span>
                      <span className="block text-[13px] leading-snug text-muted-foreground">{t.about}</span>
                    </span>
                    <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          </DialogBody>
        )}

        {/* Step 2: where and when */}
        {step === 2 && template && (
          <>
            <DialogBody>
              {template.type === "hfsv" && (
                !isEditing && didntLoad(hfsvQuery) ? <DidntLoad what="Your HFSV slots" so="so it can't go on yet" of={hfsvQuery} />
                : (isEditing ? hfsvEditQuery.isLoading : hfsvQuery.isLoading) ? <Skeleton className="h-[62px] w-full rounded-xl" />
                : isEditing ? <Linked title={hfsvEditQuery.data?.item_number ? `HFSV #${hfsvEditQuery.data.item_number}` : "HFSV"} />
                : nextHfsv ? <Linked title={`HFSV #${nextHfsv.item_number}`}>The next free slot, one of {slotsLeft} left for {quarter}.</Linked>
                : <Linked title="No HFSV slots left">They're all done or booked for {quarter}. This goes on as an extra visit.</Linked>
              )}

              {isEditing && fromList && (
                <Linked title={editingEvent?.title}>The inspection itself stays as it is. You can change where it says and when it's on.</Linked>
              )}

              {!isEditing && fromList && (
                didntLoad(assignmentQuery) ? <DidntLoad what="Your list" so="so it can't go on yet" of={assignmentQuery} />
                : assignmentQuery.isLoading ? <Skeleton className="h-[62px] w-full rounded-xl" />
                : assignments.length === 0 ? <Linked title="None left on your list">They're all done or booked. This goes on as an extra one.</Linked>
                : (
                  <Field label="Which one?" optional hint="Leave it empty for one that isn't on your list.">
                    <Select value={selectedAssignmentId?.toString() ?? ""} onValueChange={(v) => setSelectedAssignmentId(Number(v))}>
                      <SelectTrigger><SelectValue placeholder="Pick from your list" /></SelectTrigger>
                      <SelectContent>
                        {assignments.map((a: any) => <SelectItem key={a.id} value={a.id.toString()}>{a.label}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </Field>
                )
              )}

              {!isEditing && template.type === "activity" && (
                <Field label="Title">
                  <Input value={customTitle} onChange={(e) => setCustomTitle(e.target.value)} placeholder="e.g. Community engagement, Ruchill Park" />
                </Field>
              )}

              {template.type !== "activity" && (
                <Field label="Address" optional hint={template.type === "hfsv" ? "Saved on the HFSV's own record too." : undefined}>
                  <Input value={address} onChange={(e) => setAddress(e.target.value)} placeholder="e.g. 42 Springburn Road, Glasgow" />
                </Field>
              )}

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1fr)]">
                <Field label="Date" className="col-span-2 sm:col-span-1">
                  <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
                </Field>
                <Field label="Starts"><Input type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} /></Field>
                <Field label="Ends"><Input type="time" aria-invalid={endsFirst || undefined} value={endTime} onChange={(e) => setEndTime(e.target.value)} /></Field>
                {endsFirst && <p role="alert" className="col-span-full -mt-1 text-[13px] text-destructive">The end has to be after the start.</p>}
              </div>

              <Field group label="Who sees it?">
                <Segmented value={visibility} onChange={setVisibility} options={[
                  { value: "watch", label: watch ? `${watch} Watch` : "Your watch" },
                  { value: "station", label: "Whole station" },
                ]} />
              </Field>
            </DialogBody>

            <DialogFooter>
              {isEditing ? (
                <>
                  <Button variant="destructive-ghost" className="sm:mr-auto" disabled={deleteMutation.isPending} onClick={askDelete}>
                    <Trash2 /> Delete
                  </Button>
                  <Button variant="outline" onClick={onClose}>Cancel</Button>
                </>
              ) : (
                <Button variant="outline" onClick={() => setStep(1)}>Back</Button>
              )}
              <Button disabled={!canSubmit || isPending} onClick={() => (isEditing ? updateMutation.mutate() : createMutation.mutate())}>
                {isPending && <Loader2 className="animate-spin" />}
                {isEditing ? (isPending ? "Saving…" : "Save changes") : isPending ? "Adding…" : "Add to calendar"}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
