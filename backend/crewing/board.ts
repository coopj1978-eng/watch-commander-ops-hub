// Saves a change to a shift's crewing board: one at a time, and all of it or
// none of it. What a change may do is worked out in lib/crewChange.

import { APIError } from "encore.dev/api";
import { planChange, samePerson, Stopped, whoIs, type BoardNow, type BoardRow, type CrewChange, type CrewPlan, type Place, type Who } from "../lib/crewChange";
import { allOrNothing, holdPerson, offTheRota, recordDetachment, type Tx } from "../lib/detach";
import { onWatchHereSql } from "../lib/station";
import { boardFor, canteenFor, notInFor, type OneShift } from "./entries";
import type { CanteenDuty, CrewingEntry } from "./types";

/** Nobody else can change this shift's board until this is saved, so the next change starts from this one. */
export const holdBoard = (tx: Tx, { watch, shift_date, shift_type }: OneShift, by: string) =>
  tx.rawQueryRow<{ id: number }>(
    `INSERT INTO shift_boards (watch, shift_date, shift_type, changed_by)
     VALUES ($1, $2::date, $3, $4)
     ON CONFLICT (LOWER(watch), shift_date, shift_type) DO UPDATE SET changed_by = EXCLUDED.changed_by, changed_at = NOW()
     RETURNING id`,
    watch, shift_date, shift_type, by,
  );

interface Changed {
  plan: CrewPlan;
  /** The board as it's saved, and who's on canteen. */
  rows: CrewingEntry[];
  canteen: CanteenDuty[];
}

/**
 * Changes one shift's board. `make` gets it as it is and says what should
 * change; the plan that comes back says what did, and how to undo it. Somebody
 * in the way is a 409 that says who.
 */
export async function changeBoard(shift: OneShift, by: string, make: (now: BoardNow) => CrewChange): Promise<Changed> {
  try {
    return await allOrNothing(async (tx) => {
      await holdBoard(tx, shift, by);
      const now: BoardNow = {
        rows: await boardFor(shift, tx),
        canteen: (await canteenFor(shift, tx)).map((c) => ({ id: c.user_id, name: c.user_name ?? "Somebody" })),
        not_in: await notInFor(shift, tx),
        records: await tx.rawQueryAll<BoardNow["records"][number]>(
          `SELECT firefighter_id AS id, to_station, reason, notes FROM detachments WHERE detachment_date = $1::date ORDER BY detachments.id DESC`,
          shift.shift_date,
        ),
      };
      const plan = planChange(now, make(now));
      await save(tx, shift, plan, by);
      return { plan, rows: await boardFor(shift, tx), canteen: await canteenFor(shift, tx) };
    });
  } catch (err) {
    if (err instanceof Stopped) throw APIError.alreadyExists(err.message);
    throw err;
  }
}

/** Somebody's line on a board. */
export const lineOf = <R extends BoardRow>(rows: R[], who: Who): R | undefined => rows.find((r) => samePerson(whoIs(r), who));

interface Person {
  id: string;
  role: string;
  /** On this watch, or booked to ride with it. Anyone else is a change of shift. */
  expected: boolean;
}

/** People being added to something. Somebody who's left the hub since the page was opened stops it. */
async function whoAre(tx: Tx, { watch, shift_date }: OneShift, ids: string[]): Promise<Map<string, Person>> {
  if (ids.length === 0) return new Map();
  const found = await tx.rawQueryAll<Person>(
    `SELECT u.id, u.role,
            (COALESCE(LOWER(u.watch_unit) = LOWER($1) OR LOWER(p.watch) = LOWER($1), FALSE) AND ${onWatchHereSql("p")})
            OR EXISTS (
              SELECT 1 FROM shift_adjustments sa
              WHERE sa.start_date::date <= $3::date AND sa.end_date::date >= $3::date
                AND ((sa.covering_user_id = u.id AND LOWER($1) IN (LOWER(sa.watch_unit), LOWER(sa.covering_watch)))
                  OR (sa.user_id = u.id AND LOWER(sa.covering_watch) = LOWER($1)))
            ) AS expected
     FROM users u LEFT JOIN firefighter_profiles p ON p.user_id = u.id
     WHERE u.id = ANY($2::text[]) AND u.left_at IS NULL`,
    watch, ids, shift_date,
  );
  const people = new Map(found.map((p) => [p.id, p]));
  if (ids.some((id) => !people.has(id))) {
    throw APIError.notFound(`${ids.length === 1 ? "They aren't" : "Somebody there isn't"} on the hub any more. Refresh the page and try again.`);
  }
  return people;
}

