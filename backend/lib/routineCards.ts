import db from "../db";
import type { ChecklistItem } from "../task/types";
import { mergeCardLinks, mergeChecklist } from "./routine";
import { tourCard } from "./quarterly";
import { retiredBy } from "./stationChecks";
import { slotAt } from "./shiftRota";

/**
 * The cards a routine has already put on the boards, kept in step when it's
 * changed in Routines or on Watch references.
 */

/**
 * Marks a card taken off the boards because its quarterly card was deleted,
 * emptied or given to another watch. A quarterly card can't be made again once
 * its tour is over, so it's set aside instead of deleted, and comes back just as
 * it was if that's undone. It goes down as Missed, which every board and list
 * leaves out, but nobody missed it: whatever counts missed cards skips these.
 */
const SET_ASIDE = "set-aside";

/** SQL: a card that's set aside. `t` is what the query calls the tasks table. */
export const setAsideSql = (t = "t"): string => `(${t}.status = 'Missed' AND '${SET_ASIDE}' = ANY(COALESCE(${t}.tags, '{}')))`;

/** SQL: a card still to be done, on a board or set aside from one. */
const OPEN = `(t.status NOT IN ('Done', 'Missed') OR ${setAsideSql()})`;

const linesOf = (v: unknown): ChecklistItem[] => {
  const list = typeof v === "string" ? JSON.parse(v) : v;
  return Array.isArray(list) ? list : [];
};

const openCards = (templateId: number) =>
  db.rawQueryAll<{ id: number; checklist: unknown; attachments: string[] | null }>(
    `SELECT t.id, t.checklist, t.attachments FROM tasks t
     JOIN task_template_instances i ON i.task_id = t.id
     WHERE i.template_id = $1 AND ${OPEN}`,
    templateId
  );

/**
 * A changed checklist also reaches the template's cards already on the board
 * (say an item is added to Monday's routine on a Monday): ticks are kept, new
 * items arrive unticked. Emptied with nothing ticked, a card has nothing left to
 * do and goes, unless it's to be kept for when it has some again.
 */
export async function syncOpenCards(templateId: number, checklist: ChecklistItem[], keepEmpty = false): Promise<void> {
  for (const c of await openCards(templateId)) {
    const next = mergeChecklist(linesOf(c.checklist), checklist);
    if (next.length === 0 && !keepEmpty) await db.rawExec(`DELETE FROM tasks WHERE id = $1`, c.id);
    else await db.rawExec(`UPDATE tasks SET checklist = $1, updated_at = NOW() WHERE id = $2`, JSON.stringify(next), c.id);
  }
}

/**
 * A routine card's changed links also reach its cards already on the board;
 * links someone put on one of those cards themselves stay.
 */
export async function syncOpenCardLinks(templateId: number, oldLinks: string[], links: string[]): Promise<void> {
  if (oldLinks.join("\n\n") === links.join("\n\n")) return;
  for (const c of await openCards(templateId)) {
    await db.rawExec(
      `UPDATE tasks SET attachments = $1, updated_at = NOW() WHERE id = $2`,
      mergeCardLinks(c.attachments, oldLinks, links), c.id
    );
  }
}

/** So do its new name and header. */
export async function syncOpenCardLook(templateId: number, name: string, cover: string | null): Promise<void> {
  await db.rawExec(
    `UPDATE tasks t SET title = $1, cover_colour = $2, updated_at = NOW()
     WHERE t.id IN (SELECT task_id FROM task_template_instances WHERE template_id = $3) AND ${OPEN}`,
    name, cover, templateId
  );
}

/** A deleted card's cards on the boards go as well, unless somebody's ticked something on them. */
export async function dropOpenCards(templateId: number): Promise<void> {
  for (const c of await openCards(templateId)) {
    if (!linesOf(c.checklist).some((i) => i.done)) await db.rawExec(`DELETE FROM tasks WHERE id = $1`, c.id);
  }
}

/**
 * Puts a quarterly card's cards on the boards in step with who does it and
 * whether it's on, after it's changed. One that has no place there any more is
 * set aside, unless somebody's started it; one set aside that has its place
 * again goes back, if its next one hasn't come up since.
 */
export async function settleQuarterlyCards(templateId: number, now: Date = new Date()): Promise<void> {
  const cards = await db.rawQueryAll<{
    id: number; status: string; source_type: string | null; due_at: Date | null; watch_unit: string | null; checklist: unknown;
    set_aside: boolean; shift_key: string; for_date: Date | string;
    is_active: boolean; routine_slot: string | null; reference_no: number | null; reference_cadence: string | null;
  }>(
    `SELECT t.id, t.status, t.source_type, t.due_at, t.watch_unit, t.checklist, ${setAsideSql()} AS set_aside,
            i.generated_for_shift AS shift_key, i.generated_for_date AS for_date,
            tt.is_active, tt.routine_slot, tt.reference_no, tt.reference_cadence
     FROM task_template_instances i
     JOIN tasks t ON t.id = i.task_id
     JOIN task_templates tt ON tt.id = i.template_id
     WHERE i.template_id = $1 AND ${OPEN}`,
    templateId
  );
  const today = slotAt(now).date;
  for (const c of cards) {
    // Made the way it comes round now (by the watch or by the day), for a watch that still does it.
    const tour = tourCard(c);
    const byWatch = c.shift_key.startsWith("ref");
    const theirs = tour ? byWatch && (!tour.only || tour.only === c.watch_unit) : !byWatch;
    const belongs = c.is_active && theirs;
    if (c.set_aside) {
      if (belongs && !retiredBy({ ...c, status: "NotStarted" }, { date: today, start: now })) {
        await db.rawExec(`UPDATE tasks SET status = 'NotStarted', tags = array_remove(tags, $2::text), updated_at = NOW() WHERE id = $1`, c.id, SET_ASIDE);
      }
    } else if (!belongs && c.status === "NotStarted" && !linesOf(c.checklist).some((i) => i.done)) {
      await db.rawExec(`UPDATE tasks SET status = 'Missed', tags = array_append(tags, $2::text), updated_at = NOW() WHERE id = $1`, c.id, SET_ASIDE);
    }
  }
}
