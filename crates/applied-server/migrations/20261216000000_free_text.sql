-- Free text, alignment and large sizes (docs/specs/free-text.md). A brick's shape may be 4, a free
-- text; its text size 0 to 7, the four sizes for titles after the four before; a side down to 16
-- units, for a free text of one line (the API holds a box to 40). SQLite cannot change a CHECK, so
-- the brick table is rebuilt with the wider ones, its rows, its index and its id sequence kept, as
-- the diamond's migration did. A brick gains its text's alignment: 0 centred (every brick before),
-- 1 left, 2 right. The change log carries it as it carries the other fields: null for a delete,
-- and for a change logged before, which was centred.
CREATE TABLE brick_new (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  x          REAL    NOT NULL,
  y          REAL    NOT NULL,
  width      REAL    NOT NULL CHECK (width BETWEEN 16 AND 2047),
  height     REAL    NOT NULL CHECK (height BETWEEN 16 AND 2047),
  fill       INTEGER NOT NULL CHECK (fill BETWEEN 0 AND 7),
  border     INTEGER NOT NULL CHECK (border BETWEEN 0 AND 2),
  dashed     INTEGER NOT NULL CHECK (dashed IN (0, 1)),
  text       TEXT    NOT NULL CHECK (length(text) <= 500),
  text_size  INTEGER NOT NULL CHECK (text_size BETWEEN 0 AND 7),
  cell_x     INTEGER NOT NULL,
  cell_y     INTEGER NOT NULL,
  shape      INTEGER NOT NULL DEFAULT 0 CHECK (shape BETWEEN 0 AND 4),
  hand_sized INTEGER NOT NULL DEFAULT 0 CHECK (hand_sized IN (0, 1)),
  color      INTEGER NOT NULL DEFAULT 0 CHECK (color BETWEEN 0 AND 7),
  align      INTEGER NOT NULL DEFAULT 0 CHECK (align BETWEEN 0 AND 2)
);

INSERT INTO brick_new (id, x, y, width, height, fill, border, dashed, text, text_size, cell_x, cell_y, shape, hand_sized, color)
  SELECT id, x, y, width, height, fill, border, dashed, text, text_size, cell_x, cell_y, shape, hand_sized, color
  FROM brick ORDER BY id;

-- The sequence goes on from the old table's, past the bricks deleted last
DELETE FROM sqlite_sequence WHERE name = 'brick_new';
INSERT INTO sqlite_sequence (name, seq) SELECT 'brick_new', seq FROM sqlite_sequence WHERE name = 'brick';

DROP TABLE brick;
ALTER TABLE brick_new RENAME TO brick;
CREATE INDEX brick_cell_idx ON brick (cell_y, cell_x, id);

ALTER TABLE brick_change ADD COLUMN align INTEGER;
