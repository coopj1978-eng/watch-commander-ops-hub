import db from "../db";
import log from "encore.dev/log";
import { rruleFiresOn } from "./rrule";
import { routineRuleFires } from "./routine";
import { tourCard, tourCardPlans, tourKey } from "./quarterly";
import { nextReferenceCardUp, referenceCardPeriod, type ReferenceCardPlan } from "./referenceRota";
import { addDaysIso, shiftSlot, slotAfter, slotAt, tourEnd, watchForSlot, type ShiftSlot, type SlotType } from "./shiftRota";

/**
 * Station checks from templates (shift board, Oct 2026). Each active template
 * makes cards that belong to the STATION (no watch), so whichever watch is on
 * duty sees and ticks them:
 *   - "every shift" (per_shift): a card for the day shift and one for the
 *     night shift of each day its rule fires — due at the end of that shift
 *     (shift_only limits it to one of them, e.g. Monday's night routine);
 *   - otherwise one card per day the rule fires (the rota day runs from one day
 *     shift to the next), due when the next one is made — so a
 *     weekly/monthly/quarterly check stays on every shift until it's done, and
 *     a daily one lasts the day.
 * Making a check's next card — or its due time passing — marks its earlier
 * unfinished card Missed, so missed checks never pile up. Every-shift cards
 * are due when their shift ends (then Missed and off the board). Routine cards
 * belong to the watch on duty when they come round and stay only on that
 * watch's board, never passed to the next watch (John, Nov 2026): a weekly one
 * until it's done or their 2nd Night ends, a monthly or quarterly one until
 * it's done, due when the next one comes. Idempotent (unique template + date +
 * shift), so it runs hourly and whenever the shift board is opened.
 */
/** "{date}" and "{shift}" in a template's card title become the day and shift, e.g. "Mon 2 Nov" / "Night". */
export function fillTitle(template: string, dateIso: string, shift: "day" | "night", perShift: boolean): string {
  const [y, m, d] = dateIso.split("-").map(Number);
  const day = new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString("en-GB", {
    weekday: "short", day: "numeric", month: "short", timeZone: "UTC",
  });
  return template
    .replace(/\{date\}/gi, day)
    .replace(/\{shift\}/gi, perShift ? (shift === "day" ? "Day" : "Night") : "")
    .replace(/\s+([—–-])\s*$/, "")
    .trim();
}

/**
 * How long before a shift starts its checks are made (John, Dec 2026: "I need
 * it to appear at least 1hr before the new shift starts"). The job runs every
 * hour at :05, so two hours makes sure they're up an hour before — the
 * incoming watch sees them on their board; the watch on duty doesn't.
 */
export const CHECKS_LEAD_MS = 2 * 60 * 60 * 1000;

export interface CheckTemplate {
  id: number;
  title_template: string;
  task_description: string | null;
  category: string;
  priority: string;
  checklist: unknown;
  rrule: string;
  per_shift: boolean;
  shift_only: "day" | "night" | null;
  routine_slot: string | null;
  routine_rule: string | null;
  cover: string | null;
  card_links: string[] | null;
  /** One link for the whole card, e.g. the shared targets spreadsheet. */
  link_url: string | null;
  reference_no: number | null;
  reference_cadence: string | null;
  /** On the office's list (the Watch and Crew Commanders do it), not the crew's. */
  for_office: boolean;
  created_by: string;
  created_at: Date | null;
}

/** One card a template makes for a shift. */
export interface CheckPlan {
  template: CheckTemplate;
  title: string;
  /** "day" / "night" for an every-shift check; "" for one a day (or longer). */
  shiftKey: "" | SlotType;
  due: Date;
  /** The watch a routine card belongs to; null for the station's checks. */
  owner: string | null;
}

/**
 * The cards the templates make for a shift (aside from the ones that follow a
 * watch's tours: the references, the report to the SC and the other quarterly
 * cards done by the watch, below). No database: the generator and the shift
 * plan (what a shift will have, looked at ahead) both use it.
 */
