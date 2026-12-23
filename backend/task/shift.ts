import { api, APIError, Query } from "encore.dev/api";
import { getAuthData } from "~encore/auth";
import db from "../db";
import { CHECKS_LEAD_MS, cardPreview, comesUpAt, ensureStationChecks, loadCheckTemplates, planStationChecks, retiredBy, type CheckTemplate } from "../lib/stationChecks";
import { referenceCardPlans } from "../lib/referenceRota";
import { sendBackToWorkReminders } from "../lib/backToWork";
import { addDaysIso, shiftSlot, slotAt, slotForWatch, ukInstant, ukParts, watchForSlot, type ShiftSlot, type SlotType } from "../lib/shiftRota";
import { taskVisibleSql } from "../lib/taskPrivacy";
import type { Task } from "./types";

// The shift board (Oct 2026): everything the watch on duty should see this
// shift — station checks (from templates), "needs doing" handover lines from
// earlier shifts, the watch's own tasks due by the end of the shift
// (unfinished ones from earlier shifts roll on by themselves) and the
// calendar's tasks for the day. Done shows only this shift's work. A task
// somebody gave themselves is on nobody's board but theirs (lib/taskPrivacy).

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
  assigned_to_name?: string;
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

/** A task and what its card needs: who's on it, the template it came from and who handed it over. */
const CARD_ROWS = `SELECT t.* /* tasks v104 */, u.name AS completed_by_name, giv.name AS assigned_to_name,
              tt.per_shift, tt.rrule AS template_rrule, tt.routine_slot, tt.routine_rule, tt.reference_no, tt.reference_cadence, tt.link_url,
              i.template_id AS instance_template, i.generated_for_date AS instance_date, i.generated_for_shift AS instance_shift,
              ho.watch AS ho_watch, ho.shift_type AS ho_type, ho.shift_date AS ho_date
       FROM tasks t
       LEFT JOIN task_template_instances i ON i.task_id = t.id
       LEFT JOIN task_templates tt ON tt.id = i.template_id
       LEFT JOIN users u ON u.id = t.completed_by
       LEFT JOIN users giv ON giv.id = t.assigned_to_user_id
       LEFT JOIN handover_items hi ON hi.task_id = t.id
       LEFT JOIN handovers ho ON ho.id = hi.handover_id`;

interface BoardFor {
  start: Date;
  end: Date;
  watch: string | null;
  /** Whose board: a task somebody gave themselves is only on theirs. */
  me: string;
  /** With the station's own checks and handover lines. A watch's next shift has them once it's near. */
  station: boolean;
  /**
   * Looking ahead: the watch's jobs due from here to the end of the shift are
   * kept once they're done, so one ticked off early shows as done.
   */
  doneFrom?: Date;
}

/** What's on a watch's board for a shift. */
async function boardRows(b: BoardFor): Promise<any[]> {
  return db.rawQueryAll<any>(
    `${CARD_ROWS}
       WHERE ${taskVisibleSql("$5")} AND (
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
            OR (t.status = 'Done' AND (t.completed_at >= $2 OR (t.due_at >= $6::timestamptz AND t.due_at < $3)))))
         OR
         -- A task given to one of this watch's people from another watch's board
         -- shows on theirs too (John, Nov 2026).
         ($4::text IS NOT NULL AND t.assigned_to_user_id IS NOT NULL
            AND LOWER(COALESCE(t.watch_unit, '')) <> LOWER($4::text)
            AND t.source_type IS DISTINCT FROM 'template' AND t.source_type IS DISTINCT FROM 'handover'
            AND EXISTS (SELECT 1 FROM users au WHERE au.id = t.assigned_to_user_id AND LOWER(au.watch_unit) = LOWER($4::text))
            AND (
              (t.status NOT IN ('Done', 'Missed') AND (t.due_at IS NULL OR t.due_at < $3))
              OR (t.status = 'Done' AND (t.completed_at >= $2 OR (t.due_at >= $6::timestamptz AND t.due_at < $3)))))
         OR
         -- A routine card stays with the watch it came round for, on every shift
         -- of theirs, until they've done it or its time is up (lib/stationChecks).
         ($4::text IS NOT NULL AND t.source_type = 'template' AND LOWER(t.watch_unit) = LOWER($4::text) AND (
            (t.status NOT IN ('Done', 'Missed') AND COALESCE(t.available_at, t.created_at) < $3)
            OR (t.status = 'Done' AND COALESCE(t.available_at, t.created_at) < $3
               AND (t.completed_at >= $2 OR t.available_at >= $2))))
       )
       ORDER BY t.position ASC, t.created_at ASC`,
    b.station, b.start, b.end, b.watch, b.me, b.doneFrom ?? null
  );
}

