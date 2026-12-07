-- Loading the board by tiles (docs/specs/board-tiles.md): the squares grouped by cell, the board's
-- description, and its raster tiles.

-- The cell holding a square's origin (2 048 board units a side), so that the squares of a cell are
-- one range of the index below, in drawing order
ALTER TABLE public.square
  ADD COLUMN cell_x integer GENERATED ALWAYS AS (floor(x / 2048)::integer) STORED,
  ADD COLUMN cell_y integer GENERATED ALWAYS AS (floor(y / 2048)::integer) STORED;

CREATE INDEX square_cell_idx ON public.square (cell_y, cell_x, id);

-- A board's version is never reused, even after the board is emptied: a tile or a cell cached
-- under an old version can never be taken for one of a new board
CREATE SEQUENCE public.board_version;

-- The board's description, the page's first request: at most one row, written last by the seed,
-- so that no row means an empty board (or a seed that did not finish)
CREATE TABLE public.board (
  -- Always true: the table holds one row at most
  id        boolean  PRIMARY KEY DEFAULT true CHECK (id),
  version   bigint   NOT NULL DEFAULT nextval('public.board_version'),
  count     integer  NOT NULL CHECK (count > 0),
  -- The squares' extents, in board units
  min_x     real     NOT NULL,
  min_y     real     NOT NULL,
  max_x     real     NOT NULL,
  max_y     real     NOT NULL,
  -- The coarsest level of the tile pyramid
  top_level smallint NOT NULL CHECK (top_level >= 0),
  CHECK (min_x <= max_x AND min_y <= max_y)
);

-- The raster tiles of the current board: a tile of level z covers 2 048 × 2^z units at
-- 256 × 256 px; only the tiles holding some square are stored
CREATE TABLE public.board_tile (
  level smallint NOT NULL CHECK (level >= 0),
  tx    integer  NOT NULL,
  ty    integer  NOT NULL,
  png   bytea    NOT NULL,
  PRIMARY KEY (level, ty, tx)
);
