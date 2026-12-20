-- The remarks are gone (docs/specs/variables-and-prefabs.md, "As built"): a note on the board says the
-- same thing. What followed each object deleted goes with them; the table stays, read by nothing, so
-- that what was written in a project before is not destroyed by an update.
DROP TRIGGER IF EXISTS remark_brick_gone;
DROP TRIGGER IF EXISTS remark_arrow_gone;
DROP TRIGGER IF EXISTS remark_page_gone;
DELETE FROM meta WHERE key = 'remark_rev';
