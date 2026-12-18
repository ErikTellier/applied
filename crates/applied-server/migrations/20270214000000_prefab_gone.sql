-- An original deleted (docs/specs/variables-and-prefabs.md, step 3): its prefab as it was, kept so
-- that an undo making its frame again makes it that prefab's original again, its copies following
-- it (prefabs.rs, bring_back_originals). The frame's id when it was deleted; the prefab's id, name,
-- group and properties (it is deleted with its last original); the variant's values; whether it
-- was the prefab's own original; and the rows of its copies' bricks the deletion unlinked, a JSON
-- list of [brick, root, source, changed]. The latest deletions are kept, the older forgotten.
CREATE TABLE prefab_gone (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  brick      INTEGER NOT NULL UNIQUE,
  prefab     INTEGER NOT NULL,
  name       TEXT    NOT NULL,
  grp        TEXT    NOT NULL,
  properties TEXT    NOT NULL,
  variant    TEXT    NOT NULL,
  main       INTEGER NOT NULL CHECK (main IN (0, 1)),
  parts      TEXT    NOT NULL
);
