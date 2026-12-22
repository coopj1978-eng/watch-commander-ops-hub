import { api } from "encore.dev/api";
import { getAuthData } from "~encore/auth";
import db from "../db";
import { logActivity } from "../logging/logger";
import type { CreateTaskRequest, Task } from "./types";
import { tellAssignee } from "./assign_notify";
import { vetAssignee } from "./assign_check";
import { cleanChecklistLinks } from "../lib/routine";
import { onlyMeOnCreate } from "../lib/taskPrivacy";

export const create = api<CreateTaskRequest, Task>(
  { auth: true, expose: true, method: "POST", path: "/api/tasks" },
  async (req) => {
    const auth = getAuthData()!;
    // A WC/CC can give it to anyone at the station; anyone can take it themselves.
    const assignee = await vetAssignee(auth, req.assigned_to);

    // Derive watch_unit: use explicit value, or fall back to creator's watch
    let watchUnit = req.watch_unit ?? null;
    if (!watchUnit) {
      const creator = await db.rawQueryRow<{ watch_unit: string }>(
        `SELECT watch_unit FROM users WHERE id = $1`, auth.userID
      );
      watchUnit = creator?.watch_unit ?? null;
    }

    // One they've given themselves is only for them.
    const onlyMe = onlyMeOnCreate({ assignee, source_type: req.source_type, calendar_event_id: req.calendar_event_id }, auth.userID);

    const task = await db.rawQueryRow<Task>(
      `INSERT INTO tasks (title, description, assigned_to_user_id, assigned_by, priority, due_at, category, checklist, attachments, rrule, tags, watch_unit, source_type, source_id, calendar_event_id, status, position, only_me)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18)
       RETURNING * /* tasks v104 */`,
      req.title,
      req.description ?? null,
      assignee ?? null,
      auth.userID, // who set it = who's logged in (edit rights depend on it), not what the request says
      req.priority ?? "Med",
      req.due_date ?? null,
      req.category,
      JSON.stringify(cleanChecklistLinks(req.checklist ?? [])),
      req.attachments ?? null,
      req.rrule ?? null,
      req.tags ?? null,
      watchUnit,
      req.source_type ?? null,
      req.source_id ?? null,
      req.calendar_event_id ?? null,
      req.status || "NotStarted",
      req.position ?? 0,
      onlyMe,
    );

    if (!task) {
      throw new Error("Failed to create task");
    }

    await logActivity({
      user_id: auth.userID,
      action: "create_task",
      entity_type: "task",
      entity_id: task.id.toString(),
      // Admins read the log, so a private task's wording stays out of it.
      details: onlyMe ? { only_me: true } : { title: task.title, assigned_to: task.assigned_to_user_id },
    });

    // A task made for someone else: they're told.
    await tellAssignee(task, auth.userID);

    return task;
  }
);
