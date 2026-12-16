-- What a brick's look says past its columns (docs/specs/inspector-looks.md): more fills, corners one
-- by one, effects, its text's settings, as a short text (style_more.rs). Empty, today's look, for
-- every brick of before.
ALTER TABLE brick ADD COLUMN style_more TEXT NOT NULL DEFAULT '';
ALTER TABLE brick_change ADD COLUMN style_more TEXT NOT NULL DEFAULT '';