export function planStationChecks(templates: CheckTemplate[], slot: ShiftSlot): CheckPlan[] {
  const plans: CheckPlan[] = [];
  for (const t of templates) {
    if (tourCard(t)) continue; // comes up on a watch's last tour, not on a day
    if (!rruleFiresOn(t.rrule, slot.date, t.created_at)) continue;
    // A weekday's night routine isn't made on the day shift, and vice versa.
    if (t.per_shift && t.shift_only && t.shift_only !== slot.type) continue;
    // Monthly / quarterly routine cards only come round in their week.
    if (t.routine_slot && t.routine_slot !== "every" && !routineRuleFires(t.routine_rule, slot.date)) continue;

    const shiftKey = t.per_shift ? slot.type : "";
    let due: Date;
    const routineCard = !!t.routine_slot && t.routine_slot !== "every";
    const monthlyRoutine = routineCard && !!t.routine_rule && t.routine_rule !== "weekly";
    // A routine card belongs to the watch on duty when it comes round: what
    // they don't finish stays on their board, not the next watch's.
    const owner = routineCard ? watchForSlot(slot) : null;
    const weeklyDue = owner && !monthlyRoutine ? tourEnd(slot.date, owner.label) : null;
    if (monthlyRoutine) {
      // A monthly or quarterly routine card stays with the watch whose shift it
      // came on until they've done it (John, Nov 2026) — never moved onto
      // another watch — and only counts as missed when its next one comes round.
      let next: string | null = null;
      for (let i = 1; i <= 400 && !next; i++) {
        const d = addDaysIso(slot.date, i);
        if (rruleFiresOn(t.rrule, d, t.created_at) && routineRuleFires(t.routine_rule, d)) next = d;
      }
      due = next ? shiftSlot(next, slot.type).start : shiftSlot(addDaysIso(slot.date, 120), "day").start;
    } else if (weeklyDue) {
      // A weekly routine card stays with its watch until their 2nd Night ends.
      due = weeklyDue;
    } else if (t.per_shift) {
      due = slot.end;
    } else {
      // Due when the next one is made (the day shift on the rule's next day),
      // or by the end of the rota day for a rule that doesn't come round again.
      let next: string | null = null;
      for (let i = 1; i <= 400 && !next; i++) {
        const d = addDaysIso(slot.date, i);
        if (rruleFiresOn(t.rrule, d, t.created_at)) next = d;
      }
      due = shiftSlot(next ?? addDaysIso(slot.date, 1), "day").start;
    }
    plans.push({ template: t, title: fillTitle(t.title_template, slot.date, slot.type, t.per_shift), shiftKey, due, owner: owner?.watch ?? null });
  }
  return plans;
}

/**
 * What a card still to come will hold, read from its template, so a shift can
 * be looked at ahead with its checks laid out before they come up (John, Dec
 * 2026: "we should be able to view all the upcoming tasks we require").
 */
export interface CardPreview {
  /** When the card comes up on the board, ready to tick off. */
  comes_up_at: Date;
  description: string | null;
  checklist: { label: string; url?: string }[];
  /** The card's links as it will carry them: the address, or a name and the address on two lines. */
  links: string[];
  priority: string;
  /** For its header, drawn as it will be on the board: the planner slot and rule, or the card's own colour or picture. */
  routine_slot: string | null;
  routine_rule: string | null;
  cover: string | null;
  /** One link for the whole card, e.g. the shared targets spreadsheet. */
  link_url: string | null;
}

/**
 * When a card comes up: CHECKS_LEAD_MS before its shift starts — before the
 * day shift for a once-a-day card (shiftKey ""), which comes with the day.
 */
export function comesUpAt(date: string, shiftKey: "" | SlotType): Date {
  return new Date(shiftSlot(date, shiftKey || "day").start.getTime() - CHECKS_LEAD_MS);
}

const WEB_LINK = /^https?:\/\/\S+$/i;

/** A template's description, checklist, links and header, as its card will have them (nobody's ticks). */
export function cardPreview(
  t: Pick<CheckTemplate, "task_description" | "checklist" | "card_links">
    & Partial<Pick<CheckTemplate, "priority" | "routine_slot" | "routine_rule" | "cover" | "link_url">>,
  comes_up_at: Date,
): CardPreview {
  let lines: unknown = t.checklist;
  if (typeof lines === "string") {
    try { lines = JSON.parse(lines); } catch { lines = []; }
  }
  const checklist = (Array.isArray(lines) ? lines : []).flatMap((line) => {
    const label = (typeof line === "string" ? line : typeof line?.label === "string" ? line.label : "").trim();
    if (!label) return [];
    const url = typeof line?.url === "string" ? line.url.trim() : "";
    return [WEB_LINK.test(url) ? { label, url } : { label }];
  });
  const links = (Array.isArray(t.card_links) ? t.card_links : []).filter(
    (l): l is string => typeof l === "string" && l.trim() !== "",
  );
  const description = t.task_description?.trim() || null;
  return {
    comes_up_at, description, checklist, links,
    priority: t.priority ?? "Med",
    routine_slot: t.routine_slot ?? null,
    routine_rule: t.routine_slot ? t.routine_rule ?? "weekly" : null,
    cover: t.cover ?? null,
    link_url: t.link_url ?? null,
  };
}

