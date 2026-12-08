// The crewing qualifications on a profile and the skill each one is — the
// same list as the server's lib/qualifications.ts, which keeps the ticks and
// the skills in step (Nov 2026). `names` are the skill names that count.
//
// Driving isn't a tick (Dec 2026): it follows the driver pathway (the
// server's lib/driving.ts). Someone is a **Driver** the moment they pass ERD
// (blue-light emergency response driving, done on the RRU), the pathway's last
// step: then they can take a pump's Driver seat and drive the prime mover.
// Passed LGV alone is a step on the way. Working the hooklift needs the
// Hooklift / Prime Mover course.

export type QualificationKey = "oic" | "ba" | "prps" | "mass_decon" | "hooklift_operator";

export const QUALIFICATIONS: { key: QualificationKey; short: string; label: string; names: string[] }[] = [
  { key: "oic", short: "OIC", label: "Officer in charge", names: ["oic"] },
  { key: "ba", short: "BA", label: "Breathing apparatus", names: ["ba"] },
  { key: "prps", short: "PRPS", label: "Respiratory protection", names: ["prps trained", "prps"] },
  { key: "mass_decon", short: "Decon", label: "Mass decontamination", names: ["mass decon"] },
  { key: "hooklift_operator", short: "Hooklift", label: "Hooklift / Prime Mover", names: ["hooklift / prime mover", "hooklift operator", "hooklift", "prime mover"] },
];

/** Whether a skill record is one of the crewing qualifications. */
export function qualificationForSkill(skillName: string): QualificationKey | null {
  const n = skillName.trim().toLowerCase();
  return QUALIFICATIONS.find((q) => q.names.includes(n))?.key ?? null;
}

const LGV_NAMES = ["lgv", "driver - lgv", "lgv driver"];
const ERD_NAMES = ["erd", "driver - erd", "erd driver", "erd (blue lights)", "blue lights", "blue light"];

/** "lgv" / "erd" for the skills the driver pathway sets, else null. */
export function drivingSkill(skillName: string): "lgv" | "erd" | null {
  const n = skillName.trim().toLowerCase();
  return LGV_NAMES.includes(n) ? "lgv" : ERD_NAMES.includes(n) ? "erd" : null;
}

export interface DrivingTicks { driver_lgv?: boolean | null; driver_erd?: boolean | null }

/** A Driver: LGV and ERD (blue lights). */
export const isDriver = (p: DrivingTicks) => !!p.driver_lgv && !!p.driver_erd;

/** "Driver" (passed ERD) or null — passed LGV alone is a step on the pathway. */
export function drivingShort(p: DrivingTicks): "Driver" | null {
  return isDriver(p) ? "Driver" : null;
}
