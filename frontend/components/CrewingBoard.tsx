// web-design-drag-alternative: tap a seat to choose someone in the person picker (crewing/PersonPicker)
/**
 * CrewingBoard — Drag-and-drop shift crewing board
 *
 * Interaction:
 *   • Drag a roster tile onto a named slot (OIC / Driver / BA1 / BA2 / BAECO) — it snaps in.
 *   • Press-and-hold 250 ms on touch (iOS/Android) to start a drag.
 *   • OR click an empty slot → inline picker appears (fallback for accessibility & keyboard users).
 *   • Hover/tap ✕ on a filled slot to remove and return the person to the roster.
 *   • "External / CoS" button adds crew from another watch or station.
 *
 * Layout:
 *   Desktop (xl+): Appliance slots on the left | Roster tiles in a sticky sidebar on the right.
 *   Mobile/tablet: Appliance slots above | Roster tiles below (auto-scroll during drag).
 *
 * Roster fix: /crewing/roster checks BOTH users.watch_unit AND firefighter_profiles.watch.
 */

import {
  useState, useMemo, useEffect, useRef, createContext, useContext,
} from "react";
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  TouchSensor,
  KeyboardSensor,
  useSensor,
  useSensors,
  useDraggable,
  useDroppable,
  type DragEndEvent,
  type DragStartEvent,
  type CollisionDetection,
  pointerWithin,
  rectIntersection,
  type Modifier,
} from "@dnd-kit/core";
import { CSS, getEventCoordinates } from "@dnd-kit/utilities";
import { useQuery, useQueries, useMutation, useQueryClient } from "@tanstack/react-query";
import { format, parseISO } from "date-fns";
import backend from "@/lib/backend";
import { useSickOn } from "@/lib/absences";
import { getTodayShift, getShiftsForDateRange, hasRotaConfig, crewingBoardShiftFor, crewingShiftFor } from "@/lib/shiftRota";
import { canTakeCharge, suggestCrew, type Seat, type SeatRole } from "@/lib/autoCrew";
import { drivingShort, isDriver } from "@/lib/qualifications";
import { PersonPicker } from "@/components/crewing/PersonPicker";
import { ShiftNavigator } from "@/components/crewing/ShiftNavigator";
import { AutoCrewDialog } from "@/components/crewing/AutoCrewDialog";
import { QuickQualsDialog, type QuickQualsTarget } from "@/components/crewing/QuickQualsDialog";
import { CanteenCard, CanteenContext, CanteenToggle, useCanteen } from "@/components/crewing/CanteenCard";
import { MySeatStrip } from "@/components/crewing/MySeatStrip";
import { useMyShifts } from "@/components/home/MyNextShifts";
import { mySeatLine, type BoardSeat } from "@/lib/mySeat";
import type { crewing } from "@/client";
import { useAuth } from "@/App";
import { useSearchParams } from "react-router-dom";
import { useToast } from "@/components/ui/use-toast";
import { ToastAction } from "@/components/ui/toast";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  AlertTriangle, CheckCircle2, ChefHat, Copy, GripVertical, Loader2,
  MapPin, Plus, Truck, Users, X,
} from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";

// ─────────────────────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────────────────────

type CrewingEntry = crewing.CrewingEntry;
type RosterMember  = crewing.RosterMember;
type Appliance     = crewing.Appliance;
type CrewRole      = crewing.CrewRole;
type ShiftType     = crewing.ShiftType;

interface ApplianceSlot {
  role: CrewRole;
  label: string;
  required: boolean;
}

// ─────────────────────────────────────────────────────────────────────────────
// Constants
// ─────────────────────────────────────────────────────────────────────────────

const WATCHES = ["Red", "White", "Green", "Blue", "Amber"] as const;

// Everyone off sick on the board's date — station-wide, so a Head for Head
// or cover from another watch shows as sick here too. Read by the tiles and
// filled slots instead of threading a prop through every layer.
const EMPTY_IDS = new Set<string>();
const SickIdsContext = createContext<Set<string>>(EMPTY_IDS);

// Opens the quick qualifications dialog for someone on the board, so a WC or
// CC can fix a record (say, someone who's now a Driver) without leaving it.
// null on a firefighter's read-only board.
const EditQualsContext = createContext<((t: QuickQualsTarget) => void) | null>(null);

const SHIFT_TYPES: { value: ShiftType; label: string; day: boolean }[] = [
  { value: "1st Day",   label: "1st Day",   day: true  },
  { value: "2nd Day",   label: "2nd Day",   day: true  },
  { value: "1st Night", label: "1st Night", day: false },
  { value: "2nd Night", label: "2nd Night", day: false },
];

// Both appliances share the same 5 role slots.
// B10P2 has the same 5 slots but the final one (BA2) is optional — 4 = fully crewed.
const B10P1_SLOTS: ApplianceSlot[] = [
  { role: "oic",    label: "OIC",             required: true  },
  { role: "driver", label: "Driver",           required: true  },
  { role: "ba",     label: "BA1",              required: true  },
  { role: "ba",     label: "BA2",              required: true  },
  { role: "baeco",  label: "BA Entry Control", required: true  },
];

const B10P2_SLOTS: ApplianceSlot[] = [
  { role: "oic",    label: "OIC",                      required: true  },
  { role: "driver", label: "Driver",                    required: true  },
  { role: "ba",     label: "BA1",                      required: true  },
  { role: "ba",     label: "BA2",                      required: true  },
  { role: "baeco",  label: "BA Entry Control (Optional)", required: false },
];

const APPLIANCE_SLOTS: Record<"b10p1" | "b10p2", ApplianceSlot[]> = {
  b10p1: B10P1_SLOTS,
  b10p2: B10P2_SLOTS,
};

const APPLIANCE_LABELS: Record<Appliance, string> = {
  b10p1:    "B10P1 — 1st Pump",
  b10p2:    "B10P2 — 2nd Pump",
  detached: "Detached / Other",
};

const ROLE_BADGE: Record<CrewRole, string> = {
  oic:      "bg-purple-100 text-purple-700 dark:bg-purple-900/40 dark:text-purple-300",
  driver:   "bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300",
  ba:       "bg-orange-100 text-orange-700 dark:bg-orange-900/40 dark:text-orange-300",
  baeco:    "bg-yellow-100 text-yellow-700 dark:bg-yellow-900/40 dark:text-yellow-300",
  ff:       "bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-300",
  detached: "bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-300",
};

// ─────────────────────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Shift date — between 00:00–08:00 we are still on the previous night's
 * 2nd Night shift (night shift ends at 08:00), so the operative date is yesterday.
 */
function currentShiftDate(): string {
  const now = new Date();
  if (now.getHours() < 8) {
    const yesterday = new Date(now);
    yesterday.setDate(yesterday.getDate() - 1);
    return yesterday.toISOString().split("T")[0];
  }
  return now.toISOString().split("T")[0];
}

/**
 * Returns the smart default { shiftDate, shiftType } for the crewing board.
 *
 * The rota is the source of truth for 1st/2nd designation.
 * The clock (08:00–18:00) only determines day vs night as a fallback.
 * When before 08:00, the operative date is yesterday (night shift runs 18:00–08:00).
 */
function getSmartDefaults(watchName: string): { shiftDate: string; shiftType: ShiftType } {
  // The shift running now, or the next one today — and towards the end of a
  // shift (midnight on nights, 16:00 on days) the next shift, so its board
  // can be made up before going off (lib/shiftRota crewingBoardShiftFor).
  const live = crewingBoardShiftFor(watchName);
  if (live) return { shiftDate: live.shiftDate, shiftType: live.shiftType };

  const shiftDate = currentShiftDate();
  const h = new Date().getHours();
  const clockFallback: ShiftType = h >= 8 && h < 18 ? "2nd Day" : "2nd Night";

  if (watchName && hasRotaConfig(watchName)) {
    // Check rota shift for the operative date (may be yesterday if h < 8)
    const operativeDate = new Date(shiftDate + "T12:00:00");
    const rotaShifts = getShiftsForDateRange(watchName, operativeDate, operativeDate);
    const operativeShift = rotaShifts[0];

    if (operativeShift?.isWorking) {
      // Rota knows 1st vs 2nd — use it directly
      return { shiftDate, shiftType: operativeShift.shiftType as ShiftType };
    }

    // On leave or rest — jump to the next 1st Day shift date
    const from = new Date();
    from.setDate(from.getDate() + 1); // start scanning from tomorrow
    const to   = new Date();
    to.setDate(to.getDate() + 90);    // look ahead up to 90 days

    const upcoming     = getShiftsForDateRange(watchName, from, to);
    const nextFirstDay = upcoming.find(s => s.shiftType === "1st Day");
    if (nextFirstDay) {
      return { shiftDate: nextFirstDay.date, shiftType: "1st Day" };
    }
  }

  // Fallback: no rota config — clock determines day/night, default to "2nd"
  return { shiftDate, shiftType: clockFallback };
}

/** The board for "Now": the shift on duty if there is one, else the board's usual opening shift. */
function getNowShift(watchName: string): { shiftDate: string; shiftType: ShiftType } {
  const live = crewingShiftFor(watchName);
  return live && !live.upcoming ? { shiftDate: live.shiftDate, shiftType: live.shiftType } : getSmartDefaults(watchName);
}

function initials(name: string) {
  return name.split(" ").map(p => p[0]).slice(0, 2).join("").toUpperCase();
}

/**
 * Does this roster member hold the qualification the slot role requires?
 *
 * Returns:
 *   true   — member meets the role's qual (or role has no qual requirement)
 *   false  — role requires a qual the member doesn't hold
 *   null   — role carries no specific qualification (ff / detached)
 *
 * Kept as a single source of truth — used by the drag-over highlight,
 * the inline-picker ordering, and the placed-slot warning. If an extra
 * role → qual rule is added later, this is the one place to change it.
 */
function memberMeetsSlotRole(
  member: RosterMember,
  role: CrewRole,
): boolean | null {
  switch (role) {
    case "driver": return isDriver(member); // passed ERD
    case "oic":    return canTakeCharge(member); // OIC box, or a WC / CC
    case "ba":     return member.ba;
    case "baeco":  return member.ba; // BA entry control also requires BA
    case "ff":
    case "detached":
      return null;
  }
}

/** What's wrong with someone in a seat they don't hold the qualification for, or null. */
function seatWarning(member: RosterMember, role: CrewRole): string | null {
  if (role === "driver" && !isDriver(member)) return member.driver_lgv ? "Passed LGV, not ERD yet — not a Driver" : "Not a Driver (hasn't passed ERD)";
  if (role === "oic" && !canTakeCharge(member)) return "Not OIC qualified";
  if ((role === "ba" || role === "baeco") && !member.ba) return "Not BA qualified";
  return null;
}

/** Short human label for the qualification a slot role requires (or null). */
function qualLabelForRole(role: CrewRole): string | null {
  switch (role) {
    case "driver": return "Driver (passed ERD)";
    case "oic":    return "OIC";
    case "ba":     return "BA";
    case "baeco":  return "BA";
    default:       return null;
  }
}

/**
 * Match entries to ordered slots. Roles that appear more than once (ba)
 * fill first slot first, second slot second.
 */