/** A check on the board, as far as when it goes is concerned. */
export interface CheckOnBoard {
  source_type: string | null;
  status: string;
  due_at: Date | string | null;
  watch_unit: string | null;
  /**
   * From its instance row: the shift it was made for (on one that follows a
   * watch's tours, "ref" for a reference's, "ref-blue" for one Blue does every
   * quarter)…
   */
  shift_key: string | null;
  /** …and the date, which for those is the start of its period. */
  for_date: Date | string | null;
  reference_no: number | null;
  reference_cadence: string | null;
}

/**
 * Whether an unfinished check will be off the board by the time a shift still
 * to come starts, for looking at that shift ahead. The rules are the ones the
 * cards are retired by below: its time is up by then, or, for a reference or
 * quarterly card (which otherwise stays until it's done), its next one has
 * come up.
 */
export function retiredBy(c: CheckOnBoard, slot: Pick<ShiftSlot, "date" | "start">): boolean {
  if (c.source_type !== "template" || c.status === "Done") return false;
  if (c.shift_key?.startsWith("ref")) {
    if (!c.for_date) return false;
    const period = (c.for_date instanceof Date ? c.for_date.toISOString() : c.for_date).slice(0, 10);
    // Goes by the card itself, since its quarterly may have been deleted or given to another watch.
    return c.shift_key === "ref"
      ? nextReferenceCardUp(c.reference_no ?? 0, c.reference_cadence ?? "", period, c.watch_unit, slot.date)
      : nextReferenceCardUp(0, "quarterly", period, c.watch_unit, slot.date);
  }
  return !!c.due_at && new Date(c.due_at).getTime() <= slot.start.getTime();
}

export async function loadCheckTemplates(): Promise<CheckTemplate[]> {
  return db.rawQueryAll<CheckTemplate>(`SELECT * /* templates v110 */ FROM task_templates WHERE is_active = true`);
}

/** The shifts to make checks for now: this one, and the next once it's within CHECKS_LEAD_MS. */
export function slotsToMake(now: Date): ShiftSlot[] {
  const current = slotAt(now);
  const next = slotAfter(current);
  return next.start.getTime() - now.getTime() <= CHECKS_LEAD_MS ? [current, next] : [current];
}

export async function ensureStationChecks(now: Date = new Date()): Promise<{ created: number }> {
  await ensureScReportTemplate();
  const templates = await loadCheckTemplates();
  let created = 0;
  for (const slot of slotsToMake(now)) {
    // Made ahead of its shift: it shows from the shift's start, and the cards
    // it follows are left until their own time is up (the sweep below), not
    // marked missed while their watch still has time to do them.
    const early = slot.start.getTime() > now.getTime();
    let made = 0;
    for (const p of planStationChecks(templates, slot)) {
      if (await makeCheck(p, slot, early)) made++;
    }
    made += await ensureTourCards(templates, slot);
    if (made) log.info("Station checks made", { created: made, date: slot.date, shift: slot.type, early });
    created += made;
  }

  // A check whose time is up is Missed: an every-shift card when its shift
  // ends, a weekly routine card when its watch's 2nd Night ends, a daily, weekly
  // or monthly one when its next card is due. (Making the next card does the
  // same, but a weekday's routine only comes round again next week, and a
  // deleted template's cards would never go.)
  // Cards that follow a watch's tours stay with it for longer (below).
  await db.rawExec(
    `UPDATE tasks SET status = 'Missed', updated_at = NOW()
     WHERE source_type = 'template'
       AND status NOT IN ('Done', 'Missed') AND due_at IS NOT NULL AND due_at <= $1
       AND NOT EXISTS (SELECT 1 FROM task_template_instances i WHERE i.task_id = tasks.id AND i.generated_for_shift LIKE 'ref%')`,
    now
  ).catch((err) => log.error("Retiring expired station checks failed", { error: String(err) }));
  await retireTourCards(now).catch((err) => log.error("Retiring reference and quarterly cards failed", { error: String(err) }));
  return { created };
}

