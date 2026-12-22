import { useState, useEffect } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/App";
import { useUserRole } from "@/lib/rbac";
import backend from "@/lib/backend";
import { useToast } from "@/components/ui/use-toast";
import { useConfirm } from "@/components/ConfirmBox";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  CalendarDays, Users, GraduationCap, ArrowLeftRight, Loader2, X, RefreshCw, Sun, Pencil, Clock, Trash2, Timer, Minus, Plus,
} from "lucide-react";
import { hoursText, monthName, monthOf, overtimeIn, shiftHours } from "@/lib/overtime";
import type { shift_adjustments } from "@/client";
import { CALENDAR_EVENTS_KEY } from "@/lib/calendarQueries";
import { rotaDayNight } from "@/lib/shiftRota";
import { toilAfter, toilNumber } from "@/lib/toil";
import { shiftSlot, watchForSlot } from "~backend/lib/shiftRota";
import { TOIL_MIN_HOURS } from "~backend/lib/toil";
import { NewRequestDialog } from "@/components/requests/NewRequestDialog";

type AdjType = shift_adjustments.ShiftAdjustmentType;

const TYPE_CONFIG: Record<AdjType, {
  label: string;
  icon: React.ElementType;
  color: string;
  bg: string;
  border: string;
  description: string;
  inbound?: boolean;
}> = {
  flexi: {
    label: "Flexi Day",
    icon: CalendarDays,
    color: "text-amber-600 dark:text-amber-400",
    bg: "bg-amber-50 dark:bg-amber-950/40",
    border: "border-amber-300 dark:border-amber-700",
    description: "You are not available for your shift on this day.",
  },
  training: {
    label: "Training",
    icon: GraduationCap,
    color: "text-blue-600 dark:text-blue-400",
    bg: "bg-blue-50 dark:bg-blue-950/40",
    border: "border-blue-300 dark:border-blue-700",
    description: "You are away on an individual training course on this day.",
  },
  h4h: {
    label: "Head for Head",
    icon: ArrowLeftRight,
    color: "text-purple-600 dark:text-purple-400",
    bg: "bg-purple-50 dark:bg-purple-950/40",
    border: "border-purple-300 dark:border-purple-700",
    description: "Someone from another watch is covering your shift.",
  },
  flexi_payback: {
    label: "Flexi Payback",
    icon: RefreshCw,
    color: "text-teal-600 dark:text-teal-400",
    bg: "bg-teal-50 dark:bg-teal-950/40",
    border: "border-teal-300 dark:border-teal-700",
    description: "You are covering a shift on another watch as a flexi payback.",
  },
  orange_day: {
    label: "Orange Day",
    icon: Sun,
    color: "text-orange-600 dark:text-orange-400",
    bg: "bg-orange-50 dark:bg-orange-950/40",
    border: "border-orange-300 dark:border-orange-700",
    description: "You are working an additional day or night shift (Orange Day).",
  },
  toil: {
    label: "TOIL",
    icon: Clock,
    color: "text-emerald-600 dark:text-emerald-400",
    bg: "bg-emerald-50 dark:bg-emerald-950/40",
    border: "border-emerald-300 dark:border-emerald-700",
    description: "A shift, or 4 hours or more of one, off using TOIL hours.",
  },
  overtime: {
    label: "Overtime",
    icon: Timer,
    color: "text-sky-600 dark:text-sky-400",
    bg: "bg-sky-50 dark:bg-sky-950/40",
    border: "border-sky-300 dark:border-sky-700",
    description: "Extra hours worked — a whole shift or part of one. The hours are added up for each month.",
  },
};

