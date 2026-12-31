export type TaskStatus = "NotStarted" | "InProgress" | "Blocked" | "Done" | string;
export type TaskPriority = "Low" | "Med" | "High";
export type TaskCategory = "Training" | "Inspection" | "HFSV" | "Admin" | "Other";

export interface ChecklistItem {
  label: string;
  done: boolean;
  /**
   * A web address the line's wording opens (John, 25 Nov 2026: "the tick
   * part to be left tickable but the text to be linkable"). http/https only.
   */
  url?: string;
  /** Who ticked it and when — stamped by the server, never by the client. */
  done_by?: string;
  done_by_name?: string;
  done_at?: string;
}

/** One line of a card's list pressed: its wording, and whether it's ticked now. */
export interface ChecklistTick {
  label: string;
  done: boolean;
}

export interface Task {
  id: number;
  title: string;
  description?: string;
  category: TaskCategory;
  assigned_to_user_id?: string;
  /** Who set the task. */
  assigned_by?: string;
  /** Made by the person who has it, for themselves: nobody else sees it (lib/taskPrivacy.ts). */
  only_me?: boolean;
  watch_unit?: string;
  status: TaskStatus;
  priority: TaskPriority;
  due_at?: Date;
  checklist?: ChecklistItem[];
  attachments?: string[];
  tags?: string[];
  rrule?: string;
  position?: number;
  completed_at?: Date;
  /** Who moved it to Done. */
  completed_by?: string;
  cover_colour?: string;
  source_type?: string;
  source_id?: number;
  calendar_event_id?: number;
  /** A station check: the card in Routines, on Watch references or among the other checks it was made from. */
  template_id?: number;
  /** That card's slot in Routines, e.g. 'MO-day', 'every', or 'quarter' / 'quarter-blue' for one done on a watch's last tour of the quarter. */
  routine_slot?: string;
  /** Which weeks it comes round ('weekly', 'first'…). */
  routine_rule?: string;
  /** A reference duty card: which reference (1–5, or 0 for the quarterly report to the SC) and how often. */
  reference_no?: number;
  reference_cadence?: string;
  created_at: Date;
  updated_at: Date;
}

export interface TaskColumn {
  id: number;
  name: string;
  status_key: string;
  color: string;
  position: number;
  created_at: Date;
}

export interface TaskTemplate {
  id: number;
  name: string;
  description?: string;
  title_template: string;
  task_description?: string;
  category: TaskCategory;
  priority: TaskPriority;
  checklist?: ChecklistItem[];
  rrule: string;
  /** "Every shift": a card for the day and night shift of each day the rule fires. */
  per_shift: boolean;
  /** Every-shift templates limited to the day or the night shift. */
  shift_only?: "day" | "night" | null;
  /**
   * A card in Routines: 'every', a weekday + shift such as 'MO-day', or, for a
   * quarterly one done on a watch's last tour of the quarter, 'quarter' (every
   * watch) or 'quarter-blue' (that watch).
   */
  routine_slot?: string | null;
  /** Which weeks a routine card comes round: 'weekly' | 'first' | 'last' | 'quarter-last'. */
  routine_rule?: string | null;
  /** Header: null = automatic (day + how often); a colour id, image URL or uploaded picture. */
  cover?: string | null;
  routine_position?: number;
  /** Links put on every card it makes ("Name\nhttps://…" or just the address), as a card's own links. */
  card_links?: string[];
  /** A reference duty card (1–5), or the quarterly report to the SC (0) — made by the reference rota, not shown under Other checks. */
  reference_no?: number | null;
  /** …and how often it's done: 'monthly' | 'quarterly' | 'annual'. */
  reference_cadence?: string | null;
  /** On the office's list (the Watch and Crew Commanders do it), not the crew's. */
  for_office: boolean;
  is_active: boolean;
  created_by: string;
  created_at: Date;
  updated_at: Date;
}

export interface CreateTaskRequest {
  title: string;
  description?: string;
  category: TaskCategory;
  assigned_to?: string;
  assigned_by: string;
  watch_unit?: string;
  priority?: TaskPriority;
  due_date?: Date;
  checklist?: ChecklistItem[];
  attachments?: string[];
  rrule?: string;
  tags?: string[];
  position?: number;
  status?: TaskStatus;
  source_type?: string;
  source_id?: number;
  calendar_event_id?: number;
}

export interface UpdateTaskRequest {
  title?: string;
  description?: string;
  category?: TaskCategory;
  assigned_to?: string;
  watch_unit?: string;
  status?: TaskStatus;
  priority?: TaskPriority;
  due_date?: Date;
  checklist?: ChecklistItem[];
  /** The list's wording was changed, not its ticks: those stay as they are on the server, whatever this screen had. */
  keep_ticks?: boolean;
  /**
   * Only the lines pressed. They go on the card's list as it is now, so two
   * people ticking the same list both count, and the card moves as that list
   * says (to Done with the last one) unless a status is sent too.
   */
  ticks?: ChecklistTick[];
  attachments?: string[];
  rrule?: string;
  tags?: string[];
  cover_colour?: string;
  position?: number;
}