/**
 * A card that follows a watch's tours stays with it until it's done, or until
 * the next one comes up. Making that one marks the card before it missed too,
 * but there's none to make if it's been deleted in Routines or given to another
 * watch since they started on it.
 */
async function retireTourCards(now: Date): Promise<void> {
  const open = await db.rawQueryAll<CheckOnBoard & { id: number }>(
    `SELECT t.id, t.source_type, t.status, t.due_at, t.watch_unit, i.generated_for_shift AS shift_key, i.generated_for_date AS for_date,
            tt.reference_no, tt.reference_cadence
     FROM tasks t
     JOIN task_template_instances i ON i.task_id = t.id
     JOIN task_templates tt ON tt.id = i.template_id
     WHERE i.generated_for_shift LIKE 'ref%' AND t.status NOT IN ('Done', 'Missed') AND t.due_at <= $1`,
    now
  );
  const slot = slotAt(now);
  const over = open.filter((c) => retiredBy(c, slot)).map((c) => Number(c.id));
  if (over.length) await db.rawExec(`UPDATE tasks SET status = 'Missed', updated_at = NOW() WHERE id = ANY($1::int[])`, over);
}

/** Makes one planned card (and its instance row), unless it's been made already. */
async function makeCheck(p: CheckPlan, slot: ShiftSlot, early: boolean): Promise<boolean> {
  const t = p.template;
  const exists = await db.rawQueryRow<{ id: number }>(
    `SELECT id FROM task_template_instances WHERE template_id = $1 AND generated_for_date = $2 AND generated_for_shift = $3`,
    t.id, slot.date, p.shiftKey
  );
  if (exists) return false;

  const checklist = t.checklist ? (typeof t.checklist === "string" ? t.checklist : JSON.stringify(t.checklist)) : "[]";

  // Card + instance row together; if a concurrent run already claimed this
  // slot the instance insert returns nothing and our card is rolled back.
  const tx = await db.begin();
  try {
    const task = await tx.rawQueryRow<{ id: number }>(
      `INSERT INTO tasks (title, description, category, assigned_by, priority, checklist, rrule, status, watch_unit, source_type, due_at, tags, cover_colour, attachments, available_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'NotStarted', $11, 'template', $8, $9, $10, $12, $13)
       RETURNING id`,
      p.title, t.task_description ?? null, t.category, t.created_by, t.priority, checklist, t.rrule, p.due,
      t.routine_slot ? ["routine"] : null, t.cover ?? null,
      p.owner,
      // The routine card's links come with it, every time.
      t.card_links?.length ? t.card_links : null,
      slot.start
    );
    const instance = task && await tx.rawQueryRow<{ id: number }>(
      `INSERT INTO task_template_instances (template_id, task_id, generated_for_date, generated_for_shift)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (template_id, generated_for_date, generated_for_shift) DO NOTHING
       RETURNING id`,
      t.id, task.id, slot.date, p.shiftKey
    );
    if (!task || !instance) {
      await tx.rollback();
      return false;
    }
    if (!early) {
      await tx.rawExec(
        `UPDATE tasks SET status = 'Missed', updated_at = NOW()
         WHERE id IN (SELECT task_id FROM task_template_instances WHERE template_id = $1 AND task_id <> $2)
           AND status NOT IN ('Done', 'Missed')`,
        t.id, task.id
      );
    }
    await tx.commit();
    return true;
  } catch (err) {
    await tx.rollback().catch(() => {});
    log.error("Station check generation failed", { template_id: t.id, error: String(err) });
    return false;
  }
}

/**
 * Reference duty cards (John, Nov 2026): each station reference's monthly,
 * quarterly and annual card comes up on the 1st Day of the holding watch's
 * last tour of the month, quarter or year (lib/referenceRota.ts), belongs to
 * that watch (watch_unit) and is due when the tour's 2nd Night ends. If it
 * isn't done by then it stays on their board, overdue, until it is; the next
 * period's card marks an unfinished one Missed.
 *
 * The quarterly report to the SC isn't a reference — every WC/CC sends one —
 * but it comes round the same way, so it's kept as reference_no 0's quarterly
 * card: one for each watch on its own last tour of the financial quarter,
 * keyed 'ref-<watch>' instead of 'ref'. The quarterly cards added in Routines
 * come round like it, for every watch or for one (lib/quarterly.ts).
 *
 * The report starts out built in, so it's made here if there isn't one. From
 * then on it's edited in Routines like any other card: what it's called there,
 * or its having been deleted there, stands.
 */
