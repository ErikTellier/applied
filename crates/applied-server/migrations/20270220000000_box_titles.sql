-- Boxes with a title and one content, units that never stop a formula (docs/specs/formulas-for-people.md,
-- step 2).
--
-- `title` is what a line is shown as when that is not its name: '' for a box without a title, or the title two
-- boxes have, whose names differ by a number for the formulas and the agents. NULL: its name.
-- `loose` says its formula is calculated without units, from its values in the SI's.
ALTER TABLE variable ADD COLUMN title TEXT;
ALTER TABLE variable ADD COLUMN loose INTEGER NOT NULL DEFAULT 0 CHECK (loose IN (0, 1));

-- A box whose text is a number, read by a formula: its text stays as the person wrote it, and its line
-- follows it.
ALTER TABLE brick_formula ADD COLUMN plain INTEGER NOT NULL DEFAULT 0 CHECK (plain IN (0, 1));

-- Whether the numbers the blocks and the arrows show are written with a comma, as the person's PC does
ALTER TABLE board ADD COLUMN comma INTEGER NOT NULL DEFAULT 0 CHECK (comma IN (0, 1));

-- "Block 1", the name the app gave, is no title; one a formula reads by that name keeps it
UPDATE variable SET title = ''
WHERE name GLOB 'Block [0-9]*' AND name NOT GLOB 'Block *[^0-9]*'
  AND id IN (SELECT line FROM brick_formula WHERE own = 1 AND section IS NULL)
  AND NOT EXISTS (SELECT 1 FROM variable AS reader
                  WHERE reader.formula LIKE '%{' || variable.id || '}%');
