-- A border of its own width (docs/specs/free-values.md): in half units, 0 for its preset's (the
-- border's 0 to 2), as every brick made before holds it; up to 24, 12 units. The change log keeps
-- it too, so the live bricks carry it (0 for a deletion, which has no brick). A column added, so
-- the tables are not rebuilt.
ALTER TABLE brick ADD COLUMN border_width INTEGER NOT NULL DEFAULT 0
  CHECK (border_width BETWEEN 0 AND 24);

ALTER TABLE brick_change ADD COLUMN border_width INTEGER NOT NULL DEFAULT 0;
