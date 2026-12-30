import { api } from "encore.dev/api";
import { Query } from "encore.dev/api";
import { getAuthData } from "~encore/auth";
import db from "../db";
import { taskVisibleSql } from "../lib/taskPrivacy";
import type { Task, TaskStatus, TaskPriority } from "./types";

interface ListTasksRequest {
  assigned_to?: Query<string>;
  watch_unit?:  Query<string>;
  assigned_by?: Query<string>;
  status?:      Query<TaskStatus>;
  priority?:    Query<TaskPriority>;
  limit?:       Query<number>;
  offset?:      Query<number>;
}

interface ListTasksResponse {
  tasks: Task[];
  total: number;
}

type CheckCard = Pick<Task, "template_id" | "routine_slot" | "routine_rule" | "reference_no" | "reference_cadence">;

/** The card each station check was made from, so one opened from a list can say where it's changed, as it does on the board. */
async function checkCards(ids: number[]): Promise<Map<number, CheckCard>> {
  if (ids.length === 0) return new Map();
  const rows = await db.rawQueryAll<{ task_id: number; template_id: number; routine_slot: string | null; routine_rule: string | null; reference_no: number | null; reference_cadence: string | null }>(
    `SELECT i.task_id, i.template_id, tt.routine_slot, tt.routine_rule, tt.reference_no, tt.reference_cadence
     FROM task_template_instances i JOIN task_templates tt ON tt.id = i.template_id
     WHERE i.task_id = ANY($1::bigint[])`,
    ids
  );
  return new Map(rows.map((r) => [Number(r.task_id), {
    template_id: Number(r.template_id),
    routine_slot: r.routine_slot ?? undefined,
    routine_rule: r.routine_slot ? r.routine_rule ?? "weekly" : undefined,
    reference_no: r.reference_no ?? undefined,
    reference_cadence: r.reference_cadence ?? undefined,
  }]));
}

export const list = api<ListTasksRequest, ListTasksResponse>(
  { auth: true, expose: true, method: "GET", path: "/api/tasks" },
  async (req) => {
    const auth = getAuthData()!;
    const limit  = req.limit  ?? 200;
    const offset = req.offset ?? 0;

    const params: any[] = [];
    const conditions: string[] = [];
    let   paramIndex = 1;

    // A task somebody gave themselves is only for them (lib/taskPrivacy.ts).
    conditions.push(taskVisibleSql(`$${paramIndex++}`, ""));
    params.push(auth.userID);

    if (req.assigned_to) {
      // Explicit person filter (used by personal calendar view)
      conditions.push(`assigned_to_user_id = $${paramIndex++}`);
      params.push(req.assigned_to);
    } else if (req.watch_unit) {
      // Explicit watch filter (case-insensitive — tolerate inconsistent casing),
      // plus tasks given to one of its people from another watch.
      conditions.push(`(LOWER(watch_unit) = LOWER($${paramIndex}) OR assigned_to_user_id IN (SELECT id FROM users WHERE LOWER(watch_unit) = LOWER($${paramIndex})))`);
      paramIndex++;
      params.push(req.watch_unit);
    } else {
      // Default: show all tasks for the requesting user's watch
      const userRow = await db.rawQueryRow<{ watch_unit: string }>(
        `SELECT watch_unit FROM users WHERE id = $1`, auth.userID
      );
      if (userRow?.watch_unit) {
        conditions.push(`LOWER(watch_unit) = LOWER($${paramIndex++})`);
        params.push(userRow.watch_unit);
      } else if (auth.role === "FF") {
        // FF with no watch — fall back to their own tasks
        conditions.push(`assigned_to_user_id = $${paramIndex++}`);
        params.push(auth.userID);
      }
    }

    if (req.assigned_by) {
      conditions.push(`assigned_by = $${paramIndex++}`);
      params.push(req.assigned_by);
    }
    if (req.status) {
      conditions.push(`status = $${paramIndex++}`);
      params.push(req.status);
    } else {
      // A missed station check is a record (GET /api/tasks/missed-checks), not
      // open work: it mustn't show as overdue on the side calendar.
      conditions.push(`status <> 'Missed'`);
    }
    if (req.priority) {
      conditions.push(`priority = $${paramIndex++}`);
      params.push(req.priority);
    }

    const whereClause = conditions.length > 0 ? ` WHERE ${conditions.join(" AND ")}` : "";

    // "v104" makes the database prepare this afresh: pooled connections cached
    // the old plan before migration 068 added a column ("cached plan must not
    // change result type"). Bump it whenever the tasks table gains a column
    // (last: 104, only_me).
    const query = `SELECT * /* tasks v104 */ FROM tasks${whereClause}
      ORDER BY
        CASE priority WHEN 'High' THEN 1 WHEN 'Med' THEN 2 WHEN 'Low' THEN 3 END,
        position ASC,
        due_at ASC NULLS LAST
      LIMIT $${paramIndex} OFFSET $${paramIndex + 1}`;
    params.push(limit, offset);

    const rawTasks = await db.rawQueryAll<any>(query, ...params);
    const cards = await checkCards(rawTasks.filter((t) => t.source_type === "template").map((t) => Number(t.id)));
    const tasks: Task[] = rawTasks.map((t) => ({
      ...t,
      ...cards.get(Number(t.id)),
      checklist:   typeof t.checklist === "string" ? JSON.parse(t.checklist) : t.checklist,
      attachments: Array.isArray(t.attachments) ? t.attachments : (t.attachments ?? undefined),
      tags:        Array.isArray(t.tags) ? t.tags : (t.tags ?? undefined),
    }));

    const countParams = params.slice(0, -2);
    const countResult = await db.rawQueryRow<{ count: string }>(
      `SELECT COUNT(*) as count FROM tasks${whereClause}`,
      ...countParams
    );

    return {
      tasks,
      total: Number(countResult?.count ?? 0),
    };
  }
);
