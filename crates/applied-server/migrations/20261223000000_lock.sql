-- Lock (docs/specs/lock.md). A locked brick or arrow is kept as it is: the server refuses any
-- change to it but the one that unlocks it. The change logs keep the flag too, so the live bricks
-- and arrows carry it; a change logged before it is of one unlocked.
ALTER TABLE brick ADD COLUMN locked INTEGER NOT NULL DEFAULT 0;
ALTER TABLE brick_change ADD COLUMN locked INTEGER;
ALTER TABLE arrow ADD COLUMN locked INTEGER NOT NULL DEFAULT 0;
ALTER TABLE arrow_change ADD COLUMN locked INTEGER;
