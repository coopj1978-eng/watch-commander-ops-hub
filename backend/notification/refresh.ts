import { daysOverdue, overdueSql } from "../lib/taskDue";
import { api } from "encore.dev/api";
import { getAuthData } from "~encore/auth";
import db from "../db";
import { slotForWatch } from "../lib/shiftRota";
import { certRings, overdueTaskRings } from "../lib/bellRules";
import { alertPrefsOf } from "./prefs";
import { sendDueReminders } from "../lib/sendReminders";
import { sendSkillReminders } from "../lib/skillReminders";
import { taskVisibleSql } from "../lib/taskPrivacy";

interface RefreshResponse {
  generated: number;
}

/**
 * Refreshes notifications for the current user.
 * Generates cert_expiry, task_overdue, and crewing_gap notifications.
 * Deduplicates: will not create a duplicate notification for the same entity
 * if one already exists that is unread.
 */
export const refresh = api<void, RefreshResponse>(
  { auth: true, expose: true, method: "POST", path: "/notifications/refresh" },
  async (): Promise<RefreshResponse> => {
    const auth = getAuthData()!;
    const userId = auth.userID;
    let generated = 0;
    // The extras this person has switched on in Settings (all off by default).
    const prefs = await alertPrefsOf(userId);
    // Your calendar reminders that are due (the 15-minute job sends them too).
    generated += await sendDueReminders(new Date(), userId);
    // And any skill reminder that's due, to everyone it's for. Before the
    // certificates below, so the two never say the same thing twice.
    generated += await sendSkillReminders();

    // Helper: insert a notification only if there isn't already one for the
    // same thing this week — an unread one, or one with the same title that
    // has been read. (It used to look at unread ones only, so a task that
    // stayed overdue came back as a new notification every time the last
    // one was read: four "Task overdue: …" for one task in three days.)
    const maybeInsert = async (params: {
      type: string;
      title: string;
      message: string;
      entity_type: string;
      entity_id: string;
      link?: string;
    }) => {
      const existing = await db.rawQueryRow<{ id: number }>(
        `SELECT id FROM notifications
         WHERE user_id = $1
           AND type = $2
           AND entity_type = $3
           AND entity_id = $4
           AND (read = false OR title = $5)
           AND created_at > NOW() - INTERVAL '7 days'`,
        userId, params.type, params.entity_type, params.entity_id, params.title
      );
      if (existing) return; // already told this week

      await db.rawExec(
        `INSERT INTO notifications (user_id, type, title, message, entity_type, entity_id, link)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        userId, params.type, params.title, params.message,
        params.entity_type, params.entity_id, params.link ?? null
      );
      generated++;
    };

    // ── 1. Cert / skill expiry (expiring within 30 days or already expired) ──────
    const expiringSkills = await db.rawQuery<{
      id: number;
      skill_name: string;
      expiry_date: Date | string;
      user_name: string;
      user_id: string;
      watch: string;
    }>(
      `SELECT sr.id, sr.skill_name, sr.expiry_date, u.name AS user_name, u.id AS user_id, fp.watch
       FROM skill_renewals sr
       JOIN firefighter_profiles fp ON sr.profile_id = fp.id
       JOIN users u ON fp.user_id = u.id
       WHERE u.left_at IS NULL
         AND sr.expiry_date IS NOT NULL
         AND sr.expiry_date <= CURRENT_DATE + INTERVAL '30 days'`
    );

    // Only notify WC about their own watch's expiries
    const userRow = await db.rawQueryRow<{ watch_unit: string; role: string }>(
      `SELECT watch_unit, role FROM users WHERE id = $1`, userId
    );

    for await (const skill of expiringSkills) {
      const expiry = new Date(skill.expiry_date);
      const daysLeft = Math.ceil((expiry.getTime() - Date.now()) / 86400000);
      const isExpired = daysLeft < 0;
      // Your own from 30 days out; your watch's (WC) once expired; "expiring
      // soon" on the watch only for a WC/CC who has switched it on
      // (lib/bellRules.ts) — Home counts those either way.
      const sameWatch = !!userRow?.watch_unit && skill.watch === userRow.watch_unit;
      const rings = certRings(
        { owner_id: skill.user_id, days_left: daysLeft },
        {
          id: userId,
          is_wc_of_owner: userRow?.role === "WC" && sameWatch,
          manages_owner: (userRow?.role === "WC" || userRow?.role === "CC") && sameWatch,
        },
        prefs,
      );
      if (!rings) continue;

      await maybeInsert({
        type: "cert_expiry",
        title: isExpired
          ? `${skill.skill_name} expired`
          : `${skill.skill_name} expiring soon`,
        message: isExpired
          ? `${skill.user_name}'s ${skill.skill_name} certification expired ${Math.abs(daysLeft)} day${Math.abs(daysLeft) !== 1 ? "s" : ""} ago.`
          : `${skill.user_name}'s ${skill.skill_name} certification expires in ${daysLeft} day${daysLeft !== 1 ? "s" : ""}.`,
        entity_type: "skill_renewal",
        entity_id: String(skill.id),
        // Your own goes to your profile (People is a WC/CC page).
        link: skill.user_id === userId ? `/profile` : `/people`,
      });
    }

    // ── 2. Overdue tasks (assigned to this user's watch or directly to them) ─────
    const overdueTasks = await db.rawQuery<{
      id: number;
      title: string;
      due_at: Date | string;
      assigned_to_user_id: string | null;
      watch_unit: string | null;
    }>(
      `SELECT t.id, t.title, t.due_at, t.assigned_to_user_id, t.watch_unit
       FROM tasks t
       WHERE t.status NOT IN ('Done', 'Missed')
         AND t.due_at IS NOT NULL
         AND ${overdueSql("t.due_at")}
         -- A routine card whose time is up goes down as missed, not overdue.
         AND NOT (t.source_type = 'template' AND 'routine' = ANY(COALESCE(t.tags, '{}')))
         AND (
           LOWER(t.watch_unit) = LOWER($1)
           OR t.assigned_to_user_id = $2
         )
         AND ${taskVisibleSql("$2")}
       ORDER BY (t.assigned_to_user_id = $2) DESC NULLS LAST, t.due_at ASC
       LIMIT 20`,
      userRow?.watch_unit ?? "", userId
    );

    for await (const task of overdueTasks) {
      // A task given to you always rings; the watch's other overdue tasks
      // only if you've switched them on (lib/bellRules.ts).
      if (!overdueTaskRings(task, userId, prefs)) continue;
      const days = daysOverdue(task.due_at);
      await maybeInsert({
        type: "task_overdue",
        title: `Task overdue: ${task.title}`,
        message: `"${task.title}" was due ${days} day${days !== 1 ? "s" : ""} ago.`,
        entity_type: "task",
        entity_id: String(task.id),
        link: `/tasks`,
      });
    }

    // ── 3. Crewing gaps — the watch's current + next shift (WC only) ───────────
    // For each appliance that has at least one entry on a shift, check that the
    // critical crew roles (OIC + driver) are filled. Checks the watch's shift now
    // (or its next one) AND the one after, so the WC has time to arrange cover.
    if (userRow?.role === "WC" && userRow.watch_unit) {
      // The watch's own shifts from the rota — the one it's on now (or its
      // next one) and the one after — not a guess from the time of day.
      const first = slotForWatch(userRow.watch_unit);
      const second = first ? slotForWatch(userRow.watch_unit, first.end) : null;
      const dayOf = (iso: string) =>
        new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
      const shiftsToCheck = [first, second]
        .filter((x): x is NonNullable<typeof x> => !!x)
        .map((x) => ({
          date: x.date,
          shiftType: x.label as string,
          label: x.onDuty ? "this shift" : dayOf(x.date),
        }));

      for (const { date, shiftType, label } of shiftsToCheck) {
        // Count filled critical roles (oic, driver) per appliance
        const filledRows = await db.rawQuery<{ appliance: string; crew_role: string; n: number }>(
          `SELECT appliance, crew_role, COUNT(*)::int AS n
           FROM shift_crewing
           WHERE LOWER(watch) = LOWER($1)
             AND shift_date = $2::date
             AND shift_type = $3
             AND crew_role IN ('oic', 'driver')
           GROUP BY appliance, crew_role`,
          userRow.watch_unit, date, shiftType
        );

        // Appliances that have ANY entry (= "running" that shift)
        const runningRows = await db.rawQuery<{ appliance: string }>(
          `SELECT DISTINCT appliance
           FROM shift_crewing
           WHERE LOWER(watch) = LOWER($1)
             AND shift_date = $2::date
             AND shift_type = $3
             AND appliance != 'detached'`,
          userRow.watch_unit, date, shiftType
        );

        const filled: Record<string, Set<string>> = {};
        for await (const row of filledRows) {
          filled[row.appliance] ??= new Set();
          if (row.n > 0) filled[row.appliance].add(row.crew_role);
        }

        for await (const { appliance } of runningRows) {
          const has = filled[appliance] ?? new Set();
          const missing = (["oic", "driver"] as const).filter((r) => !has.has(r));
          for (const role of missing) {
            const prettyRole = role === "oic" ? "OIC" : "Driver";
            await maybeInsert({
              type: "crewing_gap",
              title: `${prettyRole} gap on ${appliance.toUpperCase()}`,
              message: `No ${prettyRole} on ${appliance.toUpperCase()} for ${shiftType} (${label}).`,
              entity_type: "shift_crewing",
              entity_id: `${date}|${shiftType}|${appliance}|${role}`,
              // Opens that shift's board.
              link: `/handover?tab=crewing&date=${date}&shift=${encodeURIComponent(shiftType)}`,
            });
          }
        }
      }
    }

    return { generated };
  }
);
