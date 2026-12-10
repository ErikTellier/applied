-- Images (docs/specs/images.md). A picture is kept once, by the SHA-256 of its bytes, whatever
-- the bricks and boards that show it: its original file, its size in pixels and its average
-- colour, which the board draws while the picture loads and from far out; and its levels, the
-- picture made 64, 256, 1 024 and 2 048 pixels on its long side (those under its own size), which
-- the board loads by the size it is seen at. A brick of shape 7 names its picture by its hash; the
-- change log keeps it too, so the live bricks carry it.
CREATE TABLE image (
    hash TEXT PRIMARY KEY,
    mime TEXT NOT NULL,
    width INTEGER NOT NULL,
    height INTEGER NOT NULL,
    average INTEGER NOT NULL,
    original BLOB NOT NULL,
    name TEXT NOT NULL
);

CREATE TABLE image_level (
    hash TEXT NOT NULL REFERENCES image (hash),
    level INTEGER NOT NULL,
    mime TEXT NOT NULL,
    bytes BLOB NOT NULL,
    PRIMARY KEY (hash, level)
);

-- SQLite cannot change a CHECK, so the brick table is rebuilt with shape 7 allowed and the image
-- column, its rows, its indexes and its id sequence kept, as the strokes' migration did.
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
  shape      INTEGER NOT NULL DEFAULT 0 CHECK (shape BETWEEN 0 AND 7),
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

INSERT INTO brick_new (id, x, y, width, height, fill, border, dashed, text, text_size, cell_x, cell_y, shape, hand_sized, color, align, points, ord, groups, angle, locked)
  SELECT id, x, y, width, height, fill, border, dashed, text, text_size, cell_x, cell_y, shape, hand_sized, color, align, points, ord, groups, angle, locked
  FROM brick ORDER BY id;

-- The sequence goes on from the old table's, past the bricks deleted last
DELETE FROM sqlite_sequence WHERE name = 'brick_new';
INSERT INTO sqlite_sequence (name, seq) SELECT 'brick_new', seq FROM sqlite_sequence WHERE name = 'brick';

DROP TABLE brick;
ALTER TABLE brick_new RENAME TO brick;
CREATE INDEX brick_cell_idx ON brick (cell_y, cell_x, id);
CREATE INDEX brick_ord_idx ON brick (ord);

ALTER TABLE brick_change ADD COLUMN image TEXT;
