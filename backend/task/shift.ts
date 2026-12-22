import { api, APIError, Query } from "encore.dev/api";
import db from "../db";
import { CHECKS_LEAD_MS, cardPreview, comesUpAt, ensureStationChecks, loadCheckTemplates, planStationChecks } from "../lib/stationChecks";
import { referenceCardPlans } from "../lib/referenceRota";
import { sendBackToWorkReminders } from "../lib/backToWork";
import { addDaysIso, shiftSlot, slotAt, slotForWatch, ukParts, watchForSlot, type SlotType } from "../lib/shiftRota";
import type { Task } from "./types";

// The shift board (Oct 2026): everything the watch on duty should see this
// shift — station checks (from templates), "needs doing" handover lines from
// earlier shifts, the watch's own tasks due by the end of the shift
// (unfinished ones from earlier shifts roll on by themselves) and the
// calendar's tasks for the day. Done shows only this shift's work.

interface ShiftBoardRequest {
  /** A watch's own board (its current or next shift). Default: the watch on duty now. */
  watch?: Query<string>;
}

export interface ShiftInfo {
  watch: string | null;
  /** The date the shift started (a night belongs to the day it began). */
  date: string;
  type: "day" | "night";
  /** Rota label, e.g. "2nd Night". */
  label: string;
  start: Date;
  end: Date;
  /** False when showing a watch's next shift while another watch is on. */
  on_duty: boolean;
}

export interface ShiftTask extends Task {
  kind: "check" | "handover" | "watch" | "calendar";
  /** Handover lines: who handed it over, e.g. "Blue Watch · Night 25 Oct". */
  handover_from?: string;
  /** Station checks: shift | routine | daily | weekly | fortnightly | monthly | quarterly | repeat. */
  check_freq?: string;
  /** Weekly routine cards: their planner slot, e.g. 'MO-day' or 'every'. */
  routine_slot?: string;
  /** Which weeks a routine card comes round — for its header ('weekly', 'first'…). */
  routine_rule?: string;
  /** A reference duty card: which reference (1–5, or 0 for the quarterly report to the SC) and how often. */
  reference_no?: number;
  reference_cadence?: string;
  /** The first day of the month / quarter / year a reference card is for. */
  reference_period?: string;
  /** A reference / all-watches card's link, e.g. the shared spreadsheet. */
  link_url?: string;
  completed_by_name?: string;
}

export interface ShiftBoardResponse {
  shift: ShiftInfo;
  /** Watch on duty right now. */
  on_duty_watch: string | null;
  tasks: ShiftTask[];
}

function checkFreq(perShift: boolean | null, rrule: string | null, routineSlot?: string | null): string {
  if (routineSlot && routineSlot !== "every") return "routine";
  if (perShift) return "shift";
  const freq = rrule?.match(/FREQ=([A-Z]+)/)?.[1];
  const interval = parseInt(rrule?.match(/INTERVAL=(\d+)/)?.[1] ?? "1") || 1;
  if (freq === "DAILY") return "daily";
  if (freq === "WEEKLY") return interval === 2 ? "fortnightly" : "weekly";
  if (freq === "MONTHLY") return interval === 3 ? "quarterly" : "monthly";
  if (freq === "YEARLY") return "annual";
  return "repeat";
}

