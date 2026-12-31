import type { QueryClient } from "@tanstack/react-query";

/** The calendar page's events (one query since Nov 2026). Anything that adds,
 *  moves or removes a calendar entry calls this so the calendar catches up. */
export const CALENDAR_EVENTS_KEY = "cal-events";

/** The riding count on each shift (WC/CC) — bookings change it too. */
export const CALENDAR_STRENGTH_KEY = "cal-strength";

/** The yearly schedule's orange days, purple shifts and the like. */
export const ROSTER_DAYS_KEY = "roster-days";

export function refreshCalendar(queryClient: QueryClient) {
  queryClient.invalidateQueries({ queryKey: [CALENDAR_EVENTS_KEY] });
  queryClient.invalidateQueries({ queryKey: [CALENDAR_STRENGTH_KEY] });
  queryClient.invalidateQueries({ queryKey: ["schedule"] }); // what's on, on Home
}

/** Everything a booking shows on. Anything that books someone on or off a
 *  shift, or changes or deletes that, calls this. */
export function refreshBookings(queryClient: QueryClient) {
  refreshCalendar(queryClient);
  for (const key of [
    "shift-adjustments", "shift-adjustments-mine", "shift-adjustments-for-profile", "shift-adjustments-inbound",
    ROSTER_DAYS_KEY, "crewing-roster", "crewing-strength", "crew-sheet",
    "toil-balance", "toil-entries", "toil-pending", "toil-watch-balance",
  ]) {
    queryClient.invalidateQueries({ queryKey: [key] });
  }
}
