-- Rich text (docs/specs/rich-text.md): a brick whose text is read as a small Markdown, one style a
-- line. A brick keeps the flag (0 for a text drawn as typed, as every text written before); the
-- change log keeps it too, so the live bricks carry it (0 for a deletion, which has no brick).
ALTER TABLE brick ADD COLUMN rich INTEGER NOT NULL DEFAULT 0;

ALTER TABLE brick_change ADD COLUMN rich INTEGER NOT NULL DEFAULT 0;
