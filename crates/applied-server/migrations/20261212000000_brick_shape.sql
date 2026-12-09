-- The ellipse (docs/specs/ellipse.md): a brick has a shape, 0 a rectangle, 1 the ellipse inscribed
-- in its box. Every brick before was a rectangle, so the column defaults to 0. The change log
-- carries the shape as it carries the other fields: null for a delete, as they are.
ALTER TABLE brick ADD COLUMN shape INTEGER NOT NULL DEFAULT 0 CHECK (shape IN (0, 1));
ALTER TABLE brick_change ADD COLUMN shape INTEGER;
