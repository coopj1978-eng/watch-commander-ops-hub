-- Station Assistant forms (John, Dec 2026: "i also have word docs, excel forms
-- that need to get filled out and emailed"). Word and Excel forms uploaded to
-- Documents can be filled in from the chat: the assistant suggests a "form"
-- card listing each box and its value, and only when the person presses
-- Confirm is a filled copy made (for them to download or email from their own
-- email). The filled file isn't stored: it's made again from the original
-- form and the card's values whenever it's downloaded.
ALTER TABLE assistant_proposals DROP CONSTRAINT IF EXISTS assistant_proposals_kind_check;
ALTER TABLE assistant_proposals ADD CONSTRAINT assistant_proposals_kind_check
  CHECK (kind IN ('calendar', 'h4h', 'flexi', 'training', 'note', 'form'));
