import { APIError } from "encore.dev/api";
import db from "../db";
import { HANDBOOK_TRIGGERS, checkSickness, type DutyDayCheck, type SicknessRow, type TriggerStage, type TriggerThresholds } from "./sicknessMath";
import { watchShiftOn } from "./shiftRota";
import { notifyTriggersHit } from "./absenceAccess";

export { ukTodayIso } from "./sicknessMath";

/** Was a date one of this person's rostered shifts? Undefined when their watch has no rota. */
export async function dutyDayCheckFor(userId: string): Promise<DutyDayCheck> {
  const row = await db.queryRow<{ watch: string | null }>`
    SELECT COALESCE(u.watch_unit, fp.watch) AS watch
    FROM users u LEFT JOIN firefighter_profiles fp ON fp.user_id = u.id
    WHERE u.id = ${userId}
  `;
  return dutyDayCheckForWatch(row?.watch);
}

/** Was a date one of this watch's rostered shifts? Undefined when the watch has no rota. */
export function dutyDayCheckForWatch(watch: string | null | undefined): DutyDayCheck {
  if (!watch || !watchShiftOn(watch, "2026-01-01")) return undefined;
  return (iso) => {
    const s = watchShiftOn(watch, iso);
    return s === "1st Day" || s === "2nd Day" || s === "1st Night" || s === "2nd Night";
  };
}

/**
 * Recompute and store someone's six-month sickness totals and whether they've
 * reached the absence triggers (6 and 12 months, the Attendance Management
 * Handbook's). Their watch's WC/CC are told when they first reach them.
 */
export async function recalcTriggersForUser(userId: string, thresholds?: TriggerThresholds) {
  const rows: SicknessRow[] = [];
  for await (const r of db.query<SicknessRow>`
    SELECT start_date, end_date, returned_to_work_at
    FROM absences
    WHERE firefighter_id = ${userId} AND type = 'sickness' AND status = 'approved'
  `) {
    rows.push(r);
  }

  const check = checkSickness(rows, undefined, await dutyDayCheckFor(userId), thresholds ?? (await triggerThresholds()));
  const { episodes, days } = check.six;
  const stage: TriggerStage = check.met.length ? "Hit" : "None";

  // Lock the row while reading the old flag so two recalculations at once
  // can't both see the change and notify twice.
  const previous = await db.queryRow<{ trigger_stage: string | null }>`
    UPDATE firefighter_profiles fp
       SET rolling_sick_episodes = ${episodes},
           rolling_sick_days = ${days},
           trigger_stage = ${stage},
           updated_at = NOW()
      FROM (SELECT trigger_stage FROM firefighter_profiles WHERE user_id = ${userId} FOR UPDATE) prev
     WHERE fp.user_id = ${userId}
    RETURNING prev.trigger_stage
  `;

  const previousStage: TriggerStage = previous?.trigger_stage === "Hit" ? "Hit" : "None";
  if (previous && stage === "Hit" && previousStage !== "Hit") {
    await notifyTriggersHit(userId, check.met);
  }
  return {
    rolling_sick_episodes: episodes,
    rolling_sick_days: days,
    trigger_stage: stage,
    previous_trigger_stage: previousStage,
    changed: previousStage !== stage,
  };
}

/** The absence triggers in force (Settings), or the Handbook's if none are saved. */
export async function triggerThresholds(): Promise<TriggerThresholds> {
  return (await db.queryRow<TriggerThresholds>`
    SELECT trigger_6m_instances, trigger_6m_days, trigger_12m_instances, trigger_12m_days
    FROM system_settings ORDER BY id DESC LIMIT 1
  `) ?? HANDBOOK_TRIGGERS;
}

/** Recheck everyone (nightly, and when the triggers are changed in Settings). */
export async function recalcEveryone(): Promise<number> {
  const thresholds = await triggerThresholds();
  const ids: string[] = [];
  for await (const row of db.query<{ user_id: string }>`
    SELECT user_id FROM firefighter_profiles WHERE user_id IS NOT NULL
  `) {
    ids.push(row.user_id);
  }
  for (const id of ids) {
    try {
      await recalcTriggersForUser(id, thresholds);
    } catch (err) {
      console.error(`Trigger recalculation failed for ${id}:`, err);
    }
  }
  return ids.length;
}

/** Never let a trigger recalculation failure break the sickness action that caused it. */
export async function recalcTriggersSafely(userId: string) {
  try {
    await recalcTriggersForUser(userId);
  } catch (err) {
    console.error(`Trigger recalculation failed for ${userId}:`, err);
  }
}

/** Refuse a new sickness while the person already has one open — book them back fit (or edit it) instead. */
export async function assertNoOpenSickness(userId: string) {
  const open = await db.queryRow<{ start_date: Date | string }>`
    SELECT start_date FROM absences
     WHERE firefighter_id = ${userId}
       AND type = 'sickness'
       AND status IN ('approved', 'pending')
       AND returned_to_work_at IS NULL
     ORDER BY start_date DESC
     LIMIT 1
  `;
  if (open) {
    const since = new Date(open.start_date).toLocaleDateString("en-GB");
    throw APIError.failedPrecondition(
      `Already booked sick since ${since}. Book them back fit or edit that record instead of logging a new one.`
    );
  }
}
