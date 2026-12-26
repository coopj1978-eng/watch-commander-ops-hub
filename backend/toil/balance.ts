import { api } from "encore.dev/api";
import { getAuthData } from "~encore/auth";
import db, { type SQLPrimitive } from "../db";
import { ukTodayIso } from "../lib/sicknessMath";
import type { ToilBalanceRequest, ToilBalanceResponse, ToilBalance } from "./types";

// GET /toil/balance — Get TOIL balances for user(s)
//
// TOIL earned is kept until it's used, so `balance` covers every year.
// `total_earned` / `total_spent` are the calendar-year figures, which go
// back to zero on 1 January (dated by the incident / shift date).
//
// Each entry is turned into whole minutes before it's added up, as the profile
// does (lib/hoursMinutes): 20 minutes is kept as 0.33 of an hour, and three of
// those came to 59 minutes.
export const balance = api<ToilBalanceRequest, ToilBalanceResponse>(
  { auth: true, expose: true, method: "GET", path: "/toil/balance" },
  async (input) => {
    // A firefighter only gets their own balance; a WC/CC anyone's (Nov 2026).
    const auth = getAuthData()!;
    const req = auth.role === "WC" || auth.role === "CC" ? input : { ...input, user_id: auth.userID, watch_unit: undefined };
    const year = req.year ?? Number(ukTodayIso().slice(0, 4));

    const conditions: string[] = ["TRUE"];
    const values: SQLPrimitive[] = [year];
    let idx = 2;

    if (req.user_id) {
      conditions.push(`t.user_id = $${idx++}`);
      values.push(req.user_id);
    }
    // A watch is the people on it now, each with all of their hours. Rows keep
    // the watch they were logged under, so picking by that lost what someone
    // earned before they moved (Dec 2026: 1 hour shown on Blue out of 39.3).
    if (req.watch_unit) {
      conditions.push(`t.user_id IN (
        SELECT on_watch.id FROM users on_watch
        LEFT JOIN firefighter_profiles fp ON fp.user_id = on_watch.id
        WHERE LOWER(COALESCE(on_watch.watch_unit, fp.watch)) = LOWER($${idx++}))`);
      values.push(req.watch_unit);
    }

    const where = conditions.join(" AND ");
    const inYear = `EXTRACT(YEAR FROM COALESCE(t.incident_date, t.created_at)) = $1`;

    const rows = await db.rawQueryAll<{
      user_id: string;
      user_name: string;
      balance: string;
      year_earned: string;
      year_spent: string;
      pending_earned: string;
    }>(
      `SELECT
        t.user_id,
        u.name as user_name,
        COALESCE(SUM(CASE WHEN t.type = 'earned' AND t.status = 'approved' THEN ROUND(t.hours * 60)
                          WHEN t.type = 'spent' THEN -ROUND(t.hours * 60) ELSE 0 END), 0) / 60 as balance,
        COALESCE(SUM(CASE WHEN t.type = 'earned' AND t.status = 'approved' AND ${inYear} THEN ROUND(t.hours * 60) ELSE 0 END), 0) / 60 as year_earned,
        COALESCE(SUM(CASE WHEN t.type = 'spent' AND ${inYear} THEN ROUND(t.hours * 60) ELSE 0 END), 0) / 60 as year_spent,
        COALESCE(SUM(CASE WHEN t.type = 'earned' AND t.status = 'pending' THEN ROUND(t.hours * 60) ELSE 0 END), 0) / 60 as pending_earned
      FROM toil_ledger t
      JOIN users u ON t.user_id = u.id
      WHERE ${where}
      GROUP BY t.user_id, u.name
      ORDER BY u.name`,
      ...values
    );

    const balances: ToilBalance[] = rows.map((r) => ({
      user_id: r.user_id,
      user_name: r.user_name,
      year,
      total_earned: Number(r.year_earned),
      total_spent: Number(r.year_spent),
      pending_earned: Number(r.pending_earned),
      balance: Number(r.balance),
    }));

    return { balances };
  }
);
