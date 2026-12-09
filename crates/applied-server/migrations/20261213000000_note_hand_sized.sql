-- The note and the bricks sized by hand (docs/specs/note.md). A brick's shape may be 2, a note:
-- SQLite cannot change a CHECK, so the brick table is rebuilt with the wider one, its rows, its
-- index and its id sequence kept (a deleted brick's id is never given again: the change log and the
-- pages name bricks by id). A brick gains hand_sized: 1 once a person resized it, so its box no
-- longer fits its text; every brick before followed its text, so it defaults to 0. The change log
-- carries the flag as it carries the other fields: null for a delete.
CREATE TABLE brick_new (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  x          REAL    NOT NULL,
  y          REAL    NOT NULL,
  width      REAL    NOT NULL CHECK (width BETWEEN 40 AND 2047),
  height     REAL    NOT NULL CHECK (height BETWEEN 40 AND 2047),
  fill       INTEGER NOT NULL CHECK (fill BETWEEN 0 AND 7),
  border     INTEGER NOT NULL CHECK (border BETWEEN 0 AND 2),
  dashed     INTEGER NOT NULL CHECK (dashed IN (0, 1)),
  text       TEXT    NOT NULL CHECK (length(text) <= 500),
  text_size  INTEGER NOT NULL CHECK (text_size BETWEEN 0 AND 3),
  cell_x     INTEGER NOT NULL,
  cell_y     INTEGER NOT NULL,
  shape      INTEGER NOT NULL DEFAULT 0 CHECK (shape IN (0, 1, 2)),
  hand_sized INTEGER NOT NULL DEFAULT 0 CHECK (hand_sized IN (0, 1))
);

INSERT INTO brick_new (id, x, y, width, height, fill, border, dashed, text, text_size, cell_x, cell_y, shape)
  SELECT id, x, y, width, height, fill, border, dashed, text, text_size, cell_x, cell_y, shape
  FROM brick ORDER BY id;

-- The sequence goes on from the old table's, past the bricks deleted last
DELETE FROM sqlite_sequence WHERE name = 'brick_new';
INSERT INTO sqlite_sequence (name, seq) SELECT 'brick_new', seq FROM sqlite_sequence WHERE name = 'brick';

DROP TABLE brick;
ALTER TABLE brick_new RENAME TO brick;
CREATE INDEX brick_cell_idx ON brick (cell_y, cell_x, id);

ALTER TABLE brick_change ADD COLUMN hand_sized INTEGER;
