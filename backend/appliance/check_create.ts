import { api, APIError } from "encore.dev/api";
import { getAuthData } from "~encore/auth";
import db from "../db";
import { logActivity } from "../logging/logger";
import { slotAt } from "../lib/shiftRota";
import { statusAfterTick, tickJ4Lines, type TickItem } from "../lib/j4Tick";
import { foundLineIds, stillOutItems } from "../lib/j4Found";
import { changedLines, linesToSwitch, switchedLine, type Problem } from "../lib/j4Problem";
import type { StartCheckRequest, EquipmentCheck, EquipmentCheckItem } from "./types";

/** A line on the J4 board, as much as changing its problem needs. */
interface BoardWording {
  id: number;
  title: string | null;
  description: string | null;
}

interface StartCheckResponse {
  check: EquipmentCheck;
  items: EquipmentCheckItem[];
  /** Lines this check added to the J4 board. */
  defects_created: number;
  /** Missing or defective items that were on the board already (no second line). */
  already_on_board: number;
  /** Board lines the check found back (or fixed), now cleared off the board. */
  defects_cleared: number;
  /**
   * Board lines the check found to be the other problem (back but defective,
   * or defective and now gone), now saying so.
   */
  defects_changed: number;
  /** J4 lines this check ticked on the shift's task cards. */
  task_lines_ticked: string[];
}

export const startCheck = api<StartCheckRequest, StartCheckResponse>(
  { auth: true, expose: true, method: "POST", path: "/appliances/checks" },
  async (req) => {
    const auth = getAuthData()!;

    // Every item has to be on this appliance's kit list. A check form once
    // kept the last appliance's kit and saved B10P2's check as B10P1's.
    const itemIds = [...new Set(req.items.map((i) => i.equipment_item_id))];
    if (itemIds.length > 0) {
      const elsewhere = await db.rawQueryRow<{ n: number }>(
        `SELECT COUNT(*)::int AS n FROM equipment_items WHERE id = ANY($1::int[]) AND appliance_id <> $2`,
        itemIds, req.appliance_id,
      );
      if ((elsewhere?.n ?? 0) > 0) {
        throw APIError.invalidArgument(
          "This check has kit from another appliance on it. Close it and start the check again from the right appliance.",
        );
      }
    }

    // Create the check record
    const check = await db.queryRow<EquipmentCheck>`
      INSERT INTO equipment_checks (appliance_id, checked_by, watch, status, notes)
      VALUES (${req.appliance_id}, ${auth.userID}, ${req.watch}, 'Complete', ${req.notes || null})
      RETURNING *
    `;

    if (!check) {
      throw APIError.internal("Failed to create equipment check");
    }

    // Mark as complete with timestamp
    await db.exec`UPDATE equipment_checks SET completed_at = NOW(), status = 'Complete' WHERE id = ${check.id}`;

    // Insert all check items
    const checkItems: EquipmentCheckItem[] = [];
    let defectsCreated = 0;
    let alreadyOnBoard = 0;
    // Lines on the board now saying the other problem.
    const changed = new Set<number>();
    const changeLine = async (line: BoardWording, to: Problem, note?: string) => {
      const next = switchedLine(line, to, note);
      await db.exec`
        UPDATE equipment_defects SET title = ${next.title}, description = ${next.description}, updated_at = NOW()
        WHERE id = ${line.id} AND status <> 'Resolved'
      `;
      changed.add(line.id);
    };

    for (const item of req.items) {
      const checkItem = await db.queryRow<EquipmentCheckItem>`
        INSERT INTO equipment_check_items (check_id, equipment_item_id, status, quantity_checked, notes)
        VALUES (${check.id}, ${item.equipment_item_id}, ${item.status}, ${item.quantity_checked}, ${item.notes || null})
        RETURNING *
      `;

      if (checkItem) {
        checkItems.push(checkItem);

        // Missing or defective: onto the J4 board — once. The same item is
        // found missing every shift until it's back, and that's still one line.
        if (item.status === "Defective" || item.status === "Missing") {
          const onBoard = await db.queryAll<BoardWording & { appliance_id: number | null }>`
            SELECT id, appliance_id, title, description FROM equipment_defects
            WHERE equipment_item_id = ${item.equipment_item_id} AND status <> 'Resolved'
          `;
          if (onBoard.length > 0) {
            alreadyOnBoard++;
            // Back, but now the other problem ("it's there, but it's
            // defective"): the same line says so from now on.
            const here = onBoard.filter((line) => line.appliance_id === req.appliance_id);
            for (const line of linesToSwitch(here, item.status)) {
              await changeLine(line, item.status, item.notes);
            }
          } else {
            await db.exec`
              INSERT INTO equipment_defects (check_item_id, equipment_item_id, appliance_id, reported_by, title, description, status, watch)
              VALUES (${checkItem.id}, ${item.equipment_item_id}, ${req.appliance_id}, ${auth.userID},
                      ${item.status === "Missing" ? "Missing" : "Defective"}, ${(item.notes ?? "").trim()}, 'Open', ${auth.watchUnit || null})
            `;
            defectsCreated++;
          }
        }
      }
    }

    // Lines typed in on the board, with no kit on this check's list, that the
    // crew found to be the other problem. Kit on the list said so on its own
    // row, above.
    const typedChanges = changedLines(req.changed_defects);
    if (typedChanges.length > 0) {
      const rows = await db.rawQueryAll<BoardWording>(
        `SELECT id, title, description FROM equipment_defects
          WHERE id = ANY($1::int[]) AND appliance_id = $2 AND status <> 'Resolved'
            AND (equipment_item_id IS NULL OR NOT (equipment_item_id = ANY($3::int[])))`,
        typedChanges.map((c) => c.id), req.appliance_id, req.items.map((i) => i.equipment_item_id),
      );
      const wanted = new Map(typedChanges.map((c) => [c.id, c] as const));
      for (const row of rows) {
        const want = wanted.get(row.id);
        if (!want || changed.has(row.id)) continue;
        for (const line of linesToSwitch([row], want.problem)) {
          await changeLine(line, want.problem, want.note);
        }
      }
    }

    // OK (found back, or fixed): this appliance's lines on the J4 board that
    // the crew found at this check come off the board, with the checker as
    // the one who cleared them. Never a line for kit this check still says is
    // missing or defective, nor one it just changed.
    let cleared = 0;
    const found = foundLineIds(req.found_defect_ids).filter((id) => !changed.has(id));
    if (found.length > 0) {
      const rows = await db.rawQueryAll<{ id: number }>(
        `UPDATE equipment_defects
            SET status = 'Resolved', resolved_at = NOW(), resolved_by = $1, updated_at = NOW()
          WHERE id = ANY($2::int[]) AND appliance_id = $3 AND status <> 'Resolved'
            AND (equipment_item_id IS NULL OR NOT (equipment_item_id = ANY($4::int[])))
          RETURNING id`,
        auth.userID, found, req.appliance_id, stillOutItems(req.items),
      );
      cleared = rows.length;
    }

    // Tick the J4 line on this shift's cards. Never fails the check itself.
    let ticked: string[] = [];
    try {
      ticked = await tickShiftCards(auth.userID);
    } catch (err) {
      console.error("J4 check: couldn't tick the shift card:", err);
    }

    await logActivity({
      user_id: auth.userID,
      action: "complete_j4_check",
      entity_type: "equipment_check",
      entity_id: check.id.toString(),
      details: {
        appliance_id: req.appliance_id,
        watch: req.watch,
        total_items: req.items.length,
        defects_found: defectsCreated,
        already_on_board: alreadyOnBoard,
        cleared_from_board: cleared,
        changed_on_board: [...changed],
        task_lines_ticked: ticked,
      },
    });

    return {
      check: { ...check, status: "Complete" as const, completed_at: new Date() },
      items: checkItems,
      defects_created: defectsCreated,
      already_on_board: alreadyOnBoard,
      defects_cleared: cleared,
      defects_changed: changed.size,
      task_lines_ticked: ticked,
    };
  }
);

