-- One person in each seat on the crewing board (John, 1 Jan 2027). Two
-- commanders could each put somebody in the same one, and both went in.

-- Which seat of that name somebody has: 1, or 2 for BA2. BA1 and BA2 were only
-- told apart by who was put on first, so taking BA1 off moved BA2 up. Everyone
-- keeps the seat they're shown in now. Somebody who was second in a seat for
-- one has no number, so they still show as needing sorted.
ALTER TABLE shift_crewing ADD COLUMN IF NOT EXISTS seat INTEGER CHECK (seat IN (1, 2));

UPDATE shift_crewing sc
SET seat = placed.n::int
FROM (
  SELECT id, crew_role,
         ROW_NUMBER() OVER (
           PARTITION BY LOWER(watch), shift_date, shift_type, appliance, crew_role
           ORDER BY created_at, id
         ) AS n
  FROM shift_crewing
  WHERE appliance IN ('b10p1', 'b10p2') AND crew_role IN ('oic', 'driver', 'ba', 'baeco')
) placed
WHERE placed.id = sc.id
  AND placed.n <= CASE WHEN placed.crew_role = 'ba' THEN 2 ELSE 1 END;

CREATE UNIQUE INDEX IF NOT EXISTS shift_crewing_one_per_seat
  ON shift_crewing (LOWER(watch), shift_date, shift_type, appliance, crew_role, seat)
  WHERE seat IS NOT NULL AND appliance <> 'detached';

-- One line for each shift's board. Whoever is changing a board holds its line
-- until it's saved, so two changes at the same moment go one after the other,
-- and the second is told what the first one did.
CREATE TABLE IF NOT EXISTS shift_boards (
  id          BIGSERIAL PRIMARY KEY,
  watch       TEXT        NOT NULL,
  shift_date  DATE        NOT NULL,
  shift_type  TEXT        NOT NULL,
  changed_by  TEXT        REFERENCES users(id) ON DELETE SET NULL,
  changed_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS shift_boards_one
  ON shift_boards (LOWER(watch), shift_date, shift_type);

-- Somebody who didn't turn up, marked at roll call. It's for that one shift and
-- says nothing about why: sickness and leave are booked where they always were.
CREATE TABLE IF NOT EXISTS shift_not_in (
  id          BIGSERIAL PRIMARY KEY,
  watch       TEXT        NOT NULL,
  shift_date  DATE        NOT NULL,
  shift_type  TEXT        NOT NULL,
  user_id     TEXT        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  marked_by   TEXT        REFERENCES users(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS shift_not_in_shift_person
  ON shift_not_in (LOWER(watch), shift_date, shift_type, user_id);
