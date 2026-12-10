-- Rotation (docs/specs/rotation.md). A brick is turned about its centre by its angle, in turns
-- from 0 inclusive to 1 exclusive, clockwise on the screen; its place and size stay those of the
-- brick unturned. The change log keeps it too, so the live bricks carry it; a change logged before
-- it is of a brick not turned.
ALTER TABLE brick ADD COLUMN angle REAL NOT NULL DEFAULT 0;
ALTER TABLE brick_change ADD COLUMN angle REAL;
-- A turned brick may overhang the chunks left of and above its top-left corner's: a change logs
-- the top-left chunk of the box that held it turned, so the preview's tiles it covered are baked
-- again (none for a change logged before, whose brick was not turned).
ALTER TABLE brick_change ADD COLUMN from_bx INTEGER;
ALTER TABLE brick_change ADD COLUMN from_by INTEGER;
