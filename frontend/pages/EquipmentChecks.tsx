import { PageHeader } from "@/components/PageHeader";
import { ReferenceHolder } from "@/components/references/ReferenceHolder";
import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  Truck,
  ChevronRight,
  ClipboardList,
  History,
  Plus,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageTabs } from "@/components/PageTabs";
import { Skeleton } from "@/components/ui/skeleton";
import backend from "@/lib/backend";
import { useIsWatchCommander, useIsCrewCommander } from "@/lib/rbac";
import ApplianceCard from "@/components/ApplianceCard";
import CheckForm from "@/components/CheckForm";
import CheckHistory from "@/components/CheckHistory";
import J4Board, { useBoardDefects } from "@/components/J4Board";
import { boardGroups, boardSummary, outstanding } from "@/lib/j4Board";
import EquipmentManager from "@/components/EquipmentManager";
import AddApplianceModal from "@/components/AddApplianceModal";
import ReportDefectDialog from "@/components/ReportDefectDialog";
import { DidntLoad } from "@/components/DidntLoad";
import { EmptyState } from "@/components/EmptyState";
import { didntLoad } from "@/lib/loads";

type Tab = "appliances" | "board" | "history";

export default function EquipmentChecks() {
  const isWC = useIsWatchCommander();
  const isCC = useIsCrewCommander();
  const [params, setParams] = useSearchParams();
  const asked = params.get("tab");
  const tab: Tab = asked === "board" || asked === "history" ? asked : "appliances";
  const openTab = (to: Tab) => setParams(to === "appliances" ? {} : { tab: to }, { replace: true });
  const [selectedApplianceId, setSelectedApplianceId] = useState<number | null>(null);
  const [checkFormOpen, setCheckFormOpen] = useState(false);
  const [manageEquipmentOpen, setManageEquipmentOpen] = useState(false);
  const [addApplianceOpen, setAddApplianceOpen] = useState(false);
  const [reportDefectOpen, setReportDefectOpen] = useState(false);

  const appliancesQ = useQuery({
    queryKey: ["appliances"],
    queryFn: async () => {
      const result = await backend.appliance.listAppliances({});
      return result;
    },
  });

  const boardQ = useBoardDefects();

  const appliances = appliancesQ.data?.appliances || [];
  // On the board = not cleared (outstanding or ordered).
  const onBoard = (boardQ.data ?? []).filter(outstanding);
  const overdueDefects = onBoard.filter((d) => d.overdue);
  const summary = boardSummary(boardGroups(appliances, onBoard));

  const handleStartCheck = (applianceId: number) => {
    setSelectedApplianceId(applianceId);
    setCheckFormOpen(true);
  };

  const handleManageEquipment = (applianceId: number) => {
    setSelectedApplianceId(applianceId);
    setManageEquipmentOpen(true);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="J4 Checks"
        aside={<ReferenceHolder refNo={4} />}
        actions={
          <>
            {isWC && (
              <Button onClick={() => setAddApplianceOpen(true)} variant="outline"><Truck />Add appliance</Button>
            )}
            <Button onClick={() => setReportDefectOpen(true)}><Plus />Add to the board</Button>
          </>
        }
      >
        When each appliance was last checked, and what's missing or defective on it.
      </PageHeader>

      <PageTabs<Tab>
        label="J4 Checks"
        value={tab}
        onChange={openTab}
        ready={onBoard.length}
        tabs={[
          { key: "appliances", label: "Appliances", icon: <Truck /> },
          { key: "board", label: "J4 board", icon: <ClipboardList />, count: onBoard.length, waiting: true },
          { key: "history", label: "History", icon: <History /> },
        ]}
      />

      {tab === "appliances" && (
        <div className="space-y-4">
          {/* What's on the J4 board, at a glance: one tap opens it. */}
          <button
            type="button"
            onClick={() => openTab("board")}
            className="flex w-full items-center gap-3 rounded-2xl border border-border/70 bg-card px-4 py-3 text-left shadow-card transition-colors hover:border-border-strong hover:bg-muted/40 sm:px-5"
          >
            <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${onBoard.length > 0 ? "bg-amber-500/15 text-warning" : "bg-muted text-muted-foreground"}`}>
              <ClipboardList className="h-[1.125rem] w-[1.125rem]" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold">
                {didntLoad(boardQ)
                  ? "The J4 board didn't load"
                  : !boardQ.data
                  ? "J4 board"
                  : onBoard.length === 0
                    ? "J4 board: nothing missing or defective"
                    : `J4 board: ${onBoard.length} ${onBoard.length === 1 ? "item" : "items"} missing or defective`}
              </span>
              {boardQ.data && summary && (
                <span className="mt-0.5 flex flex-wrap gap-x-3 text-xs text-muted-foreground">
                  <span>{summary}</span>
                  {overdueDefects.length > 0 && (
                    <span className="whitespace-nowrap font-medium text-destructive">{overdueDefects.length} for over 30 days</span>
                  )}
                </span>
              )}
            </span>
            <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
          </button>

          {didntLoad(appliancesQ) ? (
            <DidntLoad what="The appliances" of={appliancesQ} variant="card" />
          ) : !appliancesQ.data ? (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
              {[...Array(3)].map((_, i) => <Skeleton key={i} className="h-64 w-full rounded-2xl" />)}
            </div>
          ) : appliances.length === 0 ? (
            <EmptyState
              icon={Truck}
              title="No appliances yet"
              description={isWC ? "Add one, then put its kit on its list." : "A Watch Commander adds them."}
            />
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
              {appliances.map((appliance) => (
                <ApplianceCard
                  key={appliance.id}
                  appliance={appliance}
                  onStartCheck={() => handleStartCheck(appliance.id)}
                  onManageEquipment={() => handleManageEquipment(appliance.id)}
                  canManage={isCC}
                />
              ))}
            </div>
          )}
        </div>
      )}

      {tab === "board" && <J4Board />}
      {tab === "history" && <CheckHistory appliances={appliances} />}

      {/* Check Form Modal — one per appliance, so a check never starts with another's kit. */}
      {selectedApplianceId && (
        <CheckForm
          key={selectedApplianceId}
          open={checkFormOpen}
          onOpenChange={setCheckFormOpen}
          applianceId={selectedApplianceId}
          applianceName={appliances.find((a) => a.id === selectedApplianceId)?.call_sign || ""}
        />
      )}

      {/* Equipment Manager Modal */}
      {selectedApplianceId && (
        <EquipmentManager
          open={manageEquipmentOpen}
          onOpenChange={setManageEquipmentOpen}
          applianceId={selectedApplianceId}
          applianceName={appliances.find((a) => a.id === selectedApplianceId)?.call_sign || ""}
        />
      )}

      {/* Add Appliance Modal */}
      <AddApplianceModal
        open={addApplianceOpen}
        onOpenChange={setAddApplianceOpen}
      />

      {/* Add to the J4 board (not tied to a J4 check) */}
      <ReportDefectDialog
        open={reportDefectOpen}
        onOpenChange={setReportDefectOpen}
        onReported={() => openTab("board")}
      />
    </div>
  );
}
