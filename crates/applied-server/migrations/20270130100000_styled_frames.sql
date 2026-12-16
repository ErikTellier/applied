-- The frames with a look past their columns (docs/specs/inspector-looks.md): whether a board has one
-- that is seen through, which fades what it holds, is asked at each bake. Few frames have one.
CREATE INDEX brick_styled_frame_idx ON brick (id) WHERE shape = 5 AND style_more <> '';
