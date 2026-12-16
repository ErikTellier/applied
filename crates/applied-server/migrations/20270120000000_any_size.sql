-- Bricks of any size (docs/specs/layouts-without-limits.md, step 1): a side goes from 1 to 32 000
-- units, a text to 5 000 characters, and a text's own size to 512 units. `text_px` holds that
-- size's code: the units up to 128, then a step of 4 units a code, to 224; every size stored before
-- reads as it did.
--
-- SQLite cannot change a CHECK, so the brick and arrow tables are rebuilt, their rows, indexes and
-- id sequences kept, as pocs_storage.sql did. The bricks with a side past 2 047 units have an index
-- of their own: the baking finds them however far away they start. A page's text styles, whose sizes
-- are in units, are rebuilt too.
CREATE TABLE brick_new (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  x            REAL    NOT NULL,
  y            REAL    NOT NULL,
  width        REAL    NOT NULL CHECK (width BETWEEN 1 AND 32000),
  height       REAL    NOT NULL CHECK (height BETWEEN 1 AND 32000),
  fill         INTEGER NOT NULL CHECK (fill BETWEEN 0 AND 254),
  border       INTEGER NOT NULL CHECK (border BETWEEN 0 AND 2),
  dashed       INTEGER NOT NULL CHECK (dashed BETWEEN 0 AND 2),
  text         TEXT    NOT NULL CHECK (length(text) <= 5000),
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
  rich         INTEGER NOT NULL DEFAULT 0,
  border_width INTEGER NOT NULL DEFAULT 0 CHECK (border_width BETWEEN 0 AND 24),
  text_px      INTEGER NOT NULL DEFAULT 0 CHECK (text_px = 0 OR text_px BETWEEN 8 AND 224),
  font         INTEGER NOT NULL DEFAULT 0 CHECK (font BETWEEN 0 AND 15),
  line_height  INTEGER NOT NULL DEFAULT 0 CHECK (line_height = 0 OR line_height BETWEEN 100 AND 200),
  shadow       INTEGER NOT NULL DEFAULT 0 CHECK (shadow BETWEEN 0 AND 4294967295),
  sizing       INTEGER NOT NULL DEFAULT 0 CHECK (sizing BETWEEN 0 AND 10 AND (sizing & 3) < 3),
  image_fit    INTEGER NOT NULL DEFAULT 0 CHECK (image_fit IN (0, 1)),
  stroke_color INTEGER CHECK (stroke_color IS NULL OR stroke_color BETWEEN 0 AND 254)
);

INSERT INTO brick_new (id, x, y, width, height, fill, border, dashed, text, text_size, cell_x, cell_y, shape, hand_sized, color, align, points, ord, groups, angle, locked, image, inside, inside_scale, layout, look, rich, border_width, text_px, font, line_height, shadow, sizing, image_fit, stroke_color)
  SELECT id, x, y, width, height, fill, border, dashed, text, text_size, cell_x, cell_y, shape, hand_sized, color, align, points, ord, groups, angle, locked, image, inside, inside_scale, layout, look, rich, border_width, text_px, font, line_height, shadow, sizing, image_fit, stroke_color
  FROM brick ORDER BY id;

-- The sequence goes on from the old table's, past the bricks deleted last
DELETE FROM sqlite_sequence WHERE name = 'brick_new';
INSERT INTO sqlite_sequence (name, seq) SELECT 'brick_new', seq FROM sqlite_sequence WHERE name = 'brick';

DROP TABLE brick;
ALTER TABLE brick_new RENAME TO brick;
CREATE INDEX brick_cell_idx ON brick (cell_y, cell_x, id);
CREATE INDEX brick_ord_idx ON brick (ord);
CREATE INDEX brick_inside_idx ON brick (inside) WHERE inside > 0;
-- The few bricks that reach past the cells looked around for the others
CREATE INDEX brick_large_idx ON brick (y, x) WHERE width > 2047 OR height > 2047;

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
  dashed      INTEGER NOT NULL CHECK (dashed BETWEEN 0 AND 2),
  bends       BLOB    NOT NULL DEFAULT x''
    CHECK (length(bends) % 8 IN (0, 1) AND length(bends) <= 257),
  text        TEXT    NOT NULL DEFAULT '' CHECK (length(text) <= 5000),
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
  end_carried   INTEGER NOT NULL DEFAULT 0,
  line_width  INTEGER NOT NULL DEFAULT 0 CHECK (line_width BETWEEN 0 AND 24),
  text_px     INTEGER NOT NULL DEFAULT 0 CHECK (text_px = 0 OR text_px BETWEEN 8 AND 224),
  line_height INTEGER NOT NULL DEFAULT 0 CHECK (line_height = 0 OR line_height BETWEEN 100 AND 200)
);

INSERT INTO arrow_new (id, start_brick, start_side, start_at, start_x, start_y, end_brick, end_side, end_at, end_x, end_y, width, dashed, bends, text, text_size, label_at, color, start_head, end_head, route, groups, locked, start_arrow, end_arrow, start_carried, end_carried, line_width, text_px, line_height)
  SELECT id, start_brick, start_side, start_at, start_x, start_y, end_brick, end_side, end_at, end_x, end_y, width, dashed, bends, text, text_size, label_at, color, start_head, end_head, route, groups, locked, start_arrow, end_arrow, start_carried, end_carried, line_width, text_px, line_height
  FROM arrow ORDER BY id;

DELETE FROM sqlite_sequence WHERE name = 'arrow_new';
INSERT INTO sqlite_sequence (name, seq) SELECT 'arrow_new', seq FROM sqlite_sequence WHERE name = 'arrow';

DROP TABLE arrow;
ALTER TABLE arrow_new RENAME TO arrow;
CREATE INDEX arrow_inside_idx ON arrow (start_y, start_x) WHERE start_x >= 1073741824.0;
CREATE INDEX arrow_start_arrow_idx ON arrow (start_arrow) WHERE start_arrow != 0;
CREATE INDEX arrow_end_arrow_idx ON arrow (end_arrow) WHERE end_arrow != 0;

CREATE TABLE page_text_style_new (
  page        INTEGER NOT NULL,
  ord         INTEGER NOT NULL CHECK (ord BETWEEN 0 AND 11),
  name        TEXT    NOT NULL CHECK (length(name) BETWEEN 1 AND 40),
  font        INTEGER NOT NULL CHECK (font BETWEEN 0 AND 15),
  size_px     INTEGER NOT NULL CHECK (size_px BETWEEN 8 AND 512),
  line_height INTEGER NOT NULL CHECK (line_height = 0 OR line_height BETWEEN 100 AND 200),
  PRIMARY KEY (page, ord)
) WITHOUT ROWID;

INSERT INTO page_text_style_new (page, ord, name, font, size_px, line_height)
  SELECT page, ord, name, font, size_px, line_height FROM page_text_style;

-- The trigger names the table: dropped before it and made again after
DROP TRIGGER page_settings_gone;
DROP TABLE page_text_style;
ALTER TABLE page_text_style_new RENAME TO page_text_style;

CREATE TRIGGER page_settings_gone AFTER DELETE ON page BEGIN
  DELETE FROM page_colour WHERE page = OLD.id;
  DELETE FROM page_text_style WHERE page = OLD.id;
END;
