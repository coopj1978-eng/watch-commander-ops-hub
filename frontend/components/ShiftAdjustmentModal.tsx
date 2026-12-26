import { useState, useEffect } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/App";
import { useUserRole } from "@/lib/rbac";
import backend from "@/lib/backend";
import { useToast } from "@/components/ui/use-toast";
import { useConfirm } from "@/components/ConfirmBox";
import {
  Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { HoursInput } from "@/components/ui/hours-input";
import { HoursMinutesInput } from "@/components/ui/hours-minutes-input";
import { Input } from "@/components/ui/input";
import { DAY_NIGHT, Segmented } from "@/components/ui/segmented";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { DidntLoad } from "@/components/DidntLoad";
import { WATCHES, WatchPerson, useWatchRoster } from "@/components/WatchPerson";
import { Loader2, Pencil, Trash2 } from "lucide-react";
import { hoursText, monthName, monthOf, overtimeIn } from "@/lib/overtime";
import type { shift_adjustments } from "@/client";
import { localTodayIso } from "@/lib/absences";
import { refreshBookings } from "@/lib/calendarQueries";
import { didntLoad } from "@/lib/loads";
import { rotaDayNight } from "@/lib/shiftRota";
import { SHIFT_TYPES, type ShiftType } from "@/lib/shiftTypes";
import { toilAfter } from "@/lib/toil";
import { cn } from "@/lib/utils";
import { asBooking, EXTRA_NAME, pickShift, shiftsDue } from "~backend/lib/extraShifts";
import { hoursWords } from "~backend/lib/hoursMinutes";
import { addDaysIso, shiftLength } from "~backend/lib/shiftHours";
import { shiftSlot, watchForSlot } from "~backend/lib/shiftRota";
import { TOIL_MIN_HOURS } from "~backend/lib/toil";
import { NewRequestDialog } from "@/components/requests/NewRequestDialog";

/** What can be logged, in the two groups the watch thinks in. */
const GROUPS: { title: string; kinds: ShiftType[] }[] = [
  { title: "Off a shift", kinds: ["flexi", "h4h", "toil", "training"] },
  { title: "Extra shifts", kinds: ["flexi_payback", "orange_day", "overtime"] },
];

/** A kind's icon on its own colour, beside its name. */
function KindIcon({ kind }: { kind: ShiftType }) {
  const { icon: Icon, tile } = SHIFT_TYPES[kind];
  return <span aria-hidden="true" className={cn("grid size-9 shrink-0 place-items-center rounded-lg", tile)}><Icon className="size-4" /></span>;
}

/** A plain fact about what's being logged; amber when it needs a second look. */
function Note({ warn = false, children, ...props }: { warn?: boolean } & React.ComponentProps<"p">) {
  return (
    <p className={cn("rounded-lg px-3 py-2.5 text-[13px] leading-snug", warn ? "bg-amber-500/10 text-warning" : "bg-muted text-muted-foreground")} {...props}>
      {children}
    </p>
  );
}

interface Props {
  open: boolean;
  onClose: () => void;
  defaultDate?: Date;
  /** Open straight into editing this adjustment (e.g. from a profile, which
   *  may be someone else's). The modal closes once it's saved or cancelled. */
  editAdjustment?: shift_adjustments.ShiftAdjustment | null;
}

export default function ShiftAdjustmentModal({ open, onClose, defaultDate, editAdjustment }: Props) {
  const { user } = useAuth();
  const userRole = useUserRole();
  const isManager = ["WC", "CC"].includes(userRole);
  const { toast } = useToast();
  const confirm = useConfirm();
  const queryClient = useQueryClient();

  const today = localTodayIso(defaultDate);

  const [type, setType] = useState<ShiftType | null>(null);
  // Flexi and Head for Head have their own form (it keeps a record and tells the WC).
  const [requestType, setRequestType] = useState<"flexi" | "h4h" | null>(null);
  const [startDate, setStartDate] = useState(today);
  const [endDate, setEndDate] = useState(today);
  const [notes, setNotes] = useState("");

  // Edit mode — editingAdj is the booking being edited, which may be someone
  // else's (a WC/CC, or the person covering it).
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editingAdj, setEditingAdj] = useState<shift_adjustments.ShiftAdjustment | null>(null);

  // H4H and TOIL cover. TOIL can have none ("none").
  const [coverMode, setCoverMode] = useState<"roster" | "freetext" | "none">("roster");
  const [coverWatch, setCoverWatch] = useState("");
  const [coverUserId, setCoverUserId] = useState("");
  const [coverName, setCoverName] = useState("");

  // Inbound cover fields (flexi_payback)
  const [inboundWatch, setInboundWatch] = useState("");
  const [inboundShift, setInboundShift] = useState<"Day" | "Night">("Day");

  // Orange Day shift selector
  const [orangeShift, setOrangeShift] = useState<"Day" | "Night">("Day");

  // Overtime: the watch worked with, the shift, and the hours. Null is the
  // whole shift, so it follows a change of Day/Night or of date.
  const [overtimeWatch, setOvertimeWatch] = useState("");
  const [overtimeShift, setOvertimeShift] = useState<"Day" | "Night">("Day");
  const [overtimePicked, setOvertimePicked] = useState<number | null>(null);

  // Outbound shift selector — used by H4H + TOIL where the person is going
  // OFF a single shift. Drives whether the calendar event lands on the
  // start date only (Night shifts that physically span 2 calendar dates)
  // or the date range entered (Day shifts can legitimately span multiple
  // days for some adjustment types).
  const [outboundShift, setOutboundShift] = useState<"Day" | "Night">("Day");

  // TOIL hours: null is the whole shift here too.
  const [toilPicked, setToilPicked] = useState<number | null>(null);

  // Log for another user (WC/CC only)
  const [forAnother, setForAnother] = useState(false);
  const [forWatch, setForWatch] = useState("");
  const [forUserId, setForUserId] = useState("");

  useEffect(() => {
    if (open) {
      setStartDate(today);
      setEndDate(today);
      setType(null);
      setRequestType(null);
      setNotes("");
      setEditingId(null);
      setEditingAdj(null);
      setCoverMode("roster");
      setCoverWatch("");
      setCoverUserId("");
      setCoverName("");
      setInboundWatch("");
      setInboundShift("Day");
      setOrangeShift("Day");
      setOvertimeWatch("");
      setOvertimeShift("Day");
      setOvertimePicked(null);
      setOutboundShift("Day");
      setToilPicked(null);
      setForAnother(false);
      setForWatch("");
      setForUserId("");
      if (editAdjustment) startEditing(editAdjustment);
    }
  }, [open, defaultDate, editAdjustment]);

  // The names behind the two "who?" pickers.
  const coverRoster = useWatchRoster(coverMode === "roster" ? coverWatch : "").data?.members ?? [];
  const forRoster = useWatchRoster(forAnother ? forWatch : "").data?.members ?? [];

  // Fetch existing adjustments for this user in the selected date range
  const existingQ = useQuery({
    queryKey: ["shift-adjustments-mine", user?.id, startDate],
    queryFn: () => backend.shift_adjustments.list({ involving_user_id: user!.id, start_date: startDate, end_date: endDate }),
    enabled: !!user?.id && open && !editAdjustment,
  });
  // Editing from a profile is about that one entry, not the viewer's own list.
  const existing = editAdjustment ? [] : existingQ.data?.adjustments ?? [];

  const createMutation = useMutation({
    mutationFn: () => {
      const covering_user_id = coverMode === "roster" && coverUserId ? coverUserId : undefined;
      const covering_name =
        coverMode === "roster" && coverUserId
          ? coverRoster.find(m => m.id === coverUserId)?.name
          : coverMode === "freetext" && coverName.trim()
          ? coverName.trim()
          : undefined;

      const isFlexiPayback = type === "flexi_payback";
      const isOrangeDay = type === "orange_day";
      const isOvertime = type === "overtime";
      const isToil = type === "toil";
      const isH4h = type === "h4h";
      const isOutbound = isToil || isH4h;
      const noCover = isFlexiPayback || isOrangeDay || isOvertime;

      return backend.shift_adjustments.create({
        type: type!,
        start_date: `${startDate}T00:00:00.000Z`,
        // Overtime is one shift: it ends the day it starts.
        end_date: `${isOvertime ? startDate : endDate}T00:00:00.000Z`,
        covering_user_id: noCover ? undefined : covering_user_id,
        covering_name:    noCover ? undefined : covering_name,
        // TOIL off a shift with another watch says whose, as it was shown here.
        covering_watch:   isFlexiPayback ? inboundWatch || undefined : isOvertime ? overtimeWatch || undefined : isToil && offShift?.extra ? offShift.watch : undefined,
        overtime_hours:   isOvertime ? overtimeHours : undefined,
        // Day/Night flag now drives 4 surfaces:
        //   • flexi_payback → which shift on the covered watch (inboundShift)
        //   • orange_day    → which shift the person is working (orangeShift)
        //   • h4h / toil    → which shift the person is going OFF (outboundShift).
        //                     Backend uses this to keep the calendar event on
        //                     the start date only when the shift physically
        //                     spans 2 calendar dates (Night).
        shift_day_night:
          isFlexiPayback ? inboundShift :
          isOrangeDay    ? orangeShift  :
          isOvertime     ? overtimeShift :
          isOutbound     ? outboundShift :
          undefined,
        toil_hours:       isToil ? toilHours : undefined,
        notes: notes.trim() || undefined,
        for_user_id: forAnother && forUserId ? forUserId : undefined,
      });
    },
    onSuccess: () => {
      refreshBookings(queryClient);
      // TOIL off another watch's shift isn't on this watch's calendar, so it says where it is.
      const offWith = type === "toil" && offShift?.extra ? offShift.watch : null;
      toast({
        title: `${SHIFT_TYPES[type!].label} logged`,
        description: offWith
          ? `${own ? "You're" : `${first} is`} off ${offWith} Watch's crewing board. It's on ${offWith}'s calendar and ${own ? "your" : `${first}'s`} own.`
          : "It's on the calendar and the crewing board.",
      });
      onClose();
    },
    onError: (err: any) =>
      toast({ title: "Couldn't log it", description: err?.message ?? String(err), variant: "destructive" }),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => backend.shift_adjustments.deleteAdjustment(id),
    onSuccess: () => {
      refreshBookings(queryClient);
      toast({ title: "Booking deleted" });
    },
    onError: (err: any) =>
      toast({ title: "Couldn't delete it", description: err?.message ?? String(err), variant: "destructive" }),
  });

  const updateMutation = useMutation({
    mutationFn: () => {
      const covering_user_id = coverMode === "roster" && coverUserId ? coverUserId : undefined;
      const covering_name =
        coverMode === "roster" && coverUserId
          ? coverRoster.find(m => m.id === coverUserId)?.name
          : coverMode === "freetext" && coverName.trim()
          ? coverName.trim()
          : undefined;

      return backend.shift_adjustments.update(editingId!, {
        start_date: `${startDate}T00:00:00.000Z`,
        end_date: `${endDate}T00:00:00.000Z`,
        // "" clears a previous roster cover when switching to a free-text name,
        // and the name too when there's no cover any more.
        ...(type === "h4h" || type === "toil"
          ? { covering_user_id: covering_user_id ?? "", covering_name: coverMode === "none" ? "" : covering_name, shift_day_night: outboundShift }
          : {}),
        ...(type === "toil" ? { toil_hours: toilHours } : {}),
        ...(type === "flexi_payback" ? { covering_watch: inboundWatch || undefined, shift_day_night: inboundShift } : {}),
        ...(type === "orange_day" ? { shift_day_night: orangeShift } : {}),
        ...(type === "overtime"
          ? { end_date: `${startDate}T00:00:00.000Z`, covering_watch: overtimeWatch || undefined, shift_day_night: overtimeShift, overtime_hours: overtimeHours }
          : {}),
        notes: notes.trim() || undefined,
      });
    },
    onSuccess: () => {
      refreshBookings(queryClient);
      toast({ title: "Booking changed" });
      finishEditing();
    },
    onError: (err: any) =>
      toast({ title: "Couldn't save it", description: err?.message ?? String(err), variant: "destructive" }),
  });

  const finishEditing = () => {
    if (editAdjustment) {
      onClose();
      return;
    }
    setEditingId(null);
    setEditingAdj(null);
    setType(null);
  };

  const confirmDelete = async (a: { id: number; type: ShiftType }, onDone?: () => void) => {
    if (!(await confirm({
      title: `Delete this ${SHIFT_TYPES[a.type].label} booking?`,
      body: "It comes off the calendar, and any TOIL hours spent on it are given back.",
      yes: "Delete",
    }))) return;
    deleteMutation.mutate(a.id, { onSuccess: () => onDone?.() });
  };

  const startEditing = (a: any) => {
    const from = String(a.start_date).split("T")[0];
    // Postgres NUMERIC arrives as a string ("10.00"); the API expects a number.
    const picked = (hours: unknown) => {
      const booked = Number(hours ?? 0);
      return booked && booked !== shiftLength(from, a.shift_day_night ?? "Day") ? booked : null;
    };
    setEditingId(a.id);
    setEditingAdj(a);
    setType(a.type);
    setStartDate(from);
    setEndDate(String(a.end_date).split("T")[0]);
    setNotes(a.notes ?? "");
    if (a.type === "h4h") {
      if (a.covering_user_id) {
        setCoverMode("roster");
        setCoverUserId(a.covering_user_id);
        // Loads the cover's roster so the person shows as selected.
        setCoverWatch(a.covering_user_watch ?? "");
        setCoverName(a.covering_name ?? "");
      } else {
        setCoverMode("freetext");
        setCoverName(a.covering_name ?? "");
      }
      setOutboundShift(a.shift_day_night ?? "Day");
    }
    if (a.type === "flexi_payback") {
      setInboundWatch(a.covering_watch ?? "");
      setInboundShift(a.shift_day_night ?? "Day");
    }
    if (a.type === "orange_day") {
      setOrangeShift(a.shift_day_night ?? "Day");
    }
    if (a.type === "overtime") {
      setOvertimeWatch(a.covering_watch ?? "");
      setOvertimeShift(a.shift_day_night ?? "Day");
      setOvertimePicked(picked(a.overtime_hours));
    }
    if (a.type === "toil") {
      setToilPicked(picked(a.toil_hours));
      if (a.covering_user_id) {
        setCoverMode("roster");
        setCoverUserId(a.covering_user_id);
        setCoverWatch(a.covering_user_watch ?? "");
        setCoverName(a.covering_name ?? "");
      } else {
        setCoverMode(a.covering_name ? "freetext" : "none");
        setCoverName(a.covering_name ?? "");
      }
      setOutboundShift(a.shift_day_night ?? "Day");
    }
  };

  const daysBooked =
    startDate && endDate
      ? Math.round((Date.parse(`${endDate}T00:00:00Z`) - Date.parse(`${startDate}T00:00:00Z`)) / 86400000) + 1
      : 0;

  // Whose booking this is: the person being edited, the person picked under
  // "Someone else", otherwise the viewer. "Another watch" lists
  // leave out THEIR watch, not the logger's (John, Dec 2026: logging a flexi
  // payback onto Blue for someone from Green, Blue wasn't offered).
  const forPerson = forAnother ? forRoster.find(m => m.id === forUserId) : undefined;
  const userWatch = editingAdj?.watch_unit ?? (forAnother && forWatch ? forWatch : user?.watch_unit ?? "");
  const subjectName = editingAdj?.user_name ?? (forAnother ? forPerson?.name : user?.name);
  const subjectId = editingAdj?.user_id ?? (forAnother ? forUserId : user?.id) ?? "";
  const own = subjectId === user?.id;
  const first = subjectName?.split(" ")[0];
  // "is Evan", or "are they" until someone's been picked.
  const isFirst = first ? `is ${first}` : "are they";
  const otherWatches = WATCHES.filter(w => w !== userWatch);

  // Day or Night from the rota (council phone polish, Nov 2026), not always
  // "Day": the shift you're off follows your own watch's rota for that date,
  // a flexi payback the rota of the watch you're covering. Still changeable,
  // and an existing booking being edited keeps what it has.
  const subjectWatch = userWatch;
  useEffect(() => {
    if (!open || editingId || editAdjustment) return;
    const dn = rotaDayNight(subjectWatch, startDate);
    if (dn) setOutboundShift(dn);
  }, [open, startDate, subjectWatch, editingId, editAdjustment]);
  useEffect(() => {
    if (!open || editingId || editAdjustment || !forAnother || !forWatch) return;
    const mine = user?.watch_unit ?? "";
    setInboundWatch(w => (w && w !== forWatch ? w : mine && mine !== forWatch ? mine : ""));
  }, [open, forAnother, forWatch, editingId, editAdjustment, user?.watch_unit]);
  useEffect(() => {
    if (!open || editingId || editAdjustment) return;
    const dn = rotaDayNight(inboundWatch, startDate);
    if (dn) setInboundShift(dn);
  }, [open, startDate, inboundWatch, editingId, editAdjustment]);

  // Overtime: the shift follows the rota of the watch worked with, and the
  // hours start as that whole shift.
  useEffect(() => {
    if (!open || editingId || editAdjustment || type !== "overtime") return;
    const dn = rotaDayNight(overtimeWatch, startDate);
    if (dn) setOvertimeShift(dn);
  }, [open, startDate, overtimeWatch, editingId, editAdjustment, type]);
  const overtimeWhole = shiftLength(startDate, overtimeShift);
  const overtimeHours = overtimePicked ?? overtimeWhole;

  // At most the whole shift, on each day booked (a tour is 4). A booking being
  // changed keeps the hours it has.
  const toilWhole = shiftLength(startDate, outboundShift);
  const toilDays = Array.from({ length: Math.min(4, Math.max(1, daysBooked)) }, (_, i) => (i ? addDaysIso(startDate, i) : startDate));
  const toilMost = toilDays.reduce((sum, d) => sum + shiftLength(d, outboundShift), 0);
  const toilHours = toilPicked === null ? toilWhole : editingId ? toilPicked : Math.min(toilPicked, toilMost);

  // Whose shift TOIL is off: their own watch's, or an extra one they're down to
  // work with another (John, 26 Dec 2026: an orange day on a rest day).
  const theirsQ = useQuery({
    queryKey: ["shift-adjustments", "involving", subjectId, startDate, endDate],
    queryFn: () => backend.shift_adjustments.list({ involving_user_id: subjectId, start_date: startDate, end_date: endDate }),
    enabled: open && type === "toil" && !!subjectId && daysBooked > 0,
  });
  const theirs = theirsQ.data?.adjustments.filter(a => Number(a.id) !== Number(editingId)).map(asBooking);
  const due = theirs && toilDays.flatMap(date => shiftsDue({ userId: subjectId, watch: userWatch, date, bookings: theirs }));
  const offShift = due?.find(s => s.dayNight === outboundShift);
  // On a rest day it starts on the shift they are down for.
  const onlyExtra = due?.length && due.every(s => s.extra) ? (pickShift(due).shift ?? due[0]).dayNight : null;
  useEffect(() => {
    if (open && onlyExtra && !editingId && !editAdjustment) setOutboundShift(onlyExtra);
  }, [open, onlyExtra, startDate, editingId, editAdjustment]);
  // Cover comes from any watch but the one whose shift it is.
  const shiftWatch = type === "toil" && offShift?.extra ? offShift.watch : userWatch;
  useEffect(() => {
    if (open && !editingId && !editAdjustment) setCoverWatch(w => (w === shiftWatch ? "" : w));
  }, [open, shiftWatch, editingId, editAdjustment]);

  // TOIL: the hours they've got on the hub, and what this leaves. When a
  // booking is being changed its own hours are theirs to use again. A WC/CC
  // sees anyone's; others only their own.
  const toilYear = new Date().getFullYear();
  const toilQ = useQuery({
    queryKey: ["toil-balance", subjectId, toilYear],
    queryFn: () => backend.toil.balance({ user_id: subjectId, year: toilYear }),
    enabled: open && type === "toil" && !!subjectId && (isManager || own),
  });
  const toilLeft = toilQ.data
    ? toilAfter(
        (toilQ.data.balances.find(b => b.user_id === subjectId)?.balance ?? 0) + (editingAdj ? Number(editingAdj.toil_hours ?? 0) : 0),
        toilHours,
        own ? "you" : "they",
      )
    : null;
  // Someone logging their own needs the hours to be there. Changing something
  // else on TOIL already booked doesn't (backend/lib/toil.ts).
  const toilTooFew = type === "toil" && !isManager && !!toilLeft?.short && (!editingAdj || toilHours > Number(editingAdj.toil_hours ?? 0));
  // TOIL can go through with no cover once it's authorised, so that's for a
  // WC/CC to say (backend/lib/toil.ts).
  const noCoverOffered = type === "toil" && (isManager || (!!editingAdj && !editingAdj.covering_user_id && !editingAdj.covering_name));

  // The month's overtime so far for whoever this is for, so the total is
  // seen as it's logged.
  const overtimeMonth = monthOf(startDate || today);
  const overtimeQ = useQuery({
    queryKey: ["shift-adjustments", "overtime-month", subjectId, overtimeMonth],
    queryFn: () => {
      const [y, m] = overtimeMonth.split("-").map(Number);
      const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
      return backend.shift_adjustments.list({
        user_id: subjectId, start_date: `${overtimeMonth}-01`, end_date: `${overtimeMonth}-${String(last).padStart(2, "0")}`,
      });
    },
    enabled: open && type === "overtime" && !!subjectId,
  });
  // Leave out the entry being edited: its hours are the ones on the form.
  const overtimeSoFar = overtimeIn(
    (overtimeQ.data?.adjustments ?? []).filter((a) => a.id !== editingId),
    overtimeMonth,
  );

  const canSubmit = (() => {
    if (!type) return false;
    if (!startDate || !endDate) return false;
    if (forAnother && !forUserId) return false;
    if (type === "toil" && toilHours < TOIL_MIN_HOURS) return false;
    if (type === "h4h" || type === "toil") {
      if (coverMode === "none") return type === "toil";
      if (coverMode === "roster") return !!coverWatch && !!coverUserId;
      return coverName.trim().length > 0;
    }
    if (type === "flexi_payback") {
      return !!inboundWatch;
    }
    if (type === "overtime") {
      return !!overtimeWatch && overtimeHours >= 0.5 && overtimeHours <= 24;
    }
    // orange_day just needs Day/Night (always has a default)
    return true;
  })();

  const busy = createMutation.isPending || updateMutation.isPending;
  const fmt = (d: string) => new Date(d + "T12:00:00").toLocaleDateString("en-GB", {
    day: "numeric", month: "short", year: "numeric",
  });
  /** "Wed 30 Dec 2026", or the first and last day of a longer one. */
  const bookedOn = (a: shift_adjustments.ShiftAdjustment) => {
    const [from, to] = [a.start_date, a.end_date].map((d) => String(d).split("T")[0]);
    return from === to ? fmt(from) : `${fmt(from)} to ${fmt(to)}`;
  };
  const ridesWith = type === "orange_day" && startDate
    ? watchForSlot(shiftSlot(startDate, orangeShift === "Night" ? "night" : "day"))?.watch
    : undefined;

  return (
    <>
    <NewRequestDialog
      open={open && !!requestType}
      initialType={requestType ?? "flexi"}
      defaultDate={defaultDate}
      startFor={forAnother ? { watch: forWatch, person: forUserId } : undefined}
      onBack={() => setRequestType(null)}
      onClose={onClose}
    />
    <Dialog open={open && !requestType} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent pinned>
        <DialogHeader>
          <DialogTitle>{editingId ? "Change this booking" : "Log a shift"}</DialogTitle>
          <DialogDescription>
            {subjectName ? `${subjectName}${userWatch ? `, ${userWatch} Watch` : ""}` : "Pick who it's for, then what it is."}
          </DialogDescription>
        </DialogHeader>

        <DialogBody>
          {/* A WC or CC can log one for anyone. */}
          {isManager && !editingId && (
            <Field group label="Who is it for?">
              <Segmented
                value={forAnother ? "other" : "me"}
                onChange={(v) => { setForAnother(v === "other"); setForWatch(""); setForUserId(""); }}
                options={[{ value: "me", label: "Me" }, { value: "other", label: "Someone else" }]}
              />
              {forAnother && <WatchPerson label="Who it's for" watch={forWatch} onWatch={setForWatch} person={forUserId} onPerson={setForUserId} />}
            </Field>
          )}

          {/* What it is: every kind until one's picked, then just that one. */}
          {type ? (
            <div className="flex items-center gap-3 rounded-xl border border-border p-3">
              <KindIcon kind={type} />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">{SHIFT_TYPES[type].label}</p>
                <p className="text-[13px] leading-snug text-muted-foreground">{SHIFT_TYPES[type].about}</p>
              </div>
              {!editingId && <Button variant="outline" size="sm" onClick={() => setType(null)}>Change</Button>}
            </div>
          ) : GROUPS.map((g) => (
            <Field key={g.title} group label={g.title}>
              <div className="grid grid-cols-2 gap-2">
                {g.kinds.map((kind) => (
                  <button
                    key={kind}
                    type="button"
                    onClick={() => (kind === "flexi" || kind === "h4h" ? setRequestType(kind) : setType(kind))}
                    className="flex min-w-0 items-center gap-2.5 rounded-xl border border-border bg-background p-2.5 text-left text-sm font-medium outline-none transition-colors hover:border-border-strong hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring dark:bg-white/[0.03]"
                  >
                    <KindIcon kind={kind} />
                    <span className="min-w-0">{SHIFT_TYPES[kind].label}</span>
                  </button>
                ))}
              </div>
            </Field>
          ))}

          {type && (
            <>
              {type === "overtime" ? (
                // Overtime is one shift, so it has no last day.
                <Field label="Date worked">
                  <Input type="date" value={startDate} onChange={(e) => { setStartDate(e.target.value); if (e.target.value > endDate) setEndDate(e.target.value); }} />
                </Field>
              ) : (
                <div className="grid grid-cols-2 gap-3">
                  <Field label="First day">
                    <Input type="date" value={startDate} onChange={(e) => { setStartDate(e.target.value); if (e.target.value > endDate) setEndDate(e.target.value); }} />
                  </Field>
                  <Field label="Last day">
                    <Input type="date" value={endDate} min={startDate} onChange={(e) => setEndDate(e.target.value)} />
                  </Field>
                </div>
              )}
              {/* A slip on the last day (the wrong month, say) books every day in
                  between, so say how long it is before it's saved. */}
              {type !== "overtime" && daysBooked > 7 && (
                <Note warn role="alert">
                  That's {daysBooked} days in a row. If it's meant to be one shift, set the last day to the same date as the first.
                </Note>
              )}

              {/* The shift they're off. A night runs into the next morning, so this
                  keeps it on the day it starts. */}
              {(type === "h4h" || type === "toil") && (
                <Field group label={own ? "Which shift are you off?" : `Which shift ${isFirst} off?`}>
                  <Segmented value={outboundShift} onChange={setOutboundShift} options={DAY_NIGHT} />
                  {type === "toil" && !own && didntLoad(theirsQ) && (
                    <DidntLoad what={first ? `${first}'s other bookings` : "Their other bookings"} so="so check it's the right shift" of={theirsQ} className="text-[13px]" />
                  )}
                  {type === "toil" && due && !offShift && (
                    <Note warn>
                      There's no {outboundShift.toLowerCase()} shift then to be off: it's not on the rota, and no extra shift is booked. Check the date, and Day or Night.
                    </Note>
                  )}
                  {type === "toil" && offShift?.off && (
                    <Note warn>
                      {own ? "You're" : first ? `${first} is` : "They're"} already booked off that shift: {SHIFT_TYPES[offShift.off.type as ShiftType].label}.
                    </Note>
                  )}
                  {type === "toil" && offShift?.extra && !offShift.off && (
                    <Note>
                      {own ? "Your" : first ? `${first}'s` : "Their"} {EXTRA_NAME[offShift.extra]} with <span className="font-medium text-foreground">{offShift.watch} Watch</span>. This takes {own ? "you" : first ?? "them"} off their crewing board.
                    </Note>
                  )}
                </Field>
              )}

              {type === "toil" && (
                <Field
                  label="TOIL hours"
                  // Only for one booked before there was a least: said while typing,
                  // it would flash up at the 1 of 12.
                  error={editingAdj && toilHours < TOIL_MIN_HOURS && toilHours === Number(editingAdj.toil_hours) ? `TOIL has to be ${TOIL_MIN_HOURS} hours or more.` : undefined}
                  hint={`The whole ${outboundShift.toLowerCase()} shift is ${toilWhole} hours, and ${TOIL_MIN_HOURS} is the least you can take.`}
                >
                  <HoursMinutesInput
                    min={TOIL_MIN_HOURS}
                    max={Math.max(toilMost, toilHours)}
                    value={toilHours}
                    onChange={(h) => setToilPicked(h === toilWhole ? null : h)}
                  />
                </Field>
              )}
              {type === "toil" && didntLoad(toilQ) && (
                <DidntLoad what={own ? "Your TOIL hours" : first ? `${first}'s TOIL hours` : "Their TOIL hours"} so={`so check ${own ? "you" : "they"} have enough`} of={toilQ} className="text-[13px]" />
              )}
              {type === "toil" && toilLeft && (
                <Note warn={toilLeft.short}>
                  {toilLeft.text}
                  {toilTooFew && " Ask your Watch or Crew Commander to add them, or to log this for you."}
                </Note>
              )}

              {(type === "h4h" || type === "toil") && (
                <Field
                  group
                  label="Who's covering?"
                  hint={coverMode === "none" ? `${own ? "You come" : first ? `${first} comes` : "They come"} off the crewing board, with nobody in ${own ? "your" : "their"} place.` : undefined}
                >
                  <Segmented
                    value={coverMode}
                    onChange={setCoverMode}
                    options={[
                      { value: "roster", label: "Pick a name" },
                      { value: "freetext", label: "Type a name" },
                      ...(noCoverOffered ? [{ value: "none" as const, label: "No cover" }] : []),
                    ]}
                  />
                  {coverMode === "roster" && (
                    <WatchPerson label="Who's covering" watch={coverWatch} onWatch={setCoverWatch} person={coverUserId} onPerson={setCoverUserId} without={shiftWatch} />
                  )}
                  {coverMode === "freetext" && (
                    <Input aria-label="Covered by" placeholder="Their name, and watch or station" value={coverName} onChange={(e) => setCoverName(e.target.value)} />
                  )}
                </Field>
              )}

              {type === "flexi_payback" && (
                <>
                  <Field label={own ? "Which watch are you covering?" : `Which watch ${isFirst} covering?`}>
                    <Select value={inboundWatch} onValueChange={setInboundWatch}>
                      <SelectTrigger><SelectValue placeholder="Pick a watch" /></SelectTrigger>
                      <SelectContent>
                        {otherWatches.map((w) => <SelectItem key={w} value={w}>{w} Watch</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </Field>
                  <Field group label="Shift">
                    <Segmented value={inboundShift} onChange={setInboundShift} options={DAY_NIGHT} />
                  </Field>
                </>
              )}

              {type === "orange_day" && (
                <Field group label="Shift">
                  <Segmented value={orangeShift} onChange={setOrangeShift} options={DAY_NIGHT} />
                  {ridesWith && (
                    <Note>
                      {own ? "You'll ride" : first ? `${first} rides` : "They'll ride"} with <span className="font-medium text-foreground">{ridesWith} Watch</span>, who are on duty that shift. It goes on their crewing board and calendar, and their WC and CC are told.
                    </Note>
                  )}
                </Field>
              )}

              {type === "overtime" && (
                <>
                  <Field label="Which watch was it with?">
                    <Select value={overtimeWatch} onValueChange={setOvertimeWatch}>
                      <SelectTrigger><SelectValue placeholder="Pick a watch" /></SelectTrigger>
                      <SelectContent>
                        {WATCHES.map((w) => <SelectItem key={w} value={w}>{w} Watch{w === userWatch ? " (own watch)" : ""}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </Field>
                  <Field group label="Shift">
                    <Segmented value={overtimeShift} onChange={setOvertimeShift} options={DAY_NIGHT} />
                  </Field>
                  <Field label="Hours worked" hint={`The whole ${overtimeShift.toLowerCase()} shift is ${overtimeWhole} hours. Half hours are fine.`}>
                    <HoursInput min={0.5} max={24} value={overtimeHours} onChange={(h) => setOvertimePicked(h === overtimeWhole ? null : h)} />
                  </Field>
                  {didntLoad(overtimeQ) ? (
                    <DidntLoad what={`The overtime already logged for ${monthName(overtimeMonth)}`} of={overtimeQ} className="text-[13px]" />
                  ) : (
                    <Note>
                      <span className="font-medium text-foreground">{overtimeQ.data ? hoursText(overtimeSoFar + (overtimeHours || 0)) : "…"} hours</span> of overtime in {monthName(overtimeMonth)} with this
                      {overtimeSoFar > 0 ? `, ${hoursText(overtimeSoFar)} of them already logged.` : "."}
                    </Note>
                  )}
                </>
              )}

              <Field label="Note" optional>
                <Input placeholder={type === "training" ? "e.g. Course at the training centre" : undefined} value={notes} onChange={(e) => setNotes(e.target.value)} />
              </Field>
            </>
          )}

          {/* What's already booked on these dates, so nothing goes on twice. */}
          {!editingId && !editAdjustment && didntLoad(existingQ) && (
            <DidntLoad what="What's already booked" so="so check the calendar before you log this" of={existingQ} className="border-t border-border pt-4 text-[13px]" />
          )}
          {!editingId && existing.length > 0 && (
            <section className="border-t border-border pt-4">
              <h3 className="text-sm font-medium">Already booked {startDate === endDate ? "that day" : "on those dates"}</h3>
              <ul className="mt-1 divide-y divide-border/60">
                {existing.map((a) => {
                  const kind = SHIFT_TYPES[a.type] ? a.type : "flexi";
                  const name = SHIFT_TYPES[kind].label;
                  const about = [
                    a.type === "overtime" && `${hoursText(Number(a.overtime_hours ?? 0))} hours`,
                    a.type === "toil" && a.toil_hours && hoursWords(a.toil_hours),
                    a.covering_watch && `${a.covering_watch} Watch, ${(a.shift_day_night ?? "Day").toLowerCase()} shift`,
                    a.covering_name ? `covered by ${a.covering_name}` : a.type === "toil" && "no cover",
                  ].filter(Boolean).join(", ");
                  return (
                    <li key={a.id} className="flex items-center gap-3 py-2">
                      <KindIcon kind={kind} />
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium">{name}{a.user_id !== user?.id && a.user_name && <span className="font-normal text-muted-foreground">, you're covering {a.user_name}</span>}</p>
                        <p className="text-[13px] leading-snug text-muted-foreground">{bookedOn(a)}{about && `, ${about}`}</p>
                      </div>
                      <div className="flex shrink-0">
                        <Button variant="ghost" size="icon" className="text-muted-foreground" onClick={() => startEditing(a)} aria-label={`Edit ${name} on ${bookedOn(a)}`}><Pencil /></Button>
                        <Button variant="ghost" size="icon" className="text-muted-foreground hover:bg-red-500/10 hover:text-destructive" disabled={deleteMutation.isPending} onClick={() => confirmDelete(a)} aria-label={`Delete ${name} on ${bookedOn(a)}`}><Trash2 /></Button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </DialogBody>

        {type && (
          <DialogFooter>
            {editingId && (
              <Button variant="destructive-ghost" className="sm:mr-auto" disabled={deleteMutation.isPending} onClick={() => confirmDelete({ id: editingId, type }, finishEditing)}>
                <Trash2 /> Delete
              </Button>
            )}
            <Button variant="outline" onClick={editingId ? finishEditing : onClose}>Cancel</Button>
            <Button disabled={!canSubmit || toilTooFew || busy} onClick={() => (editingId ? updateMutation.mutate() : createMutation.mutate())}>
              {busy && <Loader2 className="animate-spin" />}
              {editingId ? (busy ? "Saving…" : "Save changes") : busy ? "Logging…" : `Log ${SHIFT_TYPES[type].label}`}
            </Button>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
    </>
  );
}
