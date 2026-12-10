-- The icons (docs/specs/icon-library.md): a brick of shape 8 is a line icon of the library, named
-- by its text. Nothing else is new: no column, no table.
--
-- SQLite cannot change a CHECK, so the brick table is rebuilt with shape 8 allowed, its rows, its
-- indexes and its id sequence kept, as the images' migration did.
CREATE TABLE brick_new (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  x          REAL    NOT NULL,
  y          REAL    NOT NULL,
  width      REAL    NOT NULL CHECK (width BETWEEN 1 AND 2047),
  height     REAL    NOT NULL CHECK (height BETWEEN 1 AND 2047),
  fill       INTEGER NOT NULL CHECK (fill BETWEEN 0 AND 7),
  border     INTEGER NOT NULL CHECK (border BETWEEN 0 AND 2),
  dashed     INTEGER NOT NULL CHECK (dashed IN (0, 1)),
  text       TEXT    NOT NULL CHECK (length(text) <= 500),
  text_size  INTEGER NOT NULL CHECK (text_size BETWEEN 0 AND 7),
  cell_x     INTEGER NOT NULL,
  cell_y     INTEGER NOT NULL,
  shape      INTEGER NOT NULL DEFAULT 0 CHECK (shape BETWEEN 0 AND 8),
  hand_sized INTEGER NOT NULL DEFAULT 0 CHECK (hand_sized IN (0, 1)),
  color      INTEGER NOT NULL DEFAULT 0 CHECK (color BETWEEN 0 AND 7),
  align      INTEGER NOT NULL DEFAULT 0 CHECK (align BETWEEN 0 AND 2),
  points     BLOB    NOT NULL DEFAULT x'' CHECK (length(points) <= 5124),
  ord        INTEGER NOT NULL DEFAULT 0 CHECK (ord BETWEEN 0 AND 4194303),
  groups     BLOB    NOT NULL DEFAULT x'',
  angle      REAL    NOT NULL DEFAULT 0,
  locked     INTEGER NOT NULL DEFAULT 0,
  image      TEXT
);

INSERT INTO brick_new (id, x, y, width, height, fill, border, dashed, text, text_size, cell_x, cell_y, shape, hand_sized, color, align, points, ord, groups, angle, locked, image)
  SELECT id, x, y, width, height, fill, border, dashed, text, text_size, cell_x, cell_y, shape, hand_sized, color, align, points, ord, groups, angle, locked, image
  FROM brick ORDER BY id;

-- The sequence goes on from the old table's, past the bricks deleted last
DELETE FROM sqlite_sequence WHERE name = 'brick_new';
INSERT INTO sqlite_sequence (name, seq) SELECT 'brick_new', seq FROM sqlite_sequence WHERE name = 'brick';

DROP TABLE brick;
ALTER TABLE brick_new RENAME TO brick;
CREATE INDEX brick_cell_idx ON brick (cell_y, cell_x, id);
CREATE INDEX brick_ord_idx ON brick (ord);