/** A row read out as the card the pages draw. */
function toShiftTask(t: any): ShiftTask {
  const { per_shift, template_rrule, routine_slot, routine_rule, reference_no, reference_cadence, link_url, instance_template, instance_date, instance_shift, ho_watch, ho_type, ho_date, ...rest } = t;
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
    assigned_to_name: t.assigned_to_name ?? undefined,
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
}

export const shiftBoard = api<ShiftBoardRequest, ShiftBoardResponse>(
  { auth: true, expose: true, method: "GET", path: "/api/tasks/shift" },
  async (req) => {
    const auth = getAuthData()!;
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

    const rows = await boardRows({
      start: shift.start, end: shift.end, watch: shift.watch, me: auth.userID,
      station: shift.on_duty || new Date(shift.start).getTime() - now.getTime() <= CHECKS_LEAD_MS,
    });
    return { shift, on_duty_watch: onDuty?.watch ?? null, tasks: rows.map(toShiftTask) };
  }
);

// ─── Any shift, looked at ahead or back ──────────────────────────────────────
// John, Dec 2026: "I need a way to scroll through each shift to see what we
// have that day", then "click on the tomorrow button or next shift and it
// should bring everything up in full, tick box, calendar entries, training
// etc." The Tasks page asks for one shift at a time. A shift to come has what
// its board will have: the cards already up that will still be there, whole
// and tickable, and the checks still to come, worked out from their templates
// with every line. One that's over has how its checks went and what was done.
// The page adds the calendar's events and the training itself.

interface ShiftPlanRequest {
  /** The day the shift starts, YYYY-MM-DD (a night belongs to the day it began). */
  date: Query<string>;
  /** "day" or "night". */
  type: Query<string>;
}

