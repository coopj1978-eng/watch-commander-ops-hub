import type { DriverPathwayStatus } from "~backend/profile/types";

// The driver pathway is the one record of driving (John, Dec 2026). Someone
// is a Driver the moment they pass ERD, its last step; before that they're on
// the pathway, at a stage. People's search and filters and the Driver
// pathway page all read it from here (the server's version is lib/driving.ts).

export const PATHWAY_STAGES: { value: DriverPathwayStatus; label: string; short: string }[] = [
  { value: "medical_due", label: "Medical due", short: "Medical" },
  { value: "application_sent", label: "Application sent", short: "Application" },
  { value: "awaiting_theory", label: "Awaiting theory", short: "Theory" },
  { value: "awaiting_course", label: "Awaiting course", short: "Course" },
  { value: "passed_LGV", label: "Passed LGV", short: "Passed LGV" },
  { value: "awaiting_ERD", label: "Awaiting ERD", short: "Awaiting ERD" },
];

export const DRIVER_LABEL = "Driver (passed ERD)";

export type PathwayGroup = "driver" | "pathway" | "none";

/** Driver (passed ERD), on the pathway (any stage before), or not on it. */
export function pathwayGroup(status?: string | null): PathwayGroup {
  if (status === "passed") return "driver";
  return PATHWAY_STAGES.some((s) => s.value === status) ? "pathway" : "none";
}

/** "Driver (passed ERD)", the stage's name, or "Not on the pathway". */
export function pathwayLabel(status?: string | null): string {
  if (status === "passed") return DRIVER_LABEL;
  return PATHWAY_STAGES.find((s) => s.value === status)?.label ?? "Not on the pathway";
}

/**
 * The People filter's choices. "passed" is kept as the Drivers value so a
 * filter saved before (or a link) still works.
 */
export const PATHWAY_FILTERS: { value: string; label: string; indent?: boolean }[] = [
  { value: "passed", label: "Drivers (passed ERD)" },
  { value: "pathway", label: "On the pathway (any stage)" },
  ...PATHWAY_STAGES.map((s) => ({ value: s.value, label: s.label, indent: true })),
  { value: "none", label: "Not on the pathway" },
];

/** Does someone at this pathway status fit the filter? An empty filter fits everyone. */
export function matchesPathwayFilter(status: string | null | undefined, filter: string): boolean {
  const f = filter.trim();
  if (!f) return true;
  if (f === "pathway") return pathwayGroup(status) === "pathway";
  if (f === "none") return pathwayGroup(status) === "none";
  return status === f;
}

/** Searching "driver" or "drivers" means the Drivers, by the pathway — not a skill's name. */
export const isDriverSearch = (term: string) => /^\s*drivers?\s*$/i.test(term);
