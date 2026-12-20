-- The formulas among the words of a text (docs/specs/formulas-for-people.md, items 35 and 36). A text holds each whole, by
-- its number, with what it draws: the text alone says which formulas there are, so that an undo, a copy and a
-- deletion need nothing more. A row is one formula as it was written once, its line kept as a state: written again it is
-- another row of the same line, and an undo gives the first one back.
--   line:  the line it calculates, once a text has shown it
--   shown: the parts shown, added: 2 its formula, 4 its result
--   kept:  its line, as set_variables takes it
--   held:  whether its line is as this row says, now
CREATE TABLE text_formula (
  id    INTEGER PRIMARY KEY,
  line  INTEGER,
  shown INTEGER NOT NULL DEFAULT 6 CHECK (shown IN (2, 4, 6)),
  kept  TEXT NOT NULL,
  held  INTEGER NOT NULL DEFAULT 0 CHECK (held IN (0, 1))
);

CREATE INDEX text_formula_line_idx ON text_formula (line);

-- The texts that hold one, among a million bricks: the mark a formula starts with, U+E006
CREATE INDEX brick_with_formula_idx ON brick (id) WHERE instr(text, char(57350)) > 0;
