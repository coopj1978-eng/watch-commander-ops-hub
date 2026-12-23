import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { differenceInCalendarDays, format } from "date-fns";
import { DidntLoad } from "@/components/DidntLoad";
import backend from "@/lib/backend";
import { didntLoad } from "@/lib/loads";
import { useMyCrew } from "@/lib/myCrew";
import { PersonAvatar } from "@/components/PersonAvatar";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";

/** Calendar days, so one tomorrow says "Tomorrow" however few hours off it is. */
function whenDue(days: number): { label: string; variant: "danger" | "warning" | "secondary" } {
  if (days < 0) return { label: `${-days} day${days === -1 ? "" : "s"} overdue`, variant: "danger" };
  const label = days === 0 ? "Today" : days === 1 ? "Tomorrow" : `In ${days} days`;
  return { label, variant: days <= 7 ? "warning" : "secondary" };
}

/** When each of your firefighters is next due a one-to-one, soonest first. */
export function CrewOneToOnes() {
  const crew = useMyCrew();
  const ids = crew.data?.map((m) => m.id);

  const q = useQuery({
    queryKey: ["crew-profiles", ids],
    queryFn: async () => {
      const { profiles } = await backend.profile.list({ limit: 200 });
      return profiles
        .filter((p) => ids!.includes(p.user_id) && p.next_one_to_one_date)
        .sort((a, b) => new Date(a.next_one_to_one_date!).getTime() - new Date(b.next_one_to_one_date!).getTime());
    },
    enabled: !!ids?.length,
  });

  return (
    <section aria-label="One-to-ones" className="rounded-2xl border border-border/70 bg-card p-4 shadow-card sm:p-5">
      <h2 className="text-sm font-semibold">One-to-ones</h2>
      {didntLoad(crew, q) ? (
        <DidntLoad what="The one-to-ones" of={[crew, q]} className="mt-3" />
      ) : crew.isLoading || q.isLoading ? (
        <Skeleton className="mt-3 h-24 w-full" />
      ) : !q.data?.length ? (
        <p className="mt-3 text-sm text-muted-foreground">None booked for your crew. Set the next one on their profile.</p>
      ) : (
        <ul className="mt-1.5 divide-y divide-border/50">
          {q.data.map((p) => {
            const name = crew.data?.find((m) => m.id === p.user_id)?.name ?? "Unknown";
            const next = new Date(p.next_one_to_one_date!);
            const due = whenDue(differenceInCalendarDays(next, new Date()));
            return (
              <li key={p.id}>
                <Link to={`/people/${p.user_id}`} className="-mx-2 flex min-h-[3.25rem] items-center gap-3 rounded-lg px-2 py-2 transition-colors hover:bg-muted/50">
                  <PersonAvatar name={name} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{name}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {format(next, "EEE d MMM yyyy")}
                      {p.last_one_to_one_date && `, last one ${format(new Date(p.last_one_to_one_date), "d MMM yyyy")}`}
                    </p>
                  </div>
                  <Badge variant={due.variant}>{due.label}</Badge>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
