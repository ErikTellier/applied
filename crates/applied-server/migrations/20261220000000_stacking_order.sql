-- The stacking order (docs/specs/stacking-order.md). Every brick gets an order, 0 to 2^22 - 1, the
-- higher drawn over the lower, the id deciding between two of one order. The bricks are numbered
-- in the order they were drawn until now (chunk after chunk, by row then column, then by id),
-- every other integer from 2^20 (lower for a board too large to fit), so the board looks the same,
-- a free order lies between any two, and bricks sent to the back have room. The change log keeps
-- the order too, so the board's live bricks carry it; a change logged before is given its brick's.
ALTER TABLE brick ADD COLUMN ord INTEGER NOT NULL DEFAULT 0 CHECK (ord BETWEEN 0 AND 4194303);
ALTER TABLE brick_change ADD COLUMN ord INTEGER;

-- Each brick's place in that order, by id (a key, so the update below finds it at once)
CREATE TEMP TABLE numbered (id INTEGER PRIMARY KEY, n INTEGER NOT NULL);
INSERT INTO numbered
  SELECT id, ROW_NUMBER() OVER (
      ORDER BY (cell_y - ((cell_y % 16) + 16) % 16) / 16,
               (cell_x - ((cell_x % 16) + 16) % 16) / 16,
               id
    ) - 1 AS n
  FROM brick;

UPDATE brick SET ord = max(0, min(1048576, 4194304 - 2 * (SELECT count(*) FROM brick)))
  + 2 * (SELECT n FROM numbered WHERE numbered.id = brick.id);

DROP TABLE numbered;

UPDATE brick_change SET ord = (SELECT ord FROM brick WHERE brick.id = brick_change.brick_id)
  WHERE op = 0;

-- The board's top and bottom, read at every create without an order and in the description
CREATE INDEX brick_ord_idx ON brick (ord);
