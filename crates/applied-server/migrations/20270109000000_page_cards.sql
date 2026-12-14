-- Page cards (docs/specs/page-cards-tile.md): a brick of shape 9 is a card, a link to the page
-- whose region is its inside, drawn as a tile. The frames bound to a page become cards when the
-- server starts (changes.rs, cards_from_frames), logged as changes so their chunks are baked
-- again.
--
-- SQLite cannot change a CHECK, so the brick table is rebuilt with shape 9 allowed, its rows, its
-- indexes and its id sequence kept, as the icons' migration did.
CREATE TABLE brick_new (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  x            REAL    NOT NULL,
  y            REAL    NOT NULL,
  width        REAL    NOT NULL CHECK (width BETWEEN 1 AND 2047),
  height       REAL    NOT NULL CHECK (height BETWEEN 1 AND 2047),
  fill         INTEGER NOT NULL CHECK (fill BETWEEN 0 AND 7),
  border       INTEGER NOT NULL CHECK (border BETWEEN 0 AND 2),
  dashed       INTEGER NOT NULL CHECK (dashed IN (0, 1)),
  text         TEXT    NOT NULL CHECK (length(text) <= 500),
  text_size    INTEGER NOT NULL CHECK (text_size BETWEEN 0 AND 7),
  cell_x       INTEGER NOT NULL,
  cell_y       INTEGER NOT NULL,
  shape        INTEGER NOT NULL DEFAULT 0 CHECK (shape BETWEEN 0 AND 9),
  hand_sized   INTEGER NOT NULL DEFAULT 0 CHECK (hand_sized IN (0, 1)),
  color        INTEGER NOT NULL DEFAULT 0 CHECK (color BETWEEN 0 AND 7),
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
