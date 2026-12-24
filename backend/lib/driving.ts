import db from "../db";
import { syncSkillReminders } from "./skillReminders";

// Driving (John, Dec 2026). A firefighter passes their LGV, drives about 100
// miles in normal conditions, then passes ERD — blue-light emergency response
// driving, done on the RRU. The driver pathway is the indicator: the moment
// ERD is passed they're a **Driver**, and can drive the pumps and the prime
// mover. Passed LGV on its own is a step on the pathway, not a Driver.
// Working the hooklift itself needs the Hooklift / Prime Mover course (a
// separate tick).
//
// The driver pathway is the one place driving is recorded. The LGV and ERD
// ticks (read by crewing, Head for Head and flexi checks) and the LGV and ERD
// entries on the Skills tab (where ERD's refresher date is kept) follow it.

export const PATHWAY_STEPS = [
  "medical_due",
  "application_sent",
  "awaiting_theory",
  "awaiting_course",
  "passed_LGV",
  "awaiting_ERD",
  "passed",
] as const;
export type PathwayStep = (typeof PATHWAY_STEPS)[number];

export const PATHWAY_LABELS: Record<PathwayStep, string> = {
  medical_due: "Medical due",
  application_sent: "Application sent",
  awaiting_theory: "Awaiting theory",
  awaiting_course: "Awaiting course",
  passed_LGV: "Passed LGV",
  awaiting_ERD: "Awaiting ERD",
  passed: "Driver (passed ERD)",
};

/** ERD needs a refresher this often (John believes 3 years — to confirm). */
export const ERD_REFRESH_YEARS = 3;

export const LGV_SKILL = { skill: "LGV", names: ["lgv", "driver - lgv", "lgv driver"] };
export const ERD_SKILL = { skill: "ERD", names: ["erd", "driver - erd", "erd driver", "erd (blue lights)", "blue lights", "blue light"] };

/** Skill names that are set on the driver pathway, not the Skills tab. */
export function isDrivingSkill(name: string): boolean {
  const n = name.trim().toLowerCase();
  return LGV_SKILL.names.includes(n) || ERD_SKILL.names.includes(n);
}
export const DRIVING_SKILL_MESSAGE =
  "LGV and ERD are set on the driver pathway on the person's Overview, so they always match it. You can still change the ERD refresher dates here.";

const stepIndex = (s?: string | null) => PATHWAY_STEPS.indexOf((s ?? "") as PathwayStep);

export function isPathwayStep(s: unknown): s is PathwayStep {
  return typeof s === "string" && (PATHWAY_STEPS as readonly string[]).includes(s);
}

/** The ticks a pathway step means. */
export function ticksFromPathway(status?: string | null): { lgv: boolean; erd: boolean } {
  return { lgv: stepIndex(status) >= stepIndex("passed_LGV"), erd: status === "passed" };
}

/**
 * The pathway step for LGV/ERD ticks given on their own (the Notion import,
 * an older screen). ERD can't be held without LGV, so ERD means a Driver.
 */
export function pathwayFromTicks(current: string | null | undefined, lgv: boolean, erd: boolean): PathwayStep | null {
  const at = stepIndex(current);
  if (erd) return "passed";
  if (lgv) return current === "passed_LGV" || current === "awaiting_ERD" ? current : "passed_LGV";
  // No LGV: keep an earlier step, but not one that says they've passed.
  return at >= 0 && at < stepIndex("passed_LGV") ? (current as PathwayStep) : null;
}

/** For existing records: whichever of the ticks and the pathway is further along. */
export function furthestStep(current: string | null | undefined, lgv: boolean, erd: boolean): PathwayStep | null {
  const fromTicks = erd ? "passed" : lgv ? "passed_LGV" : null;
  const a = stepIndex(current), b = stepIndex(fromTicks);
  if (a < 0 && b < 0) return null;
  return PATHWAY_STEPS[Math.max(a, b)];
}

export interface DrivingRow {
  driver_lgv?: boolean | null;
  driver_erd?: boolean | null;
  driver_pathway_status?: string | null;
}