export interface PlanItem {
  kind: "check" | "routine" | "reference" | "watch" | "handover";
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
  /** Still to do from before this shift: a job due before it starts, or a check that came up on an earlier one. */
  carried?: boolean;
  /** The card, for one that's been made: it can be ticked and opened. */
  task?: ShiftTask | null;
  /** For a card still to come: what it will hold and when it comes up, so it can be seen before then. */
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
  priority: string;
  /** For the header, as it will be on the board. */
  routine_slot: string | null;
  routine_rule: string | null;
  cover: string | null;
  link_url: string | null;
  /** A reference duty card: which reference, how often, and the first day of the period it's for. */
  reference_no: number | null;
  reference_cadence: string | null;
  reference_period: string | null;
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

const isRoutine = (slot: string | null | undefined) => !!slot && slot !== "every";

/** One card on the plan: which list it goes in, and whether it's left from before the shift. */
function planItem(t: ShiftTask & { available_at?: Date | null }, start: Date): PlanItem {
  const kind: PlanItem["kind"] =
    t.kind === "handover" ? "handover"
    : t.kind !== "check" ? "watch"
    : t.reference_no != null ? "reference"
    : isRoutine(t.routine_slot) ? "routine" : "check";
  // A watch's job is left from before once its due date is; a check or a
  // handover line once it came up on an earlier shift.
  const since = kind === "watch" ? t.due_at : t.available_at ?? t.created_at;
  return {
    kind, title: t.title, status: t.status, task_id: Number(t.id), check_freq: t.check_freq, due_at: t.due_at ?? null,
    watch: kind === "routine" || kind === "reference" ? t.watch_unit ?? null : null,
    assigned_to_name: t.assigned_to_name ?? null, completed_by_name: t.completed_by_name ?? null,
    carried: t.status !== "Done" && t.status !== "Missed" && !!since && new Date(since) < start,
    task: t,
  };
}

/** A card still to come: its template's lines, links and header, and when it comes up. */
function comingItem(kind: PlanItem["kind"], title: string, t: CheckTemplate, c: { freq: string; due: Date; watch: string | null; at: Date; period?: string }): PlanItem {
  return {
    kind, title, status: "Coming", check_freq: c.freq, due_at: c.due, watch: c.watch,
    preview: {
      ...cardPreview(t, c.at),
      reference_no: t.reference_no ?? null,
      reference_cadence: t.reference_no != null ? t.reference_cadence : null,
      reference_period: c.period ?? null,
    },
  };
}

/** The reference cards that come up on a shift: on the 1st Day of the holding watch's last tour of the period. */
function referencesComing(templates: CheckTemplate[], slot: ShiftSlot) {
  if (slot.type !== "day") return [];
  return templates.flatMap((t) => {
    if (t.reference_no === null) return [];
    return referenceCardPlans(t.reference_no, t.reference_cadence ?? "", slot.date)
      .filter((plan) => plan.tourStart === slot.date)
      .map((plan) => ({ template: t, plan, key: t.reference_no === 0 ? `ref-${plan.watch.toLowerCase()}` : "ref" }));
  });
}

/** On now or still to come: everything its board has or will have. */
async function itemsAhead(slot: ShiftSlot, watch: string | null, me: string, when: "now" | "ahead"): Promise<PlanItem[]> {
  const rows = await boardRows({
    start: slot.start, end: slot.end, watch, me, station: true,
    doneFrom: when === "ahead" ? ukInstant(slot.date, 0) : undefined,
  });
  const seen = new Set<number>();
  const items = rows
    .filter((r) => {
      if (seen.has(Number(r.id))) return false;
      seen.add(Number(r.id));
      // What's up now but will have run out by then isn't on that shift.
      return when === "now" || !retiredBy({ ...r, shift_key: r.instance_shift, for_date: r.instance_date }, slot);
    })
    .map((r) => planItem(toShiftTask(r), slot.start));

  // Still to come: what the templates will make for it.
  const templates = await loadCheckTemplates();
  const made = await db.rawQueryAll<{ template_id: number; shift_key: string }>(
    `SELECT template_id::int AS template_id, generated_for_shift AS shift_key FROM task_template_instances
     WHERE generated_for_date = $1 AND generated_for_shift IN ($2, '')`,
    slot.date, slot.type
  );
  const have = new Set(made.map((m) => `${m.template_id}|${m.shift_key}`));
  for (const p of planStationChecks(templates, slot)) {
    if (have.has(`${p.template.id}|${p.shiftKey}`)) continue;
    items.push(comingItem(isRoutine(p.template.routine_slot) ? "routine" : "check", p.title, p.template, {
      freq: checkFreq(p.template.per_shift, p.template.rrule, p.template.routine_slot),
      due: p.due, watch: p.owner, at: comesUpAt(slot.date, p.shiftKey),
    }));
  }
  for (const { template, plan, key } of referencesComing(templates, slot)) {
    const card = await db.rawQueryRow<{ task_id: number }>(
      `SELECT task_id FROM task_template_instances WHERE template_id = $1 AND generated_for_date = $2 AND generated_for_shift = $3`,
      template.id, plan.period.start, key
    );
    if (card) continue;
    items.push(comingItem("reference", template.title_template, template, {
      freq: template.reference_cadence ?? "", due: plan.due, watch: plan.watch, period: plan.period.start,
      // Made on the 1st Day of the tour, with the day's checks.
      at: comesUpAt(slot.date, "day"),
    }));
  }
  return items;
}

/** Over: how the checks made for it went, and what the watch finished on it. */
async function itemsPast(slot: ShiftSlot, watch: string | null, me: string): Promise<PlanItem[]> {
  const refs = referencesComing(await loadCheckTemplates(), slot);
  const checks = await db.rawQueryAll<any>(
    `${CARD_ROWS}
       WHERE (i.generated_for_date = $1 AND i.generated_for_shift IN ($2, ''))
          OR (i.template_id = ANY($3::bigint[]) AND to_char(i.generated_for_date, 'YYYY-MM-DD') = ANY($4::text[]) AND i.generated_for_shift LIKE 'ref%')
       ORDER BY t.position ASC, t.id ASC`,
    slot.date, slot.type, refs.map((r) => r.template.id), refs.map((r) => r.plan.period.start)
  );
  // The report to the SC has a card for each watch: only the one that came up on this shift.
  const wanted = new Set(refs.map((r) => `${r.template.id}|${r.plan.period.start}|${r.key}`));
  const items = checks
    .map((r) => ({ r, t: toShiftTask(r) }))
    .filter(({ r, t }) => !String(r.instance_shift).startsWith("ref") || wanted.has(`${r.instance_template}|${t.reference_period}|${r.instance_shift}`))
    .map(({ t }) => planItem(t, slot.start));

  if (watch) {
    const done = await db.rawQueryAll<any>(
      `${CARD_ROWS}
         WHERE LOWER(t.watch_unit) = LOWER($1) AND t.source_type IS DISTINCT FROM 'template' AND t.source_type IS DISTINCT FROM 'handover'
           AND ${taskVisibleSql("$4")} AND t.status = 'Done' AND t.completed_at >= $2 AND t.completed_at < $3
         ORDER BY t.completed_at LIMIT 100`,
      watch, slot.start, slot.end, me
    );
    items.push(...done.map((r) => planItem(toShiftTask(r), slot.start)));
  }
  return items;
}

export const shiftPlan = api<ShiftPlanRequest, ShiftPlanResponse>(
  { auth: true, expose: true, method: "GET", path: "/api/tasks/shift-plan" },
  async (req) => {
    const auth = getAuthData()!;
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
    const items = when === "past"
      ? await itemsPast(slot, shift.watch, auth.userID)
      : await itemsAhead(slot, shift.watch, auth.userID, when);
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
