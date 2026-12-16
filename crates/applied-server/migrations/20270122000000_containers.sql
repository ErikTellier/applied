-- Real containers (docs/specs/layouts-without-limits.md, step 2). A brick says which frame it is
-- in: `parent` holds the frame's id, NULL for none, where it was guessed from its place until now.
-- `absolute` is 1 for a child its frame's layout leaves where it is. An arrow's `ord` is its place
-- in the bricks' stacking order, NULL for one drawn over every brick, as all were.
--
-- The parents of a board made before this are worked out once, by the rule that guessed them, and
-- its frames numbered under its other bricks, where they were drawn (src/containers.rs): the
-- counter `containers_due` says it is still to do.
ALTER TABLE brick ADD COLUMN parent INTEGER;
ALTER TABLE brick ADD COLUMN absolute INTEGER NOT NULL DEFAULT 0 CHECK (absolute IN (0, 1));
CREATE INDEX brick_parent_idx ON brick (parent) WHERE parent IS NOT NULL;

ALTER TABLE brick_change ADD COLUMN parent INTEGER;
ALTER TABLE brick_change ADD COLUMN absolute INTEGER NOT NULL DEFAULT 0;

ALTER TABLE arrow ADD COLUMN ord INTEGER CHECK (ord IS NULL OR ord BETWEEN 0 AND 4194303);
ALTER TABLE arrow_change ADD COLUMN ord INTEGER;

INSERT INTO meta (key, value) VALUES ('containers_due', 1);
