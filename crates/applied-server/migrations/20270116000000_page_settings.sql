-- The pages' settings (docs/specs/page-settings.md): a page's background (0xRRGGBBAA, always opaque;
-- 0 for none, the board's #F8F9FA), its grid (0 dots, 1 none, 2 lines), the grid's step in units (0
-- for the default, 20) and whether moves, resizes and drawing snap to it; its colours, offered first
-- in the page's pickers; its text styles, whose values are copied into the texts that take them. A
-- page there already reads 0 everywhere and holds no colour nor style: it looks as it did.
ALTER TABLE page ADD COLUMN background INTEGER NOT NULL DEFAULT 0
  CHECK (background BETWEEN 0 AND 4294967295);
ALTER TABLE page ADD COLUMN grid INTEGER NOT NULL DEFAULT 0 CHECK (grid BETWEEN 0 AND 2);
ALTER TABLE page ADD COLUMN grid_step INTEGER NOT NULL DEFAULT 0
  CHECK (grid_step = 0 OR grid_step BETWEEN 4 AND 128);
ALTER TABLE page ADD COLUMN snap INTEGER NOT NULL DEFAULT 0 CHECK (snap IN (0, 1));

CREATE TABLE page_colour (
  page INTEGER NOT NULL,
  ord  INTEGER NOT NULL CHECK (ord BETWEEN 0 AND 23),
  name TEXT    NOT NULL CHECK (length(name) BETWEEN 1 AND 40),
  rgba INTEGER NOT NULL CHECK (rgba BETWEEN 0 AND 4294967295),
  PRIMARY KEY (page, ord)
) WITHOUT ROWID;

CREATE TABLE page_text_style (
  page        INTEGER NOT NULL,
  ord         INTEGER NOT NULL CHECK (ord BETWEEN 0 AND 11),
  name        TEXT    NOT NULL CHECK (length(name) BETWEEN 1 AND 40),
  font        INTEGER NOT NULL CHECK (font BETWEEN 0 AND 15),
  size_px     INTEGER NOT NULL CHECK (size_px BETWEEN 8 AND 128),
  line_height INTEGER NOT NULL CHECK (line_height = 0 OR line_height BETWEEN 100 AND 200),
  PRIMARY KEY (page, ord)
) WITHOUT ROWID;

-- A page goes with its colours and styles, whatever deletes it (its deletion's answer carries them,
-- so its undo gives them back)
CREATE TRIGGER page_settings_gone AFTER DELETE ON page BEGIN
  DELETE FROM page_colour WHERE page = OLD.id;
  DELETE FROM page_text_style WHERE page = OLD.id;
END;

-- The preview atlas is baked on a transparent ground from now on, so that the page's background
-- shows under it: the one stored is made older than the last bake, and is baked whole again at the
-- server's start
UPDATE board_preview SET rev = rev - 1;
