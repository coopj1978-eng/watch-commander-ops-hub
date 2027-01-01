import db from "../db";
import { seatsNow } from "../lib/crewChange";
import type { SeatPlace } from "../lib/seats";
import { onWatchHereSql } from "../lib/station";
import { canteenTurns, detachmentTurns } from "../lib/turns";
import type { OneShift } from "./entries";

/** Somebody who could be given a seat, and what they're qualified for. */
export interface Rider {
  id: string;
  name: string;
  system_role: string; // WC | CC | FF
  rank?: string;
  ba: boolean;
  driver_lgv: boolean;
  driver_erd: boolean;
  oic: boolean;
}

/** Somebody's place in line for canteen or a detachment. */
export interface Turn {
  id: string;
  /** YYYY-MM-DD, the last time they did it. */
  last?: string;
  /** Where they went. */
  to?: string;
}

export interface LastSeat extends SeatPlace {
  id: string;
}

/** The watch's own people on the pumps, the last time it had this kind of shift. */
export interface LastCrew {
  date: string;
  seats: LastSeat[];
}

/** What a WC or CC chooses from to fill a shift in. It comes with the sheet, so there's no wait when they press something. */
export interface SheetPicks {
  /** The watch, and anyone in from another. */
  riders: Rider[];
  /** The watch's firefighters, whoever's waited longest first. */
  canteen: Turn[];
  detached: Turn[];
  /** Everywhere the watch has sent somebody, the latest first, as it was typed in. */
  stations: string[];
  last?: LastCrew;
}

/**
 * Who was on the pumps the last time the watch had this kind of shift. Only
 * its own people who are still here: somebody in from another watch was
 * covering that shift, and a detachment was for that shift too.
 */
export async function lastCrew({ watch, shift_date, shift_type }: OneShift): Promise<LastCrew | undefined> {
  const rows = await db.rawQueryAll<{ id: number; date: string; appliance: string; crew_role: string; seat: number | null; user_id: string }>(
    `SELECT id, date, appliance, crew_role, seat, user_id
     FROM (
       SELECT sc.id, sc.shift_date::text AS date, sc.appliance, sc.crew_role, sc.seat, sc.user_id, sc.created_at,
              RANK() OVER (ORDER BY sc.shift_date DESC) AS back
       FROM shift_crewing sc
       JOIN users u ON u.id = sc.user_id AND u.left_at IS NULL
       LEFT JOIN firefighter_profiles p ON p.user_id = u.id
       WHERE LOWER(sc.watch) = LOWER($1) AND sc.shift_type = $2 AND sc.shift_date < $3::date
         AND sc.appliance <> 'detached' AND sc.is_change_of_shift = FALSE
         AND (LOWER(u.watch_unit) = LOWER($1) OR LOWER(p.watch) = LOWER($1)) AND ${onWatchHereSql("p")}
     ) crew
     WHERE back = 1
     ORDER BY created_at, id`,
    watch, shift_type, shift_date,
  );
  if (rows.length === 0) return undefined;
  const seats = seatsNow(rows).flatMap(({ who, ...seat }) => (who?.id ? [{ ...seat, id: who.id }] : []));
  // A board from before it was stopped could have somebody in two seats.
  return { date: rows[0].date, seats: seats.filter((s, i) => seats.findIndex((x) => x.id === s.id) === i) };
}

/** `people` is everyone who could be given something: the watch, and anyone in from another. */
export async function sheetPicks(shift: OneShift, people: string[]): Promise<SheetPicks> {
  const [riders, canteen, detached, stations, last] = await Promise.all([
    db.rawQueryAll<Rider>(
      `SELECT u.id, u.name, u.role AS system_role, u.rank, COALESCE(p.ba, false) AS ba, COALESCE(p.driver_lgv, false) AS driver_lgv,
              COALESCE(p.driver_erd, false) AS driver_erd, COALESCE(p.oic, false) AS oic
       FROM users u LEFT JOIN firefighter_profiles p ON p.user_id = u.id
       WHERE u.id = ANY($1::text[])
       ORDER BY CASE u.role WHEN 'WC' THEN 1 WHEN 'CC' THEN 2 ELSE 3 END, u.name`,
      people,
    ),
    canteenTurns(shift.watch),
    detachmentTurns(shift.watch),
    db.rawQueryAll<{ to_station: string }>(
      `SELECT to_station FROM detachments WHERE LOWER(home_watch) = LOWER($1) ORDER BY detachment_date DESC, id DESC LIMIT 100`,
      shift.watch,
    ),
    lastCrew(shift),
  ]);
  return {
    riders,
    canteen: canteen.map((t) => ({ id: t.user_id, last: t.last_date ?? undefined })),
    detached: detached.map((t) => ({ id: t.firefighter_id, last: t.last_detachment_date ?? undefined, to: t.last_to_station ?? undefined })),
    stations: stations.map((s) => s.to_station),
    last,
  };
}
