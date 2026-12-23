import { useQuery } from "@tanstack/react-query";
import { differenceInCalendarDays, format } from "date-fns";
import { DidntLoad } from "@/components/DidntLoad";
import backend from "@/lib/backend";
import { didntLoad } from "@/lib/loads";
import { useMyCrew } from "@/lib/myCrew";
import { INSPECTION_TYPE } from "@/components/tasks/ShiftEvents";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";

/** The next ten inspections your crew are down for, soonest first. */
export function CrewUpcomingInspections() {
  const crew = useMyCrew();
  const ids = crew.data?.map((m) => m.id);

  const q = useQuery({
    queryKey: ["crew-inspections", ids],
    queryFn: async () => {
      const { inspections } = await backend.inspection.list({ limit: 200 });
      return inspections
        .filter((i) => i.status !== "Complete" && i.assigned_crew_ids?.some((id) => ids!.includes(id)))
        .sort((a, b) => new Date(a.scheduled_for).getTime() - new Date(b.scheduled_for).getTime())
        .slice(0, 10);
    },
    enabled: !!ids,
  });

  return (
    <section aria-label="Coming inspections" className="rounded-2xl border border-border/70 bg-card p-4 shadow-card sm:p-5">
      <h2 className="text-sm font-semibold">Coming inspections</h2>
      {didntLoad(crew, q) ? (
        <DidntLoad what="The inspections" of={[crew, q]} className="mt-3" />
      ) : crew.isLoading || q.isLoading ? (
        <Skeleton className="mt-3 h-24 w-full" />
      ) : !q.data?.length ? (
        <p className="mt-3 text-sm text-muted-foreground">None booked for your crew.</p>
      ) : (
        <ul className="mt-1.5 divide-y divide-border/50">
          {q.data.map((i) => {
            const on = new Date(i.scheduled_for);
            const late = differenceInCalendarDays(on, new Date()) < 0;
            return (
              <li key={i.id} className="flex min-h-[3.25rem] items-center gap-3 py-2">
                <span className="w-[4.75rem] shrink-0 text-sm font-semibold leading-tight">{format(on, "EEE d MMM")}</span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{i.address}</p>
                  <p className="truncate text-xs text-muted-foreground">
                    {[INSPECTION_TYPE[i.type], i.status === "InProgress" && "started", i.notes].filter(Boolean).join(", ")}
                  </p>
                </div>
                {late ? <Badge variant="danger">Overdue</Badge> : i.priority === "High" ? <Badge variant="warning">High priority</Badge> : null}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
