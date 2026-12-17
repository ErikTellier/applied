-- The variables pages (docs/specs/variables-pages.md, step 1) and the formulas (docs/specs/formulas.md,
-- step 2): a page may be a list of variables rather than a whiteboard, made of sections of lines; a
-- line is a variable of today with a formula, a unit, a note and a home.
--
-- A page keeps its region of the board whatever its kind, left empty for a variables page, so that the
-- tree, the moves and the undo stay those of every page.
ALTER TABLE page ADD COLUMN kind INTEGER NOT NULL DEFAULT 0 CHECK (kind IN (0, 1));

-- A section of a variables page: its title ("" for the page's first, untitled one, whose lines have
-- no group), its place, whether it is a calculation (formulas.md, step 4) or shows prefabs
CREATE TABLE variable_section (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  page        INTEGER NOT NULL,
  title       TEXT    NOT NULL CHECK (length(title) <= 80),
  ord         INTEGER NOT NULL DEFAULT 0,
  calculation INTEGER NOT NULL DEFAULT 0 CHECK (calculation IN (0, 1)),
  prefabs     INTEGER NOT NULL DEFAULT 0 CHECK (prefabs IN (0, 1))
);

CREATE UNIQUE INDEX variable_section_title_idx ON variable_section (page, title);

-- The variable rebuilt, its ids kept: its whole name ("Brand/Main", the section's title then the
-- line's) is unique in its page, no longer in the project. `home` is its variables page, `section`
-- its section there; both are set at the start for the variables of before (variables::home_all).
-- Kind 3 is a test. A number given has its unit; one calculated has its formula, stored with the ids
-- of what it reads ("{12} * 3"), its unit chosen if any, and its last result in `number`, which the
-- bricks that follow it are given. The tolerance is for formulas.md, step 5.
CREATE TABLE variable_new (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  name      TEXT    NOT NULL CHECK (length(name) BETWEEN 1 AND 161),
  kind      INTEGER NOT NULL CHECK (kind BETWEEN 0 AND 3),
  colour    INTEGER CHECK (colour IS NULL OR colour BETWEEN 8 AND 254),
  number    REAL,
  style     TEXT,
  dark      INTEGER CHECK (dark IS NULL OR dark BETWEEN 0 AND 4294967295),
  ord       INTEGER NOT NULL DEFAULT 0,
  page      INTEGER,
  home      INTEGER,
  section   INTEGER,
  formula   TEXT CHECK (formula IS NULL OR length(formula) <= 4000),
  unit      TEXT CHECK (unit IS NULL OR length(unit) <= 40),
  note      TEXT CHECK (note IS NULL OR length(note) <= 200),
  tolerance TEXT CHECK (tolerance IS NULL OR length(tolerance) <= 40),
  CHECK ((kind = 0) = (colour IS NOT NULL)),
  CHECK (kind != 1 OR number IS NOT NULL OR formula IS NOT NULL),
  CHECK (kind = 1 OR kind = 3 OR (formula IS NULL AND unit IS NULL)),
  CHECK (kind != 3 OR formula IS NOT NULL),
  CHECK ((kind = 2) = (style IS NOT NULL))
);

INSERT INTO variable_new (id, name, kind, colour, number, style, dark, ord, page)
  SELECT id, name, kind, colour, number, style, dark, ord, page FROM variable;
DROP TABLE variable;
ALTER TABLE variable_new RENAME TO variable;

CREATE UNIQUE INDEX variable_colour_idx ON variable (colour) WHERE colour IS NOT NULL;
CREATE UNIQUE INDEX variable_name_idx ON variable (home, name);
CREATE INDEX variable_section_idx ON variable (section, ord);

-- The names of the lines deleted, for what still reads them: "Cables was deleted". A line made again
-- with its id (an undo) takes its row out.
CREATE TABLE variable_deleted (
  id   INTEGER PRIMARY KEY,
  name TEXT    NOT NULL
);
