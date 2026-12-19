-- Formulas set as on paper, those only written, values to fill (docs/specs/formulas-for-people.md, step 4).
--
-- `written` says a formula is only written: it has no value, and is kept as typed. A value nobody
-- has filled yet has '' for its formula, as a box read whose text is no number has.
ALTER TABLE variable ADD COLUMN written INTEGER NOT NULL DEFAULT 0 CHECK (written IN (0, 1));
