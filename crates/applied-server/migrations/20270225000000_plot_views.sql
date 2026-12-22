-- The range a plot was zoomed or panned to (docs/specs/plots-and-algebra.md, item 14), kept with its formula: a JSON
-- list of the ends of x and those of y, in the SI's units. NULL for a plot that shows its formula's own range, and
-- for every other line.
ALTER TABLE variable ADD COLUMN view TEXT CHECK (view IS NULL OR length(view) <= 200);
