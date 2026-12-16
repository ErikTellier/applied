-- Clip content (docs/specs/layouts-without-limits.md, step 3): 1 for a frame that draws what it
-- holds, at any depth, within its outline alone. 0, today's look, for every frame of before.
ALTER TABLE brick ADD COLUMN clip INTEGER NOT NULL DEFAULT 0 CHECK (clip IN (0, 1));
-- The few frames that clip: whether there is one is asked at each bake and each reading
CREATE INDEX brick_clip_idx ON brick (id) WHERE clip = 1;
ALTER TABLE brick_change ADD COLUMN clip INTEGER NOT NULL DEFAULT 0;
