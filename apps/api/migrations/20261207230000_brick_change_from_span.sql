-- The chunks a changed brick covered before the change (docs/specs/live-layer.md, Database): the
-- one of its bottom-right corner, next to `from_cx`, `from_cy` (its top-left corner's), so a bake
-- paints again the preview tiles it covered and covers, and those only. Null for a create, and
-- for the changes logged before this column (a bake then takes the chunks right of and below).
ALTER TABLE public.brick_change ADD COLUMN from_cx2 integer, ADD COLUMN from_cy2 integer;
