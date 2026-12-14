-- A text of its own size (docs/specs/free-values.md): in board units, 0 for its preset's (the
-- text size's index), as every brick made before holds it; else 8 to 128. The change log keeps it
-- too, so the live bricks carry it (0 for a deletion, which has no brick). A column added, so the
-- tables are not rebuilt.
ALTER TABLE brick ADD COLUMN text_px INTEGER NOT NULL DEFAULT 0
  CHECK (text_px = 0 OR text_px BETWEEN 8 AND 128);

ALTER TABLE brick_change ADD COLUMN text_px INTEGER NOT NULL DEFAULT 0;
