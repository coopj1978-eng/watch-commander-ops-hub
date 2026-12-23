import { useQuery, useQueryClient } from "@tanstack/react-query";
import backend from "@/lib/backend";
import { keepFinished } from "@/lib/shiftPlan";
import type { StripShift } from "@/lib/shiftStrip";
import type { task } from "~backend/client";

/** Shifts opened in full: under "tasks", so anything that changes a task brings them up to date. */
export const SHIFT_PLAN_KEY = ["tasks", "shift-plan"] as const;

/** A shift's cards. The page and the view that shows them share the one copy. */
export function useShiftPlan(shift: StripShift | null) {
  const queryClient = useQueryClient();
  const queryKey = [...SHIFT_PLAN_KEY, shift?.key ?? null];
  return useQuery({
    queryKey,
    queryFn: async (): Promise<task.ShiftPlanResponse> => {
      const fresh = await backend.task.shiftPlan({ date: shift!.date, type: shift!.type });
      const before = queryClient.getQueryData<task.ShiftPlanResponse>(queryKey);
      return { ...fresh, items: keepFinished(before?.items, fresh.items) };
    },
    enabled: !!shift,
    staleTime: 30_000,
    refetchInterval: 60_000,
  });
}
