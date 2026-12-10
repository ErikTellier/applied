-- Insides (docs/specs/insides.md): a frame may carry an inside, a far region of the same plane
-- (past 2^30 on both axes) drawn within the frame at its scale. A brick keeps its inside's id (0
-- for none, and for any shape but a frame) and the scale; the change log keeps them too, so the
-- live bricks carry them. Nothing else changes: the bricks of a region are bricks like any other,
-- their corners doubles already.
ALTER TABLE brick ADD COLUMN inside INTEGER NOT NULL DEFAULT 0;
ALTER TABLE brick ADD COLUMN inside_scale REAL NOT NULL DEFAULT 1;

ALTER TABLE brick_change ADD COLUMN inside INTEGER;
ALTER TABLE brick_change ADD COLUMN inside_scale REAL;

-- An arrow of an inside's region keeps its bends to the 1/32 step as float64 pairs, after a first
-- byte that tells them from the float32 pairs written before (arrow.rs, bends_to_blob): such a
-- blob is one byte longer than a multiple of 8, up to 16 bends. SQLite cannot change a CHECK, so
-- the arrow table is rebuilt with the new one, its rows and its id sequence kept, as the bricks'
-- were by the images' migration.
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
  color       INTEGER NOT NULL DEFAULT 0 CHECK (color BETWEEN 0 AND 7),
  start_head  INTEGER NOT NULL DEFAULT 0 CHECK (start_head BETWEEN 0 AND 13),
  end_head    INTEGER NOT NULL DEFAULT 0 CHECK (end_head BETWEEN 0 AND 13),
  route       INTEGER NOT NULL DEFAULT 0 CHECK (route BETWEEN 0 AND 2),
  groups      BLOB    NOT NULL DEFAULT x'',
  locked      INTEGER NOT NULL DEFAULT 0
);

INSERT INTO arrow_new (id, start_brick, start_side, start_at, start_x, start_y, end_brick, end_side, end_at, end_x, end_y, width, dashed, bends, text, text_size, label_at, color, start_head, end_head, route, groups, locked)
  SELECT id, start_brick, start_side, start_at, start_x, start_y, end_brick, end_side, end_at, end_x, end_y, width, dashed, bends, text, text_size, label_at, color, start_head, end_head, route, groups, locked
  FROM arrow ORDER BY id;

-- The sequence goes on from the old table's, past the arrows deleted last
DELETE FROM sqlite_sequence WHERE name = 'arrow_new';
INSERT INTO sqlite_sequence (name, seq) SELECT 'arrow_new', seq FROM sqlite_sequence WHERE name = 'arrow';

DROP TABLE arrow;
ALTER TABLE arrow_new RENAME TO arrow;
