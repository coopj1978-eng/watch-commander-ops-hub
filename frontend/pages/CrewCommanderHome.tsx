import { CrewKPIs } from "@/components/CrewKPIs";
import { QuickAssignTasks } from "@/components/QuickAssignTasks";
import { CrewUpcomingInspections } from "@/components/CrewUpcomingInspections";
import { CrewOneToOnes } from "@/components/CrewOneToOnes";
import { WCAlertBanner } from "@/components/WCAlertBanner";
import { OurReference } from "@/components/home/OurReference";
import { MyNextShifts } from "@/components/home/MyNextShifts";
import { PulseTiles } from "@/components/home/PulseTiles";
import { HomeTop } from "@/components/home/RollCallHome";

// Layout already wraps every page in PageContainer, so this page doesn't.
export default function CrewCommanderHome() {
  return (
    <div className="flex flex-col" style={{ gap: "var(--gap-section)" }}>
      <HomeTop />
      {/* Crew, missed checks, the J4 board and the shift board, as on the WC's Home. */}
      <PulseTiles />
      {/* Side by side on a computer; on a phone, one after the other in this order. */}
      <div className="grid items-start lg:grid-cols-2" style={{ gap: "var(--gap-section)" }}>
        <MyNextShifts />
        <div className="flex min-w-0 flex-col" style={{ gap: "var(--gap-section)" }}>
          {/* Triggers hit, back to work interviews, crew gaps, missed checks:
              the same "needs you" list the WC sees, for their own watch. */}
          <WCAlertBanner />
          <OurReference />
        </div>
      </div>

      <CrewKPIs />

      <div className="grid items-start md:grid-cols-2" style={{ gap: "var(--gap-section)" }}>
        <CrewUpcomingInspections />
        <CrewOneToOnes />
      </div>

      <QuickAssignTasks />
    </div>
  );
}
