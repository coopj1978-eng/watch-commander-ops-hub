-- The Station Assistant puts someone's TOIL record right (John, 1 Jan 2027: it
-- could read the paper TOIL sheet and say what was different on the hub, but
-- not change it). One more kind of card: every change to one person's record,
-- done all together or not at all once a WC or CC confirms it
-- (backend/lib/toilRecord.ts).
ALTER TABLE assistant_proposals DROP CONSTRAINT IF EXISTS assistant_proposals_kind_check;
ALTER TABLE assistant_proposals ADD CONSTRAINT assistant_proposals_kind_check
  CHECK (kind IN ('calendar', 'h4h', 'flexi', 'training', 'note', 'form', 'toil', 'toil_record'));
