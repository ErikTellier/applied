-- The preview atlas (docs/specs/engine-optimisation.md, Baked assets): every chunk's preview tile
-- laid in one image, so the page asks for the board's preview once rather than a tile a chunk.
-- It replaces the tiles, one a row.
DROP TABLE public.board_tile;

-- At most one row, the current board's, written by the seed before the board row
CREATE TABLE public.board_preview (
  -- Always true: the table holds one row at most
  id      boolean PRIMARY KEY DEFAULT true CHECK (id),
  -- The chunk whose tile is at the atlas's top-left, and the atlas's size in tiles
  cx      integer NOT NULL,
  cy      integer NOT NULL,
  columns integer NOT NULL CHECK (columns > 0),
  rows    integer NOT NULL CHECK (rows > 0),
  png     bytea   NOT NULL
);
