import { api } from "encore.dev/api";
import { CronJob } from "encore.dev/cron";
import { sendDueReminders } from "../lib/sendReminders";
import { sendSkillReminders } from "../lib/skillReminders";

// Every 15 minutes: calendar reminders that are due go to the bell
// (lib/calendarReminders.ts), and skill reminders to the person and their
// Watch Commander (lib/skillReminders.ts). A bell refresh also sends them,
// so with the app open one arrives within a few minutes either way.
export const sendCalendarReminders = api(
  { expose: false, method: "POST", path: "/calendar/reminders/send" },
  async (): Promise<{ sent: number }> => ({ sent: (await sendDueReminders()) + (await sendSkillReminders()) })
);

const _remindersCron = new CronJob("calendar-reminders", {
  title: "Calendar reminders",
  every: "15m",
  endpoint: sendCalendarReminders,
});
