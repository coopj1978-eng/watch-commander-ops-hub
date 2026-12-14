-- Absence triggers from the SFRS Attendance Management Handbook (v8.0,
-- 15 Feb 2024, page 12), replacing the hub's own three count-based stages
-- (Dec 2026). An Attendance Support Meeting is due when someone reaches,
-- within a rolling 6 months, 3 separate absences or 6 working days or over,
-- or within a rolling 12 months, 5 separate absences or 8 working days or
-- over. The Capability stages that may follow are the manager's decision,
-- not a count, so the hub now only records whether the triggers are reached.
-- The old trigger_stage1..3 columns are left in place, unused.
ALTER TABLE system_settings
  ADD COLUMN IF NOT EXISTS trigger_6m_instances INTEGER NOT NULL DEFAULT 3,
  ADD COLUMN IF NOT EXISTS trigger_6m_days INTEGER NOT NULL DEFAULT 6,
  ADD COLUMN IF NOT EXISTS trigger_12m_instances INTEGER NOT NULL DEFAULT 5,
  ADD COLUMN IF NOT EXISTS trigger_12m_days INTEGER NOT NULL DEFAULT 8;

-- Anyone flagged under the old stages stays flagged until the recheck (on
-- saving the triggers in Settings, and nightly), so nobody is told twice.
ALTER TABLE firefighter_profiles DROP CONSTRAINT IF EXISTS firefighter_profiles_trigger_stage_check;
UPDATE firefighter_profiles SET trigger_stage = 'Hit' WHERE trigger_stage IN ('Stage1', 'Stage2', 'Stage3');
ALTER TABLE firefighter_profiles
  ADD CONSTRAINT firefighter_profiles_trigger_stage_check CHECK (trigger_stage IN ('None', 'Hit'));
