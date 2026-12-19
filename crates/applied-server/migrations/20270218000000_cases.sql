-- The cases side by side of a variables page (docs/specs/formulas.md, step 5): none, or two to eight, one
-- in use, whose values are those its lines hold. `variable_case_value` has a line's value in each case once
-- it is not the same in all.
CREATE TABLE variable_case (
  id     INTEGER PRIMARY KEY AUTOINCREMENT,
  page   INTEGER NOT NULL,
  name   TEXT    NOT NULL CHECK (length(name) BETWEEN 1 AND 40),
  ord    INTEGER NOT NULL DEFAULT 0,
  in_use INTEGER NOT NULL DEFAULT 0 CHECK (in_use IN (0, 1))
);

CREATE INDEX variable_case_page_idx ON variable_case (page, ord);

CREATE TABLE variable_case_value (
  "case" INTEGER NOT NULL,
  line   INTEGER NOT NULL,
  number REAL    NOT NULL,
  unit   TEXT,
  PRIMARY KEY ("case", line)
) WITHOUT ROWID;
