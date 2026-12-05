/**
 * Giving a task to someone (John, Nov 2026): a Watch or Crew Commander — or
 * the admin — can give a task to anyone at this station, on any watch.
 * Anyone can take a task themselves, or hand one back (nobody).
 * No Encore imports, so it can be unit-tested directly.
 */

/** Why this person can't give the task to `assignee`, or null when they can. */
export function assignRefusal(
  who: { userID: string; role: string; isAdmin?: boolean },
  assignee: string | null,
): string | null {
  if (!assignee || assignee === who.userID) return null;
  if (who.role === "WC" || who.role === "CC" || who.isAdmin) return null;
  return "Only a Watch or Crew Commander can give a task to someone else.";
}