export const shiftBoard = api<ShiftBoardRequest, ShiftBoardResponse>(
  { auth: true, expose: true, method: "GET", path: "/api/tasks/shift" },
  async (req) => {
    // Make sure this shift's station checks exist (the hourly job also does).
    await ensureStationChecks().catch(() => undefined);
    // Back to work reminders for anyone whose first shift back has started.
    await sendBackToWorkReminders().catch(() => 0);

    const now = new Date();
    const current = slotAt(now);
    const onDuty = watchForSlot(current);

    let shift: ShiftInfo = {
      watch: onDuty?.watch ?? null, date: current.date, type: current.type,
      label: onDuty?.label ?? (current.type === "day" ? "Day shift" : "Night shift"),
      start: current.start, end: current.end, on_duty: true,
    };
    const asked = req.watch?.trim();
    if (asked && asked.toLowerCase() !== (onDuty?.watch ?? "").toLowerCase()) {
      const s = slotForWatch(asked, now);
      if (s) {
        const watch = asked[0].toUpperCase() + asked.slice(1).toLowerCase();
        shift = { watch, date: s.date, type: s.type, label: s.label, start: s.start, end: s.end, on_duty: s.onDuty };
      }
    }

    const rows = await db.rawQueryAll<any>(
      `SELECT t.*, u.name AS completed_by_name, tt.per_shift, tt.rrule AS template_rrule, tt.routine_slot, tt.routine_rule, tt.reference_no, tt.reference_cadence, tt.link_url,
              i.generated_for_date AS instance_date, ho.watch AS ho_watch, ho.shift_type AS ho_type, ho.shift_date AS ho_date
       FROM tasks t
       LEFT JOIN task_template_instances i ON i.task_id = t.id
       LEFT JOIN task_templates tt ON tt.id = i.template_id
       LEFT JOIN users u ON u.id = t.completed_by
       LEFT JOIN handover_items hi ON hi.task_id = t.id
       LEFT JOIN handovers ho ON ho.id = hi.handover_id
       WHERE (
         -- The station's checks and handover lines: on the board of the watch on
         -- duty, and of the watch coming on once its shift is near (its checks
         -- are made ahead). A card shows from its shift's start (available_at),
         -- so the next shift's checks aren't on the watch going off's board (not
         -- even once ticked off early), and a check due by the start isn't on
         -- the board of the watch coming on.
         ($1::boolean AND t.source_type IN ('template', 'handover') AND t.watch_unit IS NULL AND (
            (t.status NOT IN ('Done', 'Missed') AND COALESCE(t.available_at, t.created_at) < $3
               AND (t.source_type <> 'template' OR t.due_at IS NULL OR t.due_at > $2))
            OR (t.status = 'Done' AND COALESCE(t.available_at, t.created_at) < $3
               AND (t.completed_at >= $2 OR t.available_at >= $2))))
         OR
         ($4::text IS NOT NULL AND LOWER(t.watch_unit) = LOWER($4::text) AND t.source_type IS DISTINCT FROM 'template' AND t.source_type IS DISTINCT FROM 'handover' AND (
            (t.status NOT IN ('Done', 'Missed') AND (t.due_at IS NULL OR t.due_at < $3))
            OR (t.status = 'Done' AND t.completed_at >= $2)))
         OR
         -- A task given to one of this watch's people from another watch's board
         -- shows on theirs too (John, Nov 2026).
         ($4::text IS NOT NULL AND t.assigned_to_user_id IS NOT NULL
            AND LOWER(COALESCE(t.watch_unit, '')) <> LOWER($4::text)
            AND t.source_type IS DISTINCT FROM 'template' AND t.source_type IS DISTINCT FROM 'handover'
            AND EXISTS (SELECT 1 FROM users au WHERE au.id = t.assigned_to_user_id AND LOWER(au.watch_unit) = LOWER($4::text))
            AND (
              (t.status NOT IN ('Done', 'Missed') AND (t.due_at IS NULL OR t.due_at < $3))
              OR (t.status = 'Done' AND t.completed_at >= $2)))
         OR
         -- A routine card stays with the watch it came round for, on every shift
         -- of theirs, until they've done it or its time is up (lib/stationChecks).
         ($4::text IS NOT NULL AND t.source_type = 'template' AND LOWER(t.watch_unit) = LOWER($4::text) AND (
            (t.status NOT IN ('Done', 'Missed') AND COALESCE(t.available_at, t.created_at) < $3)
            OR (t.status = 'Done' AND COALESCE(t.available_at, t.created_at) < $3
               AND (t.completed_at >= $2 OR t.available_at >= $2))))
       )
       ORDER BY t.position ASC, t.created_at ASC`,
      // A watch's next shift shows the station's checks once it's near.
      shift.on_duty || new Date(shift.start).getTime() - now.getTime() <= CHECKS_LEAD_MS,
      shift.start, shift.end, shift.watch
    );

    const tasks: ShiftTask[] = rows.map((t) => {
      const { per_shift, template_rrule, routine_slot, routine_rule, reference_no, reference_cadence, link_url, instance_date, ho_watch, ho_type, ho_date, ...rest } = t;
      const kind: ShiftTask["kind"] =
        t.source_type === "template" ? "check"
        : t.source_type === "handover" ? "handover"
        : t.source_type === "station_event" || t.calendar_event_id ? "calendar" : "watch";
      const hoDate = ho_date ? new Date(ho_date instanceof Date ? ho_date.toISOString().slice(0, 10) + "T12:00:00Z" : String(ho_date).slice(0, 10) + "T12:00:00Z") : null;
      return {
        ...rest,
        checklist: typeof t.checklist === "string" ? JSON.parse(t.checklist) : t.checklist,
        attachments: Array.isArray(t.attachments) ? t.attachments : (t.attachments ?? undefined),
        tags: Array.isArray(t.tags) ? t.tags : (t.tags ?? undefined),
        completed_by_name: t.completed_by_name ?? undefined,
        kind,
        check_freq: kind === "check" ? checkFreq(per_shift, template_rrule ?? t.rrule, routine_slot) : undefined,
        routine_slot: kind === "check" ? (routine_slot ?? undefined) : undefined,
        routine_rule: kind === "check" && routine_slot ? (routine_rule ?? "weekly") : undefined,
        reference_no: kind === "check" ? (reference_no ?? undefined) : undefined,
        reference_cadence: kind === "check" ? (reference_cadence ?? undefined) : undefined,
        reference_period: kind === "check" && reference_no != null && instance_date
          ? (instance_date instanceof Date ? instance_date.toISOString() : String(instance_date)).slice(0, 10)
          : undefined,
        link_url: kind === "check" ? (link_url ?? undefined) : undefined,
        handover_from: kind === "handover" && ho_watch
          ? `${ho_watch} Watch · ${ho_type} ${hoDate ? hoDate.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "Europe/London" }) : ""}`.trim()
          : undefined,
      };
    });

    return { shift, on_duty_watch: onDuty?.watch ?? null, tasks };
  }
);

