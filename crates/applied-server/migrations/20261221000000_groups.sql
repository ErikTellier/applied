-- Groups (docs/specs/groups.md). A group has no row of its own: it is a number on each of its
-- members, bricks and arrows. Each member keeps the ids of the groups holding it, from the
-- outermost to the innermost, as little-endian u32s (empty for none), in its row and in the change
-- log, so the live members carry them. The ids are handed out by a counter, a block at a time, to
-- the pages that ask (POST /v1/board/groups), so two pages never give one id to two groups.
ALTER TABLE brick ADD COLUMN groups BLOB NOT NULL DEFAULT x'';
ALTER TABLE brick_change ADD COLUMN groups BLOB;
ALTER TABLE arrow ADD COLUMN groups BLOB NOT NULL DEFAULT x'';
ALTER TABLE arrow_change ADD COLUMN groups BLOB;

INSERT INTO meta (key, value) VALUES ('group_seq', 0);