function matchSlots(
  entries: CrewingEntry[],
  slots: ApplianceSlot[],
): (CrewingEntry | undefined)[] {
  const used = new Set<number>();
  return slots.map(slot => {
    const match = entries.find(e => e.crew_role === slot.role && !used.has(e.id));
    if (match) used.add(match.id);
    return match;
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// SkillBadges — small coloured pills showing qualifications
// ─────────────────────────────────────────────────────────────────────────────

function SkillBadges({ member, size = "normal" }: { member: RosterMember; size?: "normal" | "small" }) {
  const skills = [
    member.ba         && { label: "BA",   cls: "bg-orange-500" },
    member.prps       && { label: "PRPS", cls: "bg-green-500"  },
    isDriver(member) && { label: "Driver", cls: "bg-blue-500"  },
    member.hooklift_operator && { label: "Hooklift", cls: "bg-amber-600" },
  ].filter(Boolean) as { label: string; cls: string }[];

  if (!skills.length) return null;

  const textCls = size === "small" ? "text-[9px]" : "text-[10px]";

  return (
    <div className="flex flex-wrap gap-0.5 min-w-0">
      {skills.map(s => (
        <span key={s.label} className={`${textCls} font-bold px-1 py-px rounded text-white leading-tight ${s.cls}`}>
          {s.label}
        </span>
      ))}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// TileCard — pure visual tile, used in roster + DragOverlay
// ─────────────────────────────────────────────────────────────────────────────

// Only outbound types affect roster availability on the person's OWN watch.
// Inbound types (flexi_payback, orange_day) mean the person comes IN to another watch — they do NOT
// remove the person from their own watch's roster.
type ShiftAdjType = "flexi" | "training" | "h4h" | "toil";
const OUTBOUND_ADJ_TYPES: ShiftAdjType[] = ["flexi", "training", "h4h", "toil"];
const ADJ_BADGE: Record<ShiftAdjType, { label: string; cls: string }> = {
  flexi:    { label: "Flexi",    cls: "text-amber-600"   },
  training: { label: "Training", cls: "text-blue-600"    },
  h4h:      { label: "H4H Away", cls: "text-purple-600"  },
  toil:     { label: "TOIL",     cls: "text-emerald-600" },
};

interface TileCardProps {
  member: RosterMember;
  assignedEntry?: CrewingEntry;
  isAbsent?: boolean;
  adjustment?: ShiftAdjType;
  isDragging?: boolean;
  isOverlay?: boolean;
  /** Why they're on this board when they're not on the watch ("Orange Day · Green"). */
  tag?: { label: string; cls: string };
}

/**
 * One person in the roster: a single line (avatar, name, rank and quals,
 * then where they are), so the roster fits in a narrow column beside the
 * pumps. Also the ghost that follows the pointer while dragging.
 */
function TileCard({ member, assignedEntry, isAbsent, adjustment, isDragging, isOverlay, tag }: TileCardProps) {
  const sickIds = useContext(SickIdsContext);
  const onCanteen = !!useContext(CanteenContext)?.byUser.has(member.id);
  const isAssigned = !!assignedEntry;
  const free = !isAssigned && !isAbsent && !adjustment;

  return (
    <div
      className={`
        flex items-center gap-2 rounded-lg border select-none transition-all px-2 py-1.5
        ${isOverlay ? "w-[230px]" : "w-full"}
        ${isOverlay
          ? "shadow-xl ring-2 ring-brand/70 bg-white dark:bg-gray-900 rotate-2"
          : isAbsent || adjustment
          ? "border-border bg-muted/40 opacity-60"
          : isAssigned
          ? "border-border bg-muted/50"
          : isDragging
          ? "border-brand/40 bg-brand/5 dark:bg-brand/10 opacity-50"
          : "border-border bg-card hover:border-brand/60 hover:shadow-sm"
        }
      `}
    >
      <div className={`
        h-7 w-7 rounded-full flex items-center justify-center text-[10px] font-bold shrink-0
        ${isAbsent || adjustment ? "bg-muted-foreground/40 text-white" : isAssigned ? "bg-teal-700 text-white" : "bg-brand text-brand-foreground"}
      `}>
        {initials(member.name)}
      </div>

      <div className="min-w-0 flex-1">
        <p className="text-xs font-semibold leading-tight truncate">{member.name}</p>
        <div className="mt-0.5 flex items-center gap-1 min-w-0">
          <span className="text-[10px] text-muted-foreground leading-tight shrink-0">{member.rank || member.system_role}</span>
          <SkillBadges member={member} size="small" />
        </div>
        {tag && (
          <span className={`block text-[9px] font-bold uppercase tracking-wide leading-tight mt-0.5 truncate ${tag.cls}`}>{tag.label}</span>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-1">
        {onCanteen && (
          <span className="grid h-5 w-5 place-items-center rounded-md bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300" title="On canteen">
            <ChefHat className="h-3 w-3" />
          </span>
        )}
        {adjustment ? (
          <span className={`text-[9px] font-bold uppercase tracking-wide ${ADJ_BADGE[adjustment].cls}`}>
            {ADJ_BADGE[adjustment].label}
          </span>
        ) : isAbsent ? (
          <span className="text-[9px] font-bold text-destructive uppercase tracking-wide">
            {sickIds.has(member.id) ? "Off sick" : "Absent"}
          </span>
        ) : isAssigned ? (
          <span className={`text-[9px] font-bold px-1 py-px rounded ${ROLE_BADGE[assignedEntry!.crew_role]}`}>
            {assignedEntry!.appliance.toUpperCase()}
          </span>
        ) : free && !isOverlay ? (
          <GripVertical className="h-3.5 w-3.5 text-muted-foreground/40" aria-hidden />
        ) : null}
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// PendingExternal type (used by ExternalRosterTile + CrewingBoard state)
// ─────────────────────────────────────────────────────────────────────────────

interface PendingExternal {
  tempId: string;    // uuid or Date.now() string
  userId?: string;   // set for "from another watch" picks
  name: string;      // display name
  isCoS: boolean;    // true for from-another-watch
  /** Their own watch, for someone picked from another watch. */
  fromWatch?: string;
}

const NO_EXTRAS: PendingExternal[] = [];

/**
 * Crew added with "External / CoS" are kept per board (watch, date and
 * shift) on this device, so they're still there after a reload, and still
 * in the list after they've been taken off a seat.
 */
const EXTRAS_STORE = "crewing-board-extras";
type ExtrasByBoard = Record<string, PendingExternal[]>;
const boardKeyOf = (watch: string, date: string, shift: string) => `${watch}|${date}|${shift}`;

function loadExtras(): ExtrasByBoard {
  try {
    const raw = JSON.parse(localStorage.getItem(EXTRAS_STORE) ?? "{}");
    if (!raw || typeof raw !== "object") return {};
    // A board more than a fortnight old is done with.
    const cutoff = new Date(Date.now() - 14 * 864e5).toISOString().slice(0, 10);
    return Object.fromEntries(
      Object.entries(raw).filter(([key, list]) => Array.isArray(list) && (key.split("|")[1] ?? "") >= cutoff),
    ) as ExtrasByBoard;
  } catch {
    return {};
  }
}

function saveExtras(all: ExtrasByBoard) {
  try { localStorage.setItem(EXTRAS_STORE, JSON.stringify(all)); } catch { /* private window: this visit only */ }
}

/** Tap-selection id for someone added with "External / CoS". */
const extTapId = (tempId: string) => `ext:${tempId}`;

const INBOUND_LABEL = { flexi_payback: "Flexi PB", orange_day: "Orange Day", overtime: "Overtime" } as const;

/** A stand-in record for a cover whose own watch's roster hasn't loaded. */
function coverMember(id: string, name: string, watchUnit?: string): RosterMember {
  return {
    id, name, system_role: "FF", watch_unit: watchUnit, profile_watch: watchUnit,
    ba: false, prps: false, driver_lgv: false, driver_erd: false,
    oic: false, mass_decon: false, hooklift_operator: false,
  };
}

/** Every other watch's roster, flattened (stable, for useQueries' combine). */
const allMembers = (results: { data?: { members: RosterMember[] } }[]) =>
  results.flatMap(r => r.data?.members ?? []);

// ─────────────────────────────────────────────────────────────────────────────
// DraggableTile — TileCard wrapped with @dnd-kit useDraggable
// ─────────────────────────────────────────────────────────────────────────────

function DraggableTile({
  member,
  assignedEntry,
  isAbsent,
  adjustment,
  isPending,
  isTapSelected,
  onTap,
  tag,
}: {
  member: RosterMember;
  assignedEntry?: CrewingEntry;
  isAbsent: boolean;
  adjustment?: ShiftAdjType;
  isPending?: boolean;
  isTapSelected?: boolean;
  onTap?: () => void;
  tag?: { label: string; cls: string };
}) {
  const disabled = !!assignedEntry || isAbsent || !!adjustment || !!isPending;

  // The row stays put while it's dragged (the roster scrolls in its own
  // column); the ghost in the DragOverlay follows the pointer.
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: `tile-${member.id}`,
    data: { member },
    disabled,
  });

  // A plain click fires this. When the user is dragging, React doesn't fire
  // onClick (pointerdown → drag activates a different path), so this safely
  // distinguishes a tap from a drag for the tap-to-assign flow.
  const handleClick = () => {
    if (disabled) return;
    onTap?.();
  };

  return (
    <div
      ref={setNodeRef}
      {...(disabled ? {} : listeners)}
      {...(disabled ? {} : attributes)}
      onClick={handleClick}
      // touch-none only on tiles that can be dragged — elsewhere it stops a
      // finger scrolling the page.
      className={`${disabled ? "cursor-default" : "cursor-grab active:cursor-grabbing touch-none"} rounded-xl transition-all ${
        isTapSelected ? "ring-2 ring-brand ring-offset-2 ring-offset-background" : ""
      }`}
    >
      <TileCard
        member={member}
        assignedEntry={assignedEntry}
        isAbsent={isAbsent}
        adjustment={adjustment}
        isDragging={isDragging}
        tag={tag}
      />
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// ExternalRosterTile — draggable pending-external tile shown in RosterPanel
// ─────────────────────────────────────────────────────────────────────────────

function ExternalRosterTile({
  pending,
  member,
  placedOn,
  canEdit,
  isTapSelected,
  onTap,
  onDismiss,
}: {
  pending: PendingExternal;
  /** Their record, with qualifications, when they're someone in the app. */
  member?: RosterMember;
  /** Where they are on this board ("B10P1"), once placed. */
  placedOn?: string;
  canEdit: boolean;
  isTapSelected: boolean;
  onTap: () => void;
  onDismiss: (tempId: string) => void;
}) {
  const usable = canEdit && !placedOn;
  // The tile stays put while it's dragged: the ghost in the DragOverlay
  // follows the finger, so it isn't lost below the pumps on a phone.
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: `external-${pending.tempId}`,
    data: { external: pending },
    disabled: !usable,
  });
  const kind = pending.fromWatch ? `${pending.fromWatch} Watch` : pending.isCoS ? "Change of Shift" : "External";
  return (
    <div
      ref={setNodeRef}
      {...(usable ? listeners : {})}
      {...(usable ? attributes : {})}
      onClick={usable ? onTap : undefined}
      aria-label={placedOn ? `${pending.name}, ${kind}, on ${placedOn}` : `${pending.name}, ${kind}. Tap, then tap a seat`}
      className={`relative w-full flex items-center gap-2 rounded-lg border-2 border-dashed px-2 py-1.5 pr-8 select-none ${
        placedOn
          ? "border-border bg-muted/40 opacity-70"
          : `border-amber-400 bg-amber-50 dark:bg-amber-950/30 ${usable ? "cursor-grab active:cursor-grabbing touch-none" : ""}`
      } ${isTapSelected ? "ring-2 ring-brand ring-offset-2 ring-offset-background" : ""} ${isDragging ? "opacity-40" : ""}`}
    >
      {canEdit && (
        <button
          type="button"
          onPointerDown={e => e.stopPropagation()}
          onClick={e => { e.stopPropagation(); onDismiss(pending.tempId); }}
          aria-label={`Take ${pending.name} off the list`}
          className="absolute top-1/2 right-1 -translate-y-1/2 h-6 w-6 rounded-full bg-muted border border-border flex items-center justify-center hover:bg-red-50 dark:hover:bg-red-900/30 before:absolute before:-inset-2.5 before:content-['']"
        >
          <X className="h-3 w-3 text-muted-foreground" />
        </button>
      )}
      <div className="h-7 w-7 rounded-full bg-amber-700 flex items-center justify-center text-white text-[10px] font-bold shrink-0">
        {initials(pending.name)}
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-xs font-semibold leading-tight truncate">{pending.name}</p>
        <div className="mt-0.5 flex items-center gap-1 min-w-0">
          <span className="text-[9px] font-semibold uppercase tracking-wide text-amber-700 dark:text-amber-400 shrink-0">{kind}</span>
          {member && <SkillBadges member={member} size="small" />}
        </div>
      </div>
      {placedOn && <span className="shrink-0 text-[9px] font-bold text-muted-foreground">On {placedOn}</span>}
    </div>
  );
}

/** The ghost that follows the finger while an External / CoS tile is dragged. */
function ExternalDragGhost({ ext }: { ext: PendingExternal }) {
  return (
    <div className="w-[230px] flex items-center gap-2 rounded-lg border-2 border-dashed border-amber-400 bg-amber-50 dark:bg-amber-950 px-2 py-1.5 shadow-xl ring-2 ring-brand/70 rotate-2">
      <div className="h-7 w-7 rounded-full bg-amber-700 flex items-center justify-center text-white text-[10px] font-bold shrink-0">
        {initials(ext.name)}
      </div>
      <p className="text-xs font-semibold leading-tight truncate">{ext.name}</p>
    </div>
  );
}

/** What someone from another watch is covering. */
type CoverKind = "H4H" | "TOIL";

/** Tap-selection id for a cover who is only a typed name (not a person in the app). */
const coverTapId = (name: string) => `cover:${name}`;

/**
 * An H4H / TOIL cover who was typed in as a name. They aren't a person in
 * the app, but they are riding, so the tile goes on a seat like any other:
 * drag it, or tap it and then tap the seat. Once on the board it greys out.
 */
function CoverNameTile({
  name,
  kind,
  placed,
  canEdit,
  isTapSelected,
  onTap,
}: {
  name: string;
  kind: CoverKind;
  placed: boolean;
  canEdit: boolean;
  isTapSelected: boolean;
  onTap: () => void;
}) {
  const usable = canEdit && !placed;
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: `external-cover-${name}`,
    data: { external: { tempId: coverTapId(name), name, isCoS: true } satisfies PendingExternal },
    disabled: !usable,
  });
  return (
    <div
      ref={setNodeRef}
      {...(usable ? listeners : {})}
      {...(usable ? attributes : {})}
      onClick={usable ? onTap : undefined}
      aria-label={placed ? `${name}, ${kind} cover, on the board` : `${name}, ${kind} cover. Tap, then tap a seat`}
      className={`w-full flex items-center gap-2 rounded-lg border px-2 py-1.5 select-none ${
        placed
          ? "border-border bg-muted/40 opacity-60"
          : `border-purple-300 dark:border-purple-700 bg-purple-50 dark:bg-purple-950/40 ${usable ? "cursor-grab active:cursor-grabbing touch-none" : ""}`
      } ${isTapSelected ? "ring-2 ring-brand" : ""} ${isDragging ? "opacity-40" : ""}`}
    >
      <div className="h-7 w-7 rounded-full bg-brand flex items-center justify-center text-brand-foreground text-[10px] font-bold shrink-0">
        {initials(name)}
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-xs font-semibold leading-tight truncate">{name}</p>
        <span className="block text-[9px] font-bold text-purple-600 uppercase tracking-wide leading-tight mt-0.5">{kind} Cover</span>
      </div>
      <span className="shrink-0 text-[9px] text-muted-foreground">
        {placed ? "On the board" : usable ? null : "Not in the app"}
      </span>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// SlotDropZone — the droppable empty state inside a slot row
// ─────────────────────────────────────────────────────────────────────────────

function SlotDropZone({
  id,
  slot,
  isDragActive,
  dragQualifies,
  onClick,
  canEdit,
  suggestion,
  onQuickAssign,
}: {
  id: string;
  slot: ApplianceSlot;
  /** Auto-crew's pick for this seat — one tap puts them in. */
  suggestion?: RosterMember;
  onQuickAssign?: () => void;
  isDragActive: boolean;   // true while any tile is being dragged
  /**
   * When a roster tile is being dragged:
   *   true   — member is qualified for this slot's role
   *   false  — member lacks the required qual (show red)
   *   null   — slot has no qual rule (e.g. FF / detached)
   *   undefined — not dragging a roster tile (dragging an already-placed entry
   *               — we don't re-check quals on re-drag for now)
   */
  dragQualifies?: boolean | null;
  onClick: () => void;
  canEdit: boolean;
}) {
  const { setNodeRef, isOver } = useDroppable({ id, data: { slotId: id } });

  const highlight = isOver && isDragActive;
  // While dragging a qualified-check failed, flag the unqualified state so we
  // can colour every slot (not just the hovered one) red-tinted to tell the
  // WC this tile can't go anywhere qualified.
  const unqualForDrag = isDragActive && dragQualifies === false;
  const qualLabel     = qualLabelForRole(slot.role);

  return (
    <div ref={setNodeRef} className="flex-1 flex items-stretch gap-2 min-w-0">
      {canEdit && suggestion && onQuickAssign && !isDragActive && (
        <button
          type="button"
          onClick={onQuickAssign}
          title={`Put ${suggestion.name} in ${slot.label}`}
          className="flex min-w-0 flex-1 items-center gap-2 rounded-lg border border-emerald-300/80 bg-emerald-50/70 px-2.5 py-1.5 text-left text-xs text-emerald-900 transition-colors hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-200 dark:hover:bg-emerald-900/40"
        >
          <Plus className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate font-semibold">{suggestion.name}</span>
          <span className="ml-auto hidden shrink-0 text-[10px] font-medium uppercase tracking-wider opacity-70 sm:inline">Suggested</span>
        </button>
      )}
      {canEdit ? (
        <button
          onClick={onClick}
          aria-label={`Choose someone for ${slot.label}`}
          className={`
            ${suggestion && !isDragActive ? "shrink-0 w-auto" : "w-full"} flex items-center justify-center gap-1.5 rounded-lg border-2 border-dashed
            py-2 px-3 text-xs transition-all duration-150 pointer-coarse:min-h-10
            ${highlight && dragQualifies === false
              ? "border-red-500 bg-red-100 dark:bg-red-900/40 text-red-700 dark:text-red-300 scale-[1.02] shadow-sm"
              : highlight
              ? "border-green-500 bg-green-100 dark:bg-green-900/40 text-green-700 dark:text-green-300 scale-[1.02] shadow-sm"
              : unqualForDrag
              ? "border-red-300/70 bg-red-50/40 dark:bg-red-950/20 text-red-500/80"
              : isDragActive
              // web-design-ok: seats pulse only while someone is being dragged: it answers the drag
              ? "border-brand/40 bg-brand/10 text-brand animate-pulse"
              : slot.required
              ? "border-amber-300/70 bg-amber-50/40 dark:bg-amber-950/10 text-amber-600/70 dark:text-amber-400/60 hover:border-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/20 hover:text-amber-700 dark:hover:text-amber-400"
              : "border-muted-foreground/20 text-muted-foreground/40 hover:border-brand/50 hover:text-brand hover:bg-brand/5"
            }
          `}
        >
          {highlight && dragQualifies === false
            ? <AlertTriangle className="h-3.5 w-3.5" />
            : highlight
            ? <CheckCircle2 className="h-3.5 w-3.5" />
            : <Plus className="h-3 w-3" />
          }
          <span className="font-medium">
            {highlight && dragQualifies === false && qualLabel
              ? `Not ${qualLabel} qualified — drop to assign anyway`
              : highlight
              ? "Drop here"
              : suggestion
              ? "Other…"
              : slot.required
              ? "Assign (required)"
              : "Optional — assign"}
          </span>
        </button>
      ) : (
        // Read-only (firefighters): no warning colour — filling it isn't theirs to do.
        <div className="flex items-center py-2 px-3 text-xs text-muted-foreground/60">
          <span>{slot.required ? "Not set" : "Not set (optional)"}</span>
        </div>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// SlotDragOverlay — drag ghost shown when re-dragging a placed slot entry
// ─────────────────────────────────────────────────────────────────────────────

function SlotDragOverlay({ entry }: { entry: CrewingEntry }) {
  const name = entry.user_name ?? entry.external_name ?? "Unknown";
  return (
    <div className="rounded-xl border border-brand/70 ring-2 ring-brand/70 shadow-xl bg-white dark:bg-gray-900 rotate-1 scale-105 px-3 py-2 min-w-[160px] select-none">
      <div className="flex items-center gap-2">
        <div className="h-7 w-7 rounded-full bg-brand flex items-center justify-center text-brand-foreground text-[10px] font-bold shrink-0">
          {initials(name)}
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-semibold truncate leading-tight">{name}</p>
          <span className={`text-[9px] font-bold px-1 py-px rounded ${ROLE_BADGE[entry.crew_role]}`}>
            {entry.crew_role.toUpperCase()}
          </span>
        </div>
      </div>
    </div>
  );
}

// The ✕ that takes someone off a seat. Always showing — a phone has no hover —
// and a full finger-sized target on touch screens.
const REMOVE_BTN =
  "h-7 w-7 [@media(pointer:coarse)]:h-9 [@media(pointer:coarse)]:w-9 rounded-md flex items-center justify-center shrink-0 " +
  "text-muted-foreground/70 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors";

// ─────────────────────────────────────────────────────────────────────────────
// DraggableFilledSlot — a placed crew member that can be re-dragged to a new slot
// ─────────────────────────────────────────────────────────────────────────────

function DraggableFilledSlot({
  entry,
  slot,
  canEdit,
  onRemove,
  qualWarning,
  mine,
}: {
  entry: CrewingEntry;
  slot: ApplianceSlot;
  canEdit: boolean;
  onRemove: (id: number) => void;
  qualWarning?: string | null;
  /** This seat is the viewer's own. */
  mine?: boolean;
}) {
  const name = entry.user_name ?? entry.external_name ?? "Unknown";
  const sickIds = useContext(SickIdsContext);
  // A manager's cue only — a firefighter's board never says who's sick.
  const isSick = canEdit && !!entry.user_id && sickIds.has(entry.user_id);
  const editQuals = useContext(EditQualsContext);

  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
    id: `placed-${entry.id}`,
    data: { entry },
    disabled: !canEdit,
  });

  const style = transform ? { transform: CSS.Translate.toString(transform) } : undefined;
  // Tapping the name (not dragging it) opens their qualifications.
  const openQuals = editQuals && entry.user_id
    ? () => { if (!isDragging) editQuals({ userId: entry.user_id!, name, reason: qualWarning }); }
    : null;

  return (
    <div
      ref={setNodeRef}
      style={style}
      {...(canEdit ? listeners : {})}
      {...(canEdit ? attributes : {})}
      className={`
        flex-1 flex items-center gap-2 min-w-0 rounded-lg px-2 py-1.5
        ${mine ? "bg-brand/10 ring-1 ring-inset ring-brand/40" : "bg-muted/40"}
        ${canEdit ? "cursor-grab active:cursor-grabbing touch-none" : ""}
        ${isDragging ? "opacity-40 ring-2 ring-brand/50" : ""}
      `}
    >
      <div className="h-6 w-6 rounded-full bg-brand flex items-center justify-center text-brand-foreground text-[9px] font-bold shrink-0">
        {initials(name)}
      </div>
      <div className="flex-1 min-w-0">
        <p className="flex items-center gap-1.5 text-sm font-medium leading-tight">
          {openQuals ? (
            <button
              type="button"
              onClick={openQuals}
              title={`${name}: qualifications and profile`}
              className="truncate text-left underline-offset-2 decoration-muted-foreground/50 hover:underline"
            >
              {name}
            </button>
          ) : (
            <span className="truncate">{name}</span>
          )}
          {mine && <span className="shrink-0 rounded bg-brand px-1.5 py-px text-[10px] font-semibold text-brand-foreground">You</span>}
        </p>
        {entry.is_change_of_shift && (
          <span className="text-[9px] font-semibold text-amber-600 dark:text-amber-400">External / CoS</span>
        )}
        {isSick && (
          <p className="text-[10px] font-semibold text-red-600 dark:text-red-400 flex items-center gap-1 leading-tight mt-0.5">
            <AlertTriangle className="h-2.5 w-2.5 shrink-0" />
            <span className="truncate">Off sick — needs replacing</span>
          </p>
        )}
        {/* Visible qualification warning — replaces the old tooltip-only
            AlertTriangle so the WC can't miss a misqualified placement.
            Still just a warning (not a block) — acting-up assignments
            happen and the WC needs to retain override. */}
        {qualWarning && (
          <p className="text-[10px] font-semibold text-red-600 dark:text-red-400 flex items-center gap-1 leading-tight mt-0.5">
            <AlertTriangle className="h-2.5 w-2.5 shrink-0" />
            <span className="min-w-0 truncate">{qualWarning}</span>
            {openQuals && (
              <button
                type="button"
                onPointerDown={e => e.stopPropagation()} // a tap, not the start of a drag
                onClick={openQuals}
                className="ml-0.5 shrink-0 rounded px-1 py-px underline underline-offset-2 hover:bg-red-500/10 pointer-coarse:py-1"
              >
                Update
              </button>
            )}
          </p>
        )}
      </div>
      <CanteenToggle userId={entry.user_id} role={entry.user_system_role} />
      {/* The row already names the seat in full; the chip stays short so it
          never squeezes the person's name off a phone. */}
      <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded shrink-0 whitespace-nowrap ${ROLE_BADGE[entry.crew_role]}`}>
        {entry.crew_role === "baeco" ? "BA ECO" : slot.label}
      </span>
      {canEdit && (
        <button
          onPointerDown={e => e.stopPropagation()} // prevent drag starting on remove button
          onClick={() => onRemove(entry.id)}
          className={REMOVE_BTN}
          title="Remove"
          aria-label={`Take ${name} off ${slot.label}`}
        >
          <X className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// InlinePicker — click-to-assign fallback (keyboard / accessibility)
// ─────────────────────────────────────────────────────────────────────────────

function InlinePicker({
  roster,
  alreadyAssignedIds,
  isPending,
  slotRole,
  onAssign,
  onCancel,
}: {
  roster: RosterMember[];
  alreadyAssignedIds: Set<string>;
  isPending: boolean;
  /** Role the slot requires — drives qualification chips + sort order. */
  slotRole: CrewRole;
  onAssign: (userId: string | undefined, externalName: string | undefined) => void;
  onCancel: () => void;
}) {
  const [mode,     setMode]     = useState<"roster" | "external">("roster");
  const [userId,   setUserId]   = useState("");
  const [extName,  setExtName]  = useState("");

  useEffect(() => { setMode("roster"); setUserId(""); setExtName(""); }, []);

  const qualLabel = qualLabelForRole(slotRole);

  // Sort: qualified members first, then unqualified, then alpha within each
  // group. This surfaces the "right" people at the top of the dropdown.
  const available = roster
    .filter(m => !alreadyAssignedIds.has(m.id))
    .slice()
    .sort((a, b) => {
      const aq = memberMeetsSlotRole(a, slotRole);
      const bq = memberMeetsSlotRole(b, slotRole);
      // qual === null means no qual requirement — treat as qualified
      const aOk = aq === null || aq === true;
      const bOk = bq === null || bq === true;
      if (aOk !== bOk) return aOk ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
  const valid     = mode === "roster" ? !!userId : extName.trim().length > 0;

  return (
    <div className="flex flex-wrap items-center gap-2 py-1.5 pl-1">
      {mode === "roster" ? (
        <Select value={userId} onValueChange={setUserId}>
          <SelectTrigger className="h-8 text-xs w-60 min-w-0">
            <SelectValue placeholder="Select person…" />
          </SelectTrigger>
          <SelectContent>
            {!available.length && <SelectItem value="_none" disabled>All assigned</SelectItem>}
            {available.map(m => {
              const meets = memberMeetsSlotRole(m, slotRole);
              // meets === null means no qual requirement for this slot
              const unqual = meets === false;
              return (
                <SelectItem key={m.id} value={m.id}>
                  <span className="inline-flex items-center gap-1.5">
                    <span className={unqual ? "text-muted-foreground" : ""}>
                      {m.name}{m.rank ? ` — ${m.rank}` : ""}
                    </span>
                    {unqual && qualLabel && (
                      <span
                        className="text-[9px] font-semibold px-1 py-px rounded bg-red-100 text-red-700 dark:bg-red-950/40 dark:text-red-300"
                        title={`Not ${qualLabel} qualified`}
                      >
                        ⚠ No {qualLabel}
                      </span>
                    )}
                    {/* Compact qual summary chips — shown in muted colour so
                        qualified members at a glance read "BA·LGV·OIC" style. */}
                    {!unqual && (
                      <span className="text-[9px] font-mono text-muted-foreground/70">
                        {[
                          m.ba && "BA",
                          drivingShort(m),
                          m.oic && "OIC",
                        ].filter(Boolean).join(" · ")}
                      </span>
                    )}
                  </span>
                </SelectItem>
              );
            })}
          </SelectContent>
        </Select>
      ) : (
        <Input aria-label="External name"
          className="h-8 text-xs w-48 min-w-0"
          placeholder="e.g. FF Jones (Blue Watch)"
          value={extName}
          onChange={e => setExtName(e.target.value)}
          onKeyDown={e => e.key === "Enter" && valid && onAssign(undefined, extName.trim())}
          autoFocus
        />
      )}

      <button
        onClick={() => { setMode(m => m === "roster" ? "external" : "roster"); setUserId(""); setExtName(""); }}
        className="tap text-[11px] text-amber-600 hover:underline dark:text-amber-400 whitespace-nowrap"
      >
        {mode === "roster" ? "+ External / CoS" : "← Roster"}
      </button>

      <div className="flex gap-1 ml-auto">
        <Button variant="outline" size="sm" className="h-7 px-2 text-xs" onClick={onCancel} disabled={isPending}>
          Cancel
        </Button>
        <Button
          size="sm" className="h-7 px-2 text-xs gap-1"
          disabled={!valid || isPending}
          onClick={() => onAssign(mode === "roster" ? userId : undefined, mode === "external" ? extName.trim() : undefined)}
        >
          {isPending ? <Loader2 className="h-3 w-3 animate-spin" /> : <Plus className="h-3 w-3" />}
          Assign
        </Button>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// SlotRow — one named role row inside an appliance card
// ─────────────────────────────────────────────────────────────────────────────

function SlotRow({
  slotId,
  slot,
  entry,
  roster,
  alreadyAssignedIds,
  isActive,
  isDragActive,
  canEdit,
  isPending,
  onActivate,
  onDeactivate,
  onAssign,
  onRemove,
  isLast,
  qualWarning,
  dragQualifies,
  suggestion,
  onQuickAssign,
  me,
}: {
  suggestion?: RosterMember;
  onQuickAssign?: () => void;
  /** The viewer's user id — their own seat is highlighted. */
  me?: string;
  slotId: string;
  slot: ApplianceSlot;
  entry: CrewingEntry | undefined;
  roster: RosterMember[];
  alreadyAssignedIds: Set<string>;
  isActive: boolean;
  isDragActive: boolean;
  canEdit: boolean;
  isPending: boolean;
  onActivate: () => void;
  onDeactivate: () => void;
  onAssign: (userId: string | undefined, externalName: string | undefined) => void;
  onRemove: (id: number) => void;
  isLast: boolean;
  qualWarning?: string | null;
  dragQualifies?: boolean | null;
}) {
  const borderB = !isLast ? "border-b border-border/40" : "";

  const labelCls = `
    text-xs font-semibold shrink-0 pt-2
    ${slot.required ? "text-foreground/70" : "text-muted-foreground/50"}
    w-[80px] sm:w-[108px]
  `;

  // ── Filled slot ──────────────────────────────────────────────────────────
  if (entry) {
    return (
      <div className={`flex items-start gap-2 px-3 py-2 ${borderB} group`}>
        <span className={labelCls}>{slot.label}</span>
        <DraggableFilledSlot
          entry={entry}
          slot={slot}
          canEdit={canEdit}
          onRemove={onRemove}
          qualWarning={qualWarning}
          mine={!!me && entry.user_id === me}
        />
      </div>
    );
  }

  // ── Empty slot ────────────────────────────────────────────────────────────
  // (Choosing someone opens the PersonPicker dialog — see CrewingBoard.)
  return (
    <div className={`flex items-start gap-2 px-3 py-2 ${borderB} ${isActive ? "bg-muted/40" : ""}`}>
      <span className={labelCls}>{slot.label}</span>
      <SlotDropZone
        id={slotId}
        slot={slot}
        isDragActive={isDragActive}
        dragQualifies={dragQualifies}
        onClick={onActivate}
        canEdit={canEdit}
        suggestion={suggestion}
        onQuickAssign={onQuickAssign}
      />
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// ApplianceSlotsCard — card with 5 named slot rows
// ─────────────────────────────────────────────────────────────────────────────

function ApplianceSlotsCard({
  appliance,
  entries,
  roster,
  canEdit,
  activeSlotId,
  isDragActive,
  draggingMember,
  addPending,
  onActivateSlot,
  onDeactivateSlot,
  onSlotAssign,
  onRemove,
  planBySlot,
  me,
}: {
  /** The viewer's user id — their own seat is highlighted. */
  me?: string;
  /** Auto-crew's pick for each empty seat, by slot id. */
  planBySlot: Map<string, RosterMember>;
  appliance: "b10p1" | "b10p2";
  entries: CrewingEntry[];
  roster: RosterMember[];
  canEdit: boolean;
  activeSlotId: string | null;
  isDragActive: boolean;
  /** Roster tile currently being dragged — lets each slot live-check
   *  whether the drag would meet its role requirement. Null when dragging
   *  an already-placed entry (re-move) or when no drag is active. */
  draggingMember: RosterMember | null;
  addPending: boolean;
  onActivateSlot: (slotId: string) => void;
  onDeactivateSlot: () => void;
  onSlotAssign: (slotId: string, userId: string | undefined, extName: string | undefined, role: CrewRole) => void;
  onRemove: (id: number) => void;
}) {
  const slots       = APPLIANCE_SLOTS[appliance];
  const slotEntries = matchSlots(entries, slots);

  // Per-slot qualification warnings — returns a warning string (tooltip) or null.
  // Driver slot needs a Driver (passed ERD); OIC slot needs oic; BA slots need ba.
  // Managers only: a firefighter's board doesn't comment on colleagues.
  const qualWarnings = slots.map((slot, idx) => {
    const entry = slotEntries[idx];
    if (!canEdit || !entry || !entry.user_id) return null;
    const member = roster.find(m => m.id === entry.user_id);
    if (!member) return null;
    return seatWarning(member, slot.role);
  });

  // Appliance-level specialism cover — at least one crewed member should hold
  // each specialism. If nobody on the appliance has it, surface an amber note.
  const crewedMembers = slotEntries
    .map(e => e?.user_id ? roster.find(m => m.id === e.user_id) : null)
    .filter(Boolean) as RosterMember[];
  const hasAnyCrewed         = crewedMembers.length > 0;
  const hasMassDeconCover    = crewedMembers.some(m => m.mass_decon);
  const hasHookliftCover     = crewedMembers.some(m => m.hooklift_operator);
  const specialismWarnings: string[] = [];
  if (canEdit && hasAnyCrewed && !hasMassDeconCover) specialismWarnings.push("No Mass Decon operator");
  if (canEdit && hasAnyCrewed && !hasHookliftCover)  specialismWarnings.push("No Hooklift / Prime Mover operator");

  const assignedInAppliance = new Set(entries.filter(e => e.user_id).map(e => e.user_id!));

  const reqCount  = slots.filter(s => s.required).length;
  const reqFilled = slotEntries.filter((e, i) => e && slots[i].required).length;
  const full      = reqFilled >= reqCount;

  const missingLabels = canEdit
    ? slots.map((s, i) => !slotEntries[i] && s.required ? s.label : null).filter(Boolean) as string[]
    : [];

  // Amber "part crewed" is a cue for whoever crews it; read-only stays neutral.
  const part = canEdit && reqFilled > 0;
  const borderCls = full
    ? "border-green-400 dark:border-green-700"
    : part
    ? "border-amber-400 dark:border-amber-700"
    : "border-border";

  return (
    <Card className={`gap-0 py-0 hover:translate-y-0 transition-colors ${borderCls}`}>
      <CardHeader className="pt-4 pb-2 px-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Truck className="h-4 w-4 text-brand shrink-0" />
            <CardTitle className="text-sm font-semibold">{APPLIANCE_LABELS[appliance]}</CardTitle>
          </div>
          <Badge
            variant="secondary"
            className={`text-xs tabular-nums shrink-0 ${
              full ? "bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-400"
                   : part ? "bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-400" : ""
            }`}
          >
            {slotEntries.filter(Boolean).length} / {reqCount}
            {full && <CheckCircle2 className="h-3 w-3 ml-1 inline" />}
          </Badge>
        </div>
        {missingLabels.length > 0 && (
          <p className="text-[10px] text-amber-600 dark:text-amber-400 flex items-center gap-1 mt-1">
            <AlertTriangle className="h-3 w-3 shrink-0" />
            Missing: {missingLabels.join(", ")}
          </p>
        )}
        {specialismWarnings.length > 0 && (
          <p className="text-[10px] text-amber-600 dark:text-amber-400 flex items-center gap-1 mt-1">
            <AlertTriangle className="h-3 w-3 shrink-0" />
            {specialismWarnings.join(" · ")}
          </p>
        )}
      </CardHeader>

      <CardContent className="p-0 pb-2">
        {slots.map((slot, idx) => {
          const slotId = `slot-${appliance}-${idx}`;
          // Live qualification check for the tile currently being dragged —
          // null when no qual rule applies OR when nothing is being dragged.
          const dragQualifies = draggingMember
            ? memberMeetsSlotRole(draggingMember, slot.role)
            : undefined;
          return (
            <SlotRow
              key={slotId}
              slotId={slotId}
              slot={slot}
              entry={slotEntries[idx]}
              roster={roster}
              alreadyAssignedIds={assignedInAppliance}
              isActive={activeSlotId === slotId}
              isDragActive={isDragActive}
              canEdit={canEdit}
              isPending={addPending}
              onActivate={() => onActivateSlot(slotId)}
              onDeactivate={onDeactivateSlot}
              onAssign={(uid, ext) => onSlotAssign(slotId, uid, ext, slot.role)}
              onRemove={onRemove}
              isLast={idx === slots.length - 1}
              qualWarning={qualWarnings[idx]}
              dragQualifies={dragQualifies}
              suggestion={planBySlot.get(slotId)}
              me={me}
              onQuickAssign={() => {
                const m = planBySlot.get(slotId);
                if (m) onSlotAssign(slotId, m.id, undefined, slot.role);
              }}
            />
          );
        })}
      </CardContent>
    </Card>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// DetachedCard — free-form list, no slots
// ─────────────────────────────────────────────────────────────────────────────

function DetachedCard({
  entries,
  roster,
  canEdit,
  showPicker,
  isPending,
  isDragActive,
  allAssignedIds,
  onShowPicker,
  onHidePicker,
  onAssign,
  onRemove,
  me,
}: {
  /** The viewer's user id — their own line is highlighted. */
  me?: string;
  entries: CrewingEntry[];
  roster: RosterMember[];
  canEdit: boolean;
  showPicker: boolean;
  isPending: boolean;
  isDragActive: boolean;
  allAssignedIds: Set<string>;
  onShowPicker: () => void;
  onHidePicker: () => void;
  onAssign: (uid: string | undefined, ext: string | undefined) => void;
  onRemove: (id: number) => void;
}) {
  const { setNodeRef, isOver } = useDroppable({
    id: "detached-zone",
    data: { zone: "detached" },
  });

  if (!canEdit && entries.length === 0) return null;

  const isHighlighted = isDragActive && isOver;
  const isDropTarget  = isDragActive && !isOver;

  return (
    <div ref={setNodeRef}>
    <Card className={`gap-0 py-0 hover:translate-y-0 border-dashed transition-all duration-150 ${
      isHighlighted ? "border-amber-400 bg-amber-50/50 dark:bg-amber-900/10 shadow-md"
      : isDropTarget ? "border-muted-foreground/50 bg-muted/20"
      : "border-muted-foreground/30"
    }`}>
      <CardHeader className="pt-4 pb-2 px-4">
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2">
            <MapPin className={`h-4 w-4 ${isHighlighted ? "text-amber-500" : ""}`} />
            Detached / Other
            {isDragActive && (
              <span className={`text-[10px] font-normal ${isHighlighted ? "text-amber-600" : "text-muted-foreground/60"}`}>
                {isHighlighted ? "↓ Drop to record detachment" : "drag here to detach"}
              </span>
            )}
          </CardTitle>
          <Badge variant="secondary" className="text-xs">{entries.length}</Badge>
        </div>
      </CardHeader>
      <CardContent className="px-4 pb-4 space-y-1">
        {entries.length === 0 && !showPicker && (
          <p className="text-xs text-muted-foreground/50 italic py-1">No detached crew</p>
        )}
        {entries.map(e => {
          const name = e.user_name ?? e.external_name ?? "Unknown";
          const mine = !!me && e.user_id === me;
          return (
            <div key={e.id} className={`flex items-center gap-2 py-1 px-2 rounded-lg group ${mine ? "bg-brand/10 ring-1 ring-inset ring-brand/40" : "bg-muted/30"}`}>
              <div className="h-6 w-6 rounded-full bg-gradient-to-br from-slate-400 to-slate-600 flex items-center justify-center text-white text-[9px] font-bold shrink-0">
                {initials(name)}
              </div>
              <span className="text-sm flex-1 min-w-0 flex items-center gap-1.5">
                <span className="truncate">{name}</span>
                {mine && <span className="shrink-0 rounded bg-brand px-1.5 py-px text-[10px] font-semibold text-brand-foreground">You</span>}
              </span>
              {e.is_change_of_shift && (
                <Badge variant="outline" className="text-[9px] py-0 px-1 border-amber-400 text-amber-600 shrink-0">CoS</Badge>
              )}
              {canEdit && (
                <button
                  onClick={() => onRemove(e.id)}
                  className={REMOVE_BTN}
                  title="Remove"
                  aria-label={`Take ${name} off the detached list`}
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          );
        })}
        {showPicker && (
          <div className="pt-2 border-t border-border/40">
            <InlinePicker
              roster={roster}
              alreadyAssignedIds={allAssignedIds}
              isPending={isPending}
              slotRole="detached"
              onAssign={onAssign}
              onCancel={onHidePicker}
            />
          </div>
        )}
        {canEdit && !showPicker && (
          <Button variant="ghost" size="sm" className="mt-1 w-full h-7 text-xs text-muted-foreground gap-1.5" onClick={onShowPicker}>
            <Plus className="h-3.5 w-3.5" />
            Add Detached / Other
          </Button>
        )}
      </CardContent>
    </Card>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// RosterPanel — sticky sidebar of draggable crew tiles
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Where the finger or pointer really is on the screen during a drag.
 *
 * A drop lands on the seat under it, and the floating card follows it. On a
 * phone the page scrolls up to the pumps while you hold a name at the top of
 * the screen; worked out the drag library's way after that scroll, the card
 * drifted above the finger and the drop missed the seat (John, Dec 2026).
 */
let livePointer: { x: number; y: number } | null = null;
function trackPointer(e: PointerEvent | TouchEvent) {
  const t = "touches" in e ? e.touches[0] : e;
  if (t) livePointer = { x: t.clientX, y: t.clientY };
}
function useLivePointer() {
  useEffect(() => {
    const opts = { capture: true, passive: true } as const;
    const evs = ["pointerdown", "pointermove", "touchstart", "touchmove"] as const;
    evs.forEach(ev => window.addEventListener(ev, trackPointer as EventListener, opts));
    return () => evs.forEach(ev => window.removeEventListener(ev, trackPointer as EventListener, opts));
  }, []);
}

/** The seat under the finger or pointer; the keyboard (no pointer) uses the card. */
const dropUnderPointer: CollisionDetection = (args) => {
  const p = livePointer;
  if (!args.pointerCoordinates || !p) return rectIntersection(args);
  for (const c of args.droppableContainers) {
    const r = c.node.current?.getBoundingClientRect();
    if (r && p.x >= r.left && p.x <= r.right && p.y >= r.top && p.y <= r.bottom) {
      return [{ id: c.id, data: { droppableContainer: c, value: 1 } }];
    }
  }
  return [];
};

/** The floating card stays where it was picked up from under the finger. */
const followFinger: Modifier = ({ transform, activatorEvent }) => {
  const start = activatorEvent ? getEventCoordinates(activatorEvent) : null;
  const p = livePointer;
  if (!start || !p || activatorEvent instanceof KeyboardEvent) return transform;
  return { ...transform, x: p.x - start.x, y: p.y - start.y };
};

/** Roster rows: one column beside the pumps; two across on a wider phone screen. */
const ROSTER_LIST = "grid grid-cols-1 sm:grid-cols-2 md:grid-cols-1 gap-1.5";

function RosterPanel({
  roster,
  assignedByUserId,
  pendingAssignIds,
  absentIds,
  adjustmentByUserId,
  h4hCovers,
  inboundCovers,
  isLoading,
  watch,
  canEdit,
  pendingExternal,
  onDismissPending,
  onExternalClick,
  tapSelectedId,
  onTapMember,
  placedNames,
  memberById,
  extPlacedOn,
}: {
  roster: RosterMember[];
  assignedByUserId: Map<string, CrewingEntry>;
  pendingAssignIds: Set<string>;
  absentIds: Set<string>;
  adjustmentByUserId: Map<string, ShiftAdjType>;
  h4hCovers: { name: string; userId?: string; kind: CoverKind }[];
  inboundCovers: { name: string; userId: string; type: "flexi_payback" | "orange_day" | "overtime"; shiftDayNight?: "Day" | "Night"; watchUnit: string }[];
  isLoading: boolean;
  watch: string;
  canEdit: boolean;
  pendingExternal: PendingExternal[];
  onDismissPending: (tempId: string) => void;
  onExternalClick: () => void;
  /** Currently tap-selected member id (for the tap-to-assign touch flow). */
  tapSelectedId: string | null;
  /** Toggle tap-selection for this member. Null clears selection. */
  onTapMember: (id: string | null) => void;
  /** Typed names already on this board (lower case) — a cover placed by name. */
  placedNames: Set<string>;
  /** Everyone who can ride this board, with qualifications — the watch plus
   *  covers and crew from other watches (their own watch's record). */
  memberById: Map<string, RosterMember>;
  /** External / CoS tiles already on the board → where ("B10P1"). */
  extPlacedOn: Map<string, string>;
}) {
  const tapProps = (id: string) => ({
    isTapSelected: tapSelectedId === id,
    onTap: () => onTapMember(tapSelectedId === id ? null : id),
  });
  const unassigned = roster.filter(m =>
    !assignedByUserId.has(m.id) && !pendingAssignIds.has(m.id) && !absentIds.has(m.id) && !adjustmentByUserId.has(m.id)
  );
  const assigned   = roster.filter(m => assignedByUserId.has(m.id) || pendingAssignIds.has(m.id));
  const absent     = roster.filter(m => absentIds.has(m.id));
  const adjusted   = roster.filter(m => adjustmentByUserId.has(m.id));

  return (
    <Card className="gap-0 py-0 hover:translate-y-0 md:sticky md:top-[4.5rem] md:flex md:max-h-[calc(100dvh-5.5rem)] md:flex-col">
      <CardHeader className="pt-4 pb-3 px-4 shrink-0">
        <CardTitle className="text-sm font-semibold flex items-center gap-2">
          <Users className="h-4 w-4 text-brand" />
          {watch} Watch Roster
          {isLoading && <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />}
        </CardTitle>
        {canEdit && (
          <p className="text-[11px] text-muted-foreground mt-1 leading-relaxed">
            Drag onto a seat, or tap then tap a seat
          </p>
        )}
      </CardHeader>

      <CardContent className="px-4 pb-4 space-y-4 md:min-h-0 md:flex-1 md:overflow-y-auto md:overscroll-contain">
        {isLoading ? (
          <div className={ROSTER_LIST}>
            {[...Array(6)].map((_, i) => <Skeleton key={i} className="h-11 w-full rounded-lg" />)}
          </div>
        ) : roster.length === 0 ? (
          <div className="text-center py-4">
            <Users className="h-7 w-7 text-muted-foreground/30 mx-auto mb-2" />
            <p className="text-xs text-muted-foreground">No {watch} Watch members found</p>
            <p className="text-[10px] text-muted-foreground/70 mt-1">Check that watch unit is set in each user's profile</p>
          </div>
        ) : (
          <>
            {/* Unassigned tiles */}
            {unassigned.length > 0 && (
              <div>
                <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wide mb-2">
                  Available ({unassigned.length})
                </p>
                <div className={ROSTER_LIST}>
                  {unassigned.map(m => (
                    <DraggableTile
                      key={m.id}
                      member={m}
                      isAbsent={false}
                      isTapSelected={tapSelectedId === m.id}
                      onTap={() => onTapMember(tapSelectedId === m.id ? null : m.id)}
                    />
                  ))}
                </div>
              </div>
            )}

            {/* Assigned tiles */}
            {assigned.length > 0 && (
              <div>
                <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wide mb-2">
                  Assigned ({assigned.length})
                </p>
                <div className={ROSTER_LIST}>
                  {assigned.map(m => (
                    <DraggableTile key={m.id} member={m} assignedEntry={assignedByUserId.get(m.id)} isAbsent={false} isPending={pendingAssignIds.has(m.id)} />
                  ))}
                </div>
              </div>
            )}

            {/* Absent tiles */}
            {absent.length > 0 && (
              <div>
                <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wide mb-2">
                  Absent ({absent.length})
                </p>
                <div className={ROSTER_LIST}>
                  {absent.map(m => (
                    <DraggableTile key={m.id} member={m} isAbsent={true} />
                  ))}
                </div>
              </div>
            )}

            {/* Shift adjustment tiles (Flexi / Training / H4H Away) */}
            {adjusted.length > 0 && (
              <div>
                <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wide mb-2">
                  Shift Adjusted ({adjusted.length})
                </p>
                <div className={ROSTER_LIST}>
                  {adjusted.map(m => (
                    <DraggableTile
                      key={m.id}
                      member={m}
                      isAbsent={false}
                      adjustment={adjustmentByUserId.get(m.id)}
                    />
                  ))}
                </div>
              </div>
            )}

            {/* Cover people for H4H + TOIL adjustments (from another
                watch, covering a member of THIS watch who is off). */}
            {h4hCovers.length > 0 && (
              <div>
                <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wide mb-2">
                  H4H / TOIL Cover ({h4hCovers.length})
                </p>
                <div className={ROSTER_LIST}>
                  {h4hCovers.map((cover, i) => {
                    if (cover.userId) {
                      // Person is in the system: drag, or tap then tap a seat.
                      return (
                        <DraggableTile
                          key={cover.userId}
                          member={memberById.get(cover.userId) ?? coverMember(cover.userId, cover.name)}
                          assignedEntry={assignedByUserId.get(cover.userId)}
                          isAbsent={absentIds.has(cover.userId)}
                          isPending={pendingAssignIds.has(cover.userId)}
                          tag={{ label: `${cover.kind} Cover`, cls: "text-purple-600" }}
                          {...tapProps(cover.userId)}
                        />
                      );
                    }
                    // A typed name only — still goes on a seat (as a Change of Shift).
                    return (
                      <CoverNameTile
                        key={i}
                        name={cover.name}
                        kind={cover.kind}
                        placed={placedNames.has(cover.name.trim().toLowerCase())}
                        canEdit={canEdit}
                        isTapSelected={tapSelectedId === coverTapId(cover.name)}
                        onTap={() => onTapMember(tapSelectedId === coverTapId(cover.name) ? null : coverTapId(cover.name))}
                      />
                    );
                  })}
                </div>
              </div>
            )}

            {/* Inbound cover (Flexi Payback / Orange Day — person from another watch covering this watch) */}
            {inboundCovers.length > 0 && (
              <div>
                <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wide mb-2">
                  Extra Cover ({inboundCovers.length})
                </p>
                <p className="text-[10px] text-muted-foreground mb-2">Tap, then tap a seat — or drag</p>
                <div className={ROSTER_LIST}>
                  {inboundCovers.map((cover) => {
                    const isOrange = cover.type === "orange_day";
                    const isOvertime = cover.type === "overtime";
                    const label    = INBOUND_LABEL[cover.type];
                    const textCls  = isOvertime ? "text-sky-600" : isOrange ? "text-orange-600" : "text-teal-600";
                    return (
                      <DraggableTile
                        key={cover.userId}
                        member={memberById.get(cover.userId) ?? coverMember(cover.userId, cover.name, cover.watchUnit)}
                        assignedEntry={assignedByUserId.get(cover.userId)}
                        isAbsent={absentIds.has(cover.userId)}
                        isPending={pendingAssignIds.has(cover.userId)}
                        tag={{ label: `${label} · ${cover.watchUnit}`, cls: textCls }}
                        {...tapProps(cover.userId)}
                      />
                    );
                  })}
                </div>
              </div>
            )}
          </>
        )}

        {/* Skill legend */}
        {roster.length > 0 && (
          <div className="pt-2 border-t border-border/40">
            <p className="text-[10px] text-muted-foreground flex flex-wrap gap-2">
              <span className="font-semibold text-warning">BA</span>
              <span className="font-semibold text-success">PRPS</span>
              <span className="font-semibold text-blue-500">Driver = passed ERD</span>
              <span className="font-semibold text-amber-600">Hooklift</span>
            </p>
          </div>
        )}

        {/* Pending external tiles */}
        {pendingExternal.length > 0 && (
          <div>
            <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wide mb-1">
              External / CoS ({pendingExternal.length})
            </p>
            {canEdit && pendingExternal.some(p => !extPlacedOn.has(p.tempId)) && (
              <p className="text-[10px] text-muted-foreground mb-2">Tap, then tap a seat — or drag</p>
            )}
            <div className={ROSTER_LIST}>
              {pendingExternal.map(p => (
                <ExternalRosterTile
                  key={p.tempId}
                  pending={p}
                  member={p.userId ? memberById.get(p.userId) : undefined}
                  placedOn={extPlacedOn.get(p.tempId)}
                  canEdit={canEdit}
                  onDismiss={onDismissPending}
                  {...tapProps(extTapId(p.tempId))}
                />
              ))}
            </div>
          </div>
        )}

      </CardContent>

      {/* External / CoS — outside the scrolling list, so it's always there */}
      {canEdit && (
        <div className="shrink-0 border-t border-border/60 px-4 py-3">
          <Button
            variant="outline"
            size="sm"
            className="w-full gap-1.5 text-amber-700 border-amber-300 hover:bg-amber-50 dark:text-amber-400 dark:border-amber-700 dark:hover:bg-amber-950/30"
            onClick={onExternalClick}
          >
            <Plus className="h-3.5 w-3.5" />
            External / CoS
          </Button>
        </div>
      )}
    </Card>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// ExternalDialog — add crew from another watch / station
// Supports two modes:
//   "roster"   — pick a real person from another watch's roster (links to their profile)
//   "freetext" — type a name manually (for external stations / agency staff)
// ─────────────────────────────────────────────────────────────────────────────

function ExternalDialog({
  open,
  onClose,
  onAdd,
  currentWatch,
}: {
  open: boolean;
  onClose: () => void;
  onAdd: (userId: string | undefined, name: string | undefined, isCoS: boolean, fromWatch?: string) => void;
  currentWatch: string;
}) {
  const [mode,          setMode]         = useState<"roster" | "freetext">("roster");
  const [selectedWatch, setSelectedWatch] = useState<string>("");
  const [userId,        setUserId]        = useState("");
  const [name,          setName]          = useState("");

  // Other watches the user can borrow from
  const otherWatches = WATCHES.filter(w => w !== currentWatch);

  // Fetch that watch's roster when selected
  const { data: otherRosterData, isLoading: rosterLoading } = useQuery({
    queryKey: ["crewing-roster", selectedWatch],
    queryFn:  () => backend.crewing.roster({ watch: selectedWatch }),
    enabled:  mode === "roster" && !!selectedWatch,
  });
  const otherRoster = otherRosterData?.members ?? [];

  const valid =
    mode === "roster"
      ? !!selectedWatch && !!userId
      : name.trim().length > 0;

  const reset = () => {
    setMode("roster"); setSelectedWatch(""); setUserId(""); setName("");
  };

  const handleAdd = () => {
    if (!valid) return;
    if (mode === "roster") {
      const member = otherRoster.find(m => m.id === userId);
      onAdd(userId, member?.name, true, selectedWatch);
    } else {
      onAdd(undefined, name.trim(), false);
    }
    reset();
  };

  const handleClose = () => { reset(); onClose(); };

  return (
    <Dialog open={open} onOpenChange={v => !v && handleClose()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Add External / Change of Shift</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 pt-1">

          {/* Mode toggle */}
          <div className="flex rounded-md border overflow-hidden text-xs bg-border gap-px">
            <button
              onClick={() => { setMode("roster"); setName(""); }}
              className={`flex-1 py-2 font-medium transition-colors ${
                mode === "roster" ? "bg-brand text-brand-foreground" : "bg-background text-muted-foreground hover:bg-muted"
              }`}
            >
              From Another Watch
            </button>
            <button
              onClick={() => { setMode("freetext"); setSelectedWatch(""); setUserId(""); }}
              className={`flex-1 py-2 font-medium transition-colors ${
                mode === "freetext" ? "bg-amber-600 text-white" : "bg-background text-muted-foreground hover:bg-muted"
              }`}
            >
              Free-text / External
            </button>
          </div>

          {/* ── Roster mode ── */}
          {mode === "roster" && (
            <div className="space-y-3">
              <div className="space-y-1.5">
                <Label className="text-xs">Watch</Label>
                <Select
                  value={selectedWatch}
                  onValueChange={v => { setSelectedWatch(v); setUserId(""); }}
                >
                  <SelectTrigger className="h-9">
                    <SelectValue placeholder="Select watch…" />
                  </SelectTrigger>
                  <SelectContent>
                    {otherWatches.map(w => (
                      <SelectItem key={w} value={w}>{w} Watch</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              {selectedWatch && (
                <div className="space-y-1.5">
                  <Label className="text-xs">Person</Label>
                  <Select value={userId} onValueChange={setUserId} disabled={rosterLoading || !otherRoster.length}>
                    <SelectTrigger className="h-9">
                      {rosterLoading
                        ? <span className="flex items-center gap-2 text-muted-foreground"><Loader2 className="h-3.5 w-3.5 animate-spin" />Loading…</span>
                        : <SelectValue placeholder={otherRoster.length ? "Select person…" : "No members found"} />
                      }
                    </SelectTrigger>
                    <SelectContent>
                      {otherRoster.map(m => (
                        <SelectItem key={m.id} value={m.id}>
                          {m.name}{m.rank ? ` — ${m.rank}` : ""}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <p className="text-[11px] text-muted-foreground">
                    Covers as Change of Shift — linked to their profile. Then tap a seat to put them in.
                  </p>
                </div>
              )}
            </div>
          )}

          {/* ── Free-text mode ── */}
          {mode === "freetext" && (
            <div className="space-y-1.5">
              <Label className="text-xs">Name</Label>
              <Input aria-label="Name"
                placeholder="e.g. FF Jones (Blue Watch)"
                value={name}
                onChange={e => setName(e.target.value)}
                onKeyDown={e => e.key === "Enter" && valid && handleAdd()}
                autoFocus
              />
              <p className="text-[11px] text-muted-foreground">
                For external stations or agency staff not in the system
              </p>
            </div>
          )}

          <div className="flex gap-2 pt-1">
            <Button variant="outline" className="flex-1" onClick={handleClose}>Cancel</Button>
            <Button className="flex-1 gap-1.5" onClick={handleAdd} disabled={!valid}>
              <Plus className="h-3.5 w-3.5" />
              Add to the board
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// DetachmentModal — confirm destination + reason when dragging to detached zone
// ─────────────────────────────────────────────────────────────────────────────

const DETACHMENT_REASONS = [
  "Operational cover",
  "Mutual aid",
  "Training",
  "Secondment",
  "Special duty",
  "Other",
];

function DetachmentModal({
  open,
  name,
  shiftDate,
  isPending,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  name: string;
  shiftDate: string;
  isPending: boolean;
  onConfirm: (toStation: string, reason: string, notes: string) => void;
  onCancel: () => void;
}) {
  const [toStation, setToStation] = useState("");
  const [reason,    setReason]    = useState("Operational cover");
  const [notes,     setNotes]     = useState("");

  // Reset fields whenever the modal opens
  useEffect(() => {
    if (open) { setToStation(""); setReason("Operational cover"); setNotes(""); }
  }, [open]);

  const valid = toStation.trim().length > 0;

  return (
    <Dialog open={open} onOpenChange={v => { if (!v) onCancel(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <MapPin className="h-4 w-4 text-warning" />
            Record Detachment
          </DialogTitle>
        </DialogHeader>
        <div className="space-y-4 pt-1">
          <p className="text-sm text-muted-foreground">
            Recording <span className="font-medium text-foreground">{name}</span> as detached on{" "}
            <span className="font-medium text-foreground">{format(parseISO(shiftDate), "dd MMM yyyy")}</span>.
          </p>

          <div className="space-y-1.5">
            <Label className="text-xs">Detached to (station)</Label>
            <Input aria-label="Detached to (station)"
              placeholder="e.g. Stn 08 — Tollcross"
              value={toStation}
              onChange={e => setToStation(e.target.value)}
              onKeyDown={e => e.key === "Enter" && valid && onConfirm(toStation, reason, notes)}
              autoFocus
            />
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs">Reason</Label>
            <Select value={reason} onValueChange={setReason}>
              <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
              <SelectContent>
                {DETACHMENT_REASONS.map(r => <SelectItem key={r} value={r}>{r}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs">Notes <span className="text-muted-foreground/60">(optional)</span></Label>
            <Input aria-label="Notes"
              placeholder="Any additional context…"
              value={notes}
              onChange={e => setNotes(e.target.value)}
            />
          </div>

          <div className="flex gap-2 pt-1">
            <Button variant="outline" className="flex-1" onClick={onCancel} disabled={isPending}>Cancel</Button>
            <Button
              className="flex-1 gap-1.5 bg-amber-600 hover:bg-amber-700"
              onClick={() => onConfirm(toStation, reason, notes)}
              disabled={!valid || isPending}
            >
              {isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <MapPin className="h-3.5 w-3.5" />}
              Record &amp; Assign
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// CrewingBoard — main component
// ─────────────────────────────────────────────────────────────────────────────

export default function CrewingBoard({ onOpenCanteenRota }: { onOpenCanteenRota?: () => void } = {}) {
  const { user }  = useAuth();
  const { toast } = useToast();
  const qc        = useQueryClient();
  const canEdit   = user?.role === "WC" || user?.role === "CC";
  const [qualsFor, setQualsFor] = useState<QuickQualsTarget | null>(null);
  // "Update" on a qualification warning: fix their record from the board.
  const updateAction = (member: RosterMember, reason: string | null) => canEdit
    ? <ToastAction altText={`Update ${member.name}'s qualifications`} onClick={() => setQualsFor({ userId: member.id, name: member.name, reason })}>Update</ToastAction>
    : undefined;
  const me        = user?.id;

  const userWatch     = user?.watch_unit ?? "Red";
  const smartDefaults = getSmartDefaults(userWatch);
  // "?date=&shift=&watch=" opens a given shift (the calendar's riding card).
  const [params] = useSearchParams();
  const askedDate  = params.get("date");
  const askedShift = SHIFT_TYPES.find(t => t.value === params.get("shift"))?.value;
  const asked      = askedDate && /^\d{4}-\d{2}-\d{2}$/.test(askedDate) && askedShift ? { shiftDate: askedDate, shiftType: askedShift } : null;
  const askedWatch = params.get("watch");

  // ── State ─────────────────────────────────────────────────────────────────
  const [shiftDate,      setShiftDate]      = useState(asked?.shiftDate ?? smartDefaults.shiftDate);
  const [shiftType,      setShiftType]      = useState<ShiftType>(asked?.shiftType ?? smartDefaults.shiftType);
  const [watch,          setWatch]          = useState<string>(asked && askedWatch && hasRotaConfig(askedWatch) ? askedWatch : userWatch);
  const [activeSlotId,   setActiveSlotId]   = useState<string | null>(null);
  const [showDetached,   setShowDetached]   = useState(false);
  const [showExtDialog,  setShowExtDialog]  = useState(false);
  const [autoOpen,       setAutoOpen]       = useState(false);
  const [autoBusy,       setAutoBusy]       = useState(false);

  // User IDs currently mid-mutation (optimistic disable to prevent double-assign)
  const [pendingAssignIds, setPendingAssignIds] = useState<Set<string>>(new Set());

  // Tap-to-assign: on touch devices drag-and-drop is finicky, so members can
  // also be "tapped" to select, then a tap on an empty slot directly assigns
  // them.  null = no selection; otherwise the roster member id.
  const [tapSelectedId, setTapSelectedId] = useState<string | null>(null);

  // Detachment modal — opened when a tile is dropped onto the detached zone
  const [pendingDetach,  setPendingDetach]  = useState<{ member?: RosterMember; entry?: CrewingEntry } | null>(null);
  // "Copy last" replaces the whole board, so it asks first when there's anyone on it.
  const [copyAsk,        setCopyAsk]        = useState(false);

  // Pending external tiles waiting to be dragged onto a slot
  // Crew added with "External / CoS", per board, kept on this device.
  const [extrasByBoard, setExtrasByBoard] = useState<ExtrasByBoard>(loadExtras);
  const boardKey = boardKeyOf(watch, shiftDate, shiftType);
  const pendingExternal = extrasByBoard[boardKey] ?? NO_EXTRAS;
  const setPendingExternal = (change: (prev: PendingExternal[]) => PendingExternal[]) =>
    setExtrasByBoard(all => {
      const list = change(all[boardKey] ?? []);
      const next = { ...all };
      if (list.length) next[boardKey] = list; else delete next[boardKey];
      saveExtras(next);
      return next;
    });

  // Track what is currently being dragged (for DragOverlay + drop logic)
  const [draggingMember, setDraggingMember] = useState<RosterMember | null>(null);
  const [draggingEntry,  setDraggingEntry]  = useState<CrewingEntry | null>(null);
  const [draggingExternal, setDraggingExternal] = useState<PendingExternal | null>(null);

  // Map from slot ID → { appliance, slotIdx, role } for drop handling
  const slotMetaRef = useRef<Map<string, { appliance: Appliance; role: CrewRole }>>(new Map());

  // Build slot metadata whenever appliance slots change (they're static, but keep it readable)
  useMemo(() => {
    const map = new Map<string, { appliance: Appliance; role: CrewRole }>();
    (["b10p1", "b10p2"] as const).forEach(appl => {
      APPLIANCE_SLOTS[appl].forEach((slot, idx) => {
        map.set(`slot-${appl}-${idx}`, { appliance: appl as Appliance, role: slot.role });
      });
    });
    slotMetaRef.current = map;
  }, []);

  const crewingKey = ["crewing", watch, shiftDate, shiftType];

  // ── Queries ───────────────────────────────────────────────────────────────
  const { data: crewingData, isLoading: crewingLoading } = useQuery({
    queryKey: crewingKey,
    queryFn: () => backend.crewing.list({ watch, shift_date: shiftDate, shift_type: shiftType }),
    enabled: !!watch,
  });

  const { data: rosterData, isLoading: rosterLoading } = useQuery({
    queryKey: ["crewing-roster", watch],
    queryFn: () => backend.crewing.roster({ watch }),
    enabled: !!watch,
  });

  const { data: absenceData } = useQuery({
    queryKey: ["absences-date", shiftDate],
    queryFn: () => backend.absence.list({ status: "approved" as any, start_date: shiftDate, end_date: shiftDate, limit: 200 }),
    retry: false,
  });

  const { data: shiftAdjData } = useQuery({
    queryKey: ["shift-adjustments", watch, shiftDate],
    queryFn: () => backend.shift_adjustments.list({ watch_unit: watch, start_date: shiftDate, end_date: shiftDate }),
    retry: false,
  });

  const { data: inboundAdjData } = useQuery({
    queryKey: ["shift-adjustments-inbound", watch, shiftDate],
    queryFn: () => backend.shift_adjustments.list({ covering_watch: watch, start_date: shiftDate, end_date: shiftDate }),
    enabled: !!watch,
    retry: false,
  });

  // A firefighter's own shifts — why they're off, where they're detached to,
  // an extra they're in for — for the "your seat" line. Same cache as Home.
  const myShifts = useMyShifts(!canEdit);

  // The board, plus the dashboard's riding panel and crew-gap alert, which
  // read the same crewing under their own key.
  const refreshBoard = () => {
    qc.invalidateQueries({ queryKey: crewingKey });
    qc.invalidateQueries({ queryKey: ["wc-shift-crewing"] });
  };

  // ── Mutations ─────────────────────────────────────────────────────────────
  const addMut = useMutation({
    mutationFn: (req: crewing.AddCrewingRequest) => backend.crewing.add(req),
    onMutate: (req) => {
      // Optimistically disable the tile so it can't be dragged again
      if (req.user_id) {
        setPendingAssignIds(prev => new Set(prev).add(req.user_id!));
      }
    },
    onSuccess: () => {
      refreshBoard();
      setActiveSlotId(null);
      setShowDetached(false);
      setShowExtDialog(false);
    },
    onError: (_err, req) => {
      // Remove from pending so tile becomes draggable again
      if (req.user_id) {
        setPendingAssignIds(prev => {
          const next = new Set(prev);
          next.delete(req.user_id!);
          return next;
        });
      }
      toast({ title: "Error", description: "Failed to add crew member.", variant: "destructive" });
    },
    onSettled: (_data, _err, req) => {
      // Always clear pending after query refetch completes
      if (req.user_id) {
        setPendingAssignIds(prev => {
          const next = new Set(prev);
          next.delete(req.user_id!);
          return next;
        });
      }
    },
  });

  const removeMut = useMutation({
    mutationFn: (id: number) => backend.crewing.remove(id),
    onSuccess: () => refreshBoard(),
    onError: () => toast({ title: "Error", description: "Failed to remove crew member.", variant: "destructive" }),
  });

  // Move a placed entry to a different slot (remove old → add to new)
  const moveMut = useMutation({
    mutationFn: async ({ removeId, addReq }: { removeId: number; addReq: crewing.AddCrewingRequest }) => {
      await backend.crewing.remove(removeId);
      return backend.crewing.add(addReq);
    },
    onSuccess: () => refreshBoard(),
    onError: () => toast({ title: "Error", description: "Failed to move crew member.", variant: "destructive" }),
  });

  // Record a detachment event + add crewing entry in one go
  const detachMut = useMutation({
    mutationFn: async ({
      firefighterId, firefighterName, toStation, reason, notes,
      userId, externalName,
    }: {
      firefighterId: string;
      firefighterName: string;
      toStation: string;
      reason: string;
      notes: string;
      userId?: string;
      externalName?: string;
    }) => {
      // Only create a detachments record for known users (not free-text external names)
      if (firefighterId) {
        await backend.detachments.create({
          firefighter_id:   firefighterId,
          firefighter_name: firefighterName,
          home_watch:       watch,
          to_station:       toStation,
          detachment_date:  shiftDate,
          reason:           reason || undefined,
          notes:            notes  || undefined,
        });
      }
      return backend.crewing.add({
        watch, shift_date: shiftDate, shift_type: shiftType,
        appliance: "detached", crew_role: "detached",
        user_id:       userId,
        external_name: externalName,
        is_change_of_shift: false,
      });
    },
    onSuccess: () => {
      refreshBoard();
      qc.invalidateQueries({ queryKey: ["detachments-rota"] });
      setPendingDetach(null);
      toast({ title: "Detachment recorded", description: "Crew member added to detached list and detachment logged." });
    },
    onError: () => toast({ title: "Error", description: "Failed to record detachment.", variant: "destructive" }),
  });

  const copyMut = useMutation({
    mutationFn: () => backend.crewing.copyPrevious({ watch, shift_date: shiftDate, shift_type: shiftType }),
    onSuccess: (data) => {
      refreshBoard();
      if (!data.entries.length) {
        toast({ title: "No previous shift found", description: "No earlier crewing record to copy from." });
      } else {
        toast({ title: "Crewing copied", description: `Copied ${data.entries.length} crew from the last ${shiftType} shift.` });
      }
    },
    onError: () => toast({ title: "Error", description: "Failed to copy previous crewing.", variant: "destructive" }),
  });

  // ── Derived data ──────────────────────────────────────────────────────────
  const entries  = crewingData?.entries ?? [];
  const roster   = rosterData?.members  ?? [];

  const b10p1    = entries.filter(e => e.appliance === "b10p1");
  const b10p2    = entries.filter(e => e.appliance === "b10p2");
  const detached = entries.filter(e => e.appliance === "detached");

  const assignedByUserId = useMemo(() => {
    const map = new Map<string, CrewingEntry>();
    entries.forEach(e => { if (e.user_id) map.set(e.user_id, e); });
    return map;
  }, [entries]);

  const allAssignedIds = useMemo(() => {
    const ids = new Set(assignedByUserId.keys());
    // Include IDs of tiles currently mid-mutation (optimistic disable)
    pendingAssignIds.forEach(id => ids.add(id));
    return ids;
  }, [assignedByUserId, pendingAssignIds]);

  // Build a quick lookup: slotId → entry (for drop validation)
  const slotEntryMap = useMemo(() => {
    const map = new Map<string, CrewingEntry | undefined>();
    (["b10p1", "b10p2"] as const).forEach(appl => {
      const appEntries  = entries.filter(e => e.appliance === appl);
      const slots       = APPLIANCE_SLOTS[appl];
      const matched     = matchSlots(appEntries, slots);
      slots.forEach((_, idx) => {
        map.set(`slot-${appl}-${idx}`, matched[idx]);
      });
    });
    return map;
  }, [entries]);

  // "Your seat" — read-only viewers (firefighters) only; managers are
  // building the board, not reading it.
  const seatLine = useMemo(() => {
    if (canEdit || !me || crewingLoading) return null;
    let seat: BoardSeat = null;
    for (const appl of ["b10p1", "b10p2"] as const) {
      const slots = APPLIANCE_SLOTS[appl];
      const i = matchSlots(entries.filter(e => e.appliance === appl), slots).findIndex(e => e?.user_id === me);
      if (i >= 0) { seat = { kind: "pump", appliance: appl, label: slots[i].label.replace(" (Optional)", "") }; break; }
    }
    if (!seat && entries.some(e => e.appliance === "detached" && e.user_id === me)) seat = { kind: "detached" };
    const mine = myShifts.data?.shifts.find(s =>
      s.date === shiftDate && s.shift_type === shiftType && s.watch.toLowerCase() === watch.toLowerCase());
    return mySeatLine({
      seat,
      boardSet: entries.length > 0,
      mine,
      ownWatch: watch.toLowerCase() === (user?.watch_unit ?? "").toLowerCase(),
      // Days start at 08:00, nights at 18:00.
      started: Date.now() >= new Date(`${shiftDate}T${shiftType.includes("Night") ? "18" : "08"}:00:00`).getTime(),
    });
  }, [canEdit, me, crewingLoading, entries, myShifts.data, shiftDate, shiftType, watch, user?.watch_unit]);

  const { data: sickOn } = useSickOn(shiftDate);
  const sickIds = sickOn?.ids;

  const absentIds = useMemo(() => {
    const ids = new Set<string>(sickIds ?? []);
    (absenceData?.absences ?? []).forEach((a: any) => {
      if (a.status === "approved") ids.add(a.firefighter_id ?? a.user_id ?? "");
    });
    return ids;
  }, [absenceData, sickIds]);

  // Day vs Night for the currently-displayed shift. shiftType is one of
  // "1st Day" / "2nd Day" / "1st Night" / "2nd Night" — we only care
  // about the Day-vs-Night component because shift_adjustments only
  // store that level of granularity.
  const currentShiftDN: "Day" | "Night" =
    shiftType.includes("Night") ? "Night" : "Day";

  // Match an adjustment to the current shift. NULL shift_day_night on the
  // adjustment means "no day/night context recorded" — legacy data created
  // before we added the picker — so we fall back to "applies to both" to
  // avoid silently dropping older entries from the roster filter.
  const adjMatchesShift = (a: any) =>
    !a.shift_day_night || a.shift_day_night === currentShiftDN;

  const adjustmentByUserId = useMemo(() => {
    const map = new Map<string, ShiftAdjType>();
    (shiftAdjData?.adjustments ?? [])
      .filter(adjMatchesShift)
      .forEach((a: any) => {
        // Only outbound types (flexi, training, h4h, toil) remove the
        // person from their own watch's roster. Inbound types
        // (flexi_payback, orange_day) must NOT be put in this map — they
        // don't affect the person's own watch, and passing them to
        // ADJ_BADGE would crash the component.
        if (OUTBOUND_ADJ_TYPES.includes(a.type)) {
          map.set(a.user_id, a.type as ShiftAdjType);
        }
      });
    return map;
  }, [shiftAdjData, currentShiftDN]);

  // Cover people for THIS watch — H4H + TOIL share this section because
  // they're conceptually identical (someone off this watch, someone else
  // covering — that someone else may or may not be in-system).
  //
  // Deduped by covering_user_id (or by name for free-text covers) so a
  // single cover person doesn't appear multiple times even if there are
  // duplicate / overlapping adjustments pointing at them. This protects
  // against:
  //   • Multiple test attempts creating duplicate adjustment rows
  //   • One person genuinely covering multiple slots (still one tile)
  //   • Legacy entries that didn't get cleaned up
  const h4hCovers = useMemo(() => {
    const seen = new Set<string>();
    const result: { name: string; userId?: string; kind: CoverKind }[] = [];
    for (const a of (shiftAdjData?.adjustments ?? []) as any[]) {
      if (!adjMatchesShift(a)) continue;
      if (a.type !== "h4h" && a.type !== "toil") continue;
      if (!a.covering_name && !a.covering_user_id) continue;
      const key = a.covering_user_id ?? `name:${a.covering_name}`;
      if (seen.has(key)) continue;
      seen.add(key);
      result.push({
        name: a.covering_name || "Unknown cover",
        userId: a.covering_user_id,
        kind: a.type === "toil" ? "TOIL" : "H4H",
      });
    }
    return result;
  }, [shiftAdjData, currentShiftDN]);

  // Inbound covers (flexi_payback / orange_day) — people covering this
  // watch from another watch. Deduped by user_id for the same reason.
  const inboundCovers = useMemo(() => {
    const seen = new Set<string>();
    const result: {
      name: string;
      userId: string;
      type: "flexi_payback" | "orange_day" | "overtime";
      shiftDayNight: "Day" | "Night" | undefined;
      watchUnit: string;
    }[] = [];
    for (const a of (inboundAdjData?.adjustments ?? []) as any[]) {
      if (!adjMatchesShift(a)) continue;
      if (!a.user_id) continue;
      // Overtime with your own watch: you're on its roster already.
      if (a.type === "overtime" && String(a.watch_unit ?? "").toLowerCase() === watch.toLowerCase()) continue;
      if (seen.has(a.user_id)) continue;
      seen.add(a.user_id);
      result.push({
        name: a.user_name || "Cover",
        userId: a.user_id,
        type: a.type as "flexi_payback" | "orange_day" | "overtime",
        shiftDayNight: a.shift_day_night as "Day" | "Night" | undefined,
        watchUnit: a.watch_unit,
      });
    }
    return result;
  }, [inboundAdjData, currentShiftDN]);

  // ── People on this board who aren't on the watch's roster ───────────────
  // Someone added from another watch, an H4H / TOIL cover, extra cover.
  // Their own watch's roster has their qualifications, so the seat warnings
  // and the picker are right for them too.
  const rosterIds = useMemo(() => new Set(roster.map(m => m.id)), [roster]);
  const needOtherRosters = canEdit && (
    pendingExternal.some(p => p.userId) || h4hCovers.some(c => c.userId) || inboundCovers.length > 0
  );
  const otherMembers = useQueries({
    queries: WATCHES.filter(w => w !== watch).map(w => ({
      queryKey: ["crewing-roster", w],
      queryFn: () => backend.crewing.roster({ watch: w }),
      enabled: needOtherRosters,
      staleTime: 5 * 60_000,
    })),
    combine: allMembers,
  });
  const extras = useMemo(() => {
    const real = new Map(otherMembers.map(m => [m.id, m]));
    const out = new Map<string, { member: RosterMember; from: string; isCoS: boolean }>();
    const add = (id: string, name: string, from: string, isCoS: boolean, watchUnit?: string) => {
      if (rosterIds.has(id) || out.has(id)) return;
      out.set(id, { member: real.get(id) ?? coverMember(id, name, watchUnit), from, isCoS });
    };
    for (const p of pendingExternal) {
      if (p.userId) add(p.userId, p.name, p.fromWatch ? `${p.fromWatch} Watch` : "Another watch", p.isCoS, p.fromWatch);
    }
    for (const c of h4hCovers) if (c.userId) add(c.userId, c.name, `${c.kind} cover`, false);
    for (const c of inboundCovers) add(c.userId, c.name, `${INBOUND_LABEL[c.type]} · ${c.watchUnit}`, false, c.watchUnit);
    return out;
  }, [otherMembers, rosterIds, pendingExternal, h4hCovers, inboundCovers]);
  const boardMembers = useMemo(() => [...roster, ...[...extras.values()].map(x => x.member)], [roster, extras]);
  const memberById   = useMemo(() => new Map(boardMembers.map(m => [m.id, m])), [boardMembers]);
  const extraNotes   = useMemo(() => new Map([...extras].map(([id, x]) => [id, x.from])), [extras]);
  /** Riding as a Change of Shift (picked from another watch). */
  const cosIds       = useMemo(() => new Set([...extras].filter(([, x]) => x.isCoS).map(([id]) => id)), [extras]);

  // ── Who can't ride this shift, and why — for the picker and auto-crew ────
  const unavailable = useMemo(() => {
    const ADJ_NAME: Record<ShiftAdjType, string> = { flexi: "Flexi", training: "Training", h4h: "H4H", toil: "TOIL" };
    const sick = sickIds ?? EMPTY_IDS;
    const map = new Map<string, string>();
    for (const m of boardMembers) {
      const e = assignedByUserId.get(m.id);
      if (e) {
        const seat = e.appliance === "detached" ? "Detached" : `On ${e.appliance.toUpperCase()}`;
        map.set(m.id, seat);
        continue;
      }
      if (pendingAssignIds.has(m.id)) { map.set(m.id, "Being added"); continue; }
      if (sick.has(m.id)) { map.set(m.id, "Off sick"); continue; }
      if (absentIds.has(m.id)) { map.set(m.id, "On leave"); continue; }
      const adj = adjustmentByUserId.get(m.id);
      if (adj) map.set(m.id, ADJ_NAME[adj]);
    }
    return map;
  }, [boardMembers, assignedByUserId, pendingAssignIds, sickIds, absentIds, adjustmentByUserId]);

  // Canteen for this shift. Riding doesn't stop someone doing canteen, but
  // being off sick, on leave, away or detached does.
  const canteen = useCanteen(watch, shiftDate, shiftType);
  const offDuty = useMemo(
    () => new Map([...unavailable].filter(([, why]) => !/^On B10P|^Being added/.test(why))),
    [unavailable],
  );

  // Empty seats on both pumps, and auto-crew's proposal for them — the same
  // proposal shows as the one-tap suggestion in each empty seat.
  const { openSeats, plan, planBySlot } = useMemo(() => {
    const seats: Seat[] = [];
    (["b10p1", "b10p2"] as const).forEach(appl => {
      APPLIANCE_SLOTS[appl].forEach((slot, idx) => {
        const id = `slot-${appl}-${idx}`;
        if (!slotEntryMap.get(id)) {
          seats.push({ key: id, appliance: appl, role: slot.role as SeatRole, required: slot.required, label: slot.label });
        }
      });
    });
    const free = boardMembers.filter(m => !unavailable.has(m.id));
    const p = suggestCrew(seats, free);
    const bySlot = new Map<string, RosterMember>();
    p.picks.forEach(({ seat, member }) => {
      const m = memberById.get(member.id);
      if (m) bySlot.set(seat.key, m);
    });
    return { openSeats: seats, plan: p, planBySlot: bySlot };
  }, [boardMembers, memberById, unavailable, slotEntryMap]);

  const applyAutoCrew = async () => {
    setAutoBusy(true);
    let ok = 0;
    for (const { seat, member } of plan.picks) {
      try {
        await backend.crewing.add({
          watch, shift_date: shiftDate, shift_type: shiftType,
          appliance: seat.appliance, crew_role: seat.role,
          user_id: member.id, is_change_of_shift: cosIds.has(member.id),
        });
        ok++;
      } catch { /* someone else changed the board — reported below */ }
    }
    refreshBoard();
    setAutoBusy(false);
    setAutoOpen(false);
    toast({
      title: `Crewed ${ok} seat${ok === 1 ? "" : "s"}`,
      description: ok < plan.picks.length ? `${plan.picks.length - ok} couldn't be added — check the board.` : "Swap anyone by dragging, or remove with ✕.",
    });
  };

  // ── DnD sensors ───────────────────────────────────────────────────────────
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }),
    useSensor(KeyboardSensor),
  );
  useLivePointer();

  // ── DnD handlers ──────────────────────────────────────────────────────────
  const handleDragStart = (event: DragStartEvent) => {
    const member = event.active.data.current?.member as RosterMember | undefined;
    const entry  = event.active.data.current?.entry  as CrewingEntry | undefined;
    const ext    = event.active.data.current?.external as PendingExternal | undefined;
    if (member) setDraggingMember(member);
    if (entry)  setDraggingEntry(entry);
    if (ext)    setDraggingExternal(ext);
    setActiveSlotId(null); // close any open inline picker
  };

  const handleDragEnd = (event: DragEndEvent) => {
    setDraggingMember(null);
    setDraggingEntry(null);
    setDraggingExternal(null);

    const { active, over } = event;
    if (!over) return;

    // ── Dropped onto the detached zone — show the detachment modal ───────────
    if (over.data.current?.zone === "detached") {
      const member = active.data.current?.member as RosterMember | undefined;
      const entry  = active.data.current?.entry  as CrewingEntry  | undefined;
      // Only if not already in the detached list
      const alreadyDetached = entry?.appliance === "detached";
      if ((member || entry) && !alreadyDetached) {
        setPendingDetach({ member, entry });
      }
      return;
    }

    const slotId = over.data.current?.slotId as string | undefined;
    if (!slotId) return;

    // Don't drop on an occupied slot
    if (slotEntryMap.get(slotId)) return;

    const meta = slotMetaRef.current.get(slotId);
    if (!meta) return;

    // Case 2.5: dragging an External / CoS (or typed-name cover) tile → assign
    const ext = active.data.current?.external as PendingExternal | undefined;
    if (ext) {
      placeExternal(slotId, ext);
      return;
    }

    // Case 1: dragging a roster tile → add to slot
    const member = active.data.current?.member as RosterMember | undefined;
    if (member) {
      // Prevent double-assign if the mutation is still in flight
      if (allAssignedIds.has(member.id)) return;

      if ((meta.role === "ba" || meta.role === "baeco") && !member.ba) {
        toast({
          title: "BA qualification warning",
          description: `${member.name} is not BA qualified for this slot. Review before turnout.`,
          action: updateAction(member, seatWarning(member, meta.role)),
        });
      } else if (meta.role === "driver" && !isDriver(member)) {
        toast({
          title: "Driver qualification warning",
          description: member.driver_lgv
            ? `${member.name} has passed LGV but not ERD yet, so isn't a Driver. Review before turnout.`
            : `${member.name} isn't a Driver (hasn't passed ERD). Review before turnout.`,
          action: updateAction(member, seatWarning(member, meta.role)),
        });
      } else if (meta.role === "oic" && !canTakeCharge(member)) {
        toast({
          title: "OIC qualification warning",
          description: `${member.name} is not OIC qualified for this slot. Review before turnout.`,
          action: updateAction(member, seatWarning(member, meta.role)),
        });
      }
      addMut.mutate({
        watch, shift_date: shiftDate, shift_type: shiftType,
        appliance: meta.appliance, crew_role: meta.role,
        user_id: member.id,
        is_change_of_shift: false,
      });
      return;
    }

    // Case 2: dragging an already-placed entry → move to new slot
    const entry = active.data.current?.entry as CrewingEntry | undefined;
    if (entry) {
      moveMut.mutate({
        removeId: entry.id,
        addReq: {
          watch, shift_date: shiftDate, shift_type: shiftType,
          appliance: meta.appliance, crew_role: meta.role,
          user_id:       entry.user_id       ?? undefined,
          external_name: entry.external_name ?? undefined,
          is_change_of_shift: entry.is_change_of_shift,
        },
      });
    }
  };

  // ── Assign handlers ───────────────────────────────────────────────────────
  // Tap-to-assign entry point: called from SlotDropZone when the user taps
  // an empty slot. If a roster member is already tap-selected, skip the
  // inline picker and drop them straight in — that's the whole point of the
  // tap flow.  Otherwise fall back to the original picker path.
  const handleSlotActivate = (slotId: string) => {
    const meta = slotMetaRef.current.get(slotId);
    if (!meta) return;

    if (tapSelectedId?.startsWith("cover:")) {
      // A cover typed in as a name: on the seat as a Change of Shift.
      handleSlotAssign(slotId, undefined, tapSelectedId.slice("cover:".length), meta.role);
      setTapSelectedId(null);
      return;
    }
    if (tapSelectedId?.startsWith("ext:")) {
      // Someone added with External / CoS.
      const ext = pendingExternal.find(p => extTapId(p.tempId) === tapSelectedId);
      if (ext) placeExternal(slotId, ext);
      setTapSelectedId(null);
      return;
    }
    if (tapSelectedId) {
      // Direct assign using the tap-selected member (the watch, or a cover).
      const member = memberById.get(tapSelectedId);
      if (!member) { setTapSelectedId(null); return; }
      handleSlotAssign(slotId, member.id, undefined, meta.role);
      setTapSelectedId(null);
      return;
    }

    // No tap selection → open the inline picker as before.
    setActiveSlotId(slotId);
    setShowDetached(false);
  };

  const handleSlotAssign = (
    slotId: string,
    userId: string | undefined,
    extName: string | undefined,
    role: CrewRole,
  ) => {
    const meta = slotMetaRef.current.get(slotId);
    if (!meta) return;
    if (userId) warnIfUnqualified(userId, role);
    addMut.mutate({
      watch, shift_date: shiftDate, shift_type: shiftType,
      appliance: meta.appliance, crew_role: role,
      user_id: userId, external_name: extName,
      is_change_of_shift: !!extName || (!!userId && cosIds.has(userId)),
    });
  };

  const warnIfUnqualified = (userId: string, role: CrewRole) => {
    const member = memberById.get(userId);
    const qual = qualLabelForRole(role);
    if (member && qual && memberMeetsSlotRole(member, role) === false) {
      const why = seatWarning(member, role);
      toast({
        title: `${role === "driver" ? "Driver" : qual} qualification warning`,
        description: `${member.name}: ${why ?? `not ${qual} qualified`}. Review before turnout.`,
        // Their record is updated by their own watch's managers.
        action: rosterIds.has(member.id) ? updateAction(member, why) : undefined,
      });
    }
  };

  /** Someone from the External / CoS list (or a typed-name cover) onto a seat. */
  const placeExternal = (slotId: string, ext: PendingExternal) => {
    const meta = slotMetaRef.current.get(slotId);
    if (!meta) return;
    if (ext.userId) {
      if (allAssignedIds.has(ext.userId)) return;
      warnIfUnqualified(ext.userId, meta.role);
    }
    addMut.mutate({
      watch, shift_date: shiftDate, shift_type: shiftType,
      appliance: meta.appliance, crew_role: meta.role,
      user_id: ext.userId,
      external_name: ext.userId ? undefined : ext.name,
      // A typed-in name is a one-off: not carried to the next shift.
      is_change_of_shift: ext.isCoS || !ext.userId,
    });
  };

  const handleExternalAdd = (
    userId: string | undefined,
    name: string | undefined,
    isCoS: boolean,
    fromWatch?: string,
  ) => {
    setShowExtDialog(false);
    const already = userId && pendingExternal.find(p => p.userId === userId);
    const ext: PendingExternal = already || {
      tempId: String(Date.now()),
      userId: userId || undefined,
      name: name ?? (userId ? "External" : "Unknown"),
      isCoS,
      fromWatch,
    };
    if (!already) setPendingExternal(prev => [...prev, ext]);
    // Ready to place: the banner says "tap an empty slot".
    if (!(ext.userId && allAssignedIds.has(ext.userId))) setTapSelectedId(extTapId(ext.tempId));
  };

  const dismissExternal = (tempId: string) => {
    setPendingExternal(prev => prev.filter(p => p.tempId !== tempId));
    if (tapSelectedId === extTapId(tempId)) setTapSelectedId(null);
  };

  const tapSelectedMember = tapSelectedId?.startsWith("cover:")
    ? { name: tapSelectedId.slice("cover:".length) }
    : tapSelectedId?.startsWith("ext:")
    ? pendingExternal.find(p => extTapId(p.tempId) === tapSelectedId) ?? null
    : tapSelectedId ? memberById.get(tapSelectedId) ?? null : null;
  const placedNames = useMemo(
    () => new Set(entries.filter(e => !e.user_id && e.external_name).map(e => e.external_name!.trim().toLowerCase())),
    [entries],
  );
  // Typed-in names from External / CoS that aren't on a seat yet: one tap in the seat picker.
  const unplacedExtNames = useMemo(
    () => pendingExternal.filter(p => !p.userId && !placedNames.has(p.name.trim().toLowerCase())).map(p => p.name),
    [pendingExternal, placedNames],
  );
  // Which External / CoS tiles are on the board already, and where.
  const extPlacedOn = useMemo(() => {
    const where = new Map<string, string>();
    for (const p of pendingExternal) {
      const e = p.userId
        ? assignedByUserId.get(p.userId)
        : entries.find(x => !x.user_id && x.external_name?.trim().toLowerCase() === p.name.trim().toLowerCase());
      if (e) where.set(p.tempId, e.appliance === "detached" ? "Detached" : e.appliance.toUpperCase());
      else if (p.userId && pendingAssignIds.has(p.userId)) where.set(p.tempId, "the board");
    }
    return where;
  }, [pendingExternal, assignedByUserId, entries, pendingAssignIds]);
  // The tile being dragged, for the seats' live qualification check.
  const dragMember = draggingMember ?? (draggingExternal?.userId ? memberById.get(draggingExternal.userId) ?? null : null);
  const isDragActive = !!draggingMember || !!draggingEntry || !!draggingExternal;

  // ── Render ────────────────────────────────────────────────────────────────
  return (
    <SickIdsContext.Provider value={sickIds ?? EMPTY_IDS}>
    <EditQualsContext.Provider value={canEdit ? setQualsFor : null}>
    <CanteenContext.Provider value={{ byUser: canteen.byUser, toggle: canteen.toggle, canEdit }}>
    <DndContext sensors={sensors} collisionDetection={dropUnderPointer} onDragStart={handleDragStart} onDragEnd={handleDragEnd}>
      {/* Tap-to-assign banner — appears when a roster member has been tapped
          on mobile.  Sticks to the top of the viewport so the WC can scroll
          to the appliance card and tap a slot to drop them in.  Tapping
          Cancel clears the selection. */}
      {canEdit && tapSelectedMember && (
        <div className="sticky top-16 z-20 md:top-20 mx-auto max-w-sm mb-3">
          <div className="flex items-center gap-3 rounded-full bg-brand text-brand-foreground shadow-lg px-4 py-2.5">
            <div className="h-7 w-7 rounded-full bg-white/20 flex items-center justify-center text-[11px] font-bold shrink-0">
              {initials(tapSelectedMember.name)}
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-xs font-semibold truncate">{tapSelectedMember.name}</p>
              <p className="text-[10px] opacity-80">Tap an empty slot to place</p>
            </div>
            <button
              type="button"
              onClick={() => setTapSelectedId(null)}
              className="shrink-0 h-7 px-3 rounded-full bg-white/10 hover:bg-white/20 text-xs font-medium"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      <div className="space-y-5">

        {/* ── Which board: ‹ shift › Now · watch · copy · auto-crew ────────── */}
        <ShiftNavigator
          watch={watch}
          onWatch={v => {
            const d = getSmartDefaults(v);
            setWatch(v); setShiftDate(d.shiftDate); setShiftType(d.shiftType); setActiveSlotId(null); setTapSelectedId(null);
          }}
          canChangeWatch={canEdit}
          date={shiftDate}
          type={shiftType}
          onChange={(d, t) => { setShiftDate(d); setShiftType(t); setActiveSlotId(null); setTapSelectedId(null); }}
          isNow={(() => { const d = getNowShift(watch); return d.shiftDate === shiftDate && d.shiftType === shiftType; })()}
          onNow={() => { const d = getNowShift(watch); setShiftDate(d.shiftDate); setShiftType(d.shiftType); setTapSelectedId(null); }}
          canEdit={canEdit}
          onCopy={() => (entries.length > 0 ? setCopyAsk(true) : copyMut.mutate())}
          copyPending={copyMut.isPending}
          onAutoCrew={() => setAutoOpen(true)}
          openSeats={plan.picks.length}
        />

        {/* Towards the end of a shift (midnight on nights, 16:00 on days) the
            page opens on the NEXT shift's board. Say so, and keep the shift
            on duty one tap away. */}
        {(() => {
          const opening = crewingBoardShiftFor(watch);
          const running = opening?.running;
          if (!running) return null;
          const tonight = running.shiftType.includes("Night");
          const strip = "flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-border bg-muted/50 px-3.5 py-2.5 text-sm print:hidden";
          if (opening.shiftDate === shiftDate && opening.shiftType === shiftType) {
            return (
              <div role="status" className={strip}>
                <span className="min-w-0 flex-1">
                  <span className="font-semibold">This is your next shift's board.</span>{" "}
                  <span className="text-muted-foreground">{tonight ? "Tonight's" : "Today's"} {running.shiftType} is still on duty.</span>
                </span>
                <Button variant="outline" size="sm" className="h-9" onClick={() => { setShiftDate(running.shiftDate); setShiftType(running.shiftType); setActiveSlotId(null); }}>
                  {tonight ? "Tonight's board" : "Today's board"}
                </Button>
              </div>
            );
          }
          // On the shift still on duty (from Home, or the button above): the
          // next shift's board is one tap back.
          if (running.shiftDate !== shiftDate || running.shiftType !== shiftType) return null;
          return (
            <div role="status" className={strip}>
              <span className="min-w-0 flex-1">
                <span className="font-semibold">{tonight ? "Tonight's" : "Today's"} board.</span>{" "}
                <span className="text-muted-foreground">Next shift: {opening.shiftType}, {format(parseISO(opening.shiftDate), "EEE d MMM")}.</span>
              </span>
              <Button variant="outline" size="sm" className="h-9" onClick={() => { setShiftDate(opening.shiftDate); setShiftType(opening.shiftType); setActiveSlotId(null); }}>
                Next shift's board
              </Button>
            </div>
          );
        })()}

        {/* ── Your seat (firefighters) ─────────────────────────────────────── */}
        {seatLine && <MySeatStrip line={seatLine} />}

        {/* ── Ready to ride? ───────────────────────────────────────────────── */}
        {!crewingLoading && (() => {
          const pumps = (["b10p1", "b10p2"] as const).map(a => {
            const slots = APPLIANCE_SLOTS[a];
            const req = slots.filter(sl => sl.required).length;
            const filled = slots.filter((sl, i) => sl.required && slotEntryMap.get(`slot-${a}-${i}`)).length;
            return { a, req, filled };
          });
          const toFill = pumps.reduce((n, p) => n + (p.req - p.filled), 0);
          const sickOnBoard = entries.filter(e => e.user_id && (sickIds ?? EMPTY_IDS).has(e.user_id)).length;
          return (
            <div className="flex flex-wrap items-center gap-2 text-sm">
              {pumps.map(p => {
                const done = p.filled >= p.req;
                return (
                  <span
                    key={p.a}
                    className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 font-medium ${
                      done ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300"
                      : canEdit && p.filled > 0 ? "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300"
                      : "bg-muted text-muted-foreground"
                    }`}
                  >
                    {done ? <CheckCircle2 className="h-3.5 w-3.5" /> : <Truck className="h-3.5 w-3.5" />}
                    <span className="font-mono text-xs">{p.a.toUpperCase()}</span>
                    <span className="font-mono text-xs tabular-nums">{p.filled}/{p.req}</span>
                  </span>
                );
              })}
              {canEdit ? (
                <span className="text-muted-foreground">
                  {toFill === 0 ? "Both pumps crewed" : `${toFill} seat${toFill === 1 ? "" : "s"} to fill`}
                  {plan.unfilled.some(u => u.required) && toFill > 0 && " · not enough qualified crew free — use External / CoS"}
                </span>
              ) : toFill === 0 && (
                <span className="text-muted-foreground">Both pumps crewed</span>
              )}
              {canEdit && sickOnBoard > 0 && (
                <span className="inline-flex items-center gap-1 font-medium text-red-600 dark:text-red-400">
                  <AlertTriangle className="h-3.5 w-3.5" /> {sickOnBoard} on the board off sick
                </span>
              )}
            </div>
          );
        })()}

        {/* ── Loading ───────────────────────────────────────────────────────── */}
        {crewingLoading ? (
          <div className="grid gap-4 md:grid-cols-2">
            {[...Array(2)].map((_, i) => (
              <Card key={i} className="gap-0 py-0">
                <CardHeader className="px-4 pt-4 pb-2"><Skeleton className="h-5 w-40" /></CardHeader>
                <CardContent className="space-y-3 px-4 pb-4">
                  {[...Array(5)].map((_, j) => <Skeleton key={j} className="h-9 w-full" />)}
                </CardContent>
              </Card>
            ))}
          </div>
        ) : (
          /* ── Main grid: Appliances | Roster (the roster is for crewing —
                managers only; a firefighter's "Available" would be wrong, as
                they can't see who else is off) ──────────────────────────── */
          <div className={canEdit ? "grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_230px] lg:grid-cols-[minmax(0,1fr)_260px] gap-4 lg:gap-5 [&>*]:min-w-0" : ""}>

            {/* Left column: appliance cards */}
            <div className="space-y-4">
              <ApplianceSlotsCard
                appliance="b10p1"
                entries={b10p1}
                roster={boardMembers}
                canEdit={canEdit}
                activeSlotId={activeSlotId}
                isDragActive={isDragActive}
                draggingMember={dragMember}
                addPending={addMut.isPending}
                onActivateSlot={handleSlotActivate}
                onDeactivateSlot={() => setActiveSlotId(null)}
                onSlotAssign={handleSlotAssign}
                onRemove={id => removeMut.mutate(id)}
                planBySlot={planBySlot}
                me={me}
              />
              <ApplianceSlotsCard
                appliance="b10p2"
                entries={b10p2}
                roster={boardMembers}
                canEdit={canEdit}
                activeSlotId={activeSlotId}
                isDragActive={isDragActive}
                draggingMember={dragMember}
                addPending={addMut.isPending}
                onActivateSlot={handleSlotActivate}
                onDeactivateSlot={() => setActiveSlotId(null)}
                onSlotAssign={handleSlotAssign}
                onRemove={id => removeMut.mutate(id)}
                planBySlot={planBySlot}
                me={me}
              />
              <CanteenCard canteen={canteen} offDuty={offDuty} canEdit={canEdit} onOpenRota={onOpenCanteenRota} />
              <DetachedCard
                entries={detached}
                roster={roster}
                canEdit={canEdit}
                showPicker={showDetached}
                isPending={addMut.isPending}
                isDragActive={isDragActive}
                allAssignedIds={allAssignedIds}
                onShowPicker={() => { setShowDetached(true); setActiveSlotId(null); }}
                onHidePicker={() => setShowDetached(false)}
                onAssign={(uid, ext) => {
                  // Someone from the watch: ask where they're going, so the
                  // detachment is recorded (as dragging them here does).
                  const member = uid ? roster.find(m => m.id === uid) : undefined;
                  if (member) { setShowDetached(false); setPendingDetach({ member }); return; }
                  addMut.mutate({ watch, shift_date: shiftDate, shift_type: shiftType, appliance: "detached", crew_role: "detached", user_id: uid, external_name: ext, is_change_of_shift: !!ext });
                }}
                onRemove={id => removeMut.mutate(id)}
                me={me}
              />
            </div>

            {/* Right column: the roster, beside the pumps from tablet width up (stays in view) */}
            {canEdit && <div>
              <RosterPanel
                roster={roster}
                assignedByUserId={assignedByUserId}
                pendingAssignIds={pendingAssignIds}
                absentIds={absentIds}
                adjustmentByUserId={adjustmentByUserId}
                h4hCovers={h4hCovers}
                inboundCovers={inboundCovers}
                isLoading={rosterLoading}
                watch={watch}
                canEdit={canEdit}
                pendingExternal={pendingExternal}
                onDismissPending={dismissExternal}
                onExternalClick={() => setShowExtDialog(true)}
                tapSelectedId={tapSelectedId}
                placedNames={placedNames}
                onTapMember={setTapSelectedId}
                memberById={memberById}
                extPlacedOn={extPlacedOn}
              />
            </div>}
          </div>
        )}
      </div>

      {/* ── Drag overlay — ghost tile that follows the cursor ────────────── */}
      <DragOverlay dropAnimation={null} modifiers={[followFinger]}>
        {draggingMember && <TileCard member={draggingMember} isOverlay />}
        {draggingEntry  && <SlotDragOverlay entry={draggingEntry} />}
        {draggingExternal && <ExternalDragGhost ext={draggingExternal} />}
      </DragOverlay>

      {/* ── Choose someone for a seat ──────────────────────────────────── */}
      {activeSlotId && (() => {
        const [, appl, idx] = activeSlotId.split("-");
        const slot = APPLIANCE_SLOTS[appl as "b10p1" | "b10p2"]?.[Number(idx)];
        if (!slot) return null;
        return (
          <PersonPicker
            open
            title={`${appl.toUpperCase()} · ${slot.label.replace(" (Optional)", "")}`}
            role={slot.role as SeatRole}
            roster={boardMembers}
            notes={extraNotes}
            externals={unplacedExtNames}
            unavailable={unavailable}
            suggestedId={planBySlot.get(activeSlotId)?.id}
            busy={addMut.isPending}
            onPick={uid => handleSlotAssign(activeSlotId, uid, undefined, slot.role)}
            onExternal={name => handleSlotAssign(activeSlotId, undefined, name, slot.role)}
            onClose={() => setActiveSlotId(null)}
          />
        );
      })()}

      {/* ── Auto-crew review ───────────────────────────────────────────── */}
      <AutoCrewDialog
        open={autoOpen}
        plan={plan}
        busy={autoBusy}
        onApply={applyAutoCrew}
        onClose={() => setAutoOpen(false)}
      />

      {/* ── External / CoS dialog ──────────────────────────────────────── */}
      <ExternalDialog
        open={showExtDialog}
        onClose={() => setShowExtDialog(false)}
        onAdd={handleExternalAdd}
        currentWatch={watch}
      />

      {/* ── Copy last: confirm before replacing a board with people on it ── */}
      <AlertDialog open={copyAsk} onOpenChange={setCopyAsk}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Replace this board?</AlertDialogTitle>
            <AlertDialogDescription>
              This takes off the {entries.length === 1 ? "1 person" : `${entries.length} people`} on
              this board and puts in the crew from the last {shiftType} shift.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep this board</AlertDialogCancel>
            <AlertDialogAction onClick={() => copyMut.mutate()}>Replace it</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* ── Detachment modal — a tile dropped on the detached zone, or a name picked from "Add" ── */}
      <DetachmentModal
        open={!!pendingDetach}
        name={
          pendingDetach?.member?.name ??
          pendingDetach?.entry?.user_name ??
          pendingDetach?.entry?.external_name ??
          "Unknown"
        }
        shiftDate={shiftDate}
        isPending={detachMut.isPending}
        onConfirm={(toStation, reason, notes) => {
          const member = pendingDetach?.member;
          const entry  = pendingDetach?.entry;
          detachMut.mutate({
            firefighterId:   member?.id ?? entry?.user_id ?? "",
            firefighterName: member?.name ?? entry?.user_name ?? entry?.external_name ?? "Unknown",
            toStation,
            reason,
            notes,
            userId:       member?.id ?? entry?.user_id       ?? undefined,
            externalName: entry?.external_name               ?? undefined,
          });
        }}
        onCancel={() => setPendingDetach(null)}
      />
      <QuickQualsDialog target={qualsFor} onClose={() => setQualsFor(null)} />
    </DndContext>
    </CanteenContext.Provider>
    </EditQualsContext.Provider>
    </SickIdsContext.Provider>
  );
}
