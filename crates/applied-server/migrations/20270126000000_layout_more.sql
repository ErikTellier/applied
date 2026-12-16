-- Every layout (docs/specs/layouts-without-limits.md, step 4): what a frame's layout says past its
-- packed number, and what a child asks of it, as a short text (layout_more.rs). Empty, today's
-- layout, for every brick of before.
ALTER TABLE brick ADD COLUMN layout_more TEXT NOT NULL DEFAULT '';
ALTER TABLE brick_change ADD COLUMN layout_more TEXT NOT NULL DEFAULT '';