// ─── Any shift, looked at ahead or back ──────────────────────────────────────
// John, Dec 2026: "I need a way to scroll through each shift to see what we
// have that day." The Tasks page's shift strip asks for one shift at a time:
// the checks, routine and reference cards it brings (made ones with how they
// went; ones still to come worked out from the templates) and the watch's
// own tasks on its board. The page adds the calendar's events itself.

interface ShiftPlanRequest {
  /** The day the shift starts, YYYY-MM-DD (a night belongs to the day it began). */
  date: Query<string>;
  /** "day" or "night". */
  type: Query<string>;
}

export interface PlanItem {
  kind: "check" | "routine" | "reference" | "watch";
  title: string;
  /** NotStarted / InProgress / Done / Missed (or a board column) for a card that's been made; "Coming" for one still to come up. */
  status: string;
  task_id?: number | null;
  /** Checks: shift | daily | weekly | fortnightly | monthly | quarterly | annual | repeat | routine. */
  check_freq?: string;
  due_at?: Date | null;
  /** Routine and reference cards: the watch whose card it is. */
  watch?: string | null;
  assigned_to_name?: string | null;
  completed_by_name?: string | null;
  /** A watch task due before this shift starts, still to do. */
  carried?: boolean;
  /** The card, for one that's been made (opens it). */
  task?: Task | null;
  /** For a card still to come: what it will hold and when it comes up, so it can be opened before then. */
  preview?: PlanPreview | null;
}

/** What a card still to come will hold, from its template (lib/stationChecks cardPreview). */
export interface PlanPreview {
  /** When it comes up on the board, ready to tick off. */
  comes_up_at: Date;
  description: string | null;
  checklist: PreviewLine[];
  /** The card's links: the address, or a name and the address on two lines. */
  links: string[];
}

export interface PreviewLine {
  label: string;
  /** A web address the line's wording opens. */
  url?: string;
}

