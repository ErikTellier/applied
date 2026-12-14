-- Free colours (docs/specs/free-values.md): a board holds the custom colours its bricks and arrows
-- use, ids 8 to 254 (0 to 7 are the theme's fills or colours, as the field says; 255 is kept for
-- the page's preview of a colour being picked, never stored). A brick's fill and colour and an
-- arrow's colour become 0 to 254.
CREATE TABLE colour (
  id   INTEGER PRIMARY KEY CHECK (id BETWEEN 8 AND 254),
  rgba INTEGER NOT NULL UNIQUE CHECK (rgba BETWEEN 0 AND 4294967295)
);

-- SQLite cannot change a CHECK, so the brick and arrow tables are rebuilt, their rows, indexes and
-- id sequences kept, as the page cards' migration did.
CREATE TABLE brick_new (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  x            REAL    NOT NULL,
  y            REAL    NOT NULL,
  width        REAL    NOT NULL CHECK (width BETWEEN 1 AND 2047),
  height       REAL    NOT NULL CHECK (height BETWEEN 1 AND 2047),
  fill         INTEGER NOT NULL CHECK (fill BETWEEN 0 AND 254),
  border       INTEGER NOT NULL CHECK (border BETWEEN 0 AND 2),
  dashed       INTEGER NOT NULL CHECK (dashed IN (0, 1)),
  text         TEXT    NOT NULL CHECK (length(text) <= 500),
  text_size    INTEGER NOT NULL CHECK (text_size BETWEEN 0 AND 7),
  cell_x       INTEGER NOT NULL,
  cell_y       INTEGER NOT NULL,
  shape        INTEGER NOT NULL DEFAULT 0 CHECK (shape BETWEEN 0 AND 9),
  hand_sized   INTEGER NOT NULL DEFAULT 0 CHECK (hand_sized IN (0, 1)),
  color        INTEGER NOT NULL DEFAULT 0 CHECK (color BETWEEN 0 AND 254),
  align        INTEGER NOT NULL DEFAULT 0 CHECK (align BETWEEN 0 AND 2),
  points       BLOB    NOT NULL DEFAULT x'' CHECK (length(points) <= 5124),
  ord          INTEGER NOT NULL DEFAULT 0 CHECK (ord BETWEEN 0 AND 4194303),
  groups       BLOB    NOT NULL DEFAULT x'',
  angle        REAL    NOT NULL DEFAULT 0,
  locked       INTEGER NOT NULL DEFAULT 0,
  image        TEXT,
  inside       INTEGER NOT NULL DEFAULT 0,
  inside_scale REAL    NOT NULL DEFAULT 1,
  layout       INTEGER NOT NULL DEFAULT 0,
  look         INTEGER NOT NULL DEFAULT 0,
  rich         INTEGER NOT NULL DEFAULT 0
);

INSERT INTO brick_new (id, x, y, width, height, fill, border, dashed, text, text_size, cell_x, cell_y, shape, hand_sized, color, align, points, ord, groups, angle, locked, image, inside, inside_scale, layout, look, rich)
  SELECT id, x, y, width, height, fill, border, dashed, text, text_size, cell_x, cell_y, shape, hand_sized, color, align, points, ord, groups, angle, locked, image, inside, inside_scale, layout, look, rich
  FROM brick ORDER BY id;

-- The sequence goes on from the old table's, past the bricks deleted last
DELETE FROM sqlite_sequence WHERE name = 'brick_new';
INSERT INTO sqlite_sequence (name, seq) SELECT 'brick_new', seq FROM sqlite_sequence WHERE name = 'brick';

DROP TABLE brick;
ALTER TABLE brick_new RENAME TO brick;
CREATE INDEX brick_cell_idx ON brick (cell_y, cell_x, id);
CREATE INDEX brick_ord_idx ON brick (ord);
CREATE INDEX brick_inside_idx ON brick (inside) WHERE inside > 0;

CREATE TABLE arrow_new (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  start_brick INTEGER,
  start_side  INTEGER NOT NULL CHECK (start_side BETWEEN 0 AND 3),
  start_at    REAL    NOT NULL CHECK (start_at BETWEEN 0 AND 1),
  start_x     REAL    NOT NULL,
  start_y     REAL    NOT NULL,
  end_brick   INTEGER,
  end_side    INTEGER NOT NULL CHECK (end_side BETWEEN 0 AND 3),
  end_at      REAL    NOT NULL CHECK (end_at BETWEEN 0 AND 1),
  end_x       REAL    NOT NULL,
  end_y       REAL    NOT NULL,
  width       INTEGER NOT NULL CHECK (width BETWEEN 1 AND 2),
  dashed      INTEGER NOT NULL CHECK (dashed IN (0, 1)),
  bends       BLOB    NOT NULL DEFAULT x''
    CHECK (length(bends) % 8 IN (0, 1) AND length(bends) <= 257),
  text        TEXT    NOT NULL DEFAULT '' CHECK (length(text) <= 500),
  text_size   INTEGER NOT NULL DEFAULT 1 CHECK (text_size BETWEEN 0 AND 3),
  label_at    REAL    NOT NULL DEFAULT 0.5 CHECK (label_at BETWEEN 0 AND 1),
  color       INTEGER NOT NULL DEFAULT 0 CHECK (color BETWEEN 0 AND 254),
  start_head  INTEGER NOT NULL DEFAULT 0 CHECK (start_head BETWEEN 0 AND 13),
  end_head    INTEGER NOT NULL DEFAULT 0 CHECK (end_head BETWEEN 0 AND 13),
  route       INTEGER NOT NULL DEFAULT 0 CHECK (route BETWEEN 0 AND 2),
  groups      BLOB    NOT NULL DEFAULT x'',
  locked      INTEGER NOT NULL DEFAULT 0,
  start_arrow   INTEGER NOT NULL DEFAULT 0,
  end_arrow     INTEGER NOT NULL DEFAULT 0,
  start_carried INTEGER NOT NULL DEFAULT 0,
  end_carried   INTEGER NOT NULL DEFAULT 0
);

INSERT INTO arrow_new (id, start_brick, start_side, start_at, start_x, start_y, end_brick, end_side, end_at, end_x, end_y, width, dashed, bends, text, text_size, label_at, color, start_head, end_head, route, groups, locked, start_arrow, end_arrow, start_carried, end_carried)
  SELECT id, start_brick, start_side, start_at, start_x, start_y, end_brick, end_side, end_at, end_x, end_y, width, dashed, bends, text, text_size, label_at, color, start_head, end_head, route, groups, locked, start_arrow, end_arrow, start_carried, end_carried
  FROM arrow ORDER BY id;

DELETE FROM sqlite_sequence WHERE name = 'arrow_new';
INSERT INTO sqlite_sequence (name, seq) SELECT 'arrow_new', seq FROM sqlite_sequence WHERE name = 'arrow';

DROP TABLE arrow;
ALTER TABLE arrow_new RENAME TO arrow;
CREATE INDEX arrow_inside_idx ON arrow (start_y, start_x) WHERE start_x >= 1073741824.0;
CREATE INDEX arrow_start_arrow_idx ON arrow (start_arrow) WHERE start_arrow != 0;
CREATE INDEX arrow_end_arrow_idx ON arrow (end_arrow) WHERE end_arrow != 0;
