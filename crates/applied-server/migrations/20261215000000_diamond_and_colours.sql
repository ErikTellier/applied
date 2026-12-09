-- The diamond and the colours (docs/specs/diamond-and-colours.md). A brick's shape may be 3, a
-- diamond: SQLite cannot change a CHECK, so the brick table is rebuilt with the wider one, its
-- rows, its index and its id sequence kept (a deleted brick's id is never given again: the change
-- log and the pages name bricks by id). A brick and an arrow gain a colour, an index in the eight
-- colours; every brick and arrow before was in Ink, so it defaults to 0. An arrow's column is
-- added in place, its CHECK holding for the rows there. The change log carries the colour as it
-- carries the other fields: null for a delete.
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
  shape      INTEGER NOT NULL DEFAULT 0 CHECK (shape BETWEEN 0 AND 3),
  hand_sized INTEGER NOT NULL DEFAULT 0 CHECK (hand_sized IN (0, 1)),
  color      INTEGER NOT NULL DEFAULT 0 CHECK (color BETWEEN 0 AND 7)
);

INSERT INTO brick_new (id, x, y, width, height, fill, border, dashed, text, text_size, cell_x, cell_y, shape, hand_sized)
  SELECT id, x, y, width, height, fill, border, dashed, text, text_size, cell_x, cell_y, shape, hand_sized
  FROM brick ORDER BY id;

-- The sequence goes on from the old table's, past the bricks deleted last
DELETE FROM sqlite_sequence WHERE name = 'brick_new';
INSERT INTO sqlite_sequence (name, seq) SELECT 'brick_new', seq FROM sqlite_sequence WHERE name = 'brick';

DROP TABLE brick;
ALTER TABLE brick_new RENAME TO brick;
CREATE INDEX brick_cell_idx ON brick (cell_y, cell_x, id);

ALTER TABLE brick_change ADD COLUMN color INTEGER;

ALTER TABLE arrow ADD COLUMN color INTEGER NOT NULL DEFAULT 0 CHECK (color BETWEEN 0 AND 7);
ALTER TABLE arrow_change ADD COLUMN color INTEGER;
