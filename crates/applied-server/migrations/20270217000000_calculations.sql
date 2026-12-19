-- The calculations written once, and the arrows (docs/specs/formulas.md, step 4).
--
-- A copy of a calculation is a section of its own, on a variables page or on the whiteboard of the block
-- that shows it: `copy_of` is the section it is a copy of. Its lines are lines as any other, so that
-- "Cables.machines" is read as any name; `source` is the original's line each follows. The server writes
-- them again when the original changes, all but the inputs, which are the copy's own.
ALTER TABLE variable_section ADD COLUMN copy_of INTEGER;
CREATE INDEX variable_section_copy_idx ON variable_section (copy_of) WHERE copy_of IS NOT NULL;

-- What a line of a calculation is: 1 an input, 2 a step, 3 a result shown, null to tell by itself.
-- `given` is the way of the arrows that carry its value: 1 those that arrive, 2 those that leave.
-- `per_arrow` says that each arrow may have its own value of it.
ALTER TABLE variable ADD COLUMN source INTEGER;
ALTER TABLE variable ADD COLUMN part INTEGER CHECK (part IS NULL OR part BETWEEN 1 AND 3);
ALTER TABLE variable ADD COLUMN given INTEGER NOT NULL DEFAULT 0 CHECK (given BETWEEN 0 AND 2);
ALTER TABLE variable ADD COLUMN per_arrow INTEGER NOT NULL DEFAULT 0 CHECK (per_arrow IN (0, 1));
CREATE INDEX variable_given_idx ON variable (given) WHERE given <> 0;

-- The copy of a calculation a block shows; `line` is then its first result
ALTER TABLE brick_formula ADD COLUMN section INTEGER;
CREATE INDEX brick_formula_section_idx ON brick_formula (section) WHERE section IS NOT NULL;

-- An arrow whose label is written by the server: the line its formula makes, or none when it shows the
-- value a block gives it. `wrote` is the label last written, `hand` says a person wrote another over it,
-- left alone. `gone` holds its line once the arrow is deleted, for an undo.
CREATE TABLE arrow_formula (
  arrow INTEGER PRIMARY KEY,
  line  INTEGER,
  wrote TEXT    NOT NULL DEFAULT '',
  hand  INTEGER NOT NULL DEFAULT 0 CHECK (hand IN (0, 1)),
  gone  TEXT
);

-- An arrow's own value of an input that belongs to each arrow: the calculation's line, what was typed
CREATE TABLE arrow_input (
  arrow  INTEGER NOT NULL,
  source INTEGER NOT NULL,
  input  TEXT    NOT NULL CHECK (length(input) <= 1000),
  PRIMARY KEY (arrow, source)
) WITHOUT ROWID;

-- The arrows of a brick, found without reading all of them
CREATE INDEX arrow_start_brick_idx ON arrow (start_brick) WHERE start_brick IS NOT NULL;
CREATE INDEX arrow_end_brick_idx ON arrow (end_brick) WHERE end_brick IS NOT NULL;
