import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/App";
import backend from "@/lib/backend";
import { CalendarRange, Check, Filter, LayoutGrid, List, PanelRightClose, PanelRightOpen, Plus, Search, X as XIcon } from "lucide-react";
import { DidntLoad } from "@/components/DidntLoad";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/components/ui/use-toast";
import { ToastAction } from "@/components/ui/toast";
import { SearchField } from "@/components/SearchField";
import { useUserRole } from "@/lib/rbac";
import TaskBoard from "@/components/TaskBoard";
import TaskList from "@/components/TaskList";
import TaskDetailDrawer from "@/components/TaskDetailDrawer";
import TaskTemplateManager from "@/components/TaskTemplateManager";
import TaskSidePanel, { TaskUpcomingCard } from "@/components/TaskSidePanel";
import FilterLine, { type FilterOn } from "@/components/tasks/FilterLine";
import RoutinePlanner from "@/components/tasks/RoutinePlanner";
import ShiftProgress from "@/components/tasks/ShiftProgress";
import ShiftStrip from "@/components/tasks/ShiftStrip";
import ShiftPlanView from "@/components/tasks/ShiftPlanView";
import type { CardDoes } from "@/components/tasks/ShiftCard";
import { didntLoad } from "@/lib/loads";
import { carriedOver, patchPlanItems } from "@/lib/shiftPlan";
import { neighbourShift, nextShiftOf, sameWatch, shiftAt, shiftFromKey, shiftWhen as shiftTime, shiftsToShow, type StripShift } from "@/lib/shiftStrip";
import { autoStatusFor, canTickTask, personTint, useIsPhone } from "@/lib/taskUi";
import { stillOn } from "@/lib/stillOn";
import { useKeptSearch, usePageSettings } from "@/lib/usePageSettings";
import { SHIFT_PLAN_KEY, useShiftPlan } from "@/lib/useShiftPlan";
import { NO_BOARD_FILTERS, NO_LIST_FILTERS, boardFiltersFromUrl, showsOnBoard, tidyBoardFilters, tidyListFilters, tidyShiftRow, type BoardFilters } from "@/lib/taskFilters";
import { TASK_LABELS } from "@/lib/taskLabels";
import { TUCKED_AWAY, useScrollingDown } from "@/lib/useScrollingDown";
import type { task } from "~backend/client";
import type { Task, ChecklistItem, TaskTemplate, TaskColumn } from "~backend/task/types";

const NO_TASKS: Task[] = [];

