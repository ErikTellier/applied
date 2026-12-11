-- Looks (docs/specs/shape-settings.md): a rectangle's corners, slant and points, and the fill's
-- opacity of the shapes that have a fill. A brick keeps its look, packed (0 for today's look); the
-- change log keeps it too, so the live bricks carry it (0 for a deletion, which has no brick).
ALTER TABLE brick ADD COLUMN look INTEGER NOT NULL DEFAULT 0;

ALTER TABLE brick_change ADD COLUMN look INTEGER NOT NULL DEFAULT 0;
