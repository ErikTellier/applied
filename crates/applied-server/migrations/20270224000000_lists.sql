-- Lists kept on a variables page (docs/specs/plots-and-algebra.md, item 24): a line's formula may be a
-- column of numbers pasted from a spreadsheet, "[12.1, 11.8, …] s", of up to 100 000 values. A
-- formula held 4 000 characters; a list of numbers alone now holds two million, the engine refusing any
-- other formula past 1 000 (crates/applied-formulas, MAX_CHARS). SQLite changes no CHECK in place: the
-- table is rebuilt, its ids, columns and indexes kept.
CREATE TABLE variable_new (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  name        TEXT    NOT NULL CHECK (length(name) BETWEEN 1 AND 161),
  kind        INTEGER NOT NULL CHECK (kind BETWEEN 0 AND 3),
  colour      INTEGER CHECK (colour IS NULL OR colour BETWEEN 8 AND 254),
  number      REAL,
  style       TEXT,
  dark        INTEGER CHECK (dark IS NULL OR dark BETWEEN 0 AND 4294967295),
  ord         INTEGER NOT NULL DEFAULT 0,
  page        INTEGER,
  home        INTEGER,
  section     INTEGER,
  formula     TEXT CHECK (formula IS NULL OR length(formula) <= 2000000),
  unit        TEXT CHECK (unit IS NULL OR length(unit) <= 40),
  note        TEXT CHECK (note IS NULL OR length(note) <= 200),
  tolerance   TEXT CHECK (tolerance IS NULL OR length(tolerance) <= 40),
  result_unit TEXT,
  source      INTEGER,
  part        INTEGER CHECK (part IS NULL OR part BETWEEN 1 AND 3),
  given       INTEGER NOT NULL DEFAULT 0 CHECK (given BETWEEN 0 AND 2),
  per_arrow   INTEGER NOT NULL DEFAULT 0 CHECK (per_arrow IN (0, 1)),
  title       TEXT,
  loose       INTEGER NOT NULL DEFAULT 0 CHECK (loose IN (0, 1)),
  written     INTEGER NOT NULL DEFAULT 0 CHECK (written IN (0, 1)),
  CHECK ((kind = 0) = (colour IS NOT NULL)),
  CHECK (kind != 1 OR number IS NOT NULL OR formula IS NOT NULL),
  CHECK (kind = 1 OR kind = 3 OR (formula IS NULL AND unit IS NULL)),
  CHECK (kind != 3 OR formula IS NOT NULL),
  CHECK ((kind = 2) = (style IS NOT NULL))
);

INSERT INTO variable_new (id, name, kind, colour, number, style, dark, ord, page, home, section,
                          formula, unit, note, tolerance, result_unit, source, part, given, per_arrow,
                          title, loose, written)
  SELECT id, name, kind, colour, number, style, dark, ord, page, home, section, formula, unit, note,
         tolerance, result_unit, source, part, given, per_arrow, title, loose, written
  FROM variable;

-- The ids given so far are never given again
UPDATE sqlite_sequence SET seq = (SELECT seq FROM sqlite_sequence WHERE name = 'variable')
  WHERE name = 'variable_new' AND EXISTS (SELECT 1 FROM sqlite_sequence WHERE name = 'variable');
INSERT INTO sqlite_sequence (name, seq)
  SELECT 'variable_new', seq FROM sqlite_sequence WHERE name = 'variable'
    AND NOT EXISTS (SELECT 1 FROM sqlite_sequence WHERE name = 'variable_new');

DROP TABLE variable;
ALTER TABLE variable_new RENAME TO variable;

CREATE UNIQUE INDEX variable_colour_idx ON variable (colour) WHERE colour IS NOT NULL;
CREATE UNIQUE INDEX variable_name_idx ON variable (home, name);
CREATE INDEX variable_section_idx ON variable (section, ord);
CREATE INDEX variable_given_idx ON variable (given) WHERE given <> 0;
