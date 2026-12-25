-- The small table of a whiteboard (docs/specs/one-simple-app.md, items 21 and 22): a brick of shape 12, whose
-- text is its cells, longer than a box's. Only two checks change, which what the file holds already keeps, so
-- they are widened where the schema is written (as 20270227000000_database_pages.sql does): no row is written
-- again, and a board of a million bricks opens as fast as before.
PRAGMA writable_schema = ON;
UPDATE sqlite_schema SET sql = replace(
    replace(sql, 'CHECK (shape BETWEEN 0 AND 11)', 'CHECK (shape BETWEEN 0 AND 12)'),
    'CHECK (length(text) <= 5000)', 'CHECK (length(text) <= 100000)')
  WHERE type = 'table' AND name = 'brick';
PRAGMA writable_schema = RESET;
