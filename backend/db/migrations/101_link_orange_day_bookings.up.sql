-- An Orange Day logged with "Log shift" now confirms the schedule's orange day
-- for that date (John, 14 Dec 2026: the separate "Orange or Purple day" option
-- is gone). Do the same for bookings made before this: the schedule's day shows
-- as confirmed instead of still "might be called in" beside the booking.
UPDATE roster_days r
SET shift_adjustment_id = sa.id, updated_at = NOW()
FROM shift_adjustments sa
WHERE r.kind = 'orange'
  AND r.shift_adjustment_id IS NULL
  AND sa.type = 'orange_day'
  AND sa.user_id = r.user_id
  AND r.day BETWEEN sa.start_date AND sa.end_date
  AND (r.day_night IS NULL OR sa.shift_day_night IS NULL OR r.day_night = sa.shift_day_night)
  AND NOT EXISTS (SELECT 1 FROM roster_days r2 WHERE r2.shift_adjustment_id = sa.id);
