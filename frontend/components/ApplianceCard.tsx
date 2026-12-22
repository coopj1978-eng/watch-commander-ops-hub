import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Truck, ClipboardCheck, Settings2, Shield } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import backend from "@/lib/backend";
import { format, isToday, isYesterday } from "date-fns";
import { useBoardDefects } from "@/components/J4Board";
import { outstanding } from "@/lib/j4Board";

interface ApplianceCardProps {
  appliance: {
    id: number;
    call_sign: string;
    name: string;
    type: string;
  };
  onStartCheck: () => void;
  onManageEquipment: () => void;
  canManage: boolean;
}

/** "Today, 20:11", "Yesterday, 09:59", "Wed 16 Dec, 20:11"; the year only when it isn't this one. */
function whenChecked(at: string | Date): string {
  const d = new Date(at);
  const day = isToday(d) ? "Today" : isYesterday(d) ? "Yesterday" : format(d, d.getFullYear() === new Date().getFullYear() ? "EEE d MMM" : "EEE d MMM yyyy");
  return `${day}, ${format(d, "HH:mm")}`;
}

/**
 * One appliance on the J4 page: when it was last checked, how much kit is on
 * its list and how many things are on the board. Only what needs doing has a
 * colour (never checked, something on the board); the rest is plain (Dec 2026).
 */
export default function ApplianceCard({
  appliance,
  onStartCheck,
  onManageEquipment,
  canManage,
}: ApplianceCardProps) {
  const { data: equipmentData, isPending: equipmentPending } = useQuery({
    queryKey: ["equipment", appliance.id],
    queryFn: async () => {
      const result = await backend.appliance.listEquipment({
        appliance_id: appliance.id,
      });
      return result;
    },
  });

  const { data: checksData, isPending: checksPending } = useQuery({
    queryKey: ["checks", appliance.id, "latest"],
    queryFn: async () => {
      const result = await backend.appliance.listChecks({
        appliance_id: appliance.id,
        limit: 1,
      });
      return result;
    },
  });

  // On the J4 board for this appliance: everything not yet cleared.
  const { data: boardDefects = [], isPending: boardPending } = useBoardDefects();

  const latestCheck = checksData?.checks?.[0];
  const openDefects = boardDefects.filter((d) => d.appliance_id === appliance.id && outstanding(d)).length;
  const TypeIcon = appliance.type === "Decon" ? Shield : Truck;

  return (
    <Card className="h-full">
      <div className="flex items-center gap-3 px-[var(--card-x)]">
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-muted text-muted-foreground" aria-hidden="true">
          <TypeIcon className="h-[1.375rem] w-[1.375rem]" />
        </span>
        <div className="min-w-0">
          <h2 className="font-mono text-lg font-semibold leading-tight">{appliance.call_sign}</h2>
          <p className="truncate text-sm text-muted-foreground">{appliance.name}</p>
        </div>
      </div>

      <dl className="flex-1 divide-y divide-border/70 px-[var(--card-x)] text-sm">
        <Line label="Last J4 check" loading={checksPending}>
          {latestCheck ? (
            <>
              <span className="block font-medium tabular-nums">{whenChecked(latestCheck.started_at)}</span>
              {latestCheck.watch && <span className="block text-xs text-muted-foreground">{latestCheck.watch} shift</span>}
            </>
          ) : (
            <span className="font-medium text-warning">Not checked yet</span>
          )}
        </Line>
        <Line label="Kit on the list" loading={equipmentPending}>
          <span className="font-medium tabular-nums">{equipmentData?.items?.length ?? 0} {equipmentData?.items?.length === 1 ? "item" : "items"}</span>
        </Line>
        <Line label="On the J4 board" loading={boardPending}>
          {openDefects > 0 ? (
            <span className="inline-flex rounded-full bg-red-500/10 px-2 py-0.5 text-xs font-semibold tabular-nums text-destructive">
              {openDefects} {openDefects === 1 ? "item" : "items"}
            </span>
          ) : (
            <span className="text-muted-foreground">Nothing</span>
          )}
        </Line>
      </dl>

      <div className="flex items-center gap-2 px-[var(--card-x)]">
        <Button onClick={onStartCheck} className="flex-1"><ClipboardCheck />Start J4 check</Button>
        {canManage && (
          <Button onClick={onManageEquipment} variant="outline" size="icon" aria-label={`Change the kit on ${appliance.call_sign}`} title="Change the kit list">
            <Settings2 />
          </Button>
        )}
      </div>
    </Card>
  );
}

function Line({ label, loading, children }: { label: string; loading: boolean; children: ReactNode }) {
  return (
    <div className="flex min-h-11 items-center justify-between gap-4 py-2">
      <dt className="shrink-0 text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-right">{loading ? <Skeleton className="h-4 w-24" /> : children}</dd>
    </div>
  );
}
