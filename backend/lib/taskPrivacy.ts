/**
 * Tasks you give yourself (John, Dec 2026: "when a user I assign a task to
 * myself I would like it only to appear to me, but if don't assign it to
 * anyone then it appears for all to see").
 *
 * A task someone makes and gives to themselves is theirs alone
 * (tasks.only_me): nobody else sees it anywhere on the hub, whether they're
 * on the same watch, a WC/CC or the admin. Everything else is shared as before:
 *   - a task for nobody in particular;
 *   - one given to somebody else;
 *   - a job somebody else put up, taken on by whoever has it now;
 *   - the watch's own work, whoever's name is on it: station checks, and the
 *     calendar's and inspections' tasks.
 *
 * It's kept on the task rather than worked out from who made it and who has
 * it: when a WC hands a task back to the person who made it, the WC must
 * still see it.
 * No Encore imports, so it can be unit-tested directly.
 */

/** Where a task came from: a plain one was typed in by somebody. */
export interface TaskOrigin {
  source_type?: string | null;
  calendar_event_id?: number | string | null;
}

export const isPlainTask = (t: TaskOrigin): boolean => !t.source_type && t.calendar_event_id == null;

/** A new task is private when whoever makes it gives it to themselves. */
export function onlyMeOnCreate(t: TaskOrigin & { assignee: string | null | undefined }, maker: string): boolean {
  return isPlainTask(t) && !!t.assignee && t.assignee === maker;
}

export interface TaskBefore extends TaskOrigin {
  only_me: boolean;
  assigned_to_user_id: string | null;
  assigned_by: string | null;
  watch_unit: string | null;
}

const same = (a: string | null | undefined, b: string | null | undefined) =>
  (a ?? "").trim().toLowerCase() === (b ?? "").trim().toLowerCase();

/**
 * Whether it's private after a change. Only two things alter it: who it's for
 * (your own task given to yourself becomes private; given to anyone else, or
 * to nobody, it's shared) and moving it to another watch, which puts it up on
 * that watch's board. Undefined means the change doesn't touch that field.
 */
export function onlyMeAfterChange(
  t: TaskBefore,
  change: { assignee?: string | null; watch?: string | null },
  by: string,
): boolean {
  let onlyMe = t.only_me;
  if (change.assignee !== undefined && (change.assignee ?? null) !== (t.assigned_to_user_id ?? null)) {
    onlyMe = isPlainTask(t) && change.assignee === by && t.assigned_by === by;
  }
  if (change.watch && !same(change.watch, t.watch_unit)) onlyMe = false;
  return onlyMe;
}

/**
 * SQL: tasks this person may see. `me` is the placeholder holding their id,
 * `t` the tasks table's alias ("" for none). A card made by a handover's
 * "needs doing" line, as they were until Dec 2026, is on nobody's list: that
 * stays on the handover (handover/items.ts).
 */
export function taskVisibleSql(me: string, t = "t"): string {
  const col = t ? `${t}.` : "";
  return `((NOT ${col}only_me OR ${col}assigned_to_user_id = ${me}) AND ${col}source_type IS DISTINCT FROM 'handover')`;
}

/**
 * SQL: activity-log rows this person may see, as far as tasks go. Nothing
 * comes up about a task that's private to somebody else: not what was logged
 * before it became private (its title was typed first), nor once it's gone.
 */
export function taskLogVisibleSql(me: string, al = "al"): string {
  return `NOT (${al}.entity_type = 'task' AND ${al}.user_id IS DISTINCT FROM ${me} AND COALESCE(${al}.entity_id IN (
    SELECT pt.id::text FROM tasks pt WHERE pt.only_me AND pt.assigned_to_user_id IS DISTINCT FROM ${me}
    UNION ALL
    SELECT gone.entity_id FROM activity_log gone
     WHERE gone.entity_type = 'task' AND gone.action = 'delete_task' AND gone.details->>'only_me' = 'true'
       AND gone.user_id IS DISTINCT FROM ${me} AND gone.entity_id IS NOT NULL
  ), FALSE))`;
}