const WATCHES = ["Red", "White", "Green", "Blue", "Amber"] as const;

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

  const today = defaultDate
    ? defaultDate.toISOString().split("T")[0]
    : new Date().toISOString().split("T")[0];

  const [type, setType] = useState<AdjType | null>(null);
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

  // Overtime: the watch worked with, the shift, and the hours.
  const [overtimeWatch, setOvertimeWatch] = useState("");
  const [overtimeShift, setOvertimeShift] = useState<"Day" | "Night">("Day");
  const [overtimeHours, setOvertimeHours] = useState(shiftHours("Day"));

  // Outbound shift selector — used by H4H + TOIL where the person is going
  // OFF a single shift. Drives whether the calendar event lands on the
  // start date only (Night shifts that physically span 2 calendar dates)
  // or the date range entered (Day shifts can legitimately span multiple
  // days for some adjustment types).
  const [outboundShift, setOutboundShift] = useState<"Day" | "Night">("Day");

  // TOIL hours: null is the whole shift, so it follows a change of Day/Night.
  const [toilPicked, setToilPicked] = useState<number | null>(null);

  // Log for another user (WC/CC only)
  const [forAnother, setForAnother] = useState(false);
  const [forWatch, setForWatch] = useState("");
  const [forUserId, setForUserId] = useState("");

  useEffect(() => {
    if (open) {
      const d = defaultDate ? defaultDate.toISOString().split("T")[0] : new Date().toISOString().split("T")[0];
      setStartDate(d);
      setEndDate(d);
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
      setOvertimeHours(shiftHours("Day"));
      setOutboundShift("Day");
      setToilPicked(null);
      setForAnother(false);
      setForWatch("");
      setForUserId("");
      if (editAdjustment) startEditing(editAdjustment);
    }
  }, [open, defaultDate, editAdjustment]);

  // Fetch cover watch roster when selected
  const { data: coverRosterData } = useQuery({
    queryKey: ["crewing-roster", coverWatch],
    queryFn: () => backend.crewing.roster({ watch: coverWatch }),
    enabled: coverMode === "roster" && !!coverWatch,
  });
  const coverRoster = coverRosterData?.members ?? [];

  // Fetch roster for "log for another user" watch
  const { data: forRosterData } = useQuery({
    queryKey: ["crewing-roster", forWatch],
    queryFn: () => backend.crewing.roster({ watch: forWatch }),
    enabled: forAnother && !!forWatch,
  });
  const forRoster = forRosterData?.members ?? [];

  // Fetch existing adjustments for this user in the selected date range
  const { data: existingData } = useQuery({
    queryKey: ["shift-adjustments-mine", user?.id, startDate],
    queryFn: () => backend.shift_adjustments.list({ involving_user_id: user!.id, start_date: startDate, end_date: endDate }),
    enabled: !!user?.id && open && !editAdjustment,
  });
  // Editing from a profile is about that one entry, not the viewer's own list.
  const existing = editAdjustment ? [] : existingData?.adjustments ?? [];

  const invalidateAdjustmentViews = () => {
    for (const key of [
      "shift-adjustments", "shift-adjustments-mine", "shift-adjustments-for-profile",
      CALENDAR_EVENTS_KEY,
      "toil-balance", "toil-entries", "toil-watch-balance", "crewing-roster",
    ]) {
      queryClient.invalidateQueries({ queryKey: [key] });
    }
  };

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
        covering_watch:   isFlexiPayback ? inboundWatch || undefined : isOvertime ? overtimeWatch || undefined : undefined,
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
      invalidateAdjustmentViews();
      toast({
        title: `${TYPE_CONFIG[type!].label} logged`,
        description: "It's on the calendar and the crewing board.",
      });
      onClose();
    },
    onError: (err: any) =>
      toast({ title: "Failed to log", description: err?.message ?? String(err), variant: "destructive" }),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => backend.shift_adjustments.deleteAdjustment(id),
    onSuccess: () => {
      invalidateAdjustmentViews();
      toast({ title: "Shift adjustment removed" });
    },
    onError: (err: any) =>
      toast({ title: "Failed to remove", description: err?.message ?? String(err), variant: "destructive" }),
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
      invalidateAdjustmentViews();
      toast({ title: "Shift adjustment updated" });
      finishEditing();
    },
    onError: (err: any) =>
      toast({ title: "Failed to update", description: err?.message ?? String(err), variant: "destructive" }),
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

  const confirmDelete = async (a: { id: number; type: AdjType }, onDone?: () => void) => {
    if (!(await confirm({
      title: `Delete this ${TYPE_CONFIG[a.type].label} booking?`,
      body: "It comes off the calendar, and any TOIL hours spent on it are given back.",
      yes: "Delete",
    }))) return;
    deleteMutation.mutate(a.id, { onSuccess: () => onDone?.() });
  };

  const startEditing = (a: any) => {
    setEditingId(a.id);
    setEditingAdj(a);
    setType(a.type);
    setStartDate(String(a.start_date).split("T")[0]);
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
      // Postgres NUMERIC arrives as a string ("10.00").
      setOvertimeHours(Number(a.overtime_hours ?? shiftHours(a.shift_day_night ?? "Day")));
    }
    if (a.type === "toil") {
      // Postgres NUMERIC arrives as a string ("8"); the API expects a number.
      const booked = Number(a.toil_hours ?? 0);
      setToilPicked(booked && booked !== shiftHours(a.shift_day_night ?? "Day") ? booked : null);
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

  const canSubmit = (() => {
    if (!type) return false;
    if (!startDate || !endDate) return false;
    if (forAnother && !forUserId) return false;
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

  // Whose booking this is: the person being edited, otherwise the viewer.
  // Whose booking this is: the person being edited, the person picked under
  // "Log this for someone else", otherwise the viewer. "Another watch" lists
  // leave out THEIR watch, not the logger's (John, Dec 2026: logging a flexi
  // payback onto Blue for someone from Green, Blue wasn't offered).
  const forPerson = forAnother ? forRoster.find(m => m.id === forUserId) : undefined;
  const userWatch = editingAdj?.watch_unit ?? (forAnother && forWatch ? forWatch : user?.watch_unit ?? "");
  const subjectName = editingAdj?.user_name ?? (forAnother ? forPerson?.name : user?.name);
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
    setCoverWatch(w => (w === forWatch ? "" : w));
  }, [open, forAnother, forWatch, editingId, editAdjustment, user?.watch_unit]);
  useEffect(() => {
    if (!open || editingId || editAdjustment) return;
    const dn = rotaDayNight(inboundWatch, startDate);
    if (dn) setInboundShift(dn);
  }, [open, startDate, inboundWatch, editingId, editAdjustment]);

  // Overtime: the shift follows the rota of the watch worked with, and the
  // hours start as that whole shift (10 for a day, 14 for a night).
  const pickOvertimeShift = (s: "Day" | "Night") => {
    setOvertimeHours((h) => (h === shiftHours(overtimeShift) ? shiftHours(s) : h));
    setOvertimeShift(s);
  };
  useEffect(() => {
    if (!open || editingId || editAdjustment || type !== "overtime") return;
    const dn = rotaDayNight(overtimeWatch, startDate);
    if (dn) pickOvertimeShift(dn);
  }, [open, startDate, overtimeWatch, editingId, editAdjustment, type]);

  // At most the whole shift, on each day booked (a tour is 4). A booking being
  // changed keeps the hours it has.
  const toilMost = shiftHours(outboundShift) * Math.min(4, Math.max(1, daysBooked));
  const toilHours = toilPicked === null ? shiftHours(outboundShift) : editingId ? toilPicked : Math.min(toilPicked, toilMost);

  // TOIL: the hours they've got on the hub, and what this leaves. When a
  // booking is being changed its own hours are theirs to use again. A WC/CC
  // sees anyone's; others only their own.
  const toilFor = editingAdj?.user_id ?? (forAnother ? forUserId : user?.id) ?? "";
  const toilYear = new Date().getFullYear();
  const { data: toilData } = useQuery({
    queryKey: ["toil-balance", toilFor, toilYear],
    queryFn: () => backend.toil.balance({ user_id: toilFor, year: toilYear }),
    enabled: open && type === "toil" && !!toilFor && (isManager || toilFor === user?.id),
  });
  const toilLeft = toilData
    ? toilAfter(
        (toilData.balances.find(b => b.user_id === toilFor)?.balance ?? 0) + (editingAdj ? Number(editingAdj.toil_hours ?? 0) : 0),
        toilHours,
        toilFor === user?.id ? "you" : "they",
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
  const overtimeFor = editingAdj?.user_id ?? (forAnother ? forUserId : user?.id) ?? "";
  const overtimeMonth = monthOf(startDate || today);
  const { data: overtimeMonthData } = useQuery({
    queryKey: ["shift-adjustments", "overtime-month", overtimeFor, overtimeMonth],
    queryFn: () => {
      const [y, m] = overtimeMonth.split("-").map(Number);
      const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
      return backend.shift_adjustments.list({
        user_id: overtimeFor, start_date: `${overtimeMonth}-01`, end_date: `${overtimeMonth}-${String(last).padStart(2, "0")}`,
      });
    },
    enabled: open && type === "overtime" && !!overtimeFor,
  });
  // Leave out the entry being edited: its hours are the ones on the form.
  const overtimeSoFar = overtimeIn(
    (overtimeMonthData?.adjustments ?? []).filter((a) => a.id !== editingId),
    overtimeMonth,
  );

  const fmt = (d: string) => new Date(d + "T12:00:00").toLocaleDateString("en-GB", {
    day: "numeric", month: "short", year: "numeric",
  });

  return (
    <>
    <NewRequestDialog
      open={open && !!requestType}
      initialType={requestType ?? "flexi"}
      defaultDate={defaultDate}
      onClose={onClose}
    />
    <Dialog open={open && !requestType} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="flex flex-col gap-0 sm:max-w-md p-0 overflow-hidden">
        <DialogHeader className="px-5 pt-5 pb-3 border-b border-border">
          <DialogTitle className="flex items-center gap-2 text-base">
            <CalendarDays className="h-4 w-4 text-brand" />
            {editingId ? "Edit Shift Adjustment" : "Log Shift Adjustment"}
          </DialogTitle>
          {userWatch && (
            <p className="text-xs text-muted-foreground mt-0.5">{userWatch} Watch · {subjectName ?? "pick who it's for"}</p>
          )}
        </DialogHeader>

        {/* Fills what the dialog has room for (less while a phone keyboard is up). */}
        <div className="min-h-0 flex-1 px-5 py-4 space-y-5 overflow-y-auto">

          {/* ── Log for another user (WC/CC only, create mode only) ── */}
          {isManager && !editingId && (
            <div className="space-y-3">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={forAnother}
                  onChange={e => { setForAnother(e.target.checked); setForWatch(""); setForUserId(""); }}
                  className="h-4 w-4 rounded border-border text-brand accent-brand focus:ring-brand"
                />
                <span className="text-xs font-medium text-muted-foreground">Log this for someone else</span>
              </label>

              {forAnother && (
                <div className="space-y-2 rounded-xl border border-brand/25 dark:border-brand/30 bg-brand/5 dark:bg-brand/10 p-3">
                  <Select value={forWatch} onValueChange={v => { setForWatch(v); setForUserId(""); }}>
                    <SelectTrigger className="h-10 w-full text-sm">
                      <SelectValue placeholder="Select their watch…" />
                    </SelectTrigger>
                    <SelectContent>
                      {WATCHES.map(w => (
                        <SelectItem key={w} value={w}>{w} Watch</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>

                  {forWatch && (
                    <Select value={forUserId} onValueChange={setForUserId}>
                      <SelectTrigger className="h-10 w-full text-sm">
                        <SelectValue placeholder="Select person…" />
                      </SelectTrigger>
                      <SelectContent>
                        {forRoster.length === 0 && (
                          <SelectItem value="_none" disabled>No members found</SelectItem>
                        )}
                        {forRoster.map(m => (
                          <SelectItem key={m.id} value={m.id}>
                            {m.name} {m.rank ? `· ${m.rank}` : ""}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                </div>
              )}
            </div>
          )}

          {/* ── Type selector (hidden in edit mode) ── */}
          {editingId && type ? (
            <div className={`flex items-center gap-2 rounded-xl border-2 px-3 py-2 ${TYPE_CONFIG[type].border} ${TYPE_CONFIG[type].bg}`}>
              {(() => { const Icon = TYPE_CONFIG[type].icon; return <Icon className={`h-5 w-5 ${TYPE_CONFIG[type].color}`} />; })()}
              <span className={`text-sm font-semibold ${TYPE_CONFIG[type].color}`}>Editing: {TYPE_CONFIG[type].label}</span>
            </div>
          ) : (
          <div>
            <Label className="text-xs text-muted-foreground mb-2 block">Off your watch</Label>
            <div className="grid grid-cols-2 gap-2">
              {(["flexi", "training", "h4h", "toil"] as AdjType[]).map((key) => {
                const cfg = TYPE_CONFIG[key];
                const Icon = cfg.icon;
                const selected = type === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => key === "flexi" || key === "h4h" ? setRequestType(key) : setType(key)}
                    className={`
                      flex flex-col items-center gap-1.5 p-3 rounded-xl border-2 transition text-center
                      ${selected
                        ? `${cfg.border} ${cfg.bg} ${cfg.color}`
                        : "border-border text-muted-foreground hover:border-brand/40 hover:bg-muted/40"}
                    `}
                  >
                    <Icon className="h-5 w-5" />
                    <span className="text-xs font-semibold leading-tight">{cfg.label}</span>
                  </button>
                );
              })}
            </div>

            <Label className="text-xs text-muted-foreground mb-2 mt-3 block">Additional shifts</Label>
            <div className="grid grid-cols-3 gap-2">
              {(["flexi_payback", "orange_day", "overtime"] as AdjType[]).map((key) => {
                const cfg = TYPE_CONFIG[key];
                const Icon = cfg.icon;
                const selected = type === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setType(key)}
                    className={`
                      flex flex-col items-center gap-1.5 p-3 rounded-xl border-2 transition text-center
                      ${selected
                        ? `${cfg.border} ${cfg.bg} ${cfg.color}`
                        : "border-border text-muted-foreground hover:border-brand/40 hover:bg-muted/40"}
                    `}
                  >
                    <Icon className="h-5 w-5" />
                    <span className="text-xs font-semibold leading-tight">{cfg.label}</span>
                  </button>
                );
              })}
            </div>

            {type && (
              <p className="text-xs text-muted-foreground mt-2 px-1">{TYPE_CONFIG[type].description}</p>
            )}
          </div>
          )}

          {type && (
            <>
              {/* ── Date range ── */}
              <div className={type === "overtime" ? "grid grid-cols-1 gap-3" : "grid grid-cols-2 gap-3"}>
                <div>
                  <Label className="text-xs text-muted-foreground mb-1 block">{type === "overtime" ? "Date worked" : "First day"}</Label>
                  <input aria-label={type === "overtime" ? "Date worked" : "First day"}
                    type="date"
                    value={startDate}
                    onChange={e => { setStartDate(e.target.value); if (e.target.value > endDate) setEndDate(e.target.value); }}
                    className="w-full h-10 rounded-lg border border-border px-2 text-sm bg-background outline-none focus:border-brand/60 focus-visible:ring-2 focus-visible:ring-ring"
                  />
                </div>
                {/* Overtime is one shift, so it has no last day. */}
                {type !== "overtime" && (
                <div>
                  <Label className="text-xs text-muted-foreground mb-1 block">Last day</Label>
                  <input aria-label="Last day"
                    type="date"
                    value={endDate}
                    min={startDate}
                    onChange={e => setEndDate(e.target.value)}
                    className="w-full h-10 rounded-lg border border-border px-2 text-sm bg-background outline-none focus:border-brand/60 focus-visible:ring-2 focus-visible:ring-ring"
                  />
                </div>
                )}
              </div>
              {/* A slip on the last day (the wrong month, say) books every
                  day in between — say how long it is so it's seen before saving. */}
              {type !== "overtime" && daysBooked > 7 && (
                <p role="alert" className="text-xs rounded-lg border border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200 px-3 py-2">
                  That's {daysBooked} days in a row. If it's meant to be one shift, set the last day to the same date as the first.
                </p>
              )}

              {/* ── H4H / TOIL: which shift are you OFF? Day / Night ──
                    Drives the calendar event placement so a night shift
                    that runs 18:00 → 08:00 next morning shows on a single
                    day (the shift start), not spread across both calendar
                    dates. */}
              {(type === "h4h" || type === "toil") && (
                <div className="space-y-3 rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50/40 dark:bg-blue-950/30 p-3">
                  <div className="flex items-center gap-1.5">
                    <CalendarDays className="h-4 w-4 text-blue-500" />
                    <Label className="text-sm font-medium text-blue-700 dark:text-blue-300">Which shift are you off?</Label>
                  </div>
                  <div className="flex gap-2">
                    {(["Day", "Night"] as const).map(s => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => setOutboundShift(s)}
                        className={`flex-1 h-11 text-sm rounded-lg border transition ${outboundShift === s ? "border-blue-400 bg-blue-100 dark:bg-blue-900/50 text-blue-700 dark:text-blue-300 font-semibold" : "border-border text-muted-foreground"}`}
                      >
                        {s} Shift
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* ── H4H / TOIL: covering person ── */}
              {(type === "h4h" || type === "toil") && (
                <div className="space-y-3 rounded-xl border border-purple-200 dark:border-purple-800 bg-purple-50/40 dark:bg-purple-950/30 p-3">
                  <div className="flex items-center gap-1.5">
                    <Users className="h-4 w-4 text-purple-500" />
                    <Label className="text-sm font-medium text-purple-700 dark:text-purple-300">Who's covering?</Label>
                  </div>

                  <div className="flex gap-2">
                    <button
                      type="button"
                      aria-pressed={coverMode === "roster"}
                      onClick={() => setCoverMode("roster")}
                      className={`flex-1 h-11 text-sm rounded-lg border transition ${coverMode === "roster" ? "border-purple-400 bg-purple-100 dark:bg-purple-900/50 text-purple-700 dark:text-purple-300 font-semibold" : "border-border text-muted-foreground"}`}
                    >
                      From roster
                    </button>
                    <button
                      type="button"
                      aria-pressed={coverMode === "freetext"}
                      onClick={() => setCoverMode("freetext")}
                      className={`flex-1 h-11 text-sm rounded-lg border transition ${coverMode === "freetext" ? "border-purple-400 bg-purple-100 dark:bg-purple-900/50 text-purple-700 dark:text-purple-300 font-semibold" : "border-border text-muted-foreground"}`}
                    >
                      Type name
                    </button>
                    {noCoverOffered && (
                      <button
                        type="button"
                        aria-pressed={coverMode === "none"}
                        onClick={() => setCoverMode("none")}
                        className={`flex-1 h-11 text-sm rounded-lg border transition ${coverMode === "none" ? "border-purple-400 bg-purple-100 dark:bg-purple-900/50 text-purple-700 dark:text-purple-300 font-semibold" : "border-border text-muted-foreground"}`}
                      >
                        No cover
                      </button>
                    )}
                  </div>

                  {coverMode === "roster" ? (
                    <div className="space-y-2">
                      <Select value={coverWatch} onValueChange={v => { setCoverWatch(v); setCoverUserId(""); }}>
                        <SelectTrigger className="h-10 w-full text-sm">
                          <SelectValue placeholder="Select their watch…" />
                        </SelectTrigger>
                        <SelectContent>
                          {otherWatches.map(w => (
                            <SelectItem key={w} value={w}>{w} Watch</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>

                      {coverWatch && (
                        <Select value={coverUserId} onValueChange={setCoverUserId}>
                          <SelectTrigger className="h-10 w-full text-sm">
                            <SelectValue placeholder="Select person…" />
                          </SelectTrigger>
                          <SelectContent>
                            {coverRoster.length === 0 && (
                              <SelectItem value="_none" disabled>No roster found</SelectItem>
                            )}
                            {coverRoster.map(m => (
                              <SelectItem key={m.id} value={m.id}>
                                {m.name} {m.rank ? `· ${m.rank}` : ""}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      )}
                    </div>
                  ) : coverMode === "none" ? (
                    <p className="text-xs text-muted-foreground">
                      {toilFor === user?.id
                        ? "You come off the crewing board, with nobody in your place."
                        : "They come off the crewing board, with nobody in their place."}
                    </p>
                  ) : (
                    <Input aria-label="Covered by"
                      placeholder="e.g. FF Smith (Red Watch)"
                      value={coverName}
                      onChange={e => setCoverName(e.target.value)}
                      className="h-10"
                    />
                  )}
                </div>
              )}

              {/* ── Inbound cover: watch + shift (flexi payback only) ── */}
              {type === "flexi_payback" && (
                <div className="space-y-3 rounded-xl border border-teal-200 dark:border-teal-800 bg-teal-50/40 dark:bg-teal-950/30 p-3">
                  <div className="flex items-center gap-1.5">
                    <Users className="h-4 w-4 text-success" />
                    <Label className="text-sm font-medium text-teal-700 dark:text-teal-300">
                      {forAnother && forPerson ? `Which watch is ${forPerson.name.split(" ")[0]} covering?` : "Which watch are you covering?"}
                    </Label>
                  </div>

                  <Select value={inboundWatch} onValueChange={setInboundWatch}>
                    <SelectTrigger className="h-10 w-full text-sm">
                      <SelectValue placeholder="Select watch…" />
                    </SelectTrigger>
                    <SelectContent>
                      {otherWatches.map(w => (
                        <SelectItem key={w} value={w}>{w} Watch</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>

                  <div>
                    <Label className="text-xs text-muted-foreground mb-1 block">Shift</Label>
                    <div className="flex gap-2">
                      {(["Day", "Night"] as const).map(s => (
                        <button
                          key={s}
                          type="button"
                          onClick={() => setInboundShift(s)}
                          className={`flex-1 h-11 text-sm rounded-lg border transition ${inboundShift === s ? "border-teal-400 bg-teal-100 dark:bg-teal-900/50 text-teal-700 dark:text-teal-300 font-semibold" : "border-border text-muted-foreground"}`}
                        >
                          {s} Shift
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* ── Orange Day: just Day/Night selector ── */}
              {type === "orange_day" && (
                <div className="space-y-3 rounded-xl border border-orange-200 dark:border-orange-800 bg-orange-50/40 dark:bg-orange-950/30 p-3">
                  <div className="flex items-center gap-1.5">
                    <Sun className="h-4 w-4 text-warning" />
                    <Label className="text-sm font-medium text-orange-700 dark:text-orange-300">Which shift?</Label>
                  </div>
                  <div className="flex gap-2">
                    {(["Day", "Night"] as const).map(s => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => setOrangeShift(s)}
                        className={`flex-1 h-11 text-sm rounded-lg border transition ${orangeShift === s ? "border-orange-400 bg-orange-100 dark:bg-orange-900/50 text-orange-700 dark:text-orange-300 font-semibold" : "border-border text-muted-foreground"}`}
                      >
                        {s} Shift
                      </button>
                    ))}
                  </div>
                  {(() => {
                    const riding = startDate ? watchForSlot(shiftSlot(startDate, orangeShift === "Night" ? "night" : "day"))?.watch : undefined;
                    return riding ? (
                      <p className="text-xs text-orange-800 dark:text-orange-200">
                        You'll ride with <span className="font-semibold">{riding} Watch</span> (on duty that shift). It goes on their crewing board and calendar, and their WC/CC are told.
                      </p>
                    ) : null;
                  })()}
                </div>
              )}

              {/* ── Overtime: watch, shift and hours ── */}
              {type === "overtime" && (
                <div className="space-y-3 rounded-xl border border-sky-200 dark:border-sky-800 bg-sky-50/40 dark:bg-sky-950/30 p-3">
                  <div className="flex items-center gap-1.5">
                    <Timer className="h-4 w-4 text-info" />
                    <Label className="text-sm font-medium text-sky-700 dark:text-sky-300">Which watch was it with?</Label>
                  </div>
                  <Select value={overtimeWatch} onValueChange={setOvertimeWatch}>
                    <SelectTrigger className="h-10 w-full text-sm">
                      <SelectValue placeholder="Select watch…" />
                    </SelectTrigger>
                    <SelectContent>
                      {WATCHES.map(w => (
                        <SelectItem key={w} value={w}>{w} Watch{w === userWatch ? " (own watch)" : ""}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>

                  <div>
                    <Label className="text-xs text-muted-foreground mb-1 block">Shift</Label>
                    <div className="flex gap-2">
                      {(["Day", "Night"] as const).map(s => (
                        <button
                          key={s}
                          type="button"
                          onClick={() => pickOvertimeShift(s)}
                          className={`flex-1 h-11 text-sm rounded-lg border transition ${overtimeShift === s ? "border-sky-400 bg-sky-100 dark:bg-sky-900/50 text-sky-700 dark:text-sky-300 font-semibold" : "border-border text-muted-foreground"}`}
                        >
                          {s} Shift
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <Label htmlFor="overtime-hours" className="text-xs text-muted-foreground mb-1 block">Hours worked</Label>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        aria-label="Half an hour less"
                        disabled={overtimeHours <= 0.5}
                        onClick={() => setOvertimeHours(h => Math.max(0.5, h - 0.5))}
                        className="grid h-11 w-11 shrink-0 place-items-center rounded-lg border border-border bg-background text-foreground disabled:opacity-40"
                      >
                        <Minus className="h-4 w-4" />
                      </button>
                      <input
                        id="overtime-hours"
                        type="number"
                        inputMode="decimal"
                        min={0.5}
                        max={24}
                        step={0.5}
                        value={overtimeHours}
                        onChange={e => setOvertimeHours(Math.round(Number(e.target.value) * 2) / 2)}
                        className="h-11 w-full min-w-0 rounded-lg border border-border bg-background px-3 text-center text-lg font-bold text-sky-700 dark:text-sky-300 outline-none focus:border-sky-400 focus-visible:ring-2 focus-visible:ring-ring"
                      />
                      <button
                        type="button"
                        aria-label="Half an hour more"
                        disabled={overtimeHours >= 24}
                        onClick={() => setOvertimeHours(h => Math.min(24, h + 0.5))}
                        className="grid h-11 w-11 shrink-0 place-items-center rounded-lg border border-border bg-background text-foreground disabled:opacity-40"
                      >
                        <Plus className="h-4 w-4" />
                      </button>
                    </div>
                    <p className="text-[11px] text-muted-foreground mt-1.5">
                      A whole {overtimeShift.toLowerCase()} shift is {shiftHours(overtimeShift)} hours. Half-hours are fine.
                    </p>
                  </div>

                  <p className="text-xs text-sky-800 dark:text-sky-200 border-t border-sky-200 dark:border-sky-800 pt-2">
                    Overtime in {monthName(overtimeMonth)}: <strong>{hoursText(overtimeSoFar + (overtimeHours || 0))} hrs</strong> with this
                    {overtimeSoFar > 0 ? ` (${hoursText(overtimeSoFar)} hrs already logged)` : ""}.
                  </p>
                </div>
              )}

              {/* ── TOIL: hours selector ── */}
              {type === "toil" && (
                <div className="space-y-3 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/40 dark:bg-emerald-950/30 p-3">
                  <div className="flex items-center gap-1.5">
                    <Clock className="h-4 w-4 text-success" />
                    <Label className="text-sm font-medium text-emerald-700 dark:text-emerald-300">How many TOIL hours?</Label>
                  </div>
                  <div className="flex items-center gap-3">
                    <input
                      type="range"
                      aria-label="TOIL hours"
                      min={TOIL_MIN_HOURS}
                      max={Math.max(toilMost, toilHours)}
                      step={0.5}
                      value={toilHours}
                      onChange={e => { const h = Number(e.target.value); setToilPicked(h === shiftHours(outboundShift) ? null : h); }}
                      className="flex-1 accent-emerald-500"
                    />
                    <span className="text-lg font-bold text-emerald-700 dark:text-emerald-300 w-20 text-right">{toilHours}hrs</span>
                  </div>
                  <p className="text-[11px] text-muted-foreground">A whole {outboundShift.toLowerCase()} shift is {shiftHours(outboundShift)} hours. The least you can take is {TOIL_MIN_HOURS}.</p>
                  {toilLeft && (
                    <p className={`text-xs border-t border-emerald-200 dark:border-emerald-800 pt-2 ${toilLeft.short ? "text-warning" : "text-emerald-800 dark:text-emerald-200"}`}>
                      {toilLeft.text}
                      {toilTooFew && " Ask your Watch or Crew Commander to add them, or to log this for you."}
                    </p>
                  )}
                </div>
              )}

              {/* ── Notes ── */}
              <div>
                <Label className="text-xs text-muted-foreground mb-1 block">Notes (optional)</Label>
                <Input aria-label="Notes"
                  placeholder="e.g. Course at Training Centre"
                  value={notes}
                  onChange={e => setNotes(e.target.value)}
                  className="h-10"
                />
              </div>

              <div className="flex gap-2">
                {editingId && (
                  <>
                    <Button
                      variant="outline"
                      className="flex-shrink-0"
                      onClick={finishEditing}
                    >
                      Cancel
                    </Button>
                    <Button
                      variant="outline"
                      className="flex-shrink-0 text-red-600 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-950/30"
                      disabled={deleteMutation.isPending}
                      onClick={() => confirmDelete({ id: editingId, type: type! }, finishEditing)}
                      aria-label="Delete booking"
                      title="Delete booking"
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </>
                )}
                <Button
                  className="w-full"
                  disabled={!canSubmit || toilTooFew || createMutation.isPending || updateMutation.isPending}
                  onClick={() => editingId ? updateMutation.mutate() : createMutation.mutate()}
                >
                  {(createMutation.isPending || updateMutation.isPending)
                    ? <><Loader2 className="h-4 w-4 animate-spin mr-2" /> {editingId ? "Saving…" : "Logging…"}</>
                    : editingId ? `Save Changes` : `Log ${TYPE_CONFIG[type].label}`
                  }
                </Button>
              </div>
            </>
          )}

          {/* ── Existing adjustments ── */}
          {existing.length > 0 && (
            <div className="border-t border-border pt-4 space-y-2">
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                Logged adjustments
              </p>
              {existing.map(a => {
                const cfg = TYPE_CONFIG[a.type];
                const Icon = cfg.icon;
                const sameDay = a.start_date === a.end_date;
                const dateStr = sameDay
                  ? fmt(String(a.start_date).split("T")[0])
                  : `${fmt(String(a.start_date).split("T")[0])} – ${fmt(String(a.end_date).split("T")[0])}`;
                return (
                  <div key={a.id} className={`flex items-center gap-2 rounded-xl border px-3 py-2 ${cfg.border} ${cfg.bg}`}>
                    <Icon className={`h-4 w-4 shrink-0 ${cfg.color}`} />
                    <div className="flex-1 min-w-0">
                      <p className={`text-xs font-semibold ${cfg.color}`}>
                        {cfg.label}
                        {a.user_id !== user?.id && a.user_name && (
                          <span className="font-normal text-muted-foreground"> · you're covering {a.user_name}</span>
                        )}
                      </p>
                      <p className="text-xs text-muted-foreground truncate">{dateStr}</p>
                      {a.type === "overtime" ? (
                        <p className="text-xs text-muted-foreground truncate">
                          {hoursText(Number(a.overtime_hours ?? 0))}hrs · {a.covering_watch} Watch · {a.shift_day_night ?? "Day"} Shift
                        </p>
                      ) : (a as any).toil_hours ? (
                        <p className="text-xs text-muted-foreground truncate">{toilNumber(Number((a as any).toil_hours))}hrs · {a.covering_name ? `Cover: ${a.covering_name}` : "No cover"}</p>
                      ) : (a as any).covering_watch ? (
                        <p className="text-xs text-muted-foreground truncate">{(a as any).covering_watch} Watch · {(a as any).shift_day_night ?? "Day"} Shift</p>
                      ) : a.covering_name ? (
                        <p className="text-xs text-muted-foreground truncate">Cover: {a.covering_name}</p>
                      ) : null}
                    </div>
                    <button
                      onClick={() => startEditing(a)}
                      className="shrink-0 h-6 w-6 rounded flex items-center justify-center text-muted-foreground hover:text-brand pointer-coarse:min-h-11 pointer-coarse:min-w-11"
                      title="Edit"
                    >
                      <Pencil className="h-3 w-3" />
                    </button>
                    <button
                      onClick={() => confirmDelete(a)}
                      disabled={deleteMutation.isPending}
                      className="shrink-0 h-6 w-6 rounded flex items-center justify-center text-muted-foreground hover:text-red-500 pointer-coarse:min-h-11 pointer-coarse:min-w-11"
                      title="Delete"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
    </>
  );
}
