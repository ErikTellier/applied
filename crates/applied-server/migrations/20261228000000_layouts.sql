-- Layouts (docs/specs/container-layout.md): a frame may arrange what it holds in a column, a row or
-- a grid. A brick keeps its layout, packed (0 for none, and for any shape but a frame); the change
-- log keeps it too, so the live bricks carry it. The layout's moves are the children's own x, y,
-- width and height, written by the page in the same batch: nothing else is stored.
ALTER TABLE brick ADD COLUMN layout INTEGER NOT NULL DEFAULT 0;

ALTER TABLE brick_change ADD COLUMN layout INTEGER;
