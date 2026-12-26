import db from "../db";

/**
 * The TOIL hours someone has to take: approved hours earned, less hours taken,
 * over every year (earned hours are kept until they're used). `exceptBooking`
 * leaves out the hours one booking takes, for when it's being changed.
 */
export async function toilAvailable(userId: string, exceptBooking?: number): Promise<number> {
  // Added up in whole minutes (lib/hoursMinutes): three lots of 20 are an hour.
  const row = await db.rawQueryRow<{ balance: string }>(
    `SELECT COALESCE(SUM(CASE WHEN type = 'earned' AND status = 'approved' THEN ROUND(hours * 60)
                              WHEN type = 'spent' THEN -ROUND(hours * 60) ELSE 0 END), 0) / 60 AS balance
     FROM toil_ledger
     WHERE user_id = $1 AND NOT (type = 'spent' AND COALESCE(shift_adjustment_id, 0) = $2)`,
    userId, exceptBooking ?? -1
  );
  return Number(row?.balance ?? 0);
}
