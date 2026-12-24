import { api, APIError } from "encore.dev/api";
import { getAuthData } from "~encore/auth";
import db from "../db";
import type { BulkTaskAssignment } from "./types";
import type { Task } from "../task/types";
import { vetAssignee } from "../task/assign_check";
import { tellAssignee } from "../task/assign_notify";
import { dueDays, givesTasks, severalWrong } from "../lib/taskAssign";
import { onlyMeOnCreate } from "../lib/taskPrivacy";
import { logActivity } from "../logging/logger";

interface BulkAssignResponse {
  tasks: Task[];
}

/**
 * Give a task to several people (a Crew Commander's Home): one each, all due
 * on the same day or so many days apart. Each is saved as a single one is
 * (task/create.ts): who gave it, the giver's watch, and the person told. All
 * of them are saved, or none.
 */
export const bulkAssign = api<BulkTaskAssignment, BulkAssignResponse>(
  { auth: true, expose: true, method: "POST", path: "/crew/bulk-assign" },
  async (req) => {
    const auth = getAuthData()!;
    if (!givesTasks(auth)) throw APIError.permissionDenied("Only a Watch or Crew Commander can give a task to several people.");
    const title = req.title.trim();
    const people = [...new Set(req.assigned_to_ids.filter(Boolean))];
    const wrong = severalWrong({ title, people, start: req.start_date, gap: req.stagger_days });
    if (wrong) throw APIError.invalidArgument(wrong);
    for (const id of people) await vetAssignee(auth, id);

    const giver = await db.rawQueryRow<{ watch_unit: string | null }>(`SELECT watch_unit FROM users WHERE id = $1`, auth.userID);
    const days = dueDays(req.start_date, req.stagger_days, people.length);

    const tasks: Task[] = [];
    const tx = await db.begin();
    try {
      for (const [i, id] of people.entries()) {
        const task = await tx.rawQueryRow<Task>(
          `INSERT INTO tasks (title, description, category, priority, assigned_to_user_id, assigned_by, watch_unit, due_at, only_me)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
           RETURNING * /* tasks v104 */`,
          title, req.description?.trim() || null, req.category, req.priority || "Med", id, auth.userID, giver?.watch_unit ?? null,
          new Date(`${days[i]}T00:00:00Z`), // a day with no time, as the date box on a card saves it
          onlyMeOnCreate({ assignee: id }, auth.userID)
        );
        tasks.push(task!);
      }
      await tx.commit();
    } catch (err) {
      await tx.rollback().catch(() => {});
      throw err;
    }

    for (const task of tasks) {
      await logActivity({
        user_id: auth.userID,
        action: "bulk_assign_task",
        entity_type: "task",
        entity_id: String(task.id),
        details: task.only_me ? { only_me: true } : { title, assigned_to: task.assigned_to_user_id, due_at: task.due_at },
      });
      await tellAssignee(task, auth.userID);
    }
    return { tasks };
  }
);
