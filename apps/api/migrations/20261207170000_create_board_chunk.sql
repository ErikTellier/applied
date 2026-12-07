-- The board's baked chunks (docs/specs/engine-optimisation.md, Baked assets): the squares of each
-- chunk of 8 × 8 cells in the chunk format of @applied/contracts, already gzipped, so the API
-- sends them as they are. The preview tiles stay in board_tile, at level 3 (one a chunk).
CREATE TABLE public.board_chunk (
  cx    integer NOT NULL,
  cy    integer NOT NULL,
  count integer NOT NULL CHECK (count > 0),
  bytes bytea   NOT NULL,
  PRIMARY KEY (cy, cx)
);

-- The pyramid of the 100 000 000-square spec is gone (board-tiles.md, withdrawn): one level of
-- preview tiles, no top level to describe
ALTER TABLE public.board DROP COLUMN top_level;
