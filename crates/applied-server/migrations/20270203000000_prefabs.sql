-- The prefabs (docs/specs/variables-and-prefabs.md, step 3 and 4): a piece of a board with a name,
-- placed as many times as wanted, each copy following it. A prefab has one original or more, its
-- variants, each a frame of the board where it was drawn; a copy is made of real bricks, each
-- following one brick of an original, with the fields changed in the copy kept beside it.

-- A prefab: its name, its group in Insert ('' for none), its first original (the one a copy is
-- placed from when no variant is said), and the names of its variants' properties, a JSON list of
-- one to three names ('[]' for a prefab without variants)
CREATE TABLE prefab (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT    NOT NULL CHECK (length(name) BETWEEN 1 AND 100),
  grp        TEXT    NOT NULL DEFAULT '' CHECK (length(grp) <= 100),
  original   INTEGER NOT NULL,
  properties TEXT    NOT NULL DEFAULT '[]'
);

-- The originals of the prefabs, by their frame: the prefab, and the variant's values, a JSON list
-- of one value a property ('[]' without variants)
CREATE TABLE prefab_original (
  brick   INTEGER PRIMARY KEY,
  prefab  INTEGER NOT NULL REFERENCES prefab (id) ON DELETE CASCADE,
  variant TEXT    NOT NULL DEFAULT '[]'
) WITHOUT ROWID;

CREATE INDEX prefab_original_prefab_idx ON prefab_original (prefab);

-- A brick of a copy: the copy's root (its frame), the original's brick it follows, and the
-- fields changed in the copy, one bit a field (prefabs.rs, FIELDS)
CREATE TABLE prefab_part (
  brick   INTEGER PRIMARY KEY,
  root    INTEGER NOT NULL,
  source  INTEGER NOT NULL,
  changed INTEGER NOT NULL DEFAULT 0
) WITHOUT ROWID;

CREATE INDEX prefab_part_source_idx ON prefab_part (source);
CREATE INDEX prefab_part_root_idx ON prefab_part (root);

-- Changed with the prefabs and their copies' links: the pages read the prefabs again
INSERT INTO meta (key, value) VALUES ('prefab_rev', 0);
