-- The blocks that calculate (docs/specs/formulas.md, step 3): a block of a whiteboard shows a line, its
-- name, its formula and its result, written in its text.
--
-- `own` says the line is the block's: made with it on its whiteboard, deleted with it. Otherwise the
-- block shows a line that lives elsewhere ("Show a value"). `shown` adds 1 for the name, 2 for the
-- formula and 4 for the result. `painted` says the block's fill is the one its line gave it (a given
-- value's yellow, a test's green or red), left alone once a person chose another. The row stays when
-- the block is deleted, `gone` then holding the line deleted with it, so that an undo gives both back.
CREATE TABLE brick_formula (
  brick   INTEGER PRIMARY KEY,
  line    INTEGER NOT NULL,
  shown   INTEGER NOT NULL DEFAULT 7 CHECK (shown BETWEEN 1 AND 7),
  own     INTEGER NOT NULL DEFAULT 1 CHECK (own IN (0, 1)),
  painted INTEGER NOT NULL DEFAULT 0 CHECK (painted IN (0, 1)),
  gone    TEXT
);

CREATE INDEX brick_formula_line_idx ON brick_formula (line);

-- An object watched by a test: outlined in red while it is false, its own colours untouched
CREATE TABLE brick_test (
  brick INTEGER PRIMARY KEY,
  test  INTEGER NOT NULL
);

CREATE INDEX brick_test_test_idx ON brick_test (test);

-- A drawing's scale: the board units of a millimetre, for a width or a height linked to a length
ALTER TABLE page ADD COLUMN mm REAL NOT NULL DEFAULT 1 CHECK (mm > 0);

-- The unit a formula's last result is in, as `number` holds its value
ALTER TABLE variable ADD COLUMN result_unit TEXT;
