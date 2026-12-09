-- Arrow heads and curves (docs/specs/arrow-heads-and-curves.md). An arrow's heads were two bits,
-- a filled triangle or none at each end; they become a kind at each end, 0 (none) to 13, every
-- head before an Arrow (1). An arrow gains its route: 0 an elbow (every arrow before), 1 straight,
-- 2 curved. SQLite adds the columns in place; `heads` is dropped once read (its CHECK goes with
-- it). The change log carries the three as it carries the other fields: null for a delete.
ALTER TABLE arrow ADD COLUMN start_head INTEGER NOT NULL DEFAULT 0 CHECK (start_head BETWEEN 0 AND 13);
ALTER TABLE arrow ADD COLUMN end_head INTEGER NOT NULL DEFAULT 0 CHECK (end_head BETWEEN 0 AND 13);
ALTER TABLE arrow ADD COLUMN route INTEGER NOT NULL DEFAULT 0 CHECK (route BETWEEN 0 AND 2);
UPDATE arrow SET start_head = heads & 1, end_head = (heads >> 1) & 1;
ALTER TABLE arrow DROP COLUMN heads;

ALTER TABLE arrow_change ADD COLUMN start_head INTEGER;
ALTER TABLE arrow_change ADD COLUMN end_head INTEGER;
ALTER TABLE arrow_change ADD COLUMN route INTEGER;
UPDATE arrow_change SET start_head = heads & 1, end_head = (heads >> 1) & 1, route = 0
  WHERE heads IS NOT NULL;
ALTER TABLE arrow_change DROP COLUMN heads;
