import { ArrowLeftRight, CalendarDays, Clock, GraduationCap, RefreshCw, Sun, Timer, type LucideIcon } from "lucide-react";
import type { shift_adjustments } from "@/client";

export type ShiftType = shift_adjustments.ShiftAdjustmentType;

// web-design-palette: each kind of booking keeps its calendar colour, on its icon only
/** Every kind of shift booking: its name, its icon and what it means. */
export const SHIFT_TYPES: Record<ShiftType, { label: string; icon: LucideIcon; tile: string; about: string }> = {
  flexi:         { label: "Flexi Day",     icon: CalendarDays,   tile: "bg-amber-500/10 text-amber-700 dark:text-amber-400",       about: "Not available for the shift that day." },
  training:      { label: "Training",      icon: GraduationCap,  tile: "bg-blue-500/10 text-blue-700 dark:text-blue-400",          about: "Away on a course that day." },
  h4h:           { label: "Head for Head", icon: ArrowLeftRight, tile: "bg-purple-500/10 text-purple-700 dark:text-purple-400",    about: "Someone from another watch works the shift." },
  toil:          { label: "TOIL",          icon: Clock,          tile: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400", about: "A shift off, or 4 hours or more of one, using TOIL hours." },
  flexi_payback: { label: "Flexi Payback", icon: RefreshCw,      tile: "bg-teal-500/10 text-teal-700 dark:text-teal-400",          about: "Covering a shift on another watch to pay back a Flexi Day." },
  orange_day:    { label: "Orange Day",    icon: Sun,            tile: "bg-orange-500/10 text-orange-700 dark:text-orange-400",    about: "An extra day or night shift with the watch on duty." },
  overtime:      { label: "Overtime",      icon: Timer,          tile: "bg-sky-500/10 text-sky-700 dark:text-sky-400",             about: "Extra hours worked, a whole shift or part of one." },
};
