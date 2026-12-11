-- Free anchors (docs/specs/free-anchors.md): an arrow's end may sit on another arrow, its host,
-- rather than on a brick, and a free end may be carried, keeping its offset from the other end.
-- An arrow keeps each end's host (0 for none) and whether it is carried (0 or 1); the change log
-- keeps them too, so the live arrows carry them. An arrow written before is on no host and
-- carries nothing. The partial indexes find the arrows hosted on one (its guests), which the
-- checks of a chain's depth walk down.
ALTER TABLE arrow ADD COLUMN start_arrow INTEGER NOT NULL DEFAULT 0;
ALTER TABLE arrow ADD COLUMN end_arrow INTEGER NOT NULL DEFAULT 0;
ALTER TABLE arrow ADD COLUMN start_carried INTEGER NOT NULL DEFAULT 0;
ALTER TABLE arrow ADD COLUMN end_carried INTEGER NOT NULL DEFAULT 0;

ALTER TABLE arrow_change ADD COLUMN start_arrow INTEGER NOT NULL DEFAULT 0;
ALTER TABLE arrow_change ADD COLUMN end_arrow INTEGER NOT NULL DEFAULT 0;
ALTER TABLE arrow_change ADD COLUMN start_carried INTEGER NOT NULL DEFAULT 0;
ALTER TABLE arrow_change ADD COLUMN end_carried INTEGER NOT NULL DEFAULT 0;

CREATE INDEX arrow_start_arrow_idx ON arrow (start_arrow) WHERE start_arrow != 0;
CREATE INDEX arrow_end_arrow_idx ON arrow (end_arrow) WHERE end_arrow != 0;
