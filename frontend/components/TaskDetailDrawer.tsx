import { dueDayDiff } from "@/lib/taskDue";
import { useState, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { assigneeList, mineAlone } from "@/lib/taskAssign";
import { checkNote } from "@/lib/checkNote";
import { useAuth } from "@/App";
import { useUserRole } from "@/lib/rbac";
import { getNextShiftDate, getShiftForDate } from "@/lib/shiftRota";
import { Segmented } from "@/components/ui/segmented";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import backend from "@/lib/backend";
import { useToast } from "@/components/ui/use-toast";
import { useConfirm } from "@/components/ConfirmBox";
import { DidntLoad } from "@/components/DidntLoad";
import { loadImageFile } from "@/lib/loadImage";
import { didntLoad } from "@/lib/loads";
import {
  X, Trash2, Plus, Clock, User, ImageIcon, Upload, Check, ChevronDown, Loader2, Pencil, Link2, ExternalLink, Eye, Lock,
} from "lucide-react";
import { TASK_LABELS, CARD_COVERS, getCoverStyle } from "@/lib/taskLabels";
import { canEditTaskDetails, PRIORITIES, PRIORITY_PICKS, priorityKey, priorityLabel, rewordLine, tickTime, useFingers } from "@/lib/taskUi";
import LineEditInput, { LINK_MAX, LINK_PLACEHOLDER, LineLinkButton, LineLinkText } from "@/components/tasks/LineEditInput";
import { LineMenu } from "@/components/tasks/LineMenu";
import { readTypedLink } from "@/lib/lineLinks";
import { useGrowing } from "@/lib/useGrowing";
import { usePanelKeys } from "@/lib/usePanelKeys";
import { formatTaskLink, linkHost, taskLinks, tidyUrl } from "@/lib/taskLinks";
import { glide } from "@/lib/glide";
import { inTurn } from "@/lib/inTurn";
import { lineBack, lineChange, takeTicks } from "@/lib/ticks";
import { useTicks } from "@/lib/useTicks";
import type { Task, TaskColumn, ChecklistItem, TaskPriority } from "~backend/task/types";

interface TaskDetailDrawerProps {
  task: Task | null;
  columns: TaskColumn[];
  onClose: () => void;
  onDelete?: (taskId: number) => void;
  canEdit?: boolean;
  isNewTask?: boolean;
  /** Station checks are changed where they come from, not on the card: whether this person can, and what opens those places. */
  canManageChecks?: boolean;
  onOpenRoutines?: (templateId?: number) => void;
  onOpenOtherChecks?: () => void;
}

const COVER_FROM = [
  { value: "colours", label: "Colours" },
  { value: "upload", label: "Upload" },
] as const;

const WATCHES = ["Amber", "Green", "Blue", "Red", "White"];

/** Radix select items in the v2 style (the content gets .cal-menu). */
const ITEM_CLS = "rounded-[10px] py-2 pl-3 text-sm focus:bg-[var(--cal-surface-2)] focus:text-[var(--cal-ink)]";

/* Styles for this panel (v2 tokens only, so dark mode follows html.dark).
   Plain CSS so hover / pressed / disabled states sit next to the base look.
   None of these set `display` on anything that uses a Tailwind show/hide class. */
const CSS = `
.tdd-lbl{font-size:14px;font-weight:500;color:var(--cal-ink)}
.tdd-k{font-size:11px;font-weight:600;color:var(--cal-muted);letter-spacing:.04em;text-transform:uppercase;line-height:1.2}
.tdd-v{font-size:14px;font-weight:600;line-height:1.3}
.tdd-title{flex:none;width:100%;background:transparent;border:none;border-bottom:2px solid transparent;border-radius:0;padding:0 0 4px;outline:none;resize:none;overflow:hidden;font-size:24px;font-weight:600;letter-spacing:-.01em;line-height:1.25;color:var(--cal-ink);transition:border-color .15s}
.tdd-title:hover:not(:disabled){border-bottom-color:var(--cal-line-2)}
.tdd-title:focus{border-bottom-color:var(--cal-brand)}
@media (min-width:640px){.tdd-title{font-size:28px}}
@media (pointer:coarse) and (max-width:639px){.tdd-title{padding-top:14px;margin-top:-14px}} /* a one-line title is still a finger tall */
.tdd-area{width:100%;border-radius:14px;border:1px solid var(--cal-line);background:var(--cal-surface-2);color:var(--cal-ink);font-size:14px;line-height:1.5;padding:12px 14px;resize:none;outline:none;transition:border-color .15s}
.tdd-area:focus{border-color:var(--cal-brand)}
.tdd-title::placeholder,.tdd-area::placeholder{color:var(--cal-muted)}
.tdd-title:disabled,.tdd-area:disabled{opacity:1;-webkit-text-fill-color:currentColor}
.tdd-field{width:100%;height:42px;border-radius:12px;border:1px solid var(--cal-line-2);background:var(--cal-surface);color:var(--cal-ink);font-size:14px;padding:0 12px;gap:8px;box-shadow:none;text-align:left;cursor:pointer;transition:background-color .15s}
.tdd-field:hover:not(:disabled){background:var(--cal-surface-2)}
.tdd-field:disabled{cursor:default;opacity:.7}
.tdd-field>svg:last-child{width:14px;height:14px;opacity:1;color:var(--cal-muted)}
.tdd-tile{width:100%;min-height:56px;height:auto;border-radius:14px;border:1px solid var(--cal-line-2);background:var(--cal-surface);color:var(--cal-ink);padding:8px 12px;flex-direction:column;align-items:flex-start;justify-content:center;gap:2px;text-align:left;box-shadow:none;white-space:normal;cursor:pointer}
.tdd-tile:disabled{cursor:default;opacity:.7}
.tdd-tile>svg:last-child{display:none}
.tdd-due:has(input:focus-visible){outline:2px solid var(--cal-brand);outline-offset:2px}
.tdd-chip{flex:none;display:inline-flex;align-items:center;gap:6px;height:34px;padding:0 12px;border-radius:999px;border:1px solid var(--cal-line-2);background:var(--cal-surface);color:var(--cal-ink-2);font-size:13px;font-weight:500;white-space:nowrap;cursor:pointer;transition:background-color .15s}
.tdd-chip:hover:not(:disabled){background:var(--cal-surface-2)}
.tdd-chip[aria-pressed="true"]{border:2px solid var(--cal-ink);background:var(--cal-surface-2);color:var(--cal-ink);font-weight:600;padding:0 11px}
.tdd-chip:disabled{cursor:default}
@media (min-width:640px){.tdd-chip{height:32px;padding:0 11px}.tdd-chip[aria-pressed="true"]{padding:0 10px}}
.tdd-soft{border:none;background:var(--cal-surface-2);color:var(--cal-ink-2);cursor:pointer;transition:background-color .15s}
.tdd-soft:hover{background:var(--cal-surface-3);color:var(--cal-ink)}
.tdd-soft[aria-expanded="true"]{background:var(--cal-brand-soft);color:var(--cal-brand-text)}
.tdd-ghost{border:none;background:transparent;cursor:pointer;transition:background-color .15s}
.tdd-ghost:hover:not(:disabled){background:var(--cal-surface-2)}
.tdd-danger{border:none;background:transparent;color:var(--cal-danger-fg);cursor:pointer;transition:background-color .15s}
.tdd-danger:hover{background:var(--cal-danger-bg)}
.tdd-primary{border:none;background:var(--cal-brand);color:var(--cal-on-brand);font-weight:600;cursor:pointer;white-space:nowrap}
.tdd-primary:hover:not(:disabled){filter:brightness(1.08)}
.tdd-primary:disabled{opacity:.45;cursor:default}
.tdd-onimg{border:none;background:rgba(255,255,255,.92);color:#111427;cursor:pointer}
.tdd-onimg:hover{background:#ffffff}
.tdd-drop{border:1.5px dashed var(--cal-line-2);background:transparent;color:var(--cal-ink-2);cursor:pointer;transition:all .15s}
.tdd-drop:hover{border-color:var(--cal-brand);color:var(--cal-brand-text);background:var(--cal-brand-soft)}
.tdd-pill{height:28px;padding:0 10px;border-radius:999px;border:1px solid var(--cal-line-2);background:var(--cal-surface);color:var(--cal-ink-2);font-size:12px;cursor:pointer}
.tdd-pill:hover{border-color:transparent;background:var(--cal-brand-soft);color:var(--cal-brand-text)}
.tdd-swatch{cursor:pointer;transition:transform .12s}
.tdd-swatch:hover{transform:scale(1.05)}
.tdd-row{border-radius:10px;transition:background-color .12s}
.tdd-box{flex:none;border-radius:7px;border:2px solid var(--cal-line-2);background:var(--cal-surface)}
.tdd-box[data-on]{border:none;background:var(--cal-brand)}
.tdd-del{flex:none;width:30px;height:30px;border-radius:8px;border:none;background:transparent;color:var(--cal-muted);cursor:pointer;transition:opacity .12s}
.tdd-del:hover{color:var(--cal-danger-fg);background:var(--cal-danger-bg)}
.tdd-edit:hover{color:var(--cal-ink);background:var(--cal-surface-3)}
@media (hover:hover){.tdd-row:hover{background:var(--cal-surface-2)}}
@media (hover:hover) and (min-width:640px){.tdd-del{opacity:0}.tdd-row:hover .tdd-del,.tdd-del:focus-visible{opacity:1}}
/* Touch: the labels and the reword / delete pair are finger-sized, so delete isn't hit by mistake. */
@media (pointer:coarse){.tdd-chip{height:40px}.tdd-del{width:40px;height:40px}}
.tdd-noscroll{scrollbar-width:none}
.tdd-noscroll::-webkit-scrollbar{display:none}
.tdd-pop{box-shadow:var(--cal-card-shadow)}
@media (min-width:640px){.tdd-pop{box-shadow:var(--cal-pop)}}
`;

function Dot({ color, size = 8 }: { color: string; size?: number }) {
  return <span aria-hidden="true" style={{ display: "inline-block", width: size, height: size, borderRadius: "50%", flex: "none", background: color }} />;
}

/** Who ticked a line and when: under it on a phone, at its end on a computer. */
const TickedBy = ({ item }: { item: ChecklistItem }) => item.done && item.done_by_name ? (
  <span className="cal-mono mt-0.5 block text-[11px] sm:mt-0 sm:flex-none" style={{ color: "var(--cal-muted)" }}>
    {item.done_by_name.split(" ")[0]}, {tickTime(item.done_at)}
  </span>
) : null;

/** A label above a control, in the same words and size as every other form's. */
function Field({ label, htmlFor, hint, children }: { label: string; htmlFor?: string; hint?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      {htmlFor ? <label htmlFor={htmlFor} className="tdd-lbl">{label}</label> : <span className="tdd-lbl">{label}</span>}
      {children}
      {hint}
    </div>
  );
}

function ProgressBar({ pct, className }: { pct: number; className?: string }) {
  return (
    <div className={className} aria-hidden="true" style={{ height: 6, borderRadius: 3, background: "var(--cal-surface-3)", overflow: "hidden" }}>
      {/* web-design-ok: a thin progress bar growing as checks are ticked */}
      <div style={{ width: `${pct}%`, height: "100%", borderRadius: 3, background: pct === 100 ? "var(--cal-leave-dot)" : "var(--cal-brand)", transition: "width .3s" }} />
    </div>
  );
}

export default function TaskDetailDrawer({ task, columns, onClose, onDelete, canEdit: canWork = false, isNewTask = false, canManageChecks = false, onOpenRoutines, onOpenOtherChecks }: TaskDetailDrawerProps) {
  const { user } = useAuth();
  const userRole = useUserRole();
  // canWork (the prop): move it between columns and tick its checklist — anyone
  // on the watch. canEdit: change its details — only who the server allows,
  // so nobody is offered a change that would then be refused.
  const canEdit = canWork && (isNewTask || canEditTaskDetails(task as any, user, userRole));
  const { toast } = useToast();
  const confirm = useConfirm();
  const queryClient = useQueryClient();

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [status, setStatus] = useState("");
  const [priority, setPriority] = useState<TaskPriority>("Med");
  const [dueDate, setDueDate] = useState("");
  const [watchUnit, setWatchUnit] = useState("");
  // Who the task is for ("" = nobody in particular). The same people list
  // the Tasks page already loads for the initials on each card.
  const [assignedTo, setAssignedTo] = useState("");
  // A task you gave yourself: nobody else sees it. The server says which.
  const [onlyMe, setOnlyMe] = useState(false);
  const peopleQ = useQuery({
    queryKey: ["people-for-tasks"],
    queryFn: async () => (await backend.profile.listWithUsers({ limit: 500 })).people ?? [],
    staleTime: 5 * 60 * 1000,
  });
  const [checklist, setChecklist] = useState<ChecklistItem[]>([]);
  const [newChecklistItem, setNewChecklistItem] = useState("");
  const [addingItem, setAddingItem] = useState(false);
  const [editingIdx, setEditingIdx] = useState<number | null>(null);
  // Which line's link box is open (kept up here with the other state: hooks
  // must all come before the "no task" return below).
  const [linkIdx, setLinkIdx] = useState<number | null>(null);
  const [attachments, setAttachments] = useState<string[]>([]);
  const [addingLink, setAddingLink] = useState(false);
  const [linkUrl, setLinkUrl] = useState("");
  const [linkName, setLinkName] = useState("");
  // How many changes are still being saved.
  const [saves, setSaves] = useState(0);
  const saving = saves > 0;
  const [tags, setTags] = useState<string[]>([]);
  const [coverColour, setCoverColour] = useState<string>("");
  const [showCoverPicker, setShowCoverPicker] = useState(false);
  const [coverTab, setCoverTab] = useState<"colours" | "upload">("colours");
  const fileInputRef = useRef<HTMLInputElement>(null);
  const newItemInputRef = useRef<HTMLInputElement>(null);
  const titleRef = useRef<HTMLTextAreaElement>(null);
  useGrowing(titleRef);
  const pickerRef = useRef<HTMLElement>(null);
  const focusedNewRef = useRef<number | null>(null);

  const resetFields = () => {
    setEditingIdx(null);
    if (!task) return;
    setTitle(task.title);
    setDescription(task.description ?? "");
    setAttachments(task.attachments ?? []);
    setAddingLink(false); setLinkUrl(""); setLinkName("");
    setStatus(task.status);
    setPriority(task.priority);
    setDueDate(
      task.due_at
        ? new Date(task.due_at).toISOString().split("T")[0]
        : isNewTask ? getNextShiftDate(user?.watch_unit) : ""
    );
    setChecklist(task.checklist ? [...task.checklist] : []);
    setTags(task.tags ?? []);
    setWatchUnit((task as any).watch_unit ?? "");
    setAssignedTo(task.assigned_to_user_id ?? "");
    setOnlyMe(!!task.only_me);
    setCoverColour((task as any).cover_colour ?? "");
    setAddingItem(false);
    setNewChecklistItem("");
    setShowCoverPicker(false);
  };
  useEffect(resetFields, [task?.id]);
  useEffect(() => setOnlyMe(!!task?.only_me), [task?.only_me]);
  // Ticks made since it was opened, here or on anyone else's phone. A list
  // that's being changed on this screen keeps its wording, and takes the ticks.
  const changing = saving || editingIdx !== null || linkIdx !== null;
  useEffect(() => {
    const now = task?.checklist;
    if (now) setChecklist((mine) => (changing ? takeTicks(mine, now) : [...now]));
  }, [task?.checklist]);
  useEffect(() => { if (task) setStatus(task.status); }, [task?.status]);

  // A brand-new task opens with its placeholder title selected, ready to type over.
  useEffect(() => {
    if (!task || !isNewTask || !canEdit || focusedNewRef.current === task.id || title !== task.title) return;
    focusedNewRef.current = task.id;
    titleRef.current?.focus();
    titleRef.current?.select();
  }, [task?.id, isNewTask, canEdit, title]);

  // On phones the cover picker opens inline, further down the sheet — bring it into view.
  useEffect(() => {
    if (!showCoverPicker) return;
    const el = pickerRef.current;
    if (el && window.matchMedia("(max-width: 639.98px)").matches) el.scrollIntoView({ block: "nearest", behavior: glide() });
  }, [showCoverPicker]);

  const { tickLine } = useTicks();
  /** The card that's open. What comes back about one that was open before leaves this one alone. */
  const openCard = useRef(task?.id);
  useEffect(() => { openCard.current = task?.id; }, [task?.id]);
  const updateMutation = useMutation({
    // Which task goes with the change: what's typed is still being saved as the pop-up closes.
    mutationFn: ({ id, updates }: { id: number; updates: any }) => inTurn(id, undefined, () => backend.task.update(id, updates)),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["tasks"] }),
    onError: (err: Error, { id }) => {
      toast({
        title: "That change wasn't saved",
        description: /permission/i.test(err.message ?? "")
          ? "Only the person who set this task, the person it's assigned to, or a WC/CC on its watch can change that."
          : err.message || "Please try again.",
        variant: "destructive",
      });
      if (openCard.current === id) resetFields(); // put back what's really saved
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async () => backend.task.deleteTask(task!.id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["tasks"] });
      onDelete?.(task!.id);
      onClose();
      toast({ title: "Task deleted" });
    },
    onError: (err: Error) => toast({ title: "Couldn't delete the task", description: err.message, variant: "destructive" }),
  });

  // Once anything on a new card has been sent, it's kept.
  const sentFor = useRef<number | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  /** Closes it, saving what's being typed. A new card nobody put anything on
      isn't kept: it would sit on everyone's board as "New Task". */
  const close = () => {
    const at = document.activeElement;
    if (at instanceof HTMLElement && panel.current?.contains(at)) at.blur();
    const typed = [title === task?.title ? "" : title, description, newChecklistItem, linkUrl].some((words) => words.trim());
    if (task && isNewTask && sentFor.current !== task.id && !typed) {
      onDelete?.(task.id);
      backend.task.deleteTask(task.id).catch(() => {}).finally(() => queryClient.invalidateQueries({ queryKey: ["tasks"] }));
    }
    onClose();
  };
  usePanelKeys(panel, !!task, close);
  const fingers = useFingers();
  /** With fingers, a line's options are behind one ⋯; with a mouse it has a button for each. */
  const lineMenu = (item: ChecklistItem, idx: number) => (
    <LineMenu
      label={item.label}
      url={item.url}
      onReword={() => setEditingIdx(idx)}
      onLink={isCheck ? undefined : () => setLinkIdx(idx)}
      onRemove={() => handleChecklistDelete(idx)}
      removeWord="Delete"
    />
  );

  if (!task) return null;

  /** Saves, and gives back the task as it now is (null if it wasn't saved: that's been said, and the fields put back). */
  const save = async (updates: any): Promise<Task | null> => {
    setSaves((n) => n + 1);
    sentFor.current = task.id;
    try {
      const saved = (await updateMutation.mutateAsync({ id: task.id, updates })) as unknown as Task;
      if (openCard.current === task.id) setOnlyMe(!!saved.only_me);
      return saved;
    } catch { return null; }
    finally { setSaves((n) => n - 1); }
  };
  /** The list's wording: its ticks stay as the server has them, whatever this screen had. */
  const saveList = (list: ChecklistItem[]) => { setChecklist(list); void save({ checklist: list, keep_ticks: true }); };

  const isDoneStatus = (k: string) => {
    if (k === "Done") return true;
    const name = columns.find((c) => c.status_key === k)?.name.toLowerCase() ?? "";
    return name.includes("done") || name.includes("complete");
  };

  const handleTitleBlur = () => { if (title.trim() && title !== task.title) save({ title: title.trim() }); };
  const handleDescriptionBlur = () => { if (description !== (task.description ?? "")) save({ description }); };

  // ── Links (Trello's "attach a link"): kept in the task's attachments ──
  const links = taskLinks(attachments);
  const handleLinkAdd = () => {
    const url = tidyUrl(linkUrl);
    if (!url) {
      toast({ variant: "info", title: "That doesn't look like a link", description: "Paste the full web address, for example https://…" });
      return;
    }
    if (links.some((l) => l.url === url)) {
      toast({ variant: "info", title: "Already there", description: "That link is on this card." });
      return;
    }
    const updated = [...attachments, formatTaskLink(url, linkName)];
    setAttachments(updated);
    setLinkUrl(""); setLinkName(""); setAddingLink(false);
    save({ attachments: updated });
  };
  const handleLinkRemove = (index: number) => {
    const updated = attachments.filter((_, i) => i !== index);
    setAttachments(updated);
    save({ attachments: updated });
  };

  const handleStatusChange = (val: string) => { setStatus(val); save({ status: val }); };

  const handlePriorityChange = (v: string) => { setPriority(v as TaskPriority); save({ priority: v }); };

  const handleDueChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setDueDate(e.target.value);
    save({ due_date: e.target.value ? new Date(e.target.value) : undefined });
  };

  const handleWatchChange = async (v: string) => {
    const val = v === "__none__" ? "" : v;
    const wasOnlyMe = onlyMe;
    setWatchUnit(val);
    const saved = await save({ watch_unit: val || null });
    if (!saved) return;
    toast({
      title: "Task moved",
      description: `${val ? `Moved to ${val} Watch.` : "Watch cleared."}${wasOnlyMe && !saved.only_me ? " Everyone can see it now." : ""}`,
    });
  };

  const handleTagToggle = (id: string) => {
    const updated = tags.includes(id) ? tags.filter((t) => t !== id) : [...tags, id];
    setTags(updated);
    save({ tags: updated });
  };

  const handleCoverChange = (colour: string) => {
    setCoverColour(colour);
    setShowCoverPicker(false);
    save({ cover_colour: colour || null });
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    // Reset input so same file can be re-selected
    e.target.value = "";
    if (!file) return;
    try {
      const { img } = await loadImageFile(file);
      // Resize to 800×300 (Trello card cover dimensions) using canvas
      const canvas = document.createElement("canvas");
      canvas.width = 800; canvas.height = 300;
      const ctx = canvas.getContext("2d")!;
      // Cover-fit: scale to fill, centre-crop
      const scale = Math.max(800 / img.naturalWidth, 300 / img.naturalHeight);
      const sw = 800 / scale, sh = 300 / scale;
      const sx = (img.naturalWidth - sw) / 2, sy = (img.naturalHeight - sh) / 2;
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, 800, 300);
      handleCoverChange(canvas.toDataURL("image/jpeg", 0.82));
    } catch (err) {
      toast({ title: "Couldn't use that picture", description: (err as Error).message, variant: "destructive" });
    }
  };

  const handleChecklistToggle = async (idx: number) => {
    const { label, done } = checklist[idx];
    const was = { ...task, status, checklist };
    // The lists behind this panel show it too. It's put on here as well because
    // a card opened from the calendar may not be in any of them.
    const shown = lineChange(was, label, !done, { id: user?.id, name: user?.name });
    setChecklist(shown.checklist!);
    if (shown.status) setStatus(shown.status);
    setSaves((n) => n + 1);
    sentFor.current = task.id;
    const saved = await tickLine(was, label, !done);
    setSaves((n) => n - 1);
    if (openCard.current !== was.id) return;
    if (!saved) {
      setChecklist((mine) => lineBack({ checklist: mine }, was, label).checklist!);
      setStatus(was.status);
    } else if (saved.alone) {
      setChecklist((mine) => takeTicks(mine, saved.checklist ?? []));
      setStatus(saved.status);
    }
  };

  const handleChecklistDelete = (idx: number) => saveList(checklist.filter((_, i) => i !== idx));

  const handleChecklistReword = (idx: number, next: string) => {
    setEditingIdx(null);
    const res = rewordLine(checklist.map((i) => i.label), idx, next);
    if ("skip" in res) {
      if (res.skip === "duplicate") toast({ variant: "info", title: "Already there", description: "Another line on this card says the same." });
      return;
    }
    // The tick, and who ticked it, stay with the line.
    saveList(checklist.map((item, i) => (i === idx ? { ...item, label: res.labels[idx] } : item)));
  };

  // A line's link (John, 25 Nov 2026): the wording opens the web page, the
  // tick box still ticks.
  const handleChecklistLink = (idx: number, typed: string) => {
    setLinkIdx(null);
    const res = readTypedLink(typed);
    if ("bad" in res) {
      toast({ title: "That isn't a web address", description: "Paste the full address, like https://…", variant: "destructive" });
      return;
    }
    saveList(checklist.map((item, i) => {
      if (i !== idx) return item;
      const { url: _was, ...rest } = item;
      return "url" in res ? { ...rest, url: res.url } : rest;
    }));
  };

  const handleAddChecklistItem = () => {
    const label = newChecklistItem.trim();
    if (!label) return;
    if (checklist.some((item) => item.label.toLowerCase() === label.toLowerCase())) {
      toast({ variant: "info", title: "Already there", description: "Another line on this card says the same." });
      return;
    }
    saveList([...checklist, { label, done: false }]);
    setNewChecklistItem("");
    newItemInputRef.current?.focus();
  };

  const cancelAddItem = () => { setAddingItem(false); setNewChecklistItem(""); };

  const handleDelete = async () => {
    if (await confirm({ title: `Delete “${task.title}”?`, body: "It can't be brought back.", yes: "Delete" })) deleteMutation.mutate();
  };

  // ── Derived display values ────────────────────────────────────────────────
  const uid = `tdd-${task.id}`;
  const completedCount = checklist.filter((i) => i.done).length;
  const checklistPct = checklist.length > 0 ? Math.round((completedCount / checklist.length) * 100) : 0;

  const dueDateObj = dueDate ? new Date(dueDate + "T12:00:00") : null;
  const diffDays = dueDateObj ? dueDayDiff(dueDateObj) : null;
  const isOverdue = diffDays !== null && diffDays < 0 && !isDoneStatus(status);
  const isDueToday = diffDays === 0;

  // "Next Blue Watch shift · 1st Day" — from the watch's rota.
  const hintWatch = watchUnit || user?.watch_unit || "";
  const shiftOnDue = dueDateObj && hintWatch ? getShiftForDate(hintWatch, dueDateObj) : null;
  const isNextShift = !!shiftOnDue?.isWorking && (diffDays ?? 0) > 0 && dueDate === getNextShiftDate(hintWatch);
  const shiftHint = shiftOnDue?.isWorking ? `${isNextShift ? "Next " : ""}${hintWatch} Watch${isNextShift ? " shift" : ""} · ${shiftOnDue.shiftType}` : null;
  const dueTone = isOverdue ? "danger" : isDueToday ? "day" : isNextShift ? "night" : null;
  const dueBorder = dueTone ? { border: `2px solid var(--cal-${dueTone}-dot)` } : undefined;
  const dueHintText = [isOverdue ? `Overdue ${Math.abs(diffDays!)}d` : isDueToday ? "Due today" : null, shiftHint].filter(Boolean).join(" · ");
  const dueHint = dueHintText ? (
    <span style={{ fontSize: 11, fontWeight: 600, color: `var(--cal-${dueTone ?? "night"}-fg)` }}>{dueHintText}</span>
  ) : null;
  const shortDate = (d: Date) => d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  const phoneDueText = !dueDateObj ? "No date"
    : isDueToday ? `Today · ${shortDate(dueDateObj)}`
    : isOverdue ? `Overdue · ${shortDate(dueDateObj)}`
    : dueDateObj.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });

  // Station checks come from Routines, Watch references or the other checks:
  // their timing, repeat and watch are set there, so those fields aren't shown.
  const isCheck = task.source_type === "template";
  const about = isCheck ? checkNote(task) : null;
  const goThere = "cal-btn pointer-coarse:!h-10 self-start px-3 text-[13px]";
  const checkNoteBox = about && (
    <div style={{ display: "flex", flexDirection: "column", gap: 8, padding: 12, borderRadius: 14, background: "var(--cal-brand-soft)", color: "var(--cal-brand-text)", fontSize: 13, lineHeight: 1.4 }}>
      <span style={{ fontWeight: 600 }}>{about.title}</span>
      <span style={{ color: "var(--cal-ink-2)" }}>
        {about.stays}{canManageChecks && about.change && ` ${about.change.words}`}
      </span>
      {about.change?.place === "reference" ? canManageChecks && (
        <Link to={`/references#ref-${task.reference_no}`} className={goThere} style={{ height: 34, textDecoration: "none" }}>{about.change.button}</Link>
      ) : about.change && (
        <button type="button" onClick={() => (about.change?.place === "routines" ? onOpenRoutines?.(task.template_id) : onOpenOtherChecks?.())} className={goThere} style={{ height: 34 }}>
          {about.change.button}
        </button>
      )}
    </div>
  );
  const coverStyle = getCoverStyle(coverColour);
  const statusCol = columns.find((c) => c.status_key === status);
  const firstColKey = [...columns].sort((a, b) => a.position - b.position)[0]?.status_key;
  const statusTone = isDoneStatus(status)
    ? { bg: "var(--cal-leave-bg)", fg: "var(--cal-leave-fg)" }
    : status === "NotStarted" || status === firstColKey
      ? { bg: "var(--cal-surface-2)", fg: "var(--cal-ink-2)" }
      : { bg: "var(--cal-brand-soft)", fg: "var(--cal-brand-text)" };

  // ── Shared select pieces (desktop rail and phone sheet use different triggers) ──
  const columnItems = columns.map((col) => (
    <SelectItem key={col.id} value={col.status_key} className={ITEM_CLS}>
      <span className="flex items-center gap-2"><Dot color={col.color} />{col.name}</span>
    </SelectItem>
  ));
  const priorityItems = PRIORITIES.map((p) => (
    <SelectItem key={p.value} value={p.value} className={ITEM_CLS}>
      <span className="flex items-center gap-2"><Dot color={`var(--cal-${priorityKey(p.value)}-dot)`} />{p.label}</span>
    </SelectItem>
  ));

  const watchSelect = (id: string) => (
    <Select value={watchUnit || "__none__"} onValueChange={handleWatchChange} disabled={!canEdit}>
      <SelectTrigger id={id} className="tdd-field cal-focus"><SelectValue placeholder="Assign watch…" /></SelectTrigger>
      <SelectContent className="cal-menu">
        <SelectItem value="__none__" className={ITEM_CLS}>None</SelectItem>
        {WATCHES.map((w) => <SelectItem key={w} value={w} className={ITEM_CLS}>{w} Watch</SelectItem>)}
      </SelectContent>
    </Select>
  );

  // Give the task to a person (John, 25 Nov 2026). The task's own watch comes
  // first, then everyone else at the station; they get a notification.
  // Your own task given to yourself is only for you; with nobody's name on it,
  // everyone sees it (John, Dec 2026). What's said follows what was saved.
  const handleAssignChange = async (v: string) => {
    const id = v === "__none__" ? "" : v;
    const wasOnlyMe = onlyMe;
    setAssignedTo(id);
    const saved = await save({ assigned_to: id });
    if (!saved) return;
    if (id && id === user?.id) {
      toast(saved.only_me
        ? { title: "Only you can see this now", description: "Take your name off to put it back for everyone." }
        : { title: "Given to you", description: task.assigned_by !== user.id && !task.source_type ? "Everyone can still see it, as somebody else put it up." : "Everyone can still see it, as it's the watch's job." });
    } else if (id) {
      const who = assignees.find((p) => p.id === id);
      toast({ title: `Given to ${who?.name ?? "them"}`, description: `They've been sent a notification.${wasOnlyMe ? " Everyone can see it now." : ""}` });
    } else {
      toast(wasOnlyMe ? { title: "Everyone can see this now", description: "It's back on the board." } : { title: "No longer given to anyone" });
    }
  };
  // A WC/CC (or the admin) can give it to anyone; anyone else can take it
  // themselves or hand it back — the same rule as the server.
  const canAssignOthers = userRole === "WC" || userRole === "CC" || !!user?.is_admin;
  const assignees = assigneeList(peopleQ.data ?? [], watchUnit || user?.watch_unit || "")
    .filter((p) => canAssignOthers || p.id === user?.id || p.id === assignedTo);
  const assignedName = assignedTo === user?.id ? "Me" : peopleQ.data?.find((p) => p.user.id === assignedTo)?.user.name ?? (didntLoad(peopleQ) ? "Someone else" : "…");
  const note = (text: string) => <span style={{ color: "var(--cal-muted)" }}> · {text}</span>;
  const assigneeSelect = (id: string) => (
    <>
    <Select value={assignedTo || "__none__"} onValueChange={handleAssignChange} disabled={!canEdit}>
      <SelectTrigger id={id} aria-describedby={`${id}-seen`} className="tdd-field cal-focus">
        <SelectValue>{assignedTo ? assignedName : "Nobody in particular"}</SelectValue>
      </SelectTrigger>
      <SelectContent className="cal-menu">
        <SelectItem value="__none__" className={ITEM_CLS}>Nobody in particular{note("everyone sees it")}</SelectItem>
        {/* You first: what giving it to yourself does is worth reading. */}
        {assignees.some((p) => p.id === user?.id) && (
          <SelectItem value={user!.id} className={ITEM_CLS}>Me{mineAlone(task, user?.id) && note("only I see it")}</SelectItem>
        )}
        {assignees.filter((p) => p.id !== user?.id).map((p) => (
          <SelectItem key={p.id} value={p.id} className={ITEM_CLS}>
            {p.name}{p.note && note(p.note)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
    {canEdit && didntLoad(peopleQ) && <DidntLoad what="The names" of={peopleQ} className="text-[13px]" />}
    </>
  );
  const seenBy = (id: string) => (
    <span id={`${id}-seen`} className="flex items-center gap-1.5" style={{ fontSize: 12.5, color: onlyMe ? "var(--cal-ink)" : "var(--cal-muted)" }}>
      {onlyMe ? <Lock className="h-3.5 w-3.5" aria-hidden="true" /> : <Eye className="h-3.5 w-3.5" aria-hidden="true" />}
      {onlyMe ? "Only you can see this task" : "Everyone can see this task"}
    </span>
  );

  const closeButtonCls = `tdd-soft cal-focus grid place-items-center flex-none ml-auto sm:ml-0 h-10 w-10 rounded-[12px] sm:h-9 sm:w-9 sm:rounded-[10px]${coverStyle ? " sm:hidden" : ""}`;

  // Portalled to <body> so it sits above the phone bottom nav (same z-index).
  return createPortal(
    <>
      <style>{CSS}</style>

      {/* Backdrop */}
      <div className="fixed inset-0 z-40" style={{ background: "var(--cal-scrim)" }} onClick={close} aria-hidden="true" />

      {/* Panel — centred on desktop, a bottom sheet on phones (v2 design). */}
      <div className="cal-ui vv-fit fixed inset-0 z-50 flex items-end sm:items-start justify-center overflow-y-auto sm:py-10 sm:px-4" onClick={(e) => { if (e.target === e.currentTarget) close(); }}>
        <div
          ref={panel}
          tabIndex={-1}
          role="dialog"
          aria-modal="true"
          aria-label={title || "Task"}
          // web-design-ok: the panel itself takes the keyboard as it opens; a ring round all of it says nothing
          className="cal-panel outline-none relative w-full sm:max-w-[860px] flex flex-col overflow-hidden sm:overflow-visible rounded-t-[28px] sm:rounded-[26px] max-h-[calc(100dvh_-_52px)] sm:max-h-none sm:border"
          style={{ background: "var(--cal-surface)", borderColor: "var(--cal-line)", boxShadow: "var(--cal-pop)", color: "var(--cal-ink)" }}
        >
          {canEdit && <input ref={fileInputRef} type="file" accept="image/*" className="hidden" tabIndex={-1} aria-hidden="true" onChange={handleFileUpload} />}

          {/* ── Cover strip (phones: grab handle; desktop: Cover + Close) ── */}
          {coverStyle ? (
            <div className="relative flex-none h-16 sm:h-24 sm:rounded-t-[25px]" style={coverStyle}>
              <div className="sm:hidden flex justify-center pt-2" aria-hidden="true">
                {/* web-design-ok: the sheet's grab handle, drawn over the cover picture */}
                <span style={{ width: 40, height: 5, borderRadius: 3, background: "rgba(255,255,255,.6)" }} />
              </div>
              {canEdit && (
                <button
                  type="button"
                  className="tdd-onimg cal-focus hidden sm:inline-flex items-center gap-1.5"
                  style={{ position: "absolute", right: 64, top: 14, height: 36, padding: "0 12px", borderRadius: 10, fontSize: 13, fontWeight: 600, boxShadow: showCoverPicker ? "0 0 0 2px #ffffff" : undefined }}
                  aria-haspopup="dialog"
                  aria-expanded={showCoverPicker}
                  onClick={() => setShowCoverPicker(!showCoverPicker)}
                >
                  <ImageIcon className="h-[15px] w-[15px]" /> Cover
                </button>
              )}
              <button
                type="button"
                aria-label="Close"
                className="tdd-onimg cal-focus hidden sm:grid place-items-center"
                style={{ position: "absolute", right: 14, top: 14, width: 36, height: 36, borderRadius: 10 }}
                onClick={close}
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          ) : (
            <div className="sm:hidden flex-none flex justify-center pt-2" aria-hidden="true">
              <span style={{ width: 40, height: 5, borderRadius: 3, background: "var(--cal-line-2)" }} />
            </div>
          )}

          {/* ── Body ─────────────────────────────────────────────────────── */}
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain sm:overflow-visible flex flex-col gap-3.5 sm:gap-[18px] px-[18px] pt-3.5 pb-[max(20px,var(--home-bar))] sm:px-7 sm:pt-5 sm:pb-[26px]">

            {/* Status row */}
            <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
              <span className="cal-mono hidden sm:inline" style={{ fontSize: 11, letterSpacing: ".12em", color: "var(--cal-muted)" }}>TASK</span>
              {statusCol && (
                <span style={{ display: "inline-flex", alignItems: "center", gap: 6, height: 26, padding: "0 10px", borderRadius: 999, flex: "none", fontSize: 12, fontWeight: 600, whiteSpace: "nowrap", background: statusTone.bg, color: statusTone.fg }}>
                  <Dot color={statusCol.color} size={7} />
                  {statusCol.name}
                </span>
              )}
              {canEdit && (
                <span aria-live="polite" className="inline-flex items-center gap-1.5 sm:ml-auto flex-none" style={{ fontSize: 12, color: saving ? "var(--cal-brand-text)" : "var(--cal-muted)", fontWeight: saving ? 500 : 400 }}>
                  {saving ? (
                    <><Loader2 className="h-[13px] w-[13px] animate-spin" strokeWidth={2.4} />Saving…</>
                  ) : (
                    <><span className="hidden sm:inline-block" aria-hidden="true" style={{ width: 7, height: 7, borderRadius: "50%", background: "var(--cal-leave-dot)" }} />Saved</>
                  )}
                </span>
              )}
              {canEdit && !coverStyle && (
                <button
                  type="button"
                  aria-label="Add cover"
                  title="Add cover"
                  aria-haspopup="dialog"
                  aria-expanded={showCoverPicker}
                  className="tdd-soft cal-focus hidden sm:grid place-items-center flex-none"
                  style={{ width: 36, height: 36, borderRadius: 10 }}
                  onClick={() => setShowCoverPicker(!showCoverPicker)}
                >
                  <ImageIcon className="h-4 w-4" />
                </button>
              )}
              <button type="button" aria-label="Close" className={closeButtonCls} onClick={close}>
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Title */}
            <textarea
              ref={titleRef}
              aria-label="Task title"
              className="tdd-title field-sizing-content sm:-mt-1.5"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              onBlur={handleTitleBlur}
              rows={1}
              disabled={!canEdit}
              placeholder="Task title"
            />
            {canWork && !canEdit && (
              <p className="text-xs" style={{ margin: 0, color: "var(--cal-muted)" }}>
                You can move this card and tick its checklist. Its details can only be changed by the person who set it, the person it's assigned to, or a WC/CC on its watch.
              </p>
            )}

            <div className="flex flex-col gap-3.5 sm:grid sm:grid-cols-[minmax(0,1fr)_220px] md:grid-cols-[minmax(0,1fr)_260px] sm:gap-7 sm:items-start">

              {/* ── Main column (phones: everything, in the sheet's order) ── */}
              <div className="flex flex-col gap-3.5 sm:gap-[18px] min-w-0">

                {/* Labels — one scrolling row on phones */}
                {(canEdit || tags.length > 0) && (
                  <div className="order-1 flex flex-col gap-2">
                    <span className="tdd-lbl hidden sm:block">Labels</span>
                    <div role="group" aria-label="Labels" className="tdd-noscroll flex gap-1.5 overflow-x-auto sm:flex-wrap sm:overflow-visible -mx-[18px] px-[18px] py-1 -my-1 sm:mx-0 sm:px-0">
                      {TASK_LABELS.map((label) => (
                        <button
                          key={label.id}
                          type="button"
                          aria-pressed={tags.includes(label.id)}
                          disabled={!canEdit}
                          className="tdd-chip cal-focus"
                          onClick={() => handleTagToggle(label.id)}
                        >
                          <Dot color={label.colour} />
                          {label.name}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Phones: Column / Priority / Due tiles */}
                <div className="order-2 sm:hidden flex flex-col gap-2">
                  <div className="grid grid-cols-2 gap-2">
                    <Select value={status} onValueChange={handleStatusChange} disabled={!canWork}>
                      <SelectTrigger className="tdd-tile cal-focus">
                        <span className="tdd-k">Column</span>
                        <SelectValue><span className="tdd-v">{statusCol?.name ?? status}</span></SelectValue>
                      </SelectTrigger>
                      <SelectContent className="cal-menu">{columnItems}</SelectContent>
                    </Select>
                    <Select value={priority} onValueChange={handlePriorityChange} disabled={!canEdit}>
                      <SelectTrigger className="tdd-tile cal-focus">
                        <span className="tdd-k">Priority</span>
                        <SelectValue><span className="tdd-v" style={{ color: `var(--cal-${priorityKey(priority)}-fg)` }}>{priorityLabel(priority)}</span></SelectValue>
                      </SelectTrigger>
                      <SelectContent className="cal-menu">{priorityItems}</SelectContent>
                    </Select>
                    {!isCheck && <label className="tdd-tile tdd-due relative col-span-2 flex" style={{ ...dueBorder, cursor: canEdit ? "pointer" : "default" }}>
                      <span className="tdd-k">Due</span>
                      <span className={`tdd-v${dueDateObj ? " cal-mono" : ""}`} style={{ color: dueTone && dueTone !== "night" ? `var(--cal-${dueTone}-fg)` : dueDateObj ? "var(--cal-ink)" : "var(--cal-muted)" }}>
                        {phoneDueText}
                      </span>
                      <input
                        type="date"
                        aria-label="Due date"
                        className="absolute inset-0 h-full w-full opacity-0"
                        style={{ cursor: canEdit ? "pointer" : "default" }}
                        value={dueDate}
                        onChange={handleDueChange}
                        disabled={!canEdit}
                      />
                    </label>}
                  </div>
                  {!isCheck && dueHint}
                  {checkNoteBox}
                </div>

                {/* Checklist */}
                {(canEdit || checklist.length > 0) && (
                  <div className="order-3 flex flex-col gap-2">
                    {checklist.length === 0 && !addingItem ? (
                      <div className="flex flex-col items-center gap-1" style={{ padding: 14, borderRadius: 14, border: "1.5px dashed var(--cal-line-2)" }}>
                        <span style={{ fontSize: 13, fontWeight: 600, color: "var(--cal-ink-2)" }}>No checklist yet</span>
                        <button
                          type="button"
                          className="tdd-ghost cal-focus inline-flex items-center gap-1.5"
                          style={{ height: fingers ? 44 : 36, padding: "0 10px", borderRadius: 10, color: "var(--cal-brand-text)", fontSize: 13, fontWeight: 600 }}
                          onClick={() => setAddingItem(true)}
                        >
                          <Plus className="h-3.5 w-3.5" strokeWidth={2.4} /> Add an item
                        </button>
                      </div>
                    ) : (
                      <>
                        <div className="flex items-center gap-2.5">
                          <span className="tdd-lbl">Checklist</span>
                          {checklist.length > 0 && (
                            <>
                              <span className="cal-mono" style={{ fontSize: 12, color: "var(--cal-ink-2)" }} aria-label={`${completedCount} of ${checklist.length} done`}>
                                {completedCount}/{checklist.length}
                              </span>
                              <ProgressBar pct={checklistPct} className="flex-1 sm:hidden" />
                            </>
                          )}
                        </div>
                        {checklist.length > 0 && <ProgressBar pct={checklistPct} className="hidden sm:block" />}

                        {checklist.length > 0 && (
                          <div className="flex flex-col">
                            {checklist.map((item, idx) => editingIdx === idx ? (
                              <div key={idx} className="flex items-center gap-3 min-h-11 sm:min-h-10 px-1 sm:px-2">
                                <span className="tdd-box grid place-items-center h-6 w-6 sm:h-[22px] sm:w-[22px]" data-on={item.done ? "" : undefined} aria-hidden="true">
                                  {item.done && <Check className="h-[13px] w-[13px]" strokeWidth={3.4} color="var(--cal-on-brand)" />}
                                </span>
                                <LineEditInput
                                  value={item.label}
                                  onCommit={(next) => handleChecklistReword(idx, next)}
                                  onCancel={() => setEditingIdx(null)}
                                  className="cal-field flex-1 min-w-0"
                                  style={{ height: fingers ? 44 : 36, fontSize: 14, borderRadius: 10, background: "var(--cal-surface)" }}
                                />
                              </div>
                            ) : linkIdx === idx ? (
                              <div key={idx} className="flex items-center gap-3 min-h-11 sm:min-h-10 px-1 sm:px-2">
                                <span className="tdd-box grid place-items-center h-6 w-6 sm:h-[22px] sm:w-[22px]" data-on={item.done ? "" : undefined} aria-hidden="true">
                                  {item.done && <Check className="h-[13px] w-[13px]" strokeWidth={3.4} color="var(--cal-on-brand)" />}
                                </span>
                                <LineEditInput
                                  value={item.url ?? ""}
                                  ariaLabel={`Link for ${item.label}`}
                                  placeholder={LINK_PLACEHOLDER}
                                  maxLength={LINK_MAX}
                                  inputMode="url"
                                  onCommit={(typed) => handleChecklistLink(idx, typed)}
                                  onCancel={() => setLinkIdx(null)}
                                  className="cal-field flex-1 min-w-0"
                                  style={{ height: fingers ? 44 : 36, fontSize: 14, borderRadius: 10, background: "var(--cal-surface)" }}
                                />
                              </div>
                            ) : item.url ? (
                              // A line with a link: the box ticks, the wording opens the page.
                              <div key={idx} className="tdd-row flex items-center gap-1">
                                <button
                                  type="button"
                                  role="checkbox"
                                  aria-checked={item.done}
                                  aria-label={item.label}
                                  disabled={!canWork}
                                  className="cal-focus grid flex-none content-center self-start justify-items-start min-h-11 w-10 pl-1 sm:min-h-10 sm:w-[42px] sm:pl-2"
                                  style={{ border: "none", background: "transparent", borderRadius: 10, cursor: canWork ? "pointer" : "default" }}
                                  onClick={() => handleChecklistToggle(idx)}
                                >
                                  <span className="tdd-box grid place-items-center h-6 w-6 sm:h-[22px] sm:w-[22px]" data-on={item.done ? "" : undefined}>
                                    {item.done && <Check className="h-[13px] w-[13px]" strokeWidth={3.4} color="var(--cal-on-brand)" />}
                                  </span>
                                </button>
                                <span className="-ml-1 min-w-0 flex-1 pb-2.5 pt-3 sm:flex sm:items-center sm:gap-3 sm:py-[9px] sm:pr-1.5">
                                  <LineLinkText label={item.label} url={item.url} done={item.done} className="text-[15px] sm:text-sm" />
                                  <TickedBy item={item} />
                                </span>
                                {canEdit && !isCheck && (fingers ? lineMenu(item, idx) : (
                                  <>
                                    <LineLinkButton label={item.label} url={item.url} onClick={() => setLinkIdx(idx)} size={28} />
                                    <button type="button" aria-label={`Reword "${item.label}"`} title="Reword" className="tdd-del tdd-edit cal-focus grid place-items-center" onClick={() => setEditingIdx(idx)}>
                                      <Pencil className="h-3.5 w-3.5" />
                                    </button>
                                    <button type="button" aria-label={`Delete "${item.label}"`} title="Delete" className="tdd-del cal-focus grid place-items-center mr-1" onClick={() => handleChecklistDelete(idx)}>
                                      <X className="h-3.5 w-3.5" />
                                    </button>
                                  </>
                                ))}
                              </div>
                            ) : (
                              <div key={idx} className="tdd-row flex items-center gap-1">
                                <button
                                  type="button"
                                  role="checkbox"
                                  aria-checked={item.done}
                                  disabled={!canWork}
                                  className="cal-focus flex flex-1 min-w-0 items-start gap-3 text-left min-h-11 sm:min-h-10 px-1 sm:px-2 py-2.5 sm:py-[9px]"
                                  style={{ border: "none", background: "transparent", borderRadius: 10, color: "var(--cal-ink)", cursor: canWork ? "pointer" : "default" }}
                                  onClick={() => handleChecklistToggle(idx)}
                                >
                                  <span className="tdd-box grid place-items-center h-6 w-6 sm:h-[22px] sm:w-[22px]" data-on={item.done ? "" : undefined}>
                                    {item.done && <Check className="h-[13px] w-[13px]" strokeWidth={3.4} color="var(--cal-on-brand)" />}
                                  </span>
                                  <span className="min-w-0 flex-1 pt-0.5 sm:flex sm:items-center sm:gap-3 sm:pt-0">
                                    <span
                                      className="min-w-0 flex-1 text-[15px] sm:text-sm"
                                      style={{ lineHeight: 1.35, overflowWrap: "anywhere", color: item.done ? "var(--cal-muted)" : "var(--cal-ink)", textDecoration: item.done ? "line-through" : undefined }}
                                    >
                                      {item.label}
                                    </span>
                                    <TickedBy item={item} />
                                  </span>
                                </button>
                                {canEdit && (fingers ? lineMenu(item, idx) : (
                                  <>
                                    {!isCheck && <LineLinkButton label={item.label} onClick={() => setLinkIdx(idx)} size={28} />}
                                    <button type="button" aria-label={`Reword "${item.label}"`} title="Reword" className="tdd-del tdd-edit cal-focus grid place-items-center" onClick={() => setEditingIdx(idx)}>
                                      <Pencil className="h-3.5 w-3.5" />
                                    </button>
                                    <button type="button" aria-label={`Delete "${item.label}"`} title="Delete" className="tdd-del cal-focus grid place-items-center mr-1" onClick={() => handleChecklistDelete(idx)}>
                                      <X className="h-3.5 w-3.5" />
                                    </button>
                                  </>
                                ))}
                              </div>
                            ))}
                          </div>
                        )}

                        {canEdit && (addingItem ? (
                          <div className="flex items-center gap-2">
                            <input
                              ref={newItemInputRef}
                              className="cal-field flex-1 min-w-0"
                              style={{ fontSize: 14, borderRadius: 12, background: "var(--cal-surface)" }}
                              aria-label="New checklist item"
                              placeholder="Add an item…"
                              value={newChecklistItem}
                              onChange={(e) => setNewChecklistItem(e.target.value)}
                              onKeyDown={(e) => { if (e.key === "Enter") handleAddChecklistItem(); if (e.key === "Escape") { e.preventDefault(); cancelAddItem(); } }}
                              autoFocus
                            />
                            <button type="button" className="tdd-primary cal-focus" style={{ height: 40, padding: "0 14px", borderRadius: 12, fontSize: 13 }} onClick={handleAddChecklistItem}>Add</button>
                            <button type="button" className="tdd-ghost cal-focus" style={{ height: 40, padding: "0 10px", borderRadius: 12, fontSize: 13, color: "var(--cal-ink-2)" }} onClick={cancelAddItem}>Cancel</button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            className="tdd-ghost cal-focus inline-flex items-center gap-2 self-start"
                            style={{ height: 40, padding: "0 10px", borderRadius: 10, color: "var(--cal-ink-2)", fontSize: 14 }}
                            onClick={() => setAddingItem(true)}
                          >
                            <Plus className="h-4 w-4" strokeWidth={2.2} /> Add an item
                          </button>
                        ))}
                      </>
                    )}
                  </div>
                )}

                {/* Links */}
                {(canEdit || links.length > 0) && (
                  <div className="order-4 sm:order-3 flex flex-col gap-2">
                    <span className="tdd-lbl">Links</span>
                    {links.map((l) => (
                      <div key={l.index} className="flex items-center gap-1.5 min-w-0">
                        <a
                          href={l.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="tdd-soft cal-focus flex min-w-0 flex-1 items-center gap-2.5"
                          style={{ minHeight: 44, padding: "6px 12px", borderRadius: 12, textDecoration: "none" }}
                        >
                          <Link2 className="h-4 w-4 flex-none" style={{ color: "var(--cal-brand-text)" }} />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate" style={{ fontSize: 14, fontWeight: 600, color: "var(--cal-ink)" }}>{l.label}</span>
                            {l.named && <span className="block truncate" style={{ fontSize: 12, color: "var(--cal-muted)" }}>{linkHost(l.url)}</span>}
                          </span>
                          <ExternalLink className="h-3.5 w-3.5 flex-none" style={{ color: "var(--cal-muted)" }} aria-hidden="true" />
                        </a>
                        {canEdit && (
                          <button
                            type="button"
                            aria-label={`Remove the link ${l.label}`}
                            className="tdd-ghost cal-focus grid place-items-center flex-none"
                            style={{ width: 40, height: 40, borderRadius: 10, color: "var(--cal-muted)" }}
                            onClick={() => handleLinkRemove(l.index)}
                          >
                            <X className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    ))}
                    {canEdit && (addingLink ? (
                      <div className="flex flex-col gap-2" style={{ padding: 12, borderRadius: 14, background: "var(--cal-surface-2)" }}>
                        <input
                          aria-label="Web address"
                          className="cal-field"
                          type="url"
                          inputMode="url"
                          autoCapitalize="off"
                          autoCorrect="off"
                          autoFocus
                          placeholder="Paste a link"
                          value={linkUrl}
                          onChange={(e) => setLinkUrl(e.target.value)}
                          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); handleLinkAdd(); } }}
                        />
                        <input
                          aria-label="Name for the link (optional)"
                          className="cal-field"
                          placeholder="Name it (optional)"
                          maxLength={80}
                          value={linkName}
                          onChange={(e) => setLinkName(e.target.value)}
                          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); handleLinkAdd(); } }}
                        />
                        <div className="flex gap-2">
                          <button
                            type="button"
                            className="cal-focus"
                            style={{ height: 40, padding: "0 16px", borderRadius: 10, border: "none", background: "var(--cal-brand)", color: "var(--cal-on-brand)", font: "inherit", fontSize: 14, fontWeight: 600, cursor: "pointer" }}
                            onClick={handleLinkAdd}
                          >
                            Add link
                          </button>
                          <button
                            type="button"
                            className="tdd-ghost cal-focus"
                            style={{ height: 40, padding: "0 12px", borderRadius: 10, font: "inherit", fontSize: 14, color: "var(--cal-ink-2)" }}
                            onClick={() => { setAddingLink(false); setLinkUrl(""); setLinkName(""); }}
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        className="tdd-ghost cal-focus inline-flex items-center gap-2 self-start"
                        style={{ height: 40, padding: "0 10px", borderRadius: 10, color: "var(--cal-ink-2)", fontSize: 14 }}
                        onClick={() => setAddingLink(true)}
                      >
                        <Link2 className="h-4 w-4" strokeWidth={2.2} /> Add a link
                      </button>
                    ))}
                  </div>
                )}

                {/* Description */}
                <div className="order-5 sm:order-2 flex flex-col gap-2">
                  <label htmlFor={`${uid}-desc`} className="tdd-lbl">Description</label>
                  <textarea
                    id={`${uid}-desc`}
                    className="tdd-area"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    onBlur={handleDescriptionBlur}
                    rows={3}
                    disabled={!canEdit}
                    placeholder="Add a description…"
                  />
                </div>

                {/* Phones: the rest of the fields, further down the sheet */}
                <div className="order-6 sm:hidden flex flex-col gap-3.5">
                  {!isCheck && <Field label="Assigned to" htmlFor={`${uid}-who-m`} hint={seenBy(`${uid}-who-m`)}>{assigneeSelect(`${uid}-who-m`)}</Field>}
                  {userRole === "WC" && !isCheck && <Field label="Move to watch" htmlFor={`${uid}-watch-m`}>{watchSelect(`${uid}-watch-m`)}</Field>}
                  {canEdit && (
                    <Field label="Cover" htmlFor={`${uid}-cover-m`}>
                      <button
                        id={`${uid}-cover-m`}
                        type="button"
                        className="tdd-field cal-focus flex items-center"
                        aria-haspopup="dialog"
                        aria-expanded={showCoverPicker}
                        onClick={() => setShowCoverPicker(!showCoverPicker)}
                      >
                        <span aria-hidden="true" style={{ width: 28, height: 18, borderRadius: 5, flex: "none", ...(coverStyle ?? { border: "1.5px dashed var(--cal-line-2)" }) }} />
                        {coverStyle ? "Change cover" : "Add cover"}
                        <ChevronDown className="ml-auto" style={{ transform: showCoverPicker ? "rotate(180deg)" : undefined, transition: "transform .15s" }} />
                      </button>
                    </Field>
                  )}
                </div>

                {/* Cover picker — a popover under the Cover button on desktop, inline on phones */}
                {showCoverPicker && canEdit && (
                  <section
                    ref={pickerRef}
                    role="dialog"
                    aria-label="Cover"
                    className="tdd-pop order-6 flex flex-col gap-3 sm:absolute sm:right-16 sm:top-[58px] sm:w-[340px] sm:z-[5]"
                    style={{ background: "var(--cal-surface)", border: "1px solid var(--cal-line)", borderRadius: 20, padding: 16, color: "var(--cal-ink)" }}
                    onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); setShowCoverPicker(false); } }}
                  >
                    <div className="flex items-center justify-between" style={{ minHeight: 28 }}>
                      <span style={{ fontSize: 15, fontWeight: 600 }}>Cover</span>
                      {coverColour && (
                        <button
                          type="button"
                          className="tdd-danger cal-focus"
                          style={{ fontSize: 13, fontWeight: 600, padding: "4px 8px", margin: "-4px -8px", borderRadius: 8 }}
                          onClick={() => handleCoverChange("")}
                        >
                          Remove
                        </button>
                      )}
                    </div>

                    <Segmented label="Where the cover comes from" value={coverTab} onChange={setCoverTab} options={COVER_FROM} />

                    <div className="flex flex-col gap-3">
                      {/* ── Colours ── */}
                      {coverTab === "colours" && (
                        <>
                          <div className="grid grid-cols-4 gap-2">
                            {CARD_COVERS.map((c) => {
                              const on = coverColour === c.id;
                              // The first swatch is "no cover" — back to the card's usual look.
                              return (
                                <button
                                  key={c.id || "none"}
                                  type="button"
                                  aria-label={c.id ? c.name : "No cover"}
                                  aria-pressed={on}
                                  title={c.id ? c.name : "No cover"}
                                  className="tdd-swatch cal-focus grid place-items-center"
                                  style={{
                                    height: 40, borderRadius: 10, padding: 0, background: c.bg, color: "var(--cal-muted)",
                                    border: c.id ? "none" : "1.5px dashed var(--cal-line-2)",
                                    boxShadow: on ? "0 0 0 2px var(--cal-surface), 0 0 0 4px var(--cal-brand)" : undefined,
                                  }}
                                  onClick={() => handleCoverChange(c.id)}
                                >
                                  {!c.id && <X className="h-4 w-4" />}
                                </button>
                              );
                            })}
                          </div>
                          <span style={{ fontSize: 12, lineHeight: 1.45, color: "var(--cal-muted)" }}>
                            Or use Upload for a picture of your own. It's cropped to <span className="cal-mono">800 × 300</span>.
                          </span>
                        </>
                      )}

                      {/* ── Upload ── */}
                      {coverTab === "upload" && (
                        <>
                          <span style={{ fontSize: 12, lineHeight: 1.45, color: "var(--cal-muted)" }}>
                            Upload a picture. It's cropped to <span className="cal-mono">800 × 300</span> pixels.
                          </span>
                          <button
                            type="button"
                            className="tdd-drop cal-focus flex flex-col items-center justify-center gap-2"
                            style={{ padding: "22px 12px", borderRadius: 14, fontSize: 13, fontWeight: 600 }}
                            onClick={() => fileInputRef.current?.click()}
                          >
                            <Upload className="h-5 w-5" />
                            Choose an image
                          </button>
                          {coverColour.startsWith("data:") && (
                            <div className="relative overflow-hidden" style={{ height: 80, borderRadius: 12 }}>
                              <img src={coverColour} alt="Current cover" className="h-full w-full object-cover" />
                              <button
                                type="button"
                                aria-label="Remove uploaded cover"
                                className="cal-focus absolute grid place-items-center"
                                style={{ top: 6, right: 6, width: 28, height: 28, borderRadius: 8, border: "none", background: "var(--cal-scrim)", color: "var(--cal-on-brand)", cursor: "pointer" }}
                                onClick={() => handleCoverChange("")}
                              >
                                <X className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          )}
                        </>
                      )}

                    </div>
                  </section>
                )}

                {/* Phones: delete at the bottom of the sheet */}
                {canEdit && (
                  <button
                    type="button"
                    className="order-7 sm:hidden tdd-danger cal-focus flex items-center justify-center gap-2"
                    style={{ height: 48, borderRadius: 14, border: "1px solid var(--cal-line-2)", fontSize: 15, fontWeight: 600 }}
                    onClick={handleDelete}
                  >
                    <Trash2 className="h-4 w-4" /> Delete task
                  </button>
                )}

                {/* Meta */}
                <div className="order-8 sm:order-4 flex flex-wrap items-center gap-x-4 gap-y-1" style={{ fontSize: 12, color: "var(--cal-muted)", paddingTop: 8, borderTop: "1px solid var(--cal-line)" }}>
                  <span className="inline-flex items-center gap-1.5">
                    <Clock className="h-[13px] w-[13px]" />
                    Created <span className="cal-mono">{new Date(task.created_at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}</span>
                  </span>
                  {task.assigned_to_user_id && (
                    <span className="inline-flex items-center gap-1.5">
                      <User className="h-[13px] w-[13px]" /> Assigned
                    </span>
                  )}
                </div>
              </div>

              {/* ── Right rail (desktop) ─────────────────────────────────── */}
              <div className="hidden sm:flex flex-col gap-3.5 min-w-0">
                <Field label="Column" htmlFor={`${uid}-col`}>
                  <Select value={status} onValueChange={handleStatusChange} disabled={!canWork}>
                    <SelectTrigger id={`${uid}-col`} className="tdd-field cal-focus">
                      <SelectValue>
                        {statusCol ? <span className="flex items-center gap-2"><Dot color={statusCol.color} />{statusCol.name}</span> : status}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent className="cal-menu">{columnItems}</SelectContent>
                  </Select>
                </Field>

                {isCheck ? checkNoteBox : <>
                <Field label="Due date" htmlFor={`${uid}-due`} hint={dueHint}>
                  <input
                    id={`${uid}-due`}
                    type="date"
                    className="cal-field tdd-field cal-mono cal-focus"
                    style={dueBorder}
                    value={dueDate}
                    onChange={handleDueChange}
                    disabled={!canEdit}
                  />
                </Field>

                <Field label="Assigned to" htmlFor={`${uid}-who`} hint={seenBy(`${uid}-who`)}>{assigneeSelect(`${uid}-who`)}</Field>
                {/* Move to Watch (WC only) */}
                {userRole === "WC" && <Field label="Move to watch" htmlFor={`${uid}-watch`}>{watchSelect(`${uid}-watch`)}</Field>}
                </>}

                <Field label="Priority">
                  <Segmented label="Priority" value={priority} onChange={handlePriorityChange} options={PRIORITY_PICKS} disabled={!canEdit} />
                </Field>

                {/* Danger zone */}
                {canEdit && (
                  <button
                    type="button"
                    className="tdd-danger cal-focus inline-flex items-center gap-1.5 self-start"
                    style={{ height: 40, padding: "0 8px", marginLeft: -8, marginTop: 4, borderRadius: 10, fontSize: 14, fontWeight: 600 }}
                    onClick={handleDelete}
                  >
                    <Trash2 className="h-[15px] w-[15px]" /> Delete task
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </>,
    document.body
  );
}
