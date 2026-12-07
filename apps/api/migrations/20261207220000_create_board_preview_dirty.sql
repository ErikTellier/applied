-- The chunks whose preview tile is to paint again (docs/specs/live-layer.md, API): each chunk a
-- bake of the changes wrote again or deleted, kept until the preview is baked again, which paints
-- those tiles and the ones right of and below them (a brick overhangs them) into the atlas it
-- holds, rather than the whole board. Emptied by every bake of the preview, and by the seed.
CREATE TABLE public.board_preview_dirty (
  cx integer NOT NULL,
  cy integer NOT NULL,
  PRIMARY KEY (cy, cx)
);
