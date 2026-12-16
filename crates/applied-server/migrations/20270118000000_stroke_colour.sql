-- A border's own colour (docs/specs/stroke-colour.md), a paint as `color`, null for a border that
-- follows its brick's. Null and not a number of its own, since 0 is Ink: every brick there keeps a
-- border of its text's colour, and no row is written again. The log keeps it unchecked, as its
-- other columns.
ALTER TABLE brick ADD COLUMN stroke_color INTEGER
  CHECK (stroke_color IS NULL OR stroke_color BETWEEN 0 AND 254);
ALTER TABLE brick_change ADD COLUMN stroke_color INTEGER;
