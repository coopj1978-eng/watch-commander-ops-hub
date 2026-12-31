import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/App";
import backend from "@/lib/backend";
import { useIsCrewCommander } from "@/lib/rbac";
import { sheetShift, type SheetShift } from "@/lib/rollCall";
import { crewingShiftFor } from "@/lib/shiftRota";

/** Every shift's sheet. Whatever changes a board, a booking or an absence refreshes it. */
export const CREW_SHEET_KEY = "crew-sheet";

/**
 * One shift's roll call sheet, for a WC or CC: who's on each pump, the canteen,
 * who's detached and who's off, already put together by the server. Asked again
 * every minute, as somebody else may be changing the board. `extra`: the page is
 * whole without it (lib/loads.ts).
 */
export function useCrewSheet(shift: SheetShift | null, extra = false) {
  const theirs = useIsCrewCommander();
  return useQuery({
    queryKey: [CREW_SHEET_KEY, shift?.watch, shift?.date, shift?.label],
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
