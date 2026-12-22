import { PageHeader } from "@/components/PageHeader";
import { ReferenceHolder } from "@/components/references/ReferenceHolder";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Truck,
  ChevronRight,
  ClipboardList,
  History,
  Plus,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/ui/tabs";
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
import { EmptyState } from "@/components/EmptyState";

export default function EquipmentChecks() {
  const isWC = useIsWatchCommander();
  const isCC = useIsCrewCommander();
  const [activeTab, setActiveTab] = useState("appliances");
  const [selectedApplianceId, setSelectedApplianceId] = useState<number | null>(null);
  const [checkFormOpen, setCheckFormOpen] = useState(false);
  const [manageEquipmentOpen, setManageEquipmentOpen] = useState(false);
  const [addApplianceOpen, setAddApplianceOpen] = useState(false);
  const [reportDefectOpen, setReportDefectOpen] = useState(false);

  const { data: appliancesData, isLoading } = useQuery({
    queryKey: ["appliances"],
    queryFn: async () => {
      const result = await backend.appliance.listAppliances({});
      return result;
    },
  });

  const { data: boardDefects = [] } = useBoardDefects();

  const appliances = appliancesData?.appliances || [];
  // On the board = not cleared (outstanding or ordered).
  const onBoard = boardDefects.filter(outstanding);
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

  if (isLoading) {
    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-2">
            <Skeleton className="h-9 w-64" />
            <Skeleton className="h-5 w-48" />
          </div>
        </div>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {[...Array(3)].map((_, i) => (
            <Skeleton key={i} className="h-64 w-full rounded-2xl" />
          ))}
        </div>
      </div>
    );
  }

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

      {/* What's on the J4 board, at a glance — one tap opens it. */}
      {activeTab !== "defects" && (
        <button
          type="button"
          onClick={() => setActiveTab("defects")}
          className="flex w-full items-center gap-3 rounded-2xl border bg-card px-4 py-3 text-left shadow-card transition-colors hover:border-border-strong hover:bg-muted/40 sm:px-5"
        >
          <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${onBoard.length > 0 ? "bg-amber-500/15 text-warning" : "bg-muted text-muted-foreground"}`}>
            <ClipboardList className="h-[1.125rem] w-[1.125rem]" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold">
              {onBoard.length === 0
                ? "J4 board: nothing missing or defective"
                : `J4 board: ${onBoard.length} ${onBoard.length === 1 ? "item" : "items"} missing or defective`}
            </span>
            {summary && (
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
      )}

      {/* Tabs */}
      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList className="max-sm:w-full">
          <TabsTrigger value="appliances" className="gap-2">
            <Truck className="h-4 w-4 max-sm:hidden" />
            Appliances
          </TabsTrigger>
          <TabsTrigger value="defects" className="gap-2">
            <ClipboardList className="h-4 w-4 max-sm:hidden" />
            J4 board
            {onBoard.length > 0 && (
              <span className="rounded-full bg-red-500/10 px-1.5 text-xs font-semibold tabular-nums text-destructive">{onBoard.length}</span>
            )}
          </TabsTrigger>
          <TabsTrigger value="history" className="gap-2">
            <History className="h-4 w-4 max-sm:hidden" />
            History
          </TabsTrigger>
        </TabsList>

        {/* Appliances Tab */}
        <TabsContent value="appliances" className="mt-4">
          {appliances.length === 0 ? (
            <EmptyState
              icon={Truck}
              title="No appliances configured yet"
              description={isWC
                ? "Use \"Add appliance\" to register your first one."
                : "No appliances have been registered yet."}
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
        </TabsContent>

        {/* Defects Tab */}
        <TabsContent value="defects" className="mt-4">
          <J4Board />
        </TabsContent>

        {/* History Tab */}
        <TabsContent value="history" className="mt-4">
          <CheckHistory appliances={appliances} />
        </TabsContent>
      </Tabs>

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
        onReported={() => setActiveTab("defects")}
      />
    </div>
  );
}
