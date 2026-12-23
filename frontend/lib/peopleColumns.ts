// The columns of the People table: which there are, which show until you
// choose, and what you chose, tidied (kept by lib/usePageSettings).

/** Every column but the name, which always shows. */
export const PEOPLE_COLUMNS = [
  ["watch", "Watch"],
  ["phone", "Phone"],
  ["email", "Email"],
  ["rank", "Rank"],
  ["staffNumber", "Staff number"],
  ["niNumber", "NI number"],
  ["skills", "Skills"],
  ["driverPathway", "Driver pathway"],
  ["absence", "Absence, last 6 months"],
  ["lastConversation", "Last conversation"],
] as const;

export type PeopleColumns = Record<"name" | (typeof PEOPLE_COLUMNS)[number][0], boolean>;

export const DEFAULT_PEOPLE_COLUMNS: PeopleColumns = {
  name: true, watch: true, phone: true, email: true, rank: true, staffNumber: true, niNumber: false,
  skills: true, driverPathway: true, absence: true, lastConversation: true,
};

/** What was kept: a column it doesn't mention (added since) shows as it does for everyone. */
export function tidyColumns(kept: unknown): PeopleColumns | null {
  if (!kept || typeof kept !== "object" || Array.isArray(kept)) return null;
  const o = kept as Record<string, unknown>;
  const out = { ...DEFAULT_PEOPLE_COLUMNS };
  for (const [key] of PEOPLE_COLUMNS) if (typeof o[key] === "boolean") out[key] = o[key];
  return out;
}