const columns = (to: Place) => ("seat" in to
  ? { appliance: to.seat.pump, role: to.seat.role, seat: to.seat.n, station: null, notes: null }
  : { appliance: "detached", role: "detached", seat: null, station: to.detached.to_station ?? null, notes: to.detached.notes ?? null });

async function save(tx: Tx, shift: OneShift, plan: CrewPlan, by: string): Promise<void> {
  const { watch, shift_date, shift_type } = shift;
  const idOf = (w: Who) => (w.id ? [w.id] : []);
  const people = await whoAre(tx, shift, [...new Set([...plan.on.flatMap((o) => idOf(o.who)), ...plan.canteen.on, ...plan.not_in.on])]);
  if (plan.canteen.on.some((id) => people.get(id)!.role !== "FF")) throw APIError.failedPrecondition("Watch and Crew Commanders don't do canteen");
  // In the same order every time, so two boards can't each wait for the other.
  const names = new Map<string, string>();
  for (const id of plan.rota.flatMap((r) => idOf(r.who)).sort()) names.set(id, (await holdPerson(tx, id)).name);

  const old = [...plan.off, ...plan.move.map((m) => m.row)];
  // Out of their seats first, so two who swap aren't in one seat on the way.
  if (old.length) await tx.rawExec(`UPDATE shift_crewing SET seat = NULL WHERE id = ANY($1::bigint[])`, old);
  for (const { row, n } of plan.number) await tx.rawExec(`UPDATE shift_crewing SET seat = $2::int WHERE id = $1`, row, n);
  for (const { row, to } of plan.move) {
    const c = columns(to);
    await tx.rawExec(
      `INSERT INTO shift_crewing
         (watch, shift_date, shift_type, appliance, crew_role, seat, user_id, external_name, is_change_of_shift, to_station, notes, created_by)
       SELECT watch, shift_date, shift_type, $2::text, $3::text, $4::int, user_id, external_name, is_change_of_shift, $5::text,
              CASE WHEN 'detached' IN (appliance, $2::text) THEN $6::text ELSE notes END, $7::text
       FROM shift_crewing WHERE id = $1`,
      row, c.appliance, c.role, c.seat, c.station, c.notes, by,
    );
  }
  if (old.length) await tx.rawExec(`DELETE FROM shift_crewing WHERE id = ANY($1::bigint[])`, old);
  for (const { who, to } of plan.on) {
    const c = columns(to);
    await tx.rawExec(
      `INSERT INTO shift_crewing
         (watch, shift_date, shift_type, appliance, crew_role, seat, user_id, external_name, is_change_of_shift, to_station, notes, created_by)
       VALUES ($1, $2::date, $3, $4, $5, $6::int, $7, $8, $9::boolean, $10, $11, $12)`,
      watch, shift_date, shift_type, c.appliance, c.role, c.seat,
      who.id ?? null, who.id ? null : who.name ?? null, !(who.id && people.get(who.id)!.expected), c.station, c.notes, by,
    );
  }

  for (const { who, to } of plan.rota) {
    if (!who.id) continue; // a name typed in isn't on the rota: it counts the watch
    if (!to) await offTheRota(tx, who.id, shift_date);
    else if (to.to_station) {
      await recordDetachment(tx, {
        firefighter_id: who.id, firefighter_name: names.get(who.id)!, home_watch: watch,
        to_station: to.to_station, detachment_date: shift_date, reason: to.reason, notes: to.notes, by,
      });
    }
  }

  const here = [watch, shift_date, shift_type] as const;
  if (plan.canteen.off.length) {
    await tx.rawExec(
      `DELETE FROM canteen_duties WHERE LOWER(watch) = LOWER($1) AND shift_date = $2::date AND shift_type = $3 AND user_id = ANY($4::text[])`,
      ...here, plan.canteen.off,
    );
  }
  for (const id of plan.canteen.on) {
    await tx.rawExec(
      `INSERT INTO canteen_duties (watch, shift_date, shift_type, user_id, created_by) VALUES ($1, $2::date, $3, $4, $5)
       ON CONFLICT (LOWER(watch), shift_date, shift_type, user_id) DO NOTHING`,
      ...here, id, by,
    );
  }
  if (plan.not_in.off.length) {
    await tx.rawExec(
      `DELETE FROM shift_not_in WHERE LOWER(watch) = LOWER($1) AND shift_date = $2::date AND shift_type = $3 AND user_id = ANY($4::text[])`,
      ...here, plan.not_in.off,
    );
  }
  for (const id of plan.not_in.on) {
    await tx.rawExec(
      `INSERT INTO shift_not_in (watch, shift_date, shift_type, user_id, marked_by) VALUES ($1, $2::date, $3, $4, $5)
       ON CONFLICT (LOWER(watch), shift_date, shift_type, user_id) DO NOTHING`,
      ...here, id, by,
    );
  }
}
