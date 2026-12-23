// How you last left a page (People's filters and columns), kept on your
// account (John, 23 Dec 2026). Only ever your own: there's no asking for, or
// changing, anyone else's. The rules are in lib/pageSettings.ts.

import { api, APIError } from "encore.dev/api";
import { getAuthData } from "~encore/auth";
import db from "../db";
import { whyNotKept } from "../lib/pageSettings";

export interface PageSetting {
  name: string;
  /** What the page kept, as JSON. */
  value: string;
  /** When, by the hub's clock. The newest wins when a phone and a computer differ. */
  at: string;
}

export interface PageSettingsResponse {
  settings: PageSetting[];
}

/** As text, written the way a browser writes a time, so the two can be compared. */
const AT = `to_char(updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS at`;

export const pageSettings = api<void, PageSettingsResponse>(
  { auth: true, expose: true, method: "GET", path: "/my-settings" },
  async () => {
    const settings = await db.rawQueryAll<PageSetting>(
      `SELECT name, value, ${AT} FROM user_page_settings WHERE user_id = $1 ORDER BY name`,
      getAuthData()!.userID,
    );
    return { settings };
  },
);

interface KeepPageSettingRequest {
  name: string;
  value: string;
}

export const keepPageSetting = api<KeepPageSettingRequest, PageSetting>(
  { auth: true, expose: true, method: "POST", path: "/my-settings" },
  async ({ name, value }) => {
    const why = whyNotKept(name, value);
    if (why) throw APIError.invalidArgument(why);
    const kept = await db.rawQueryRow<PageSetting>(
      `INSERT INTO user_page_settings (user_id, name, value) VALUES ($1, $2, $3)
       ON CONFLICT (user_id, name) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()
       RETURNING name, value, ${AT}`,
      getAuthData()!.userID, name, value,
    );
    return kept!;
  },
);
