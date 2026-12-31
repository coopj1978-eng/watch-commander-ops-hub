import { useState, useMemo, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/App";
import { useNavigate, useSearchParams } from "react-router-dom";
import { createPortal } from "react-dom";
import { useUserRole } from "@/lib/rbac";
import { useIsFeatureEnabled } from "@/lib/feature-flags";
import backend from "@/lib/backend";
import type { crewing, shift_adjustments } from "@/client";
import CalendarWidget, { viewRange, type CalendarViewType, type CalendarItem, type CalendarAnchor, type CalendarDayOpen, type RidingInfo } from "../components/CalendarWidget";
import CalendarFilters from "../components/CalendarFilters";
import { CalendarNewButton, CalendarNewFab, type NewKind } from "../components/CalendarNewMenu";
import CalendarEventPeek, { type PeekAction } from "../components/CalendarEventPeek";
import CalendarRidingPeek from "../components/CalendarRidingPeek";
import CalendarDayPeek from "../components/CalendarDayPeek";
import { CALENDAR_EVENTS_KEY, CALENDAR_STRENGTH_KEY, refreshCalendar, ROSTER_DAYS_KEY } from "@/lib/calendarQueries";
import EventForm, { type EventFormData, type EventWriting } from "../components/EventForm";
import InspectionEventModal, { type ExistingInspectionEvent } from "../components/InspectionEventModal";
import ShiftAdjustmentModal from "@/components/ShiftAdjustmentModal";
import RosterDayDialog from "@/components/RosterDayDialog";
import WatchRosterDays from "@/components/WatchRosterDays";
import { withRosterDays } from "@/lib/rosterDays";
import { useToast } from "@/components/ui/use-toast";
import { useConfirm } from "@/components/ConfirmBox";
import { DidntLoad } from "@/components/DidntLoad";
import type { CalendarVisibility } from "~backend/calendar/types";
import { getShiftForDate, getShiftsForDateRange, hasRotaConfig } from "@/lib/shiftRota";
import { shiftFromKey } from "@/lib/shiftStrip";
import { didntLoad, type Asked } from "@/lib/loads";
import { myDays as buildMyDays } from "@/lib/myShifts";
import { trainingLink } from "@/lib/watchFilters";
import ScheduleTrainingDialog from "@/components/ScheduleTrainingDialog";

// ─── Component ────────────────────────────────────────────────────────────────
// One calendar (Nov 2026 redesign): the grid gets the full width, with one
// header — where you are, which calendars, the view, and "New". The old left
// panel went: its mini month repeated the grid, and "Next up" repeated the
// shift shown on Home and in the title bar.
export default function UnifiedCalendar() {
  const { user } = useAuth();
  const { toast } = useToast();
  const confirm = useConfirm();
  const queryClient = useQueryClient();
  const userId = user?.id ?? "user_123";

  // View state
  // "?date=YYYY-MM-DD" (e.g. from the Tasks page's watch calendar) opens that day.
  const [searchParams, setSearchParams] = useSearchParams();
  const dateParam = searchParams.get("date");
  const [currentDate, setCurrentDate] = useState(() =>
    dateParam && /^\d{4}-\d{2}-\d{2}$/.test(dateParam) ? new Date(`${dateParam}T12:00:00`) : new Date()
  );
  const [view, setView] = useState<CalendarViewType>(dateParam ? "day" : "month");

  const role = useUserRole();
  const isManager = role === "WC" || role === "CC";
  const trainingOn = useIsFeatureEnabled("training");

  // Calendar visibility toggles. A firefighter's calendar is theirs first,
  // then the watch's (John, Nov 2026); inspections are WC/CC planning.
  const [visibleCalendars, setVisibleCalendars] = useState<Set<string>>(
    () => new Set(isManager
      ? ["station", "watch", "personal", "tasks", "inspections", "shifts"]
      : ["personal", "watch", "station", "tasks", "shifts"])
  );

  // Shift rota
  const userWatch = user?.watch_unit ?? "";


  // Event form dialog
  const [formOpen, setFormOpen] = useState(false);
  const [formDate, setFormDate] = useState<Date>(new Date());
  const [editingEvent, setEditingEvent] = useState<CalendarItem | null>(null);
  // Where the form pops up (beside the click on desktop; a sheet on phones),
  // and the dashed "new event" slot shown in Day/Week while adding.
  const [formAnchor, setFormAnchor] = useState<CalendarAnchor | null>(null);
  const [pendingSlot, setPendingSlot] = useState<Date | null>(null);
  // New events start on the calendar this person last picked (kept on this
  // device) until they pick another — at first, a firefighter's own.
  const firstCalendar: CalendarVisibility = isManager ? "station" : "personal";
  const [defaultCalendar, setDefaultCalendar] = useState<CalendarVisibility>(firstCalendar);
  const lastCalendarKey = `cal-last-calendar:${userId}`;
  const lastCalendar = (): CalendarVisibility => {
    try {
      const saved = localStorage.getItem(lastCalendarKey);
      if (saved === "station" || saved === "watch" || saved === "personal") return saved;
    } catch { /* storage unavailable */ }
    return firstCalendar;
  };
  const rememberCalendar = (calendar: CalendarVisibility) => {
    try { localStorage.setItem(lastCalendarKey, calendar); } catch { /* storage unavailable */ }
  };

  // What you clicked, shown before any editing (Nov 2026).
  const [peek, setPeek] = useState<{ item: CalendarItem; anchor: CalendarAnchor | null } | null>(null);
  // A day clicked in the month or the list: the day first — what's on it,
  // then the "New" choices for that day (John, Nov 2026).
  const [dayPeek, setDayPeek] = useState<CalendarDayOpen | null>(null);
  const [trainingDate, setTrainingDate] = useState<string | undefined>(undefined);
  const routerNavigate = useNavigate();

  // Inspection event modal
  const [inspectionModalOpen, setInspectionModalOpen] = useState(false);
  const [editingInspectionEvent, setEditingInspectionEvent] = useState<ExistingInspectionEvent | null>(null);

  // Shift adjustment modal
  const [shiftAdjModalOpen, setShiftAdjModalOpen] = useState(false);
  const [shiftAdjDate, setShiftAdjDate] = useState<Date | undefined>(undefined);
  // A booking clicked on the calendar opens in the booking form, so its
  // TOIL hours, cover and linked entries stay in step.
  const [bookingToEdit, setBookingToEdit] = useState<shift_adjustments.ShiftAdjustment | null>(null);
  // A WC/CC can look at (and add to / change) another watch's calendar —
  // things move while a watch is off shift.
  const [viewWatch, setViewWatch] = useState("");
  const watchShown = (isManager && viewWatch) || userWatch;

  // Schedule Training modal — opens from "New"
  const [trainingModalOpen, setTrainingModalOpen] = useState(false);

  // Phones show a month with the picked day under it, or the list.
  const isPhone = typeof window !== "undefined" && window.innerWidth < 768;
  const rangeView: CalendarViewType = isPhone ? (view === "agenda" ? "agenda" : "month") : view;

  // ─── Date range for queries ─────────────────────────────────────────────────
  // Exactly what the view shows (whole weeks for a month, to the end of the
  // last day) — the grid and the queries can't disagree.
  const { start, end } = viewRange(rangeView, currentDate);
  const startISO = start.toISOString();
  const endISO = end.toISOString();

  // ─── Queries ────────────────────────────────────────────────────────────────
  // Everything you may see in the range, in one go — the server applies the
  // calendar's rules (no one else's personal entries or reminders; watch
  // events for the watch shown). The calendars menu then filters on screen.
  const eventsQ = useQuery({
    queryKey: [CALENDAR_EVENTS_KEY, watchShown, startISO, endISO],
    queryFn: async () => {
      const r = await backend.calendar.list({
        watch: isManager ? watchShown : undefined,
        start_date: startISO,
        end_date: endISO,
        limit: 1000,
      });
      return r.events;
    },
  });
  const rangeEvents = eventsQ.data ?? [];
  const eventsFailed = didntLoad(eventsQ);

  // WC/CC: how many each of the watch's shifts can ride (with the rota on).
  const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const showRiding = isManager && visibleCalendars.has("shifts") && hasRotaConfig(watchShown);
  const strengthQ = useQuery({
    queryKey: [CALENDAR_STRENGTH_KEY, watchShown, ymd(start), ymd(end)],
    queryFn: () => backend.crewing.strength({ watch: watchShown, start_date: ymd(start), end_date: ymd(end) }),
    enabled: showRiding,
    staleTime: 60_000,
  });
  const strength = strengthQ.data;
  const [ridingPeek, setRidingPeek] = useState<{ shift: crewing.ShiftStrength; anchor: CalendarAnchor | null } | null>(null);
  const riding = useMemo<RidingInfo | undefined>(() => {
    if (!showRiding || !strength) return undefined;
    return {
      byDate: new Map(strength.shifts.map((s) => [s.date, s])),
      onOpen: (shift, anchor) => { setPeek(null); setRidingPeek({ shift, anchor: anchor ?? null }); },
    };
  }, [showRiding, strength]);

  // Your own calendar: on your own watch with "My calendar" showing, your
  // bookings say whether you're off or in (a flexi day, an orange day…), and
  // a Flexi/H4H you've asked for shows until it's decided.
  const showMine = visibleCalendars.has("personal") && !!userWatch && watchShown === userWatch;
  const bookingsQ = useQuery({
    queryKey: [CALENDAR_EVENTS_KEY, "my-bookings", userId, ymd(start), ymd(end)],
    queryFn: () => backend.shift_adjustments.list({ involving_user_id: userId, start_date: ymd(start), end_date: ymd(end) }),
    enabled: showMine,
    staleTime: 60_000,
  });
  const requestsQ = useQuery({
    queryKey: ["shift-requests", "mine"],
    queryFn: () => backend.shift_adjustments.listRequests({ scope: "mine" }),
    enabled: showMine,
    staleTime: 60_000,
  });
  // Your own orange days and purple shifts from the yearly schedule: an
  // orange day is faint until you or your WC/CC confirm it (John, 25 Nov 2026).
  const rosterQ = useQuery({
    queryKey: [ROSTER_DAYS_KEY, "mine", userId, ymd(start), ymd(end)],
    queryFn: () => backend.shift_adjustments.listRosterDays({ from: ymd(start), to: ymd(end) }),
    enabled: showMine,
    staleTime: 60_000,
  });
  const [myBookings, myRequests, myRoster] = [bookingsQ.data, requestsQ.data, rosterQ.data];
  const [rosterDay, setRosterDay] = useState<shift_adjustments.RosterDay | null>(null);
  const myDays = useMemo(() => {
    if (!showMine) return undefined;
    const days: string[] = [];
    for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) days.push(ymd(d));
    const watchShift = (day: string) => {
      const s = getShiftForDate(userWatch, new Date(`${day}T12:00:00`));
      return !s || s.isLeave ? null : s.shiftType.includes("Night") ? "Night" : s.shiftType.includes("Day") ? "Day" : null;
    };
    const booked = buildMyDays(myBookings?.adjustments ?? [], userId, days, watchShift, myRequests?.requests ?? []);
    return withRosterDays(booked, myRoster?.days ?? [], userId);
  }, [showMine, myBookings, myRequests, myRoster, userId, userWatch, startISO, endISO]);

  const tasksQ = useQuery({
    queryKey: ["cal-tasks", userId, startISO, endISO],
    queryFn: async () => {
      const r = await backend.task.list({ assigned_to: userId, limit: 500 });
      return r.tasks.filter((t) => {
        if (!t.due_at) return false;
        const d = new Date(t.due_at as string);
        return d >= start && d <= end;
      });
    },
    enabled: visibleCalendars.has("tasks"),
  });

  const inspectionsQ = useQuery({
    queryKey: ["cal-inspections", userId, startISO, endISO],
    queryFn: async () => {
      const r = await backend.inspection.list({ limit: 500 });
      return r.inspections.filter((ins) => {
        const d = new Date(ins.scheduled_for as string);
        return d >= start && d <= end;
      });
    },
    enabled: visibleCalendars.has("inspections"),
  });
  const [tasks, inspections] = [tasksQ.data ?? [], inspectionsQ.data ?? []];

  // Whatever goes on the days shown, of what's switched on.
  const onTheDays: Asked[] = [
    eventsQ,
    ...(showRiding ? [strengthQ] : []),
    ...(showMine ? [bookingsQ, requestsQ, rosterQ] : []),
    ...(visibleCalendars.has("tasks") ? [tasksQ] : []),
    ...(visibleCalendars.has("inspections") ? [inspectionsQ] : []),
  ];

  // ─── Mutations ───────────────────────────────────────────────────────────────
  const createMutation = useMutation({
    mutationFn: (data: EventFormData) =>
      backend.calendar.create({
        title: data.title,
        description: data.description,
        event_type: data.event_type as any,
        calendar_visibility: data.calendar_visibility,
        start_time: data.start_time instanceof Date ? data.start_time.toISOString() : data.start_time,
        end_time: data.end_time instanceof Date ? data.end_time.toISOString() : data.end_time,
        all_day: data.all_day,
        // Only set user_id for personal events — station/watch events are shared
        user_id: data.calendar_visibility === "personal" ? userId : undefined,
        is_watch_event: data.is_watch_event,
        location: data.location,
        // Watch events go on the watch calendar being viewed.
        watch: data.calendar_visibility === "watch" ? watchShown : undefined,
        created_by: userId,
        reminder: data.reminder || undefined,
      }),
    onSuccess: () => {
      invalidateCalendarQueries();
      toast({ title: "Event added" });
      closeForm();
    },
    onError: (e: Error) => toast({ title: "The event wasn't added", description: e.message, variant: "destructive" }),
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, data }: { id: number; data: EventFormData }) =>
      backend.calendar.update(id, {
        user_id: userId,
        updates: {
          title: data.title,
          description: data.description,
          event_type: data.event_type as any,
          calendar_visibility: data.calendar_visibility,
          start_time: data.start_time instanceof Date ? data.start_time.toISOString() : data.start_time,
          end_time: data.end_time instanceof Date ? data.end_time.toISOString() : data.end_time,
          all_day: data.all_day,
          location: data.location,
          change_note: data.change_note,
          reminder: data.reminder,
        },
      }),
    onSuccess: () => {
      invalidateCalendarQueries();
      toast({ title: "Event saved" });
      closeForm();
    },
    onError: (e: Error) => toast({ title: "The event wasn't saved", description: e.message, variant: "destructive" }),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => backend.calendar.deleteEvent(id, { user_id: userId }),
    onSuccess: () => {
      invalidateCalendarQueries();
      toast({ title: "Event deleted" });
      closeForm();
    },
    onError: (e: Error) => toast({ title: "The event wasn't deleted", description: e.message, variant: "destructive" }),
  });

  // Strike through (kept on the calendar with the reason) / reinstate.
  const cancelMutation = useMutation({
    mutationFn: ({ id, reason }: { id: number; reason: string }) =>
      backend.calendar.cancelEvent(id, { reason }),
    onSuccess: () => {
      invalidateCalendarQueries();
      queryClient.invalidateQueries({ queryKey: ["tasks"] });
      toast({ title: "Event struck through", description: "It stays on the calendar with your reason." });
      closeForm();
    },
    onError: (err: any) =>
      toast({ title: "The event wasn't cancelled", description: err?.message, variant: "destructive" }),
  });

  const reinstateMutation = useMutation({
    mutationFn: (id: number) => backend.calendar.reinstateEvent(id),
    onSuccess: () => {
      invalidateCalendarQueries();
      queryClient.invalidateQueries({ queryKey: ["tasks"] });
      toast({ title: "Event reinstated" });
      closeForm();
    },
    onError: (err: any) =>
      toast({ title: "The event wasn't reinstated", description: err?.message, variant: "destructive" }),
  });

  function invalidateCalendarQueries() {
    refreshCalendar(queryClient);
  }

  // ─── Handlers ────────────────────────────────────────────────────────────────
  const handleSlotClick = (date: Date, anchor?: CalendarAnchor) => {
    setFormDate(date);
    setEditingEvent(null);
    setDefaultCalendar(lastCalendar());
    setFormAnchor(anchor ?? null);
    setPendingSlot(view === "week" || view === "day" ? date : null);
    setFormOpen(true);
  };

  // "?new=1" (the quick-add button) opens a new event at the next hour, or for
  // a shift still to come ("&shift=2027-01-01-night", from Home) when it starts.
  useEffect(() => {
    if (searchParams.get("new") !== "1") return;
    const now = new Date();
    const shift = shiftFromKey(searchParams.get("shift"), now);
    setSearchParams((p) => { p.delete("new"); p.delete("shift"); return p; }, { replace: true });
    const nextHour = new Date(now);
    nextHour.setHours(now.getHours() + 1, 0, 0, 0);
    handleSlotClick(shift && shift.start > now ? shift.start : nextHour);
  }, [searchParams]);

  const closeForm = () => {
    setFormOpen(false);
    setEditingEvent(null);
    setFormAnchor(null);
    setPendingSlot(null);
  };

  // Clicking anything on the calendar shows its card first.
  const handleEventClick = (item: CalendarItem, anchor?: CalendarAnchor) => {
    setPeek({ item, anchor: anchor ?? null });
  };

  // The card's button: what "change it" means for this kind of entry.
  const peekAction = (item: CalendarItem, anchor: CalendarAnchor | null): PeekAction | undefined => {
    if (item.type === "inspection") return undefined;
    if (item.type === "task") {
      return { label: "Open on the task board", icon: "open", onClick: () => routerNavigate("/tasks", { state: { openTask: item.data } }) };
    }
    const data = item.data as { shift_adjustment_id?: number | null; source_type?: string | null; watch?: string | null };
    // The session itself lives on the Training page; this is its copy.
    if (data?.source_type === "training") {
      return trainingOn ? { label: "Open Training", icon: "open", onClick: () => routerNavigate(trainingLink(data.watch)) } : undefined;
    }
    // Yours, and it follows the date on the skill.
    if (data?.source_type === "skill") {
      return { label: "Open your skills", icon: "open", onClick: () => routerNavigate("/profile?tab=skills") };
    }
    const label = data?.shift_adjustment_id ? "Open booking" : data?.source_type ? "Edit inspection" : "Edit";
    return { label, onClick: () => { setPeek(null); openEditor(item, anchor ?? undefined); } };
  };

  const openEditor = async (item: CalendarItem, anchor?: CalendarAnchor) => {
    const eventData = item.data as any;

    // TOIL / H4H / Flexi etc. — the person it belongs to, the person
    // covering, or a WC/CC edit it as a booking. Anyone else just sees it.
    if (eventData?.shift_adjustment_id) {
      const booking = await backend.shift_adjustments
        .list({ id: eventData.shift_adjustment_id })
        .then((r) => r.adjustments[0])
        .catch(() => undefined);
      const canEdit =
        !!booking &&
        (booking.user_id === user?.id ||
          booking.covering_user_id === user?.id ||
          role === "WC" ||
          role === "CC");
      if (canEdit) {
        setBookingToEdit(booking);
        return;
      }
      toast({ variant: "info", title: "Only they, whoever's covering, or a WC/CC can change this booking." });
      return;
    }

    // If this event has an inspection source, open the inspection edit modal
    if (eventData?.source_type) {
      setEditingInspectionEvent({
        id: eventData.id,
        title: eventData.title,
        source_type: eventData.source_type,
        source_id: eventData.source_id ?? null,
        location: eventData.location ?? null,
        start_time: typeof eventData.start_time === "string" ? eventData.start_time : eventData.start_time?.toISOString(),
        end_time: typeof eventData.end_time === "string" ? eventData.end_time : eventData.end_time?.toISOString(),
        calendar_visibility: eventData.calendar_visibility ?? "watch",
        color: eventData.color ?? null,
      });
      setInspectionModalOpen(true);
      return;
    }

    // Standard calendar event form
    setFormDate(item.startTime);
    setFormAnchor(anchor ?? null);
    setPendingSlot(null);
    setEditingEvent(item);
    setDefaultCalendar(item.calendarType as CalendarVisibility);
    setFormOpen(true);
  };

  const handleFormSubmit = (data: EventFormData) => {
    if (editingEvent) {
      updateMutation.mutate({ id: editingEvent.id, data });
    } else {
      createMutation.mutate(data);
    }
  };

  const handleDelete = async () => {
    if (!editingEvent) return;
    const isBooking = !!(editingEvent.data as { shift_adjustment_id?: number | null })?.shift_adjustment_id;
    if (await confirm({
      title: `Delete “${editingEvent.title}”?`,
      body: isBooking
        ? "This cancels the whole booking: any TOIL hours are given back and the cover comes off the calendar."
        : "It can't be brought back.",
      yes: "Delete",
    })) deleteMutation.mutate(editingEvent.id);
  };

  const toggleCalendar = (key: string) => {
    setVisibleCalendars((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  // ─── Shift schedule (computed, no network call needed) ───────────────────────
  const shiftSchedule = useMemo(() => {
    // The shift pattern of the watch whose calendar is being viewed.
    if (!hasRotaConfig(watchShown) || !visibleCalendars.has("shifts")) return [];
    return getShiftsForDateRange(watchShown, new Date(startISO), new Date(endISO));
  }, [watchShown, startISO, endISO, visibleCalendars]);

  // ─── Render ──────────────────────────────────────────────────────────────────
  // Personal is strictly yours: an entry you logged for someone else (their
  // TOIL, say) already shows on the watch calendar.
  const layered = rangeEvents.filter((e) => {
    const cal = e.calendar_visibility ?? "station";
    if (cal === "personal") return visibleCalendars.has("personal") && e.user_id === userId;
    return visibleCalendars.has(cal);
  });
  // A booking (TOIL, H4H, flexi…) is written twice — "Flexi Day" on your own
  // calendar and "Evan Shaw – Flexi Day" on the watch's. When you can see
  // your own copy, the watch's copy of the same booking would just repeat it.
  const mineBooked = new Set(
    layered
      .filter((e) => e.calendar_visibility === "personal" && e.shift_adjustment_id)
      .map((e) => e.shift_adjustment_id)
  );
  const allEvents = layered.filter(
    (e) => !(e.calendar_visibility === "watch" && e.shift_adjustment_id && mineBooked.has(e.shift_adjustment_id))
  );

  // "New": an event starts on the day in view (the next hour if that's
  // today); the other forms open with that day too.
  const newDay = (() => {
    const today = new Date();
    const inRange = today >= start && today <= new Date(end.getTime() + 86400000);
    const base = isPhone ? new Date(currentDate) : inRange ? today : new Date(start);
    if (base.toDateString() === today.toDateString()) {
      base.setHours(today.getHours() + 1, 0, 0, 0);
    } else {
      base.setHours(9, 0, 0, 0);
    }
    return base;
  })();

  // A new event on a day starts at 09:00 (the next hour if that's today).
  const startOn = (day: Date) => {
    const at = new Date(day);
    const today = new Date();
    if (at.toDateString() === today.toDateString()) at.setHours(today.getHours() + 1, 0, 0, 0);
    else at.setHours(9, 0, 0, 0);
    return at;
  };

  // "New" in the toolbar uses the day in view; the day card passes its own day.
  const onNew = (kind: NewKind, day: Date = newDay, anchor?: CalendarAnchor) => {
    if (kind === "event") handleSlotClick(day, anchor);
    else if (kind === "shift") { setShiftAdjDate(day); setShiftAdjModalOpen(true); }
    else if (kind === "inspection") { setFormDate(day); setInspectionModalOpen(true); }
    else { setTrainingDate(day === newDay ? undefined : ymd(day)); setTrainingModalOpen(true); }
  };

  const filters = (
    <CalendarFilters
      visible={visibleCalendars}
      onToggle={toggleCalendar}
      watchShown={watchShown}
      userWatch={userWatch}
      isManager={isManager}
      onWatchChange={setViewWatch}
      compact={isPhone}
    />
  );

  // Where the add/edit panel sits: beside the click on desktop, a bottom
  // sheet on phones (or centred if there's no click position).
  const popStyle = (anchor: CalendarAnchor | null, width: number, tall: number): React.CSSProperties => {
    const base: React.CSSProperties = {
      position: "absolute", background: "var(--cal-surface)", border: "1px solid var(--cal-line)",
      boxShadow: "var(--cal-pop)", overflowY: "auto", overflowX: "hidden", boxSizing: "border-box", color: "var(--cal-ink)", padding: 20,
    };
    if (isPhone) {
      return { ...base, left: 0, right: 0, bottom: 0, maxHeight: "min(92dvh, 100dvh - 8px - env(safe-area-inset-top, 0px))", borderRadius: "24px 24px 0 0", padding: "20px 20px calc(20px + var(--home-bar))" };
    }
    if (!anchor) {
      return { ...base, left: "50%", top: "50%", transform: "translate(-50%, -50%)", width, maxHeight: "calc(100vh - 32px)", borderRadius: 22 };
    }
    const vw = window.innerWidth, vh = window.innerHeight;
    const right = anchor.x + 16;
    const left = right + width <= vw - 16 ? right : Math.max(16, anchor.x - 16 - width);
    const top = Math.max(16, Math.min(anchor.y - 120, vh - 16 - tall));
    return { ...base, left, top, width, maxHeight: vh - top - 16, borderRadius: 22 };
  };
  /** The same, for the event form, which is a pop-up like the others: a sheet on a phone. */
  const besideClick = (width: number, tall: number): React.CSSProperties | undefined => {
    if (isPhone || !formAnchor) return undefined;
    const { left, top, maxHeight } = popStyle(formAnchor, width, tall);
    return { left, top, width, maxHeight };
  };
  const writing: EventWriting | null = formOpen
    ? { date: formDate, event: editingEvent?.data as unknown as EventWriting["event"], calendar: defaultCalendar, beside: besideClick(420, 700) }
    : null;

  return (
    <div className="cal-ui">
      {didntLoad(...onTheDays) && (
        <DidntLoad
          what={eventsFailed ? "The calendar" : "Some of the calendar"}
          so="so a day may look empty when it isn't"
          of={onTheDays}
          className="mb-3 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-foreground"
        />
      )}
      <CalendarWidget
        loading={!eventsQ.data && !eventsFailed}
        failed={eventsFailed}
        events={allEvents as any}
        tasks={(visibleCalendars.has("tasks") ? tasks : []) as any}
        inspections={(visibleCalendars.has("inspections") ? inspections : []) as any}
        shiftSchedule={shiftSchedule}
        userWatch={visibleCalendars.has("shifts") ? watchShown : undefined}
        currentDate={currentDate}
        onDateChange={setCurrentDate}
        view={view}
        onViewChange={setView}
        onSlotClick={handleSlotClick}
        onDayOpen={(day) => { setPeek(null); setRidingPeek(null); setDayPeek(day); }}
        onEventClick={handleEventClick}
        pendingSlot={formOpen && !editingEvent ? pendingSlot : null}
        filters={filters}
        newButton={<CalendarNewButton onPick={onNew} isManager={isManager} />}
        riding={riding}
        myDays={myDays}
        onMyDayClick={(note) => {
          // An orange or purple day opens its own card (confirm, or take it off).
          const mine = note.rosterId != null ? myRoster?.days.find((d) => d.id === note.rosterId) : undefined;
          if (mine) { setRosterDay(mine); return; }
          const booking = myBookings?.adjustments.find((a) => Number(a.id) === note.bookingId);
          if (booking) setBookingToEdit(booking);
        }}
      />

      {/* WC/CC: the watch's orange and purple days this month, to confirm who's in */}
      {isManager && rangeView !== "year" && (
        <WatchRosterDays watch={watchShown} from={ymd(start)} to={ymd(end)} meId={userId} onOpen={setRosterDay} />
      )}

      {/* Phones: the calendar's own "+" (the app-wide one is hidden here) */}
      <CalendarNewFab
        onPick={onNew}
        isManager={isManager}
        dayLabel={currentDate.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })}
      />

      {/* ── Add an event, or change one ───────────────────────────────────── */}
      <EventForm
        writing={writing}
        watchName={watchShown}
        busy={createMutation.isPending || updateMutation.isPending || cancelMutation.isPending || reinstateMutation.isPending || deleteMutation.isPending}
        onSubmit={handleFormSubmit}
        onClose={closeForm}
        onDelete={handleDelete}
        onStrike={(reason) => { if (editingEvent) cancelMutation.mutate({ id: editingEvent.id, reason }); }}
        onReinstate={() => { if (editingEvent) reinstateMutation.mutate(editingEvent.id); }}
        onCalendarPick={rememberCalendar}
      />

      {/* ── What you clicked ─────────────────────────────────────────────────── */}
      {peek && createPortal(
        <div className="cal-ui" style={{ position: "fixed", inset: 0, zIndex: 60 }}>
          <div
            onClick={() => setPeek(null)}
            style={{ position: "absolute", inset: 0, background: isPhone || !peek.anchor ? "var(--cal-scrim)" : "var(--cal-scrim-faint)" }}
          />
          <CalendarEventPeek
            item={peek.item}
            watchName={watchShown}
            style={popStyle(peek.anchor, 360, 380)}
            onClose={() => setPeek(null)}
            primary={peekAction(peek.item, peek.anchor)}
          />
        </div>,
        document.body
      )}

      {/* ── The day you clicked: what's on it, and adding to it ────────────── */}
      {dayPeek && createPortal(
        <div className="cal-ui" style={{ position: "fixed", inset: 0, zIndex: 60 }}>
          <div
            onClick={() => setDayPeek(null)}
            style={{ position: "absolute", inset: 0, background: isPhone || !dayPeek.anchor ? "var(--cal-scrim)" : "var(--cal-scrim-faint)" }}
          />
          <CalendarDayPeek
            day={dayPeek}
            isManager={isManager}
            style={popStyle(dayPeek.anchor ?? null, 440, 560)}
            onClose={() => setDayPeek(null)}
            onOpenItem={(item) => { setDayPeek(null); handleEventClick(item, dayPeek.anchor); }}
            onOpenBooking={() => {
              const rosterId = dayPeek.note?.rosterId;
              const mine = rosterId != null ? myRoster?.days.find((d) => d.id === rosterId) : undefined;
              if (mine) { setDayPeek(null); setRosterDay(mine); return; }
              const booking = myBookings?.adjustments.find((a) => Number(a.id) === dayPeek.note?.bookingId);
              if (booking) { setDayPeek(null); setBookingToEdit(booking); }
            }}
            onAdd={(kind) => { setDayPeek(null); onNew(kind, startOn(dayPeek.date), dayPeek.anchor); }}
            loading={!eventsQ.data && !eventsFailed}
            failed={eventsFailed}
          />
        </div>,
        document.body
      )}

      {/* ── A shift's riding count ─────────────────────────────────────────── */}
      {ridingPeek && riding && createPortal(
        <div className="cal-ui" style={{ position: "fixed", inset: 0, zIndex: 60 }}>
          <div
            onClick={() => setRidingPeek(null)}
            style={{ position: "absolute", inset: 0, background: isPhone || !ridingPeek.anchor ? "var(--cal-scrim)" : "var(--cal-scrim-faint)" }}
          />
          <CalendarRidingPeek
            shift={ridingPeek.shift}
            watch={watchShown}
            style={popStyle(ridingPeek.anchor, 360, 420)}
            onClose={() => setRidingPeek(null)}
            onOpenBoard={() => {
              const s = ridingPeek.shift;
              routerNavigate(`/handover?tab=crewing&date=${s.date}&shift=${encodeURIComponent(s.shift_type)}&watch=${encodeURIComponent(watchShown)}`);
            }}
          />
        </div>,
        document.body
      )}

      {/* ── Inspection event modal (create + edit) ──────────────────────────── */}
      <InspectionEventModal
        open={inspectionModalOpen}
        onClose={() => { setInspectionModalOpen(false); setEditingInspectionEvent(null); }}
        defaultDate={formDate}
        editingEvent={editingInspectionEvent}
      />

      {/* ── Shift adjustment modal ───────────────────────────────────────────── */}
      <ShiftAdjustmentModal
        open={shiftAdjModalOpen}
        onClose={() => setShiftAdjModalOpen(false)}
        defaultDate={shiftAdjDate}
      />
      <ShiftAdjustmentModal
        open={!!bookingToEdit}
        onClose={() => setBookingToEdit(null)}
        editAdjustment={bookingToEdit}
      />

      <RosterDayDialog
        open={!!rosterDay}
        onOpenChange={(o) => { if (!o) setRosterDay(null); }}
        day={rosterDay}
        meId={userId}
      />

      {/* ── Schedule Training modal ──────────────────────────────────────────── */}
      <ScheduleTrainingDialog
        open={trainingModalOpen}
        onOpenChange={setTrainingModalOpen}
        watch={userWatch}
        defaultDate={trainingDate}
      />
    </div>
  );
}