export default function Tasks() {
  const { user } = useAuth();
  const userRole = useUserRole();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const navigateTo = useNavigate();

  // The shift board, or every task. Which one is in the address (?view=list),
  // so Back returns to it; the menu, and every "Shift board" link, open the board.
  const viewMode = searchParams.get("view") === "list" ? "list" : "board";
  const setViewMode = (view: "board" | "list") =>
    setSearchParams((p) => { if (view === "list") p.set("view", view); else p.delete("view"); return p; }, { replace: true, state: location.state });
  const [showTemplateManager, setShowTemplateManager] = useState(false);
  const [showRoutines, setShowRoutines] = useState(false);
  /** The card Routines opens at, when it's opened from one on the board. */
  const [routineCard, setRoutineCard] = useState<number | null>(null);
  const openRoutines = (card?: number) => { setRoutineCard(card ?? null); setShowRoutines(true); };
  // The panel beside the board (missed checks, Upcoming) folds away (remembered per device).
  const [calOpen, setCalOpen] = useState(() => { try { return localStorage.getItem("tasks-cal-panel") !== "closed"; } catch { return true; } });
  const toggleCal = () => setCalOpen((open) => {
    try { localStorage.setItem("tasks-cal-panel", open ? "closed" : "open"); } catch { /* private mode */ }
    return !open;
  });
  const [selectedTask, setSelectedTask] = useState<Task | null>(null);
  const [isNewTask, setIsNewTask] = useState(false);

  // ── Filters ──────────────────────────────────────────────────────────────
  // The board, the list and the row of shifts each open as this person last
  // left them, on any computer or phone; a link that asks for its own wins
  // (lib/taskFilters, lib/usePageSettings).
  const [link] = useState(() => boardFiltersFromUrl(searchParams));
  const keptBoard = usePageSettings("tasks-board", tidyBoardFilters, link);
  const keptList = usePageSettings("tasks-list", tidyListFilters);
  const keptRow = usePageSettings("tasks-shifts", tidyShiftRow);
  const [search, setSearch] = useKeptSearch("tasks-search", !!link);
  const [listSearch, setListSearch] = useKeptSearch("tasks-list-search");
  const [showFilterSheet, setShowFilterSheet] = useState(false);
  const [showFilterPop, setShowFilterPop] = useState(false);
  const isPhone = useIsPhone();
  const tuckedAway = useScrollingDown();

  const canAssignTasks = ["WC", "CC"].includes(userRole);
  const canManageChecks = canAssignTasks || !!user?.is_admin;
  const canEditStatus = ["WC", "CC", "FF"].includes(userRole);
  const watchName = user?.watch_unit ?? "Watch";

  const tasksQ = useQuery({
    queryKey: ["tasks", user?.watch_unit],
    queryFn: async () => (await backend.task.list({ watch_unit: user?.watch_unit, limit: 1000 })).tasks as unknown as Task[],
    enabled: !!user,
  });
  const tasks = tasksQ.data ?? NO_TASKS;

  // ── The shift board ─────────────────────────────────────────────────────
  // "duty": the watch on duty now — everyone working this shift (head-for-heads
  // and overtime too) sees the same board. "mine": your own watch's current
  // or next shift. Station checks, the watch's tasks due by the end of the
  // shift (unfinished ones roll on by themselves) and the calendar's tasks.
  // Opens on your own watch (John, 25 Nov 2026: "I'd like it to default to my
  // watch's tasks … with the option to change to the shift that's on that
  // day … the same for all accounts"). Someone with no watch gets the watch
  // on duty, as there's nothing else to show.
  const [boardView, setBoardView] = useState<"duty" | "mine">("mine");
  const shiftQ = useQuery({
    queryKey: ["tasks", "shift", boardView, user?.watch_unit],
    queryFn: () => backend.task.shiftBoard({ watch: boardView === "mine" ? user?.watch_unit : undefined }),
    enabled: !!user,
    refetchInterval: 60_000, // rolls over when the shift does
  });
  const shiftData = shiftQ.data;
  const shift = shiftData?.shift;
  const shiftTasks = useMemo(() => (shiftData?.tasks ?? []) as unknown as Task[], [shiftData]);
  const boardWatch = shift?.watch ?? user?.watch_unit;
  const myWatchOnDuty = !shiftData || (shiftData.on_duty_watch ?? "").toLowerCase() === (user?.watch_unit ?? "").toLowerCase();

  // ── Every shift to scroll through (John, Dec 2026) ─────────────────────
  // The shift that's on now is the live board. Any other opens in full, with
  // everything it has on the one page: "click on the tomorrow button or next
  // shift and it should bring everything up in full". It's in the page's
  // address (?shift=2026-12-23-day), so the phone's Back goes to the board.
  const shiftKey = searchParams.get("shift");
  const planShift = useMemo(() => shiftFromKey(shiftKey, new Date()), [shiftKey]);
  const planWhen = planShift && shiftTime(planShift, new Date());
  const plan = useShiftPlan(planShift);
  const planTasks = useMemo(() => (plan.data?.items ?? []).flatMap((i) => (i.task ? [i.task as unknown as Task] : [])), [plan.data]);

  // The row can be kept to your own watch's shifts. Until that's changed it's as
  // this device had it, from before it was kept on the account.
  const [hadOnlyMine] = useState(() => { try { return localStorage.getItem("tasks-strip-mine") === "yes"; } catch { return false; } });
  const onlyMine = keptRow.value?.onlyMine ?? hadOnlyMine;
  const nowShift = shiftAt(new Date());
  const strip = useMemo(() => shiftsToShow(new Date(), user?.watch_unit, onlyMine), [nowShift.key, user?.watch_unit, onlyMine]);
  const myNext = useMemo(() => nextShiftOf(user?.watch_unit, new Date()), [nowShift.key, user?.watch_unit]);
  const liveKey = shift ? `${shift.date}-${shift.type}` : nowShift.key;

  const cameFromBoard = !!(location.state as { fromBoard?: boolean } | null)?.fromBoard;
  const backToBoard = () => {
    if (!searchParams.get("shift")) return;
    // Back out of it when it was opened from here, so Back doesn't open it again.
    if (cameFromBoard) navigateTo(-1);
    else setSearchParams((p) => { p.delete("shift"); return p; }, { replace: true });
  };
  const openShift = (s: StripShift) => {
    if (s.key === planShift?.key) return;
    window.scrollTo({ top: 0 });
    // From one shift to the next takes its place, so Back is always the board.
    setSearchParams((p) => { p.set("shift", s.key); return p; }, { replace: !!planShift, state: { fromBoard: planShift ? cameFromBoard : true } });
  };
  const pickShift = (s: StripShift) => {
    if (s.key !== nowShift.key) { openShift(s); return; }
    setBoardView(sameWatch(s.watch, user?.watch_unit) ? "mine" : "duty");
    backToBoard();
  };

  const columnsQ = useQuery({
    queryKey: ["task-columns"],
    queryFn: async () => (await backend.task.listColumns()).columns,
  });
  const columns = (columnsQ.data ?? []) as unknown as TaskColumn[];

  // ── People (names → initials for cards and the "filter by person" row) ─
  const { data: peopleData } = useQuery({
    queryKey: ["people-for-tasks"],
    queryFn: async () => (await backend.profile.listWithUsers({ limit: 500 })).people ?? [],
    staleTime: 5 * 60 * 1000,
  });
  const initialsOf = (name: string) => name.split(/\s+/).filter(Boolean).map((n) => n[0]).join("").toUpperCase().slice(0, 2) || "?";

  const userMap = useMemo(() => {
    const map: Record<string, { initials: string; colour: string }> = {};
    for (const p of peopleData ?? []) {
      const name = p.user.name || p.user.email?.split("@")[0] || "?";
      map[p.user.id] = { initials: initialsOf(name), colour: "" };
    }
    return map;
  }, [peopleData]);

  // This watch's members for the person filter (you first).
  const people = useMemo(() => {
    const watch = (user?.watch_unit ?? "").toLowerCase();
    return (peopleData ?? [])
      .filter((p) => watch && (p.user.watch_unit ?? "").toLowerCase() === watch)
      .map((p) => {
        const name = p.user.name || p.user.email?.split("@")[0] || "?";
        return { id: p.user.id, name, initials: initialsOf(name) };
      })
      .sort((a, b) => (a.id === user?.id ? -1 : b.id === user?.id ? 1 : a.name.localeCompare(b.name)));
  }, [peopleData, user?.id, user?.watch_unit]);

  // What the board is filtered to. Someone who has left the watch isn't filtered on any more.
  const keptPerson = keptBoard.value?.person;
  const gone = !!keptPerson && !!peopleData && !people.some((p) => p.id === keptPerson);
  const filters: BoardFilters = { ...(keptBoard.value ?? NO_BOARD_FILTERS), ...(gone && { person: "" }) };
  /** Every change goes through here, once for each thing done, and is kept as it's made. */
  const change = (to: Partial<BoardFilters>) => {
    keptBoard.keep({ ...filters, ...to });
    // What a link asked for is over once it's been changed: Back shouldn't put it on again.
    if (searchParams.has("overdue")) setSearchParams((p) => { p.delete("overdue"); return p; }, { replace: true, state: location.state });
  };
  const clearFilters = () => { setSearch(""); change(NO_BOARD_FILTERS); };
  const toggleLabel = (id: string) => change({ labels: filters.labels.includes(id) ? filters.labels.filter((l) => l !== id) : [...filters.labels, id] });
  const shows = (t: Task) => showsOnBoard(t, filters, search, shift?.start);

  // Which watch each person is on: a task given to someone is their watch's to tick as well.
  const watchOf = useMemo(() => new Map((peopleData ?? []).map((p) => [p.user.id, p.user.watch_unit])), [peopleData]);

  // Board actions look tasks up here: the shift board's cards, the open
  // shift's, and the watch's list.
  const filteredTasks = useMemo(() => {
    const byId = new Map<number, Task>();
    for (const t of [...planTasks, ...tasks, ...shiftTasks]) byId.set(t.id, t);
    return [...byId.values()];
  }, [planTasks, tasks, shiftTasks]);

  const shiftStats = useMemo(() => {
    let todo = 0, checks = 0, carried = 0, done = 0;
    for (const t of shiftTasks as (Task & { kind?: string })[]) {
      if (t.status === "Done") { done++; continue; }
      todo++;
      if (t.kind === "check") checks++;
      else if (carriedOver(t.due_at, shift?.start)) carried++;
    }
    return { todo, checks, carried, done };
  }, [shiftTasks, shift]);

  // ── Mutations ────────────────────────────────────────────────────────────
  const createTaskMutation = useMutation({
    mutationFn: async (data: any) => backend.task.create({ ...data, assigned_by: user?.id || "" }),
    // Not waited for: a new card opens as soon as it's made, not once the whole board has come again.
    onSuccess: () => { void queryClient.invalidateQueries({ queryKey: ["tasks"] }); },
    onError: (err: Error) => toast({ title: "The task wasn't added", description: err.message || "Check your connection and try again.", variant: "destructive" }),
  });

  const updateTaskMutation = useMutation({
    mutationFn: async (params: { id: number } & any) => { const { id, ...rest } = params; return backend.task.update(id, rest); },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["tasks"] }),
    onError: (err: Error) => {
      // A tick shows before it's saved, so one that's refused is put back.
      queryClient.invalidateQueries({ queryKey: ["tasks"] });
      toast({ title: "That change wasn't saved", description: err.message || "Check your connection and try again.", variant: "destructive" });
    },
  });

  // ── Handlers ─────────────────────────────────────────────────────────────
  // A new task goes on the shift that's open, if it's one of your watch's (any
  // watch's for a WC/CC) and isn't over; otherwise on the board's shift.
  const onOpenShift = viewMode === "board" && planShift?.watch && planWhen !== "past" && (canAssignTasks || sameWatch(planShift.watch, user?.watch_unit));
  const goesOn = onOpenShift
    ? { watch_unit: planShift.watch ?? undefined, due_date: planShift.start }
    : { watch_unit: boardWatch, due_date: shift ? new Date(shift.start) : undefined };

  const handleTaskCreate = (title: string, statusKey: string) => {
    const colTasks = filteredTasks.filter((t) => t.status === statusKey);
    const maxPos = colTasks.reduce((max, t) => Math.max(max, t.position ?? 0), 0);
    createTaskMutation.mutate({ title, category: "Other", priority: "Med", status: statusKey, position: maxPos + 1, ...goesOn }, {
      onSuccess: (made) => {
        if (shows(made as unknown as Task)) return;
        toast({
          variant: "info", title: "Added, but your filters hide it", description: title,
          action: <ToastAction altText="Show every card" onClick={clearFilters}>Show all</ToastAction>,
        });
      },
    });
  };

  const handleNewTask = () => {
    const firstCol = columns[0];
    createTaskMutation.mutateAsync({
      title: "New Task",
      category: "Other",
      priority: "Med",
      status: firstCol?.status_key ?? "NotStarted",
      position: 0,
      ...goesOn,
    }).then((newTask) => {
      setIsNewTask(true);
      setSelectedTask(newTask as unknown as Task);
    }).catch(() => {});
  };

  // Which shift a new card goes on isn't known until the board's in, so one
  // asked for sooner waits for it ("?new=1", below) rather than go on with no date.
  const boardIn = columns.length > 0 && !!(onOpenShift || shift);
  const startNewTask = () => {
    if (boardIn) handleNewTask();
    else setSearchParams((p) => { p.set("new", "1"); return p; }, { replace: true });
  };
  // And there's nothing to add one to when what's open didn't load.
  const notIn = viewMode !== "board" ? didntLoad(tasksQ) : planShift ? didntLoad(plan) : didntLoad(shiftQ, columnsQ);

  // A task opened from the calendar's event card arrives in router state.
  useEffect(() => {
    const handed = (location.state as { openTask?: Task } | null)?.openTask;
    if (!handed) return;
    setSelectedTask(handed);
    navigateTo(location.pathname + location.search, { replace: true, state: null });
  }, [location.state]);

  // "?new=1" (the quick-add button) opens a new card once the board has loaded.
  useEffect(() => {
    if (searchParams.get("new") !== "1" || !boardIn || !stillOn(location.pathname)) return;
    setSearchParams((p) => { p.delete("new"); return p; }, { replace: true });
    handleNewTask();
  }, [searchParams, boardIn]);

  // "?task=12" (a "Task for you" notification) opens that card once it's loaded.
  const linkedTask = Number(searchParams.get("task")) || null;
  useEffect(() => {
    if (!linkedTask || !stillOn(location.pathname)) return;
    const found = filteredTasks.find((t) => t.id === linkedTask);
    if (!found && !(tasksQ.data && shiftQ.data)) return;
    setSearchParams((p) => { p.delete("task"); return p; }, { replace: true });
    if (found) { setIsNewTask(false); setSelectedTask(found); }
    else toast({ variant: "info", title: "That task isn't on your board", description: "It may have been finished or removed." });
  }, [linkedTask, filteredTasks, tasksQ.data, shiftQ.data]);

  const handleTitleEdit = (taskId: number, newTitle: string) => {
    updateTaskMutation.mutate({ id: taskId, title: newTitle });
    if (selectedTask?.id === taskId) setSelectedTask((prev) => prev ? { ...prev, title: newTitle } : prev);
  };

  // Ticks show at once: patch every cached copy of the card, then save.
  const patchCachedTask = (id: number, patch: Partial<Task>) => {
    const apply = (t: Task) => (t.id === id ? { ...t, ...patch } : t);
    queryClient.setQueriesData({ queryKey: ["tasks"] }, (old: unknown) => {
      if (Array.isArray(old)) return old.map(apply);
      if (old && typeof old === "object" && Array.isArray((old as { tasks?: unknown }).tasks)) {
        return { ...(old as object), tasks: (old as { tasks: Task[] }).tasks.map(apply) };
      }
      if (old && typeof old === "object" && Array.isArray((old as { items?: unknown }).items)) {
        const open = old as unknown as task.ShiftPlanResponse;
        return { ...open, items: patchPlanItems(open.items, id, patch as unknown as Partial<task.ShiftTask>) };
      }
      return old;
    });
  };

  // Ticking from the card: the last tick moves it to Done (with Undo); nothing else moves it.
  const handleChecklistToggle = (taskId: number, itemLabel: string, done: boolean) => {
    const task = filteredTasks.find((t) => t.id === taskId);
    if (!task || !task.checklist) return;
    const updatedChecklist = task.checklist.map((item) => item.label === itemLabel ? { ...item, done } : item);
    const next = autoStatusFor(task.status, updatedChecklist, columns.map((c) => c.status_key));
    const patch = { checklist: updatedChecklist, ...(next ? { status: next } : {}) };
    // Shown at once with who ticked it; the server puts its own name and time on what it keeps.
    const ticked = done ? { done_at: new Date().toISOString(), done_by: user?.id, done_by_name: user?.name } : { done_at: undefined, done_by: undefined, done_by_name: undefined };
    const shown = {
      ...patch,
      checklist: updatedChecklist.map((item) => (item.label === itemLabel ? { ...item, ...ticked } : item)),
      ...(next ? { completed_by_name: next === "Done" ? user?.name : undefined } : {}),
    };
    queryClient.cancelQueries({ queryKey: ["tasks"] });
    patchCachedTask(taskId, shown as Partial<Task>);
    updateTaskMutation.mutate({ id: taskId, ...patch });
    if (next === "Done") {
      const back = { checklist: task.checklist, status: task.status };
      toast({
        duration: 10_000, // long enough to reach Undo
        title: "All ticked, so it's in Done",
        description: task.title,
        action: (
          <ToastAction altText="Undo" onClick={() => { patchCachedTask(taskId, { ...back, completed_by_name: undefined } as Partial<Task>); updateTaskMutation.mutate({ id: taskId, ...back }); }}>
            Undo
          </ToastAction>
        ),
      });
    }
  };

  const handleStatusChange = (taskId: number, newStatus: string) => {
    const task = filteredTasks.find((t) => t.id === taskId);
    if (!task) return;
    updateTaskMutation.mutate({ id: taskId, status: newStatus });
  };

  // ── Cards on a shift opened in full ──────────────────────────────────────
  const mayTick = (t: Task) =>
    canTickTask(t, user, userRole, { dutyWatch: nowShift.watch, assigneeWatch: watchOf.get(t.assigned_to_user_id ?? "") });

  /** The one box on a card with no lines. The card stays there, done, so it can be unticked. */
  const handleCardTick = (taskId: number, done: boolean) => {
    const patch = { status: done ? "Done" : "NotStarted" };
    queryClient.cancelQueries({ queryKey: ["tasks"] });
    patchCachedTask(taskId, { ...patch, completed_by_name: done ? user?.name : undefined } as Partial<Task>);
    updateTaskMutation.mutate({ id: taskId, ...patch });
  };

  const cardDoes = (card: task.ShiftTask): CardDoes => {
    const t = card as unknown as Task;
    return {
      mayTick: mayTick(t),
      onTickLine: (label, done) => handleChecklistToggle(t.id, label, done),
      onTickCard: (done) => handleCardTick(t.id, done),
      onShut: () => toast(userRole === "RO"
        ? { title: "You can look at this but not tick it", description: "Someone on the watch can tick it off." }
        : { title: `This is ${card.watch_unit} Watch's to tick`, description: `They can tick it any time. You can too while ${card.watch_unit} Watch is on duty.` }),
      onOpen: () => { setIsNewTask(false); setSelectedTask(t); },
    };
  };

  /** A card that's been deleted goes from any shift that's kept it as done. */
  const dropFromShifts = (taskId: number) =>
    queryClient.setQueriesData<task.ShiftPlanResponse>({ queryKey: SHIFT_PLAN_KEY }, (old) =>
      old && { ...old, items: old.items.filter((i) => Number(i.task?.id) !== Number(taskId)) });

  const handleUseTemplate = (template: TaskTemplate) => {
    if (!boardIn) {
      toast({ variant: "info", title: "The board hasn't loaded yet", description: "Try again once it has, so the check goes on the right shift." });
      return;
    }
    const firstCol = columns[0];
    const checklist: ChecklistItem[] = (template.checklist ?? []).map((item) => ({ ...item, done: false }));
    createTaskMutation.mutateAsync({
      title: template.title_template,
      description: template.task_description ?? undefined,
      category: template.category,
      priority: template.priority,
      checklist,
      status: firstCol?.status_key ?? "NotStarted",
      ...goesOn,
    }).then(() => toast({ title: `“${template.title_template}” is on ${onOpenShift ? "this shift" : "the board"}` })).catch(() => {});
  };

  const syncedSelectedTask = selectedTask ? (filteredTasks.find((t) => t.id === selectedTask.id) ?? selectedTask) : null;
  // Everything that's on, each with its own way off. On a computer the search
  // box is in sight and has its own; on a phone it's in the sheet.
  const filtersOn: FilterOn[] = [
    ...(isPhone && search.trim() ? [{ key: "search", label: `“${search.trim()}”`, off: () => setSearch("") }] : []),
    ...(filters.person ? [{ key: "person", label: people.find((p) => p.id === filters.person)?.name ?? "One person", off: () => change({ person: "" }) }] : []),
    ...filters.labels.map((id) => ({ key: id, label: TASK_LABELS.find((l) => l.id === id)?.name ?? id, off: () => toggleLabel(id) })),
    ...(filters.overdue ? [{ key: "overdue", label: "Overdue and carried over", off: () => change({ overdue: false }) }] : []),
  ];
  const filtering = filtersOn.length > 0 || !!search.trim();
  const boardReady = !!shiftQ.data && !!columnsQ.data && keptBoard.ready;
  const shiftWhen = shift
    ? shift.on_duty ? `${shift.label} · on duty` : `next shift ${new Date(shift.start).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })}`
    : "";

  const iconBtn: React.CSSProperties = { width: 44, height: 44, padding: 0, position: "relative" };

  const personButton = (p: { id: string; name: string; initials: string }, size: number) => {
    const on = filters.person === p.id;
    const k = personTint(p.id);
    return (
      <button
        key={p.id}
        type="button"
        aria-pressed={on}
        aria-label={`Show ${p.id === user?.id ? "my" : `${p.name}'s`} tasks`}
        title={p.name}
        onClick={() => change({ person: on ? "" : p.id })}
        className="cal-focus cal-mono"
        style={{
          width: size, height: size, borderRadius: size > 36 ? 12 : 9, border: "none", fontSize: size > 36 ? 12 : 11, fontWeight: 600, cursor: "pointer",
          background: `var(--pp-${k}-bg)`, color: `var(--pp-${k}-fg)`,
          boxShadow: on ? "0 0 0 2px var(--cal-surface), 0 0 0 4px var(--cal-ink)" : undefined,
        }}
      >
        {p.initials}
      </button>
    );
  };

  // Your watch isn't on: switch between the shift on duty and your own watch's next shift.
  const viewSwitch = !myWatchOnDuty && shiftData?.on_duty_watch && user?.watch_unit ? (
    <div role="group" aria-label="Which board" style={{ display: "inline-flex", alignSelf: "flex-start", padding: 4, borderRadius: 12, background: "var(--track)", gap: 2 }}>
      {([["mine", `My watch · ${user.watch_unit}`], ["duty", `On duty now · ${shiftData.on_duty_watch}`]] as const).map(([v, label]) => (
        <button
          key={v}
          type="button"
          aria-pressed={boardView === v}
          onClick={() => setBoardView(v)}
          className="cal-focus"
          style={{
            height: 34, padding: "0 12px", borderRadius: 9, border: "none", font: "inherit", fontSize: 13, cursor: "pointer",
            ...(boardView === v
              ? { background: "var(--raised)", color: "var(--cal-ink)", fontWeight: 600, boxShadow: "var(--raised-shadow)" }
              : { background: "transparent", color: "var(--cal-ink-2)", fontWeight: 500 }),
          }}
        >
          {label}
        </button>
      ))}
    </div>
  ) : null;

  // Labels, people and "carried over only" — one popover on desktop, the sheet on phones.
  const filterBody = (big: boolean) => (
    <>
      {people.length > 0 && (
        <>
          <span style={sheetCaption}>Person</span>
          <div role="group" aria-label="Filter by person" style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>{people.map((p) => personButton(p, big ? 44 : 34))}</div>
        </>
      )}
      <span style={sheetCaption}>Labels</span>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 6 }}>
        {TASK_LABELS.map((label) => {
          const on = filters.labels.includes(label.id);
          return (
            <button
              key={label.id}
              type="button"
              aria-pressed={on}
              onClick={() => toggleLabel(label.id)}
              className="cal-focus"
              style={{
                height: big ? 44 : 36, borderRadius: 12, font: "inherit", fontSize: big ? 14 : 13, display: "flex", alignItems: "center", gap: 8, padding: "0 12px", cursor: "pointer", color: "var(--cal-ink)",
                ...(on ? { border: "2px solid var(--cal-ink)", background: "var(--cal-surface-2)", fontWeight: 600 } : { border: "1px solid var(--cal-line-2)", background: "var(--cal-surface)" }),
              }}
            >
              <span style={{ width: 9, height: 9, borderRadius: "50%", background: label.colour }} />
              {label.name}
              {on && <Check className="h-[15px] w-[15px]" strokeWidth={2.6} style={{ marginLeft: "auto" }} />}
            </button>
          );
        })}
      </div>
      <label className="flex min-h-10 cursor-pointer items-center justify-between gap-3 text-sm font-medium pointer-coarse:min-h-12">
        Overdue and carried over only
        <Switch checked={filters.overdue} onCheckedChange={(overdue) => change({ overdue })} />
      </label>
    </>
  );

  /** A shift is open in full, in the board's place. */
  const inShift = viewMode === "board" && !!planShift;
  const showCalPanel = !isPhone && watchName !== "Watch" && calOpen && !inShift;

  return (
    <div
      className="cal-ui min-h-dvh -m-4 md:-m-8 p-4 md:p-6"
    >
      <div style={{ display: "flex", flexWrap: "wrap", gap: 24, alignItems: "flex-start" }}>
        {/* ════════════════ Main ════════════════ */}
        <div style={{ flex: "999 1 640px", minWidth: 0, display: "flex", flexDirection: "column", gap: 14, paddingBottom: isPhone ? 72 : 0 }}>
          {/* ── Header ─────────────────────────────────────────────────────── */}
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "flex-end", justifyContent: "space-between", gap: 12 }}>
            <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              <span className="cal-mono" style={{ fontSize: isPhone ? 11 : 12, letterSpacing: ".12em", textTransform: "uppercase", color: "var(--cal-muted)" }}>
                {inShift
                  ? { past: "Looking back", now: "On now", ahead: "Looking ahead" }[planWhen ?? "ahead"]
                  : viewMode === "board" && shift
                  ? <>{boardWatch} Watch · {shiftWhen}</>
                  : <>{watchName} Watch{viewMode === "list" && tasksQ.data && <> · {tasks.length}{isPhone ? "" : " total"}</>}</>}
              </span>
              <h1 style={{ margin: 0, fontSize: isPhone ? 28 : 36, lineHeight: 1.05, fontWeight: 600, letterSpacing: "-.02em", color: "var(--cal-ink)" }}>
                {viewMode === "board" ? "Shift board" : "All tasks"}
              </h1>
            </div>

            {isPhone ? (
              <div style={{ display: "flex", gap: 6, position: "relative" }}>
                {viewMode === "board" && !inShift && (
                  <button type="button" onClick={() => setShowFilterSheet(true)} aria-label={`Filters, ${filtersOn.length || "none"} on`} className="cal-btn" style={iconBtn}>
                    <Filter className="h-[18px] w-[18px]" />
                    {filtersOn.length > 0 && (
                      <span className="cal-mono" style={{ position: "absolute", top: -5, right: -5, minWidth: 18, height: 18, borderRadius: 9, background: "var(--cal-brand)", color: "var(--cal-on-brand)", fontSize: 11, fontWeight: 600, display: "grid", placeItems: "center", padding: "0 4px" }}>
                        {filtersOn.length}
                      </span>
                    )}
                  </button>
                )}
                <button type="button" onClick={() => setViewMode(viewMode === "board" ? "list" : "board")} aria-label={viewMode === "board" ? "Switch to list" : "Switch to board"} className="cal-btn" style={iconBtn}>
                  {viewMode === "board" ? <List className="h-[18px] w-[18px]" /> : <LayoutGrid className="h-[18px] w-[18px]" />}
                </button>
                <button type="button" onClick={() => openRoutines()} aria-label="Routines" className="cal-btn" style={iconBtn}>
                  <CalendarRange className="h-[18px] w-[18px]" />
                </button>
              </div>
            ) : (
              <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
                {/* Board / List */}
                <div role="group" aria-label="View" style={{ display: "inline-flex", padding: 4, borderRadius: 14, background: "var(--track)", gap: 2 }}>
                  {([["board", "Shift board", LayoutGrid], ["list", "All tasks", List]] as const).map(([mode, label, Icon]) => (
                    <button
                      key={mode}
                      type="button"
                      aria-pressed={viewMode === mode}
                      onClick={() => setViewMode(mode)}
                      className="cal-focus"
                      style={{
                        height: 36, padding: "0 14px", borderRadius: 10, border: "none", font: "inherit", fontSize: 14, cursor: "pointer",
                        display: "inline-flex", alignItems: "center", gap: 6,
                        ...(viewMode === mode
                          ? { background: "var(--raised)", color: "var(--cal-ink)", fontWeight: 600, boxShadow: "var(--raised-shadow)" }
                          : { background: "transparent", color: "var(--cal-ink-2)", fontWeight: 500 }),
                      }}
                    >
                      <Icon className="h-4 w-4" />
                      {label}
                    </button>
                  ))}
                </div>

                <button type="button" onClick={() => openRoutines()} className="cal-btn" style={{ height: 44, padding: "0 16px", fontSize: 14 }}>
                  <CalendarRange className="h-[17px] w-[17px]" />
                  Routines
                </button>

                {watchName !== "Watch" && !inShift && (
                  <button
                    type="button"
                    onClick={toggleCal}
                    aria-pressed={calOpen}
                    aria-label={calOpen ? "Hide Upcoming" : "Show Upcoming"}
                    title={calOpen ? "Hide Upcoming" : "Show Upcoming"}
                    className="cal-btn"
                    style={iconBtn}
                  >
                    {calOpen ? <PanelRightClose className="h-[18px] w-[18px]" /> : <PanelRightOpen className="h-[18px] w-[18px]" />}
                  </button>
                )}

                <button
                  type="button"
                  onClick={startNewTask}
                  disabled={notIn}
                  className="cal-focus cursor-pointer disabled:cursor-default disabled:opacity-50"
                  style={{
                    height: 46, padding: "0 8px 0 20px", borderRadius: 999, border: "none", background: "var(--cal-brand)", color: "var(--cal-on-brand)",
                    font: "inherit", fontSize: 14, fontWeight: 600, display: "inline-flex", alignItems: "center", gap: 10,
                    boxShadow: "0 8px 20px rgba(67,56,202,.32)",
                  }}
                >
                  Create Task
                  <span style={{ width: 30, height: 30, borderRadius: "50%", background: "var(--cal-on-brand-soft)", display: "grid", placeItems: "center" }}>
                    <Plus className="h-4 w-4" strokeWidth={2.6} />
                  </span>
                </button>
              </div>
            )}
          </div>


          {/* ── Every shift: scroll back and ahead ──────────────────────────── */}
          {viewMode === "board" && (
            <ShiftStrip
              shifts={strip}
              selectedKey={planShift?.key ?? liveKey}
              nowKey={nowShift.key}
              myWatch={user?.watch_unit}
              myNext={myNext}
              onlyMine={onlyMine}
              onOnlyMine={(on) => keptRow.keep({ onlyMine: on })}
              onSelect={pickShift}
              compact={isPhone}
            />
          )}

          {viewMode === "board" && planShift && (
            <ShiftPlanView
              key={planShift.key}
              shift={planShift}
              plan={plan}
              me={user?.id}
              myWatch={user?.watch_unit}
              isManager={canAssignTasks}
              cardDoes={cardDoes}
              prev={neighbourShift(strip, planShift, -1)}
              next={neighbourShift(strip, planShift, 1)}
              onGo={pickShift}
              onBack={backToBoard}
            />
          )}

          {isPhone && viewMode === "board" && !planShift && viewSwitch}

          {/* ── This shift: done against the clock ───────────────────────────── */}
          {viewMode === "board" && !planShift && shift && (
            <ShiftProgress shift={shift} stats={shiftStats} carriedOnly={filters.overdue} onToggleCarried={() => change({ overdue: !filters.overdue })} compact={isPhone} />
          )}

          {/* ── Phone: Upcoming and missed checks (tap to open) ──────────────── */}
          {isPhone && watchName !== "Watch" && !planShift && (
            <TaskUpcomingCard watch={watchName} tasksQ={tasksQ} onOpenTask={setSelectedTask} />
          )}

          {/* ── Search + filters (desktop board) ─────────────────────────────── */}
          {viewMode === "board" && !planShift && !isPhone && (
            <div role="search" style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
              <label style={{ flex: "0 1 300px", display: "flex", alignItems: "center", gap: 8, height: 40, padding: "0 12px", borderRadius: 12, background: "var(--cal-surface)", border: "1px solid var(--cal-line-2)", color: "var(--cal-muted)" }}>
                <Search className="h-4 w-4" />
                <input
                  aria-label="Search tasks"
                  placeholder="Search the board…"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  style={{ flex: 1, minWidth: 0, border: "none", background: "transparent", font: "inherit", fontSize: 14, color: "var(--cal-ink)", outline: "none" }}
                />
                {search && (
                  <button type="button" aria-label="Clear search" onClick={() => setSearch("")} style={{ border: "none", background: "transparent", color: "var(--cal-muted)", cursor: "pointer", padding: 0, display: "grid" }}>
                    <XIcon className="h-4 w-4" />
                  </button>
                )}
              </label>
              <div style={{ position: "relative" }}>
                <button
                  type="button"
                  onClick={() => setShowFilterPop(!showFilterPop)}
                  aria-expanded={showFilterPop}
                  className="cal-btn"
                  style={{ height: 40, padding: "0 14px", fontSize: 14, ...(showFilterPop || filtersOn.length ? { borderColor: "var(--cal-brand)", color: "var(--cal-brand-text)" } : {}) }}
                >
                  <Filter className="h-4 w-4" />
                  Filter{filtersOn.length > 0 && ` (${filtersOn.length})`}
                </button>
                {showFilterPop && (
                  <Popover onClose={() => setShowFilterPop(false)}>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                      <span style={{ fontSize: 15, fontWeight: 600 }}>Filter the board</span>
                      <button type="button" onClick={clearFilters} disabled={!filtering} className="cal-focus" style={{ height: 32, padding: "0 8px", border: "none", background: "transparent", color: filtering ? "var(--cal-brand-text)" : "var(--cal-muted)", font: "inherit", fontSize: 13, fontWeight: 600, cursor: filtering ? "pointer" : "default" }}>
                        Clear all
                      </button>
                    </div>
                    {filterBody(false)}
                  </Popover>
                )}
              </div>
              {viewSwitch && <div style={{ marginLeft: "auto" }}>{viewSwitch}</div>}
            </div>
          )}

          {viewMode === "board" && !planShift && filtering && boardReady && (
            <FilterLine shown={shiftTasks.filter(shows).length} of={shiftTasks.length} on={filtersOn} onClear={clearFilters} />
          )}

          {/* ── Board / List ─────────────────────────────────────────────────── */}
          {viewMode === "board" ? (planShift ? null : didntLoad(shiftQ, columnsQ) ? (
            <DidntLoad what="The board" of={[shiftQ, columnsQ]} variant="card" />
          ) : (
            <section
              aria-label="Board"
              style={isPhone ? undefined : {
                background: "var(--cal-board)",
                borderRadius: 24, padding: 16, overflowX: "auto",
              }}
            >
              <TaskBoard
                tasks={shiftTasks}
                isLoading={!boardReady}
                shiftStart={shift?.start}
                onTaskClick={setSelectedTask}
                onChecklistToggle={handleChecklistToggle}
                onStatusChange={handleStatusChange}
                onTaskCreate={handleTaskCreate}
                onTitleEdit={handleTitleEdit}
                canEdit={canEditStatus}
                canManageColumns={canAssignTasks}
                shows={shows}
                userMap={userMap}
              />
            </section>
          )) : didntLoad(tasksQ) ? (
            <DidntLoad what="The watch's tasks" of={tasksQ} variant="card" />
          ) : (
            <TaskList
              tasks={tasks}
              isLoading={!tasksQ.data || !keptList.ready}
              onTaskClick={setSelectedTask}
              filters={keptList.value ?? NO_LIST_FILTERS}
              onFilters={keptList.keep}
              search={listSearch}
              onSearch={setListSearch}
            />
          )}
        </div>

        {/* ═══════════ Missed checks + Upcoming (desktop, folds away) ═══════════ */}
        {showCalPanel && (
          <div style={{ flex: "1 1 300px", maxWidth: 330, minWidth: 0 }}>
            <TaskSidePanel watch={watchName} tasksQ={tasksQ} onOpenTask={setSelectedTask} />
          </div>
        )}
      </div>

      {/* ── Phone: Create Task button above the bottom bar ─────────────────── */}
      {isPhone && !notIn && (
        <button
          type="button"
          onClick={startNewTask}
          className={`cal-focus transition-[transform,opacity] duration-200 ${tuckedAway ? TUCKED_AWAY : ""}`}
          style={{
            position: "fixed", right: 16, bottom: "calc(84px + env(safe-area-inset-bottom))", zIndex: 40,
            height: 52, padding: "0 8px 0 20px", borderRadius: 999, border: "none", background: "var(--cal-brand)", color: "var(--cal-on-brand)",
            font: "inherit", fontSize: 15, fontWeight: 600, display: "inline-flex", alignItems: "center", gap: 10, cursor: "pointer",
            boxShadow: "0 10px 24px rgba(67,56,202,.4)",
          }}
        >
          Create Task
          <span style={{ width: 36, height: 36, borderRadius: "50%", background: "var(--cal-on-brand-soft)", display: "grid", placeItems: "center" }}>
            <Plus className="h-[18px] w-[18px]" strokeWidth={2.6} />
          </span>
        </button>
      )}

      {/* ── Phone: filter sheet ────────────────────────────────────────────── */}
      <Dialog open={isPhone && showFilterSheet} onOpenChange={setShowFilterSheet}>
        <DialogContent pinned aria-describedby={undefined}>
          <DialogHeader><DialogTitle>Filters</DialogTitle></DialogHeader>
          <DialogBody className="cal-ui flex flex-col gap-3.5 space-y-0">
            <SearchField aria-label="Search tasks" placeholder="Search tasks…" value={search} onChange={(e) => setSearch(e.target.value)} />
            {filterBody(true)}
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={clearFilters}>Clear</Button>
            <Button type="button" onClick={() => setShowFilterSheet(false)}>Done</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Task Detail Drawer ──────────────────────────────────────────────── */}
      <TaskDetailDrawer
        task={syncedSelectedTask}
        columns={columns}
        onClose={() => { setSelectedTask(null); setIsNewTask(false); }}
        onDelete={(id) => { dropFromShifts(id); setSelectedTask(null); setIsNewTask(false); }}
        canEdit={canEditStatus && (isNewTask || !syncedSelectedTask || mayTick(syncedSelectedTask))}
        isNewTask={isNewTask}
        canManageChecks={canManageChecks}
        onOpenRoutines={(card) => { setSelectedTask(null); setIsNewTask(false); openRoutines(card); }}
        onOpenOtherChecks={() => { setSelectedTask(null); setIsNewTask(false); setShowTemplateManager(true); }}
      />

      {/* ── Routines, and the other scheduled checks ────────────────────────── */}
      <RoutinePlanner
        open={showRoutines}
        onClose={() => setShowRoutines(false)}
        canManage={canManageChecks}
        showCard={routineCard}
        myWatch={user?.watch_unit}
        onOpenOtherChecks={() => { setShowRoutines(false); setShowTemplateManager(true); }}
      />
      <TaskTemplateManager
        isOpen={showTemplateManager}
        onClose={() => setShowTemplateManager(false)}
        onUseTemplate={handleUseTemplate}
        canManage={canAssignTasks}
      />
    </div>
  );
}

const sheetCaption: React.CSSProperties = { fontSize: 12, fontWeight: 600, color: "var(--cal-muted)", letterSpacing: ".06em", textTransform: "uppercase" };

/** A small panel under its button; closes on Escape or a click elsewhere. */
function Popover({ onClose, children }: { onClose: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  // It opens level with its button, and slides left when that would run off the screen (a tablet).
  const [left, setLeft] = useState(0);
  useLayoutEffect(() => {
    const over = (ref.current?.getBoundingClientRect().right ?? 0) - (document.documentElement.clientWidth - 16);
    if (over > 0) setLeft(-over);
  }, []);
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      const el = ref.current;
      // Clicks on its own button toggle it there instead.
      if (el && !el.contains(e.target as Node) && !el.parentElement?.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDown); window.removeEventListener("keydown", onKey); };
  }, [onClose]);
  return (
    <div
      ref={ref}
      role="dialog"
      aria-label="Filter the board"
      className="cal-card"
      style={{ position: "absolute", left, top: 48, zIndex: 40, width: 380, maxWidth: "calc(100vw - 32px)", padding: 16, display: "flex", flexDirection: "column", gap: 12, boxShadow: "var(--cal-pop)" }}
    >
      {children}
    </div>
  );
}
