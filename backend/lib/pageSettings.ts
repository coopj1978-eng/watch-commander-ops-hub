/**
 * How someone last left a page (People's filters and columns), kept on their
 * account so it's the same on any computer or phone, and a browser that
 * forgets when it closes doesn't lose it (John, 23 Dec 2026: "it should auto
 * save to your preference"). What's inside is the page's own business: it
 * tidies whatever comes back. A page that wants to keep something adds its
 * name here. No Encore imports, so it can be unit-tested directly.
 */
export const PAGE_SETTINGS = [
  "people-filters", "people-columns", "driver-pathway",
  "tasks-board", "tasks-list", "tasks-shifts", "training", "hydrants",
] as const;
export type PageSettingName = (typeof PAGE_SETTINGS)[number];

/** Far more than any page's filters need, and too little to fill the database with. */
export const MOST_LETTERS = 4000;

/** Why this can't be kept, or null when it can. */
export function whyNotKept(name: string, value: string): string | null {
  if (!(PAGE_SETTINGS as readonly string[]).includes(name)) return "No page keeps a setting by that name.";
  if (value.length > MOST_LETTERS) return "That's too much to keep.";
  try {
    const inside: unknown = JSON.parse(value);
    if (inside && typeof inside === "object" && !Array.isArray(inside)) return null;
  } catch { /* not JSON: said below */ }
  return "That isn't a page's settings.";
}