/** A Driver: LGV and ERD (blue lights) — can take a pump's Driver seat. */
export const isDriver = (p: DrivingRow) => !!p.driver_lgv && !!p.driver_erd;

/** How someone's driving reads, in a word or two. */
export function drivingLabel(p: DrivingRow): string {
  if (isDriver(p)) return "Driver (passed ERD)";
  if (p.driver_lgv) {
    return p.driver_pathway_status === "awaiting_ERD"
      ? "On the driver pathway: Awaiting ERD — not a Driver yet"
      : "On the driver pathway: Passed LGV — not a Driver until ERD";
  }
  const at = stepIndex(p.driver_pathway_status);
  return at >= 0 ? `On the driver pathway: ${PATHWAY_LABELS[PATHWAY_STEPS[at]]}` : "Not a driver";
}

export function dayString(d: Date | string | null | undefined): string | undefined {
  if (!d) return undefined;
  return (d instanceof Date ? d.toISOString() : String(d)).split("T")[0];
}

/** The pathway as a profile shows it. */
export function pathwayView(
  status: string | null | undefined,
  lgvPassed: Date | string | null | undefined,
  erdPassed: Date | string | null | undefined,
): { status: PathwayStep; lgvPassedDate?: string; erdPassedDate?: string } | undefined {
  if (!isPathwayStep(status)) return undefined;
  return { status, lgvPassedDate: dayString(lgvPassed), erdPassedDate: dayString(erdPassed) };
}

/** The ERD refresher is due this long after it was passed. */
export function erdExpiry(passed: string): string {
  const d = new Date(`${passed}T12:00:00Z`);
  d.setUTCFullYear(d.getUTCFullYear() + ERD_REFRESH_YEARS);
  return d.toISOString().slice(0, 10);
}

/**
 * Brings the LGV/ERD ticks and Skills-tab entries into line with the
 * person's pathway step. A new ERD entry gets the date ERD was passed, its
 * refresher date and a reminder 30 days before, as the Skills tab gives any
 * other; dates already on an entry are left alone.
 */
export async function syncDriving(profileId: number): Promise<void> {
  const p = await db.rawQueryRow<{ status: string | null; erd_passed: Date | null }>(
    `SELECT driver_pathway_status AS status, driver_pathway_erd_passed_date AS erd_passed FROM firefighter_profiles WHERE id = $1`,
    profileId
  );
  if (!p) return;
  const { lgv, erd } = ticksFromPathway(p.status);
  await db.rawExec(`UPDATE firefighter_profiles SET driver_lgv = $2, driver_erd = $3 WHERE id = $1`, profileId, lgv, erd);

  for (const [held, s] of [[lgv, LGV_SKILL], [erd, ERD_SKILL]] as const) {
    if (held) {
      await db.rawExec(
        `INSERT INTO skill_renewals (profile_id, skill_name)
         SELECT $1, $2 WHERE NOT EXISTS (SELECT 1 FROM skill_renewals WHERE profile_id = $1 AND lower(trim(skill_name)) = ANY($3::text[]))`,
        profileId, s.skill, s.names
      );
    } else {
      await db.rawExec(`DELETE FROM skill_renewals WHERE profile_id = $1 AND lower(trim(skill_name)) = ANY($2::text[])`, profileId, s.names);
    }
  }

  const passed = dayString(p.erd_passed);
  if (erd && passed) {
    await db.rawExec(
      `UPDATE skill_renewals SET acquired_date = COALESCE(acquired_date, $3::date), expiry_date = COALESCE(expiry_date, $4::date),
         reminder_date = CASE WHEN expiry_date IS NULL THEN COALESCE(reminder_date, $4::date - 30) ELSE reminder_date END, updated_at = NOW()
       WHERE profile_id = $1 AND lower(trim(skill_name)) = ANY($2::text[])`,
      profileId, ERD_SKILL.names, passed, erdExpiry(passed)
    );
  }
  await syncSkillReminders(profileId);
}
