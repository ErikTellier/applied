-- The database pages (docs/specs/database-diagram.md, step DB1). A table, an enum and a group hold
-- their definition beside their brick's other fields, a relation beside its arrow's: a short JSON
-- written one way (applied-contracts, database.rs), '' for every brick and arrow that is none, whose
-- rows are not written again.
ALTER TABLE brick ADD COLUMN definition TEXT NOT NULL DEFAULT '' CHECK (length(definition) <= 100000);
ALTER TABLE brick_change ADD COLUMN definition TEXT NOT NULL DEFAULT '';
ALTER TABLE arrow ADD COLUMN definition TEXT NOT NULL DEFAULT '' CHECK (length(definition) <= 100000);
ALTER TABLE arrow_change ADD COLUMN definition TEXT NOT NULL DEFAULT '';

-- How much of its tables a database page shows: 0 everything, 1 the keys and the linked columns, 2
-- their names alone
ALTER TABLE page ADD COLUMN level INTEGER NOT NULL DEFAULT 0 CHECK (level BETWEEN 0 AND 2);

-- A page may be of kind 2, a database, and a brick of shape 10 or 11, a table or an enum. Only the two
-- checks change, which what the file holds already keeps, so they are widened where the schema is
-- written, as SQLite's own page on ALTER TABLE has it (section 7, "Making Other Kinds Of Table Schema
-- Changes"), rather than by writing the two tables again: a board of a million bricks opens as fast as
-- before, and its file does not grow.
PRAGMA writable_schema = ON;
UPDATE sqlite_schema SET sql = replace(sql, 'CHECK (kind IN (0, 1))', 'CHECK (kind BETWEEN 0 AND 2)')
  WHERE type = 'table' AND name = 'page';
UPDATE sqlite_schema SET sql = replace(sql, 'CHECK (shape BETWEEN 0 AND 9)', 'CHECK (shape BETWEEN 0 AND 11)')
  WHERE type = 'table' AND name = 'brick';
PRAGMA writable_schema = RESET;

-- What a database page holds is found by these, that hold nothing on a board without one
CREATE INDEX brick_definition_idx ON brick (id) WHERE definition <> '';
CREATE INDEX arrow_definition_idx ON arrow (id) WHERE definition <> '';
