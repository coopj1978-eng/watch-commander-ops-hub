import { api, APIError, Query } from "encore.dev/api";
import { getAuthData } from "~encore/auth";
import db from "../db";
import { shiftSlot, slotAfter, ukParts, watchForSlot } from "../lib/shiftRota";
import type { Handover, HandoverItem, ShiftType } from "./types";

// A handover's lines (types.ts) stay on the handover: John, Dec 2026, "this
// should stay on the handover only as a quick note for the next watch". Until
// then a "needs doing" line was a card on the shift board too, and showed on
// every shift ahead until somebody did it. One finished in those days still
// has its task, for who did it; lib/taskPrivacy keeps such a card off every list.

const isoDate = (d: Date | string) => (d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10));
const isoTime = (d: Date | string | null | undefined) => (d == null ? undefined : d instanceof Date ? d.toISOString() : String(d));

/** Who a handover is for: the watch on the shift straight after it, from the rota. */
export function nextWatchFor(shiftDate: string, shiftType: ShiftType): string | null {
  return watchForSlot(slotAfter(shiftSlot(shiftDate, shiftType === "Night" ? "night" : "day")))?.watch ?? null;
}

/** Make a handover's lines match `items`: add, change and remove. */
export async function saveHandoverItems(handoverId: number, items: HandoverItem[] | undefined): Promise<void> {
  const wanted = (items ?? [])
    .map((i) => ({ ...i, text: (i.text ?? "").trim() }))
    .filter((i) => i.text && (i.kind === "action" || i.kind === "info"));
  const there = await db.rawQueryAll<{ id: number }>(`SELECT id FROM handover_items WHERE handover_id = $1`, handoverId);
  const ids = new Set(there.map((r) => Number(r.id)));
  const kept = wanted.map((w) => Number(w.id)).filter((id) => ids.has(id));
  await db.rawExec(`DELETE FROM handover_items WHERE handover_id = $1 AND NOT (id = ANY($2::bigint[]))`, handoverId, kept);

  for (const [position, w] of wanted.entries()) {
    const line = [w.kind, w.tag?.trim() || null, w.text, w.kind === "info" && w.show_until ? w.show_until : null, position];
    if (ids.has(Number(w.id))) {
      await db.rawExec(`UPDATE handover_items SET kind = $1, tag = $2, text = $3, show_until = $4::date, position = $5 WHERE id = $6`, ...line, w.id!);
    } else {
      await db.rawExec(
        `INSERT INTO handover_items (kind, tag, text, show_until, position, handover_id) VALUES ($1, $2, $3, $4::date, $5, $6)`,
        ...line, handoverId
      );
    }
  }
}

async function loadItems(ids: number[]): Promise<Map<number, HandoverItem[]>> {
  const map = new Map<number, HandoverItem[]>();
  if (ids.length === 0) return map;
  const rows = await db.rawQueryAll<any>(
    `SELECT i.id, i.handover_id, i.kind, i.tag, i.text, i.show_until, t.id IS NOT NULL AS done, u.name AS done_by_name
     FROM handover_items i
     LEFT JOIN tasks t ON t.id = i.task_id AND t.status = 'Done' AND i.kind = 'action'
     LEFT JOIN users u ON u.id = t.completed_by
     WHERE i.handover_id = ANY($1::bigint[])
     ORDER BY i.position, i.id`,
    ids
  );
  for (const r of rows) {
    const list = map.get(Number(r.handover_id)) ?? [];
    list.push({
      id: Number(r.id), kind: r.kind, tag: r.tag ?? undefined, text: r.text,
      show_until: r.show_until ? isoDate(r.show_until) : undefined,
      done: r.done || undefined, done_by_name: r.done_by_name ?? undefined,
    });
    map.set(Number(r.handover_id), list);
  }
  return map;
}

