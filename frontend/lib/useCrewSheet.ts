import { hashKey, useQuery, type QueryClient } from "@tanstack/react-query";
import { useAuth } from "@/App";
import backend from "@/lib/backend";
import { CALENDAR_EVENTS_KEY, CALENDAR_STRENGTH_KEY } from "@/lib/calendarQueries";
import { useIsCrewCommander } from "@/lib/rbac";
import { sheetShift, type SheetShift } from "@/lib/rollCall";
import { crewingShiftFor } from "@/lib/shiftRota";

/** Every shift's sheet. A booking or an absence refreshes it too. */
export const CREW_SHEET_KEY = "crew-sheet";
export const crewSheetKey = (s: SheetShift | null) => [CREW_SHEET_KEY, s?.watch, s?.date, s?.label];

/** Everything that shows who's crewing a shift, or whose turn it is for canteen or to be detached. */
const SHOWS_CREW = [
  [CREW_SHEET_KEY], ["crewing"], ["wc-shift-crewing"], ["crewing-strength"], [CALENDAR_STRENGTH_KEY], [CALENDAR_EVENTS_KEY, "my-shifts"],
  ["canteen"], ["canteen-rota"], ["canteen-history"], ["detachments-rota"], ["detachments-history"],
];

/**
 * Whatever changes a board calls this, so every page it's on catches up. That's
 * every shift's sheet, as turns are counted over all of them. `have` is the
 * sheet that came back with the change, so it isn't asked for again.
 */
export function refreshCrew(client: QueryClient, have?: unknown[]) {
  const got = have && hashKey(have);
  for (const queryKey of SHOWS_CREW) void client.invalidateQueries({ queryKey, predicate: (q) => q.queryHash !== got });
}

/**
 * One shift's roll call sheet, for a WC or CC: who's on each pump, the canteen,
 * who's detached and who's off, already put together by the server. Asked again
 * every minute, as somebody else may be changing the board. `extra`: the page is
 * whole without it (lib/loads.ts).
 */
export function useCrewSheet(shift: SheetShift | null, extra = false) {
  const theirs = useIsCrewCommander();
  return useQuery({
    queryKey: crewSheetKey(shift),
    queryFn: () => backend.crewing.sheet({ watch: shift!.watch, shift_date: shift!.date, shift_type: shift!.label }),
    enabled: theirs && !!shift,
    staleTime: 15_000,
    refetchInterval: 60_000,
    meta: { extra },
  });
}

/** Your own watch's shift that's on, or coming on later today: nothing on a rest day. */
export function useTodaysCrewSheet(enabled = true, extra = false) {
  const { user } = useAuth();
  const on = crewingShiftFor(user?.watch_unit ?? "", new Date());
  const shift = on && sheetShift(on.shiftDate, on.shiftType);
  return { shift, ...useCrewSheet(enabled ? shift : null, extra) };
}
