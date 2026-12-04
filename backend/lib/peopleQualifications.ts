// For the Station Assistant's find_people: the qualification filters it takes,
// in the order it offers them (assistant/tools.ts holds the SQL each one
// means), and how a skill's expiry date reads.
export const PEOPLE_QUALIFICATIONS = [
  "Driver",
  "LGV",
  "LGV only, not ERD",
  "On the driver pathway",
  "Hooklift / Prime Mover",
  "BA",
  "OIC",
  "PRPS",
  "Mass Decon",
] as const;
export type PeopleQualification = (typeof PEOPLE_QUALIFICATIONS)[number];

const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** "expired", "due soon" (30 days — the hub's amber) or "due in N days"; null when further off than `within` days. */
export function skillDue(expiry: string | null, today: string, within = 90): string | null {
  if (!expiry) return null;
  if (expiry < today) return "expired";
  if (expiry > addDays(today, within)) return null;
  const days = Math.round((Date.parse(`${expiry}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 86_400_000);
  return days <= 30 ? "due soon" : `due in ${days} days`;
}
