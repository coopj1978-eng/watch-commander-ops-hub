import { api } from "encore.dev/api";
import { CronJob } from "encore.dev/cron";
import { recalcEveryone } from "../lib/sickness";

// Rolling sickness totals change with time alone: open sicknesses
// accrue a day each day and old episodes age out of the window.
export const recalcAllTriggers = api(
  { expose: false, method: "POST", path: "/absences/internal/recalc-all-triggers" },
  async (): Promise<{ recalculated: number }> => ({ recalculated: await recalcEveryone() })
);

const _recalcTriggersCron = new CronJob("recalc-sickness-triggers", {
  title: "Recalculate rolling sickness triggers",
  schedule: "15 3 * * *",
  endpoint: recalcAllTriggers,
});
