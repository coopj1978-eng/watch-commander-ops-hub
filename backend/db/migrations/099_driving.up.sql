-- Driving in one place (John, Dec 2026). A firefighter passes LGV, drives
-- about 100 miles in normal conditions, then passes ERD (blue-light emergency
-- response driving, done on the RRU). Only then are they a Driver — LGV and
-- ERD — and can take a pump's Driver seat. LGV alone lets them drive the
-- prime mover, not on blue lights. Working the hooklift needs the Hooklift /
-- Prime Mover course (the hooklift and the prime mover are the same thing).
--
-- Driving was in three places that didn't update each other: the LGV tick
-- (and LGV skill), the ERD tick (which no screen could change any more) and
-- the driver pathway. From now on the pathway is the one place it's set, and
-- the ticks and the LGV / ERD skills follow it (lib/driving.ts). ERD's
-- refresher date is kept on its skill, worked out from the date ERD was
-- passed.

ALTER TABLE firefighter_profiles ADD COLUMN IF NOT EXISTS driver_pathway_erd_passed_date DATE;

-- 1. Each person's pathway is whichever is further along: the pathway as it
--    is, or what their ticks and LGV / ERD skills say. Nobody loses anything.
WITH held AS (
  SELECT p.id,
    COALESCE(p.driver_lgv, false) OR EXISTS (
      SELECT 1 FROM skill_renewals r WHERE r.profile_id = p.id
        AND lower(trim(r.skill_name)) IN ('lgv', 'driver - lgv', 'lgv driver')) AS lgv,
    COALESCE(p.driver_erd, false) OR EXISTS (
      SELECT 1 FROM skill_renewals r WHERE r.profile_id = p.id
        AND lower(trim(r.skill_name)) IN ('erd', 'driver - erd', 'erd driver', 'erd (blue lights)', 'blue lights', 'blue light')) AS erd
  FROM firefighter_profiles p
)
UPDATE firefighter_profiles p
SET driver_pathway_status = CASE
    WHEN h.erd THEN 'passed'
    WHEN h.lgv AND COALESCE(p.driver_pathway_status, '') NOT IN ('passed_LGV', 'awaiting_ERD', 'passed') THEN 'passed_LGV'
    ELSE p.driver_pathway_status
  END
FROM held h
WHERE h.id = p.id AND (h.erd OR h.lgv);

-- 2. The ticks follow the pathway.
UPDATE firefighter_profiles SET
  driver_lgv = COALESCE(driver_pathway_status IN ('passed_LGV', 'awaiting_ERD', 'passed'), false),
  driver_erd = COALESCE(driver_pathway_status = 'passed', false);

-- 2b. Where the pathway has no "passed" date but the LGV / ERD skill has a
--     start date, use it (ERD's refresher is worked out from this date).
UPDATE firefighter_profiles p SET driver_pathway_lgv_passed_date = r.d
FROM (SELECT profile_id, min(acquired_date) AS d FROM skill_renewals
      WHERE lower(trim(skill_name)) IN ('lgv', 'driver - lgv', 'lgv driver') AND acquired_date IS NOT NULL
      GROUP BY profile_id) r
WHERE r.profile_id = p.id AND p.driver_lgv AND p.driver_pathway_lgv_passed_date IS NULL;

UPDATE firefighter_profiles p SET driver_pathway_erd_passed_date = r.d
FROM (SELECT profile_id, max(acquired_date) AS d FROM skill_renewals
      WHERE lower(trim(skill_name)) IN ('erd', 'driver - erd', 'erd driver', 'erd (blue lights)', 'blue lights', 'blue light') AND acquired_date IS NOT NULL
      GROUP BY profile_id) r
WHERE r.profile_id = p.id AND p.driver_erd AND p.driver_pathway_erd_passed_date IS NULL;

-- 3. ...and so do the LGV and ERD skills (added where missing, none removed).
INSERT INTO skill_renewals (profile_id, skill_name)
SELECT p.id, 'LGV' FROM firefighter_profiles p
WHERE p.driver_lgv AND NOT EXISTS (
  SELECT 1 FROM skill_renewals r WHERE r.profile_id = p.id AND lower(trim(r.skill_name)) IN ('lgv', 'driver - lgv', 'lgv driver'));

INSERT INTO skill_renewals (profile_id, skill_name)
SELECT p.id, 'ERD' FROM firefighter_profiles p
WHERE p.driver_erd AND NOT EXISTS (
  SELECT 1 FROM skill_renewals r WHERE r.profile_id = p.id
    AND lower(trim(r.skill_name)) IN ('erd', 'driver - erd', 'erd driver', 'erd (blue lights)', 'blue lights', 'blue light'));

-- 4. "Hooklift Operator" is now "Hooklift / Prime Mover", on the Skills tab
--    and in the list of skills to pick from.
UPDATE skill_renewals SET skill_name = 'Hooklift / Prime Mover', updated_at = NOW()
WHERE lower(trim(skill_name)) IN ('hooklift operator', 'hooklift', 'prime mover');

INSERT INTO dictionaries (type, value, active) VALUES ('skill', 'Hooklift / Prime Mover', true)
ON CONFLICT (type, value) DO UPDATE SET active = true, updated_at = NOW();
UPDATE dictionaries SET active = false, updated_at = NOW()
WHERE type = 'skill' AND lower(trim(value)) IN ('hooklift operator', 'hooklift', 'prime mover');
