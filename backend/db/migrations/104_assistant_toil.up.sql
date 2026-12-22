-- The Station Assistant can put TOIL through (John, Dec 2026: someone with
-- approved TOIL still showed as available on the crewing board). It had no way
-- to book TOIL, so approved TOIL went on the calendar as a note, which leaves
-- the person on the board. It now suggests a "toil" card, booked on Confirm.
ALTER TABLE assistant_proposals DROP CONSTRAINT IF EXISTS assistant_proposals_kind_check;
ALTER TABLE assistant_proposals ADD CONSTRAINT assistant_proposals_kind_check
  CHECK (kind IN ('calendar', 'h4h', 'flexi', 'training', 'note', 'form', 'toil'));