const SC_REPORT_TITLE = "Quarterly report to the SC";
const SC_REPORT_CHECK = "Quarterly targets spreadsheet filled in and emailed to the SC";

async function ensureScReportTemplate(): Promise<void> {
  await db.rawExec(
    `INSERT INTO task_templates
       (name, description, title_template, category, priority, checklist, rrule, created_by, per_shift, is_active, reference_no, reference_cadence, for_office)
     SELECT $1, NULL, $1, 'Other', 'Med', $2, 'FREQ=MONTHLY;INTERVAL=3', u.id, false, true, 0, 'quarterly', true
     FROM users u
     WHERE u.role = 'WC' AND NOT EXISTS (SELECT 1 FROM task_templates WHERE reference_no = 0 AND reference_cadence = 'quarterly')
     ORDER BY u.created_at LIMIT 1
     ON CONFLICT (reference_no, reference_cadence) WHERE reference_no IS NOT NULL DO NOTHING`,
    SC_REPORT_TITLE, JSON.stringify([{ label: SC_REPORT_CHECK, done: false }])
  ).catch((err) => log.error("SC report template failed", { error: String(err) }));
}

async function ensureTourCards(templates: CheckTemplate[], slot: ShiftSlot): Promise<number> {
  let created = 0;
  for (const t of templates) {
    const card = tourCard(t);
    // This period's card, and last period's while a tour that began in it is
    // still running (e.g. days on 30–31 Dec, nights into January).
    const current = card && referenceCardPeriod(card.cadence, slot.date);
    if (!current) continue;
    const plans = [...tourCardPlans(card, addDaysIso(current.start, -1)), ...tourCardPlans(card, slot.date)];
    for (const plan of plans) {
      if (plan.tourStart <= slot.date && slot.date <= addDaysIso(plan.tourStart, 3)) {
        created += await makeTourCard(t, plan, tourKey(card, plan.watch), slot.start);
      }
    }
  }
  return created;
}

async function makeTourCard(
  t: CheckTemplate,
  plan: ReferenceCardPlan,
  key: string,
  availableAt: Date,
): Promise<number> {
  const exists = await db.rawQueryRow<{ id: number }>(
    `SELECT id FROM task_template_instances WHERE template_id = $1 AND generated_for_date = $2 AND generated_for_shift = $3`,
    t.id, plan.period.start, key
  );
  if (exists) return 0;

  const checklist = t.checklist ? (typeof t.checklist === "string" ? t.checklist : JSON.stringify(t.checklist)) : "[]";
  const tx = await db.begin();
  try {
    const task = await tx.rawQueryRow<{ id: number }>(
      `INSERT INTO tasks (title, description, category, assigned_by, priority, checklist, rrule, status, watch_unit, source_type, due_at, tags, available_at, cover_colour, attachments)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'NotStarted', $8, 'template', $9, $10, $11, $12, $13)
       RETURNING id`,
      // Tagged apart from the "routine" cards: those go down as missed when
      // their time's up, while these stay, overdue, and the bell can say so.
      t.title_template, t.task_description ?? null, t.category, t.created_by, t.priority, checklist, t.rrule, plan.watch,
      plan.due, ["reference"], availableAt, t.cover ?? null, t.card_links?.length ? t.card_links : null
    );
    const instance = task && await tx.rawQueryRow<{ id: number }>(
      `INSERT INTO task_template_instances (template_id, task_id, generated_for_date, generated_for_shift)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (template_id, generated_for_date, generated_for_shift) DO NOTHING
       RETURNING id`,
      t.id, task.id, plan.period.start, key
    );
    if (!task || !instance) {
      await tx.rollback();
      return 0;
    }
    await tx.rawExec(
      `UPDATE tasks SET status = 'Missed', updated_at = NOW()
       WHERE id IN (SELECT task_id FROM task_template_instances WHERE template_id = $1 AND generated_for_shift = $3 AND task_id <> $2)
         AND status NOT IN ('Done', 'Missed')`,
      t.id, task.id, key
    );
    await tx.commit();
    return 1;
  } catch (err) {
    await tx.rollback().catch(() => {});
    log.error("Reference or quarterly card failed", { template_id: t.id, error: String(err) });
    return 0;
  }
}
