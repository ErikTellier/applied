-- Variables (docs/specs/variables-and-prefabs.md, step 2): values with a name that bricks point to,
-- the project's and not a page's.
--
-- A colour variable is an entry of the board's colours: a brick already holds its colour's number
-- and every program reads it from one palette, so changing the variable rewrites the colour's row
-- alone, never a brick nor a chunk. Its row is marked `named`, so that a colour picked by its hex
-- is never taken for it: two variables, or a variable and a plain colour, may hold the same value,
-- and only the plain colours are held once. `colour` is rebuilt for that, its ids kept.
CREATE TABLE colour_new (
  id    INTEGER PRIMARY KEY CHECK (id BETWEEN 8 AND 254),
  rgba  INTEGER NOT NULL CHECK (rgba BETWEEN 0 AND 4294967295),
  named INTEGER NOT NULL DEFAULT 0 CHECK (named IN (0, 1))
);

INSERT INTO colour_new (id, rgba) SELECT id, rgba FROM colour ORDER BY id;
DROP TABLE colour;
ALTER TABLE colour_new RENAME TO colour;
CREATE UNIQUE INDEX colour_plain_idx ON colour (rgba) WHERE named = 0;

-- A variable: its name ("/" makes groups: "Brand/Main"), its kind (0 a colour, 1 a number, 2 a text
-- style), its value (the colour's id in `colour`, the number, or the style as a short JSON object:
-- font, size, lineHeight), its dark value (a colour's, 0xRRGGBBAA; null for the same in both), its
-- place in the list, and the page whose colours or styles it was, if it was one (the page's own list
-- in its settings, docs/specs/page-settings.md, reads them).
CREATE TABLE variable (
  id     INTEGER PRIMARY KEY AUTOINCREMENT,
  name   TEXT    NOT NULL UNIQUE CHECK (length(name) BETWEEN 1 AND 80),
  kind   INTEGER NOT NULL CHECK (kind BETWEEN 0 AND 2),
  colour INTEGER CHECK (colour IS NULL OR colour BETWEEN 8 AND 254),
  number REAL,
  style  TEXT,
  dark   INTEGER CHECK (dark IS NULL OR dark BETWEEN 0 AND 4294967295),
  ord    INTEGER NOT NULL DEFAULT 0,
  page   INTEGER,
  CHECK ((kind = 0) = (colour IS NOT NULL)),
  CHECK ((kind = 1) = (number IS NOT NULL)),
  CHECK ((kind = 2) = (style IS NOT NULL))
);

CREATE UNIQUE INDEX variable_colour_idx ON variable (colour) WHERE colour IS NOT NULL;

-- The numbers and text styles a brick follows, by field: its values are written on it, the link
-- kept beside, so that a change of the variable goes to those bricks in one batch. A colour needs
-- none: the brick holds the variable's colour itself.
CREATE TABLE brick_link (
  brick    INTEGER NOT NULL,
  field    TEXT    NOT NULL CHECK (length(field) BETWEEN 1 AND 20),
  variable INTEGER NOT NULL,
  PRIMARY KEY (brick, field)
) WITHOUT ROWID;

CREATE INDEX brick_link_variable_idx ON brick_link (variable, brick);

-- A page drawn in its colours' dark values
ALTER TABLE page ADD COLUMN dark INTEGER NOT NULL DEFAULT 0 CHECK (dark IN (0, 1));

-- Each change of the variables, a colour's value among them, changes the board's description: the
-- count of its colours alone does not tell a value changed
ALTER TABLE board ADD COLUMN variables_rev INTEGER NOT NULL DEFAULT 0 CHECK (variables_rev >= 0);
