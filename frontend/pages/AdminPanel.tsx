import { useSearchParams } from "react-router-dom";
import { AbsenceThresholds } from "@/components/AbsenceThresholds";
import { ActivityLog } from "@/components/admin/ActivityLog";
import { FirefighterPages } from "@/components/admin/FirefighterPages";
import { DictionariesManager } from "@/components/DictionaryManager";
import { InspectionPlans } from "@/components/InspectionPlans";
import { PageHeader } from "@/components/PageHeader";
import { PageTabs } from "@/components/PageTabs";
import { ScheduleImport } from "@/components/ScheduleImport";
import { useCanAccessAdmin, useIsAdmin } from "@/lib/rbac";
import { AdminUsers } from "./AdminUsers";

// Station setup lives here (Nov 2026) — it used to share the Settings page
// with personal preferences. Every WC (and the admin) can open Admin;
// switching pages on/off and managing user accounts are the admin's alone.
// A CC gets the inspection plans only (John, 7 Nov 2026).
const PLANS_TAB = { key: "inspection-plans", label: "Inspection plans" };
const STATION_TABS = [
  { key: "skills", label: "Skills & certs" },
  { key: "absence", label: "Absence triggers" },
  PLANS_TAB,
  { key: "activity", label: "Activity log" },
];
const ADMIN_TABS = [
  { key: "features", label: "What firefighters see" },
  { key: "users", label: "Users" },
  { key: "schedule", label: "Yearly schedule" },
];

export default function AdminPanel() {
  const isAdmin = useIsAdmin();
  const canSetUpStation = useCanAccessAdmin();
  const [params, setParams] = useSearchParams();
  const tabs = [...(canSetUpStation ? STATION_TABS : [PLANS_TAB]), ...(isAdmin ? ADMIN_TABS : [])];
  const asked = params.get("tab");
  const tab = tabs.some((t) => t.key === asked) ? asked! : tabs[0].key;

  return (
    <div className="space-y-6">
      <PageHeader title="Admin">
        {canSetUpStation && `Station setup and the activity log${isAdmin ? ", page switches and user accounts" : ""}.`}
      </PageHeader>

      {tabs.length > 1 && <PageTabs label="Admin" tabs={tabs} value={tab} onChange={(to) => setParams({ tab: to }, { replace: true })} />}

      {tab === "skills" && <DictionariesManager />}
      {tab === "absence" && <AbsenceThresholds />}
      {tab === "inspection-plans" && <InspectionPlans />}
      {tab === "activity" && <ActivityLog />}
      {tab === "features" && <FirefighterPages />}
      {tab === "users" && <AdminUsers />}
      {tab === "schedule" && <ScheduleImport />}
    </div>
  );
}
