import { api, APIError } from "encore.dev/api";
import { requireRole } from "../auth/rbac";
import { getAuthData } from "~encore/auth";
import db from "../db";
import { recalcEveryone } from "../lib/sickness";
import type { SystemSettings, UpdateTriggerThresholdsRequest } from "./types";

const FIELDS = ["trigger_6m_instances", "trigger_6m_days", "trigger_12m_instances", "trigger_12m_days"] as const;

// The absence triggers (Attendance Management Handbook, page 12). Saving
// rechecks everyone straight away, so the dashboards and profiles agree
// with the new figures without waiting for the nightly recheck.
export const updateTriggerThresholds = api<UpdateTriggerThresholdsRequest, SystemSettings>(
  { method: "PUT", path: "/settings/trigger-thresholds", expose: true, auth: true },
  async (req) => {
    const auth = getAuthData()!;
    requireRole(auth, "WC");

    const updates: string[] = [];
    const values: number[] = [];
    for (const f of FIELDS) {
      const v = req[f];
      if (v === undefined) continue;
      if (!Number.isInteger(v) || v < 1 || v > 365) {
        throw APIError.invalidArgument("Each trigger must be a whole number from 1 to 365.");
      }
      values.push(v);
      updates.push(`${f} = $${values.length}`);
    }

    if (updates.length) {
      updates.push("updated_at = NOW()");
      const saved = await db.rawQueryRow<{ id: number }>(
        `UPDATE system_settings SET ${updates.join(", ")}
         WHERE id = (SELECT id FROM system_settings ORDER BY id DESC LIMIT 1)
         RETURNING id`,
        ...values
      );
      if (!saved) throw APIError.notFound("Settings not found");
    }
    await recalcEveryone();

    const settings = await db.rawQueryRow<SystemSettings>(`SELECT * FROM system_settings ORDER BY id DESC LIMIT 1`);
    if (!settings) throw APIError.notFound("Settings not found");
    return settings;
  }
);