/** Handovers with their items and read status. `where` uses $1… for `params`. */
export async function loadHandovers(where: string, params: (string | number)[], limit = 20, offset = 0): Promise<{ handovers: Handover[]; total: number }> {
  const n = params.length;
  const rows = await db.rawQueryAll<any>(
    `SELECT h.id, h.watch, h.shift_type, h.shift_date, h.written_by_user_id, h.incidents, h.outstanding_tasks,
            h.equipment_notes, h.staff_notes, h.general_notes, h.created_at, h.updated_at, h.next_watch,
            u.name AS author_name, r.read_at, ru.name AS read_by_name, COUNT(*) OVER() AS total
     FROM handovers h
     LEFT JOIN users u ON u.id = h.written_by_user_id
     LEFT JOIN handover_reads r ON r.handover_id = h.id AND LOWER(r.watch) = LOWER(h.next_watch)
     LEFT JOIN users ru ON ru.id = r.read_by
     ${where}
     ORDER BY h.shift_date DESC, h.created_at DESC
     LIMIT $${n + 1} OFFSET $${n + 2}`,
    ...params, limit, offset
  );
  const items = await loadItems(rows.map((r) => Number(r.id)));
  return {
    total: rows.length ? Number(rows[0].total) : 0,
    handovers: rows.map((r) => ({
      id: Number(r.id), watch: r.watch, shift_type: r.shift_type, shift_date: isoDate(r.shift_date),
      written_by_user_id: r.written_by_user_id, written_by_name: r.author_name ?? undefined,
      incidents: r.incidents ?? undefined, outstanding_tasks: r.outstanding_tasks ?? undefined,
      equipment_notes: r.equipment_notes ?? undefined, staff_notes: r.staff_notes ?? undefined,
      general_notes: r.general_notes ?? "", created_at: isoTime(r.created_at)!, updated_at: isoTime(r.updated_at)!,
      items: items.get(Number(r.id)) ?? [], next_watch: r.next_watch ?? undefined,
      read_by_name: r.read_by_name ?? undefined, read_at: isoTime(r.read_at),
    })),
  };
}

// ─── What a watch has to read ────────────────────────────────────────────────

/** A line kept up for every watch until a date, and whose handover it's from. */
export interface StandingLine extends HandoverItem {
  handover_id: number;
  from_watch: string;
}

export interface HandoverNews {
  /** Handovers for this watch that nobody on it has marked read, newest first. They drop off after two weeks. */
  unread: number[];
  standing: StandingLine[];
}

export const forWatch = api<{ watch?: Query<string> }, HandoverNews>(
  { auth: true, expose: true, method: "GET", path: "/handovers/notes" },
  async ({ watch }) => {
    const unread = await db.rawQueryAll<{ id: number }>(
      `SELECT h.id FROM handovers h
       WHERE LOWER(h.next_watch) = LOWER($1) AND h.created_at > NOW() - INTERVAL '14 days'
         AND NOT EXISTS (SELECT 1 FROM handover_reads r WHERE r.handover_id = h.id AND LOWER(r.watch) = LOWER($1))
       ORDER BY h.shift_date DESC, h.created_at DESC`,
      watch ?? ""
    );
    const standing = await db.rawQueryAll<any>(
      `SELECT i.id, i.handover_id, i.tag, i.text, i.show_until, h.watch AS from_watch
       FROM handover_items i JOIN handovers h ON h.id = i.handover_id
       WHERE i.kind = 'info' AND i.show_until >= $1::date
       ORDER BY i.show_until, h.shift_date DESC, i.position, i.id`,
      ukParts().date
    );
    return {
      unread: unread.map((r) => Number(r.id)),
      standing: standing.map((r) => ({
        id: Number(r.id), handover_id: Number(r.handover_id), kind: "info", tag: r.tag ?? undefined, text: r.text,
        show_until: isoDate(r.show_until), from_watch: r.from_watch,
      })),
    };
  }
);

/** Someone on the watch it's for has read it; one of them saying so does for them all. */
export const markRead = api<{ id: number }, { ok: boolean }>(
  { auth: true, expose: true, method: "POST", path: "/handovers/:id/read" },
  async ({ id }) => {
    const auth = getAuthData()!;
    const note = await db.rawQueryRow<{ next_watch: string | null }>(`SELECT next_watch FROM handovers WHERE id = $1`, id);
    if (!note) throw APIError.notFound("That handover has been deleted.");
    if (!note.next_watch || note.next_watch.toLowerCase() !== (auth.watchUnit ?? "").toLowerCase()) {
      throw APIError.permissionDenied(`Only ${note.next_watch ?? "the next"} Watch can mark it as read.`);
    }
    await db.rawExec(
      `INSERT INTO handover_reads (handover_id, watch, read_by) VALUES ($1, $2, $3)
       ON CONFLICT (handover_id, watch) DO NOTHING`,
      id, note.next_watch, auth.userID
    );
    return { ok: true };
  }
);
