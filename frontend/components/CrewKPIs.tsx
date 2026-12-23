import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/App";
import { DidntLoad } from "@/components/DidntLoad";
import backend from "@/lib/backend";
import { didntLoad } from "@/lib/loads";
import { cn } from "@/lib/utils";
import { Skeleton } from "@/components/ui/skeleton";

/**
 * A crew commander's watch in five figures: a row on a computer, a short list
 * on a phone. (Dec 2026: it was six tall cards with a number in each.) Red and
 * amber only when there's something to chase.
 */
export function CrewKPIs() {
  const { user } = useAuth();
  const q = useQuery({
    queryKey: ["crew-stats"],
    queryFn: async () => backend.crew.getStats(),
  });
  const stats = q.data;
  const failed = didntLoad(q);

  if (!stats && !failed) return <Skeleton className="h-28 w-full rounded-2xl" />;

  const figures = !stats ? [] : [
    { label: "Firefighters", value: stats.total_firefighters },
    { label: "Tasks done", value: `${stats.completed_tasks} of ${stats.total_tasks}` },
    { label: "Tasks overdue", value: stats.overdue_tasks, tone: stats.overdue_tasks > 0 && "text-destructive" },
    { label: "Inspections in the next 14 days", value: stats.upcoming_inspections },
    { label: "One-to-ones overdue", value: stats.overdue_one_to_ones, tone: stats.overdue_one_to_ones > 0 && "text-warning" },
  ];

  return (
    <section aria-label="Your watch in figures" className="rounded-2xl border border-border/70 bg-card p-4 shadow-card sm:p-5">
      <h2 className="text-sm font-semibold">{user?.watch_unit ? `${user.watch_unit} Watch` : "Your watch"} in figures</h2>
      {failed ? <DidntLoad what="The figures" of={q} className="mt-3" /> : (
        <dl className="mt-1.5 divide-y divide-border/50 md:mt-3 md:grid md:grid-cols-5 md:divide-x md:divide-y-0">
          {figures.map((f) => (
            <div key={f.label} className="flex items-baseline justify-between gap-3 py-2.5 md:flex-col-reverse md:items-start md:justify-end md:gap-1 md:px-4 md:py-0 md:first:pl-0 md:last:pr-0">
              <dt className="text-sm text-muted-foreground md:text-xs">{f.label}</dt>
              <dd className={cn("text-base font-semibold tabular-nums md:text-2xl md:leading-tight", f.tone)}>{f.value}</dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}