/**
 * The station's routine cards for the shift on now carry a line per J4 check
 * ("J4 check – B10P1"). Tick the ones whose appliances have been checked this
 * shift, and move the card on as a tick by hand would.
 */
async function tickShiftCards(userId: string): Promise<string[]> {
  const slot = slotAt(new Date());

  const appliances = await db.queryAll<{ call_sign: string; has_kit: boolean; checked: boolean }>`
    SELECT a.call_sign,
           EXISTS (SELECT 1 FROM equipment_items e WHERE e.appliance_id = a.id AND e.active) AS has_kit,
           EXISTS (SELECT 1 FROM equipment_checks c
                    WHERE c.appliance_id = a.id AND c.status = 'Complete' AND c.completed_at >= ${slot.start}) AS checked
    FROM appliances a
    WHERE a.active
  `;
  const who = await db.queryRow<{ name: string | null }>`SELECT name FROM users WHERE id = ${userId}`;

  // This shift's routine cards still open: due by the end of the shift.
  const cards = await db.queryAll<{ id: number; status: string; checklist: unknown }>`
    SELECT id, status, checklist FROM tasks
    WHERE source_type = 'template'
      AND status NOT IN ('Done', 'Missed')
      AND due_at > NOW() AND due_at <= ${slot.end}
      AND checklist::text ILIKE '%J4 check%'
  `;

  const ticked: string[] = [];
  for (const card of cards) {
    const raw = typeof card.checklist === "string" ? JSON.parse(card.checklist) : card.checklist;
    if (!Array.isArray(raw)) continue;
    const result = tickJ4Lines(raw as TickItem[], {
      callSigns: appliances.map((a) => a.call_sign),
      withKit: appliances.filter((a) => a.has_kit).map((a) => a.call_sign),
      checked: appliances.filter((a) => a.checked).map((a) => a.call_sign),
      who: { id: userId, name: who?.name ?? null },
    });
    if (result.ticked.length === 0) continue;

    const next = statusAfterTick(card.status, result.checklist);
    if (next === "Done") {
      await db.rawQueryRow(
        `UPDATE tasks SET checklist = $1, status = 'Done', completed_at = NOW(), completed_by = $2, updated_at = NOW() WHERE id = $3 RETURNING id`,
        JSON.stringify(result.checklist), userId, card.id,
      );
    } else if (next === "InProgress") {
      await db.rawQueryRow(
        `UPDATE tasks SET checklist = $1, status = 'InProgress', updated_at = NOW() WHERE id = $2 RETURNING id`,
        JSON.stringify(result.checklist), card.id,
      );
    } else {
      await db.rawQueryRow(
        `UPDATE tasks SET checklist = $1, updated_at = NOW() WHERE id = $2 RETURNING id`,
        JSON.stringify(result.checklist), card.id,
      );
    }
    ticked.push(...result.ticked);
  }
  return ticked;
}