export interface ShiftPlanResponse {
  shift: ShiftInfo;
  /** past: it's over; now: it's on; ahead: still to come. */
  when: "past" | "now" | "ahead";
  items: PlanItem[];
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export const shiftPlan = api<ShiftPlanRequest, ShiftPlanResponse>(
  { auth: true, expose: true, method: "GET", path: "/api/tasks/shift-plan" },
  async (req) => {
    const date = String(req.date ?? "");
    const type = req.type === "night" ? "night" : req.type === "day" ? "day" : null;
    if (!ISO_DATE.test(date) || !type) throw APIError.invalidArgument("Give the shift's date (YYYY-MM-DD) and day or night.");
    const today = ukParts(new Date()).date;
    if (date < addDaysIso(today, -62) || date > addDaysIso(today, 92)) {
      throw APIError.invalidArgument("Shifts can be looked at up to two months back and three months ahead.");
    }

    const now = new Date();
    const slot = shiftSlot(date, type);
    const onDuty = watchForSlot(slot);
    const when: ShiftPlanResponse["when"] = now >= slot.end ? "past" : now >= slot.start ? "now" : "ahead";
    const shift: ShiftInfo = {
      watch: onDuty?.watch ?? null, date, type,
      label: onDuty?.label ?? (type === "day" ? "Day shift" : "Night shift"),
      start: slot.start, end: slot.end, on_duty: when === "now",
    };

    // Cards made for this shift (a once-a-day card is on both of the day's shifts).
    const made = await db.rawQueryAll<{
      id: number; title: string; status: string; due_at: Date | null; watch_unit: string | null; tags: string[] | null;
      completed_by_name: string | null; assigned_to_name: string | null; template_id: number; generated_for_shift: string;
      per_shift: boolean | null; rrule: string | null; routine_slot: string | null;
    }>(
      `SELECT t.id::int AS id, t.title, t.status, t.due_at, t.watch_unit, t.tags, cu.name AS completed_by_name, au.name AS assigned_to_name,
              i.template_id::int AS template_id, i.generated_for_shift, tt.per_shift, COALESCE(tt.rrule, t.rrule) AS rrule, tt.routine_slot
       FROM task_template_instances i
       JOIN tasks t ON t.id = i.task_id
       LEFT JOIN task_templates tt ON tt.id = i.template_id
       LEFT JOIN users cu ON cu.id = t.completed_by
       LEFT JOIN users au ON au.id = t.assigned_to_user_id
       WHERE i.generated_for_date = $1 AND i.generated_for_shift IN ($2, '')
       ORDER BY t.position ASC, t.id ASC`,
      date, type
    );
    const items: PlanItem[] = made.map((r) => {
      const routine = !!r.routine_slot && r.routine_slot !== "every";
      return {
        kind: routine ? "routine" : "check",
        title: r.title, status: r.status, task_id: r.id,
        check_freq: checkFreq(r.per_shift, r.rrule, r.routine_slot),
        due_at: r.due_at, watch: routine ? r.watch_unit : null,
        assigned_to_name: r.assigned_to_name, completed_by_name: r.completed_by_name,
      };
    });

    // Still to come: what the templates will make for it.
    const templates = await loadCheckTemplates();
    if (when !== "past") {
      const have = new Set(made.map((r) => `${r.template_id}|${r.generated_for_shift}`));
      for (const p of planStationChecks(templates, slot)) {
        if (have.has(`${p.template.id}|${p.shiftKey}`)) continue;
        const routine = !!p.template.routine_slot && p.template.routine_slot !== "every";
        items.push({
          kind: routine ? "routine" : "check", title: p.title, status: "Coming",
          check_freq: checkFreq(p.template.per_shift, p.template.rrule, p.template.routine_slot),
          due_at: p.due, watch: p.owner,
          preview: cardPreview(p.template, comesUpAt(slot.date, p.shiftKey)),
        });
      }
    }

    // Reference cards come up on the 1st Day of the holding watch's last tour of the period.
    if (type === "day") {
      for (const t of templates) {
        if (t.reference_no === null) continue;
        const cadence = t.reference_cadence ?? "";
        for (const plan of referenceCardPlans(t.reference_no, cadence, date)) {
          if (plan.tourStart !== date) continue;
          const key = t.reference_no === 0 ? `ref-${plan.watch.toLowerCase()}` : "ref";
          const card = await db.rawQueryRow<{ id: number; status: string; completed_by_name: string | null; assigned_to_name: string | null }>(
            `SELECT t.id::int AS id, t.status, cu.name AS completed_by_name, au.name AS assigned_to_name
             FROM task_template_instances i JOIN tasks t ON t.id = i.task_id
             LEFT JOIN users cu ON cu.id = t.completed_by
             LEFT JOIN users au ON au.id = t.assigned_to_user_id
             WHERE i.template_id = $1 AND i.generated_for_date = $2 AND i.generated_for_shift = $3`,
            t.id, plan.period.start, key
          );
          if (!card && when === "past") continue;
          items.push({
            kind: "reference", title: t.title_template, status: card?.status ?? "Coming", task_id: card?.id ?? null,
            check_freq: cadence, due_at: plan.due, watch: plan.watch,
            assigned_to_name: card?.assigned_to_name ?? null, completed_by_name: card?.completed_by_name ?? null,
            // Made on the 1st Day of the tour, with the day's checks.
            preview: card ? null : cardPreview(t, comesUpAt(date, "day")),
          });
        }
      }
    }

    // The watch's own tasks: what's on its board that shift — due by its end
    // (earlier ones carried) — or, once it's over, what was done on it.
    if (onDuty) {
      type Row = { id: number; title: string; status: string; due_at: Date | null; completed_by_name: string | null; assigned_to_name: string | null };
      const cols = `t.id::int AS id, t.title, t.status, t.due_at, cu.name AS completed_by_name, au.name AS assigned_to_name
        FROM tasks t LEFT JOIN users cu ON cu.id = t.completed_by LEFT JOIN users au ON au.id = t.assigned_to_user_id
        WHERE LOWER(t.watch_unit) = LOWER($1) AND t.source_type IS DISTINCT FROM 'template' AND t.source_type IS DISTINCT FROM 'handover'`;
      const tasks = when === "past"
        ? await db.rawQueryAll<Row>(
            `SELECT ${cols} AND t.status = 'Done' AND t.completed_at >= $2 AND t.completed_at < $3 ORDER BY t.completed_at LIMIT 100`,
            onDuty.watch, slot.start, slot.end
          )
        : await db.rawQueryAll<Row>(
            `SELECT ${cols} AND t.status NOT IN ('Done', 'Missed') AND t.due_at IS NOT NULL AND t.due_at < $2 ORDER BY t.due_at, t.id LIMIT 100`,
            onDuty.watch, slot.end
          );
      for (const t of tasks) {
        items.push({
          kind: "watch", title: t.title, status: t.status, task_id: t.id, due_at: t.due_at,
          assigned_to_name: t.assigned_to_name, completed_by_name: t.completed_by_name,
          carried: when !== "past" && !!t.due_at && new Date(t.due_at) < slot.start,
        });
      }
    }

    // The cards themselves, so tapping a line opens it.
    const ids = items.map((i) => i.task_id).filter((id): id is number => typeof id === "number");
    if (ids.length) {
      const full = await db.rawQueryAll<Task>(`SELECT * /* tasks v102 */ FROM tasks WHERE id = ANY($1::bigint[])`, ids);
      const byId = new Map(full.map((t) => [Number(t.id), t]));
      for (const i of items) if (i.task_id) i.task = byId.get(i.task_id) ?? null;
    }

    return { shift, when, items };
  }
);

// ─── Missed station checks (for the WC dashboard and the Tasks page) ─────────

export interface MissedCheck {
  id: number;
  title: string;
  /** The day (or night, dated the day it started) it was for. */
  date: string;
  /** "day" / "night" for every-shift checks; "" for daily and longer. */
  shift: string;
  /** shift | routine | daily | weekly | fortnightly | monthly | quarterly | repeat */
  freq: string;
  /** Watches on duty when it was due — none for weekly and longer (the station's). */
  watches: string[];
}

export const missedChecks = api<{ days?: Query<number> }, { checks: MissedCheck[] }>(
  { auth: true, expose: true, method: "GET", path: "/api/tasks/missed-checks" },
  async (req) => {
    const days = Math.min(31, Math.max(1, Number(req.days) || 7));
    // due_at is set on every check the shift-board generator makes; the old
    // generator's leftovers (retired by migration 068) have none.
    const rows = await db.rawQueryAll<{ id: number; title: string; d: Date | string; shift: string; per_shift: boolean | null; rrule: string | null; routine_slot: string | null }>(
      `SELECT t.id, t.title, i.generated_for_date AS d, i.generated_for_shift AS shift, tt.per_shift, tt.rrule, tt.routine_slot
       FROM tasks t
       JOIN task_template_instances i ON i.task_id = t.id
       LEFT JOIN task_templates tt ON tt.id = i.template_id
       WHERE t.source_type = 'template' AND t.status = 'Missed' AND t.due_at IS NOT NULL
         AND t.due_at > NOW() - make_interval(days => $1::int)
       ORDER BY t.due_at DESC`,
      days
    );
    return {
      checks: rows.map((r) => {
        const date = r.d instanceof Date ? r.d.toISOString().slice(0, 10) : String(r.d).slice(0, 10);
        const freq = checkFreq(r.per_shift, r.rrule, r.routine_slot);
        const slots = r.shift
          ? [shiftSlot(date, r.shift as SlotType)]
          : freq === "daily" ? [shiftSlot(date, "day"), shiftSlot(date, "night")] : [];
        const watches = [...new Set(slots.map((s) => watchForSlot(s)?.watch).filter((w): w is string => !!w))];
        return { id: r.id, title: r.title, date, shift: r.shift, freq, watches };
      }),
    };
  }
);
