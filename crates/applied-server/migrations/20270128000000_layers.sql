-- The layers (docs/specs/layers-and-modes.md, step 2): whether an object is hidden, and the name it
-- was given, '' for none. 0 and '' for everything of before.
ALTER TABLE brick ADD COLUMN hidden INTEGER NOT NULL DEFAULT 0 CHECK (hidden IN (0, 1));
ALTER TABLE brick ADD COLUMN name TEXT NOT NULL DEFAULT '';
ALTER TABLE brick_change ADD COLUMN hidden INTEGER NOT NULL DEFAULT 0;
ALTER TABLE brick_change ADD COLUMN name TEXT NOT NULL DEFAULT '';
ALTER TABLE arrow ADD COLUMN hidden INTEGER NOT NULL DEFAULT 0 CHECK (hidden IN (0, 1));
ALTER TABLE arrow ADD COLUMN name TEXT NOT NULL DEFAULT '';
ALTER TABLE arrow_change ADD COLUMN hidden INTEGER NOT NULL DEFAULT 0;
ALTER TABLE arrow_change ADD COLUMN name TEXT NOT NULL DEFAULT '';
-- The few objects hidden: whether there is one is asked at each bake and each reading
CREATE INDEX brick_hidden_idx ON brick (id) WHERE hidden = 1;
CREATE INDEX arrow_hidden_idx ON arrow (id) WHERE hidden = 1;
-- The layers of a page (layers.rs): its bricks in no frame, in their order. The region is worked out
-- from the corner as inside_at does (applied_contracts::brick); the queries have the same words
CREATE INDEX brick_layer_idx ON brick (
  (CASE WHEN x < 1073741824.0 OR y < 1073741824.0 THEN 0
        ELSE CAST((y - 1073741824.0) / 1048576.0 AS INTEGER) * 1024
           + CAST((x - 1073741824.0) / 1048576.0 AS INTEGER) + 1 END),
  ord
) WHERE parent IS NULL;
-- The members of a group, by the outermost they are in
CREATE INDEX brick_group_idx ON brick (substr(groups, 1, 4)) WHERE groups <> x'';
