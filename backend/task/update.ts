import { api, APIError } from "encore.dev/api";
import { getAuthData } from "~encore/auth";
import db from "../db";
import { logActivity } from "../logging/logger";
import type { UpdateTaskRequest, Task } from "./types";
import { assertCanModifyTask } from "./permissions";
import { tellAssignee } from "./assign_notify";
import { vetAssignee } from "./assign_check";
import { cleanChecklistLinks, stampChecklist, ticksOnly } from "../lib/routine";
import { onlyMeAfterChange, type TaskBefore } from "../lib/taskPrivacy";
import type { ChecklistItem } from "./types";

// Fields any watch member may change by working the shared board.
const BOARD_MOVE_FIELDS = new Set(["status", "position", "checklist"]);

interface UpdateTaskParams {
  id: number;
}

export const update = api(
  { auth: true, expose: true, method: "PATCH", path: "/api/tasks/:id" },
  async (params: UpdateTaskParams & UpdateTaskRequest): Promise<Task> => {
    const { id, ...updates } = params;
    const auth = getAuthData()!;
    const changedFields = Object.keys(updates).filter(
      (k) => (updates as Record<string, unknown>)[k] !== undefined
    );
    const access = await assertCanModifyTask(id, changedFields.every((k) => BOARD_MOVE_FIELDS.has(k)));
    const setClauses: string[] = [];
    const queryParams: any[] = [];
    let paramIndex = 1;

    if (updates.title !== undefined) {
      setClauses.push(`title = $${paramIndex++}`);
      queryParams.push(updates.title);
    }
    if (updates.description !== undefined) {
      setClauses.push(`description = $${paramIndex++}`);
      queryParams.push(updates.description);
    }
    // How it was before: who it was for, so the new person is only told when
    // it changes, and whether it was private.
    const was = await db.rawQueryRow<TaskBefore>(
      `SELECT assigned_to_user_id, assigned_by, watch_unit, source_type, calendar_event_id, only_me FROM tasks WHERE id = $1`, id,
    );
    const assignedBefore = was?.assigned_to_user_id ?? null;
    // Checked: only a WC/CC (or the admin) gives it to someone else, and only
    // to someone at this station.
    const assignee = await vetAssignee(auth, updates.assigned_to);
    if (assignee !== undefined) {
      setClauses.push(`assigned_to_user_id = $${paramIndex++}`);
      queryParams.push(assignee); // null = nobody ("" in the request)
    }
    // Your own task given to yourself is only for you; given to anyone else,
    // to nobody or to another watch, it's back for them to see.
    if (was) {
      const onlyMe = onlyMeAfterChange(was, { assignee, watch: updates.watch_unit }, auth.userID);
      if (onlyMe !== was.only_me) {
        setClauses.push(`only_me = $${paramIndex++}`);
        queryParams.push(onlyMe);
      }
    }
    if (updates.status !== undefined) {
      setClauses.push(`status = $${paramIndex++}`);
      queryParams.push(updates.status);
      if (updates.status === "Done") {
        setClauses.push(`completed_at = NOW()`);
        setClauses.push(`completed_by = $${paramIndex++}`);
        queryParams.push(auth.userID);
      } else {
        setClauses.push(`completed_at = NULL`);
        setClauses.push(`completed_by = NULL`);
      }
    }
    if (updates.priority !== undefined) {
      setClauses.push(`priority = $${paramIndex++}`);
      queryParams.push(updates.priority);
    }
    if (updates.due_date !== undefined) {
      setClauses.push(`due_at = $${paramIndex++}`);
      queryParams.push(updates.due_date);
    }
    if (updates.category !== undefined) {
      setClauses.push(`category = $${paramIndex++}`);
      queryParams.push(updates.category);
    }
    if (updates.tags !== undefined) {
      setClauses.push(`tags = $${paramIndex++}`);
      queryParams.push(updates.tags);
    }
    if (updates.checklist !== undefined) {
      // Who ticked each item (and when) comes from the server's copy, so a
      // station check shows who did each part.
      const row = await db.rawQueryRow<{ checklist: unknown; name: string | null }>(
        `SELECT t.checklist, (SELECT name FROM users WHERE id = $2) AS name FROM tasks t WHERE t.id = $1`,
        id, auth.userID
      );
      const raw = typeof row?.checklist === "string" ? JSON.parse(row.checklist) : row?.checklist;
      const before: ChecklistItem[] = Array.isArray(raw) ? raw : [];
      // Someone working the board may tick lines; only who may edit the card
      // may add, remove or reword them.
      const wanted = access === "full" ? cleanChecklistLinks(updates.checklist) : ticksOnly(before, updates.checklist);
      const stamped = stampChecklist(before, wanted, { id: auth.userID, name: row?.name ?? null });
      setClauses.push(`checklist = $${paramIndex++}`);
      queryParams.push(JSON.stringify(stamped));
    }
    if (updates.attachments !== undefined) {
      // A card's links: web addresses only, each optionally with a name on the line above.
      const isLink = (a: string) =>
        a.length <= 2200 && /^https?:\/\/\S+$/i.test((a.split("\n").pop() ?? "").trim());
      if (updates.attachments.length > 20 || !updates.attachments.every(isLink)) {
        throw APIError.invalidArgument("Links must be web addresses (https://…), up to 20 on a card");
      }
      setClauses.push(`attachments = $${paramIndex++}`);
      queryParams.push(updates.attachments);
    }
    if (updates.rrule !== undefined) {
      setClauses.push(`rrule = $${paramIndex++}`);
      queryParams.push(updates.rrule);
    }
    if (updates.position !== undefined) {
      setClauses.push(`position = $${paramIndex++}`);
      queryParams.push(updates.position);
    }
    if (updates.cover_colour !== undefined) {
      setClauses.push(`cover_colour = $${paramIndex++}`);
      queryParams.push(updates.cover_colour || null);
    }
    if (updates.watch_unit !== undefined) {
      setClauses.push(`watch_unit = $${paramIndex++}`);
      queryParams.push(updates.watch_unit || null);
    }

    if (setClauses.length === 0) {
      throw APIError.invalidArgument("no updates provided");
    }

    setClauses.push(`updated_at = NOW()`);
    queryParams.push(id);

    const query = `
      UPDATE tasks
      SET ${setClauses.join(", ")}
      WHERE id = $${paramIndex}
      RETURNING * /* tasks v104 — see list.ts */
    `;

    const task = await db.rawQueryRow<Task>(query, ...queryParams);

    if (!task) {
      throw APIError.notFound("task not found");
    }

    if (updates.assigned_to !== undefined && (task.assigned_to_user_id ?? null) !== assignedBefore) {
      await tellAssignee(task, auth.userID);
    }

    // Cascade inspection completion when task moves to/from Done
    if (updates.status !== undefined && task) {
      const sourceInfo = await db.rawQueryRow<{ source_type: string | null; source_id: number | null }>(
        `SELECT source_type, source_id FROM tasks WHERE id = $1`,
        id
      );

      if (sourceInfo?.source_type && sourceInfo?.source_id) {
        const isDone = updates.status === "Done";

        if (sourceInfo.source_type === "hfsv") {
          await db.rawQueryRow(
            `UPDATE activity_records SET completed = $1, completed_at = $2, updated_at = NOW() WHERE id = $3`,
            isDone,
            isDone ? new Date() : null,
            sourceInfo.source_id
          );
        } else {
          const newStatus = isDone ? "complete" : "pending";
          await db.rawQueryRow(
            `UPDATE inspection_assignments SET status = $1, completed_at = $2, updated_at = NOW() WHERE id = $3`,
            newStatus,
            isDone ? new Date() : null,
            sourceInfo.source_id
          );

          if (sourceInfo.source_type === "multistory") {
            const assignment = await db.rawQueryRow<{ year: number }>(
              `SELECT year FROM inspection_assignments WHERE id = $1`,
              sourceInfo.source_id
            );
            if (assignment) {
              const countRow = await db.rawQueryRow<{ n: string }>(
                `SELECT COUNT(*) AS n FROM inspection_assignments WHERE plan_type = 'multistory' AND year = $1 AND status = 'complete'`,
                assignment.year
              );
              const completedCount = Number(countRow?.n ?? 0);
              await db.rawQueryAll(
                `UPDATE targets SET actual_count = $1, status = CASE WHEN $1 >= target_count THEN 'completed' WHEN $1::float / NULLIF(target_count,0) >= 0.8 THEN 'active' WHEN $1::float / NULLIF(target_count,0) >= 0.5 THEN 'at_risk' ELSE 'overdue' END, updated_at = NOW() WHERE metric = 'HighRise' AND EXTRACT(YEAR FROM period_start) = $2`,
                completedCount,
                assignment.year
              );
            }
          }
        }
      }
    }

    await logActivity({
      user_id: auth.userID,
      action: "update_task",
      entity_type: "task",
      entity_id: id.toString(),
      // Admins read the log, so a private task's wording stays out of it.
      details: was?.only_me || task.only_me ? { only_me: true } : updates,
    });

    return task;
  }
);
