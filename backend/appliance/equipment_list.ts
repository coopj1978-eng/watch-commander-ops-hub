import { api } from "encore.dev/api";
import { Query } from "encore.dev/api";
import db from "../db";
import type { EquipmentItem, ListEquipmentResponse } from "./types";

interface ListEquipmentRequest {
  appliance_id: Query<number>;
  active_only?: Query<boolean>;
}

export const listEquipment = api<ListEquipmentRequest, ListEquipmentResponse>(
  { auth: true, expose: true, method: "GET", path: "/appliances/equipment" },
  async (req) => {
    const activeOnly = req.active_only !== false;

    // With each item, what the last check found: an item that's still on the
    // J4 board as missing starts the next check at the count it had (1 of 2
    // cylinders), not at 0.
    const items = await db.queryAll<EquipmentItem>`
      SELECT e.*,
             last.status           AS last_status,
             last.quantity_checked AS last_quantity,
             last.completed_at     AS last_checked_at
      FROM equipment_items e
      LEFT JOIN LATERAL (
        SELECT ci.status, ci.quantity_checked, c.completed_at
        FROM equipment_check_items ci
        JOIN equipment_checks c ON c.id = ci.check_id
        WHERE ci.equipment_item_id = e.id AND c.status = 'Complete'
        ORDER BY c.completed_at DESC NULLS LAST, c.id DESC
        LIMIT 1
      ) last ON true
      WHERE e.appliance_id = ${req.appliance_id}
        AND (${!activeOnly} OR e.active = true)
      ORDER BY e.sort_order, e.category, e.name
    `;

    return { items };
  }
);
