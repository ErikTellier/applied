-- The board's squares (docs/specs/whiteboard-engine.md): one row a square, drawn in the order of
-- their id, so that editing can later save each change as it comes. Coordinates and sizes in
-- board units, as float32 (real), the precision the front draws with.
CREATE TABLE public.square (
  id    bigint  GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  x     real    NOT NULL,
  y     real    NOT NULL,
  size  real    NOT NULL CHECK (size > 0),
  -- The fill, 0xRRGGBB
  color integer NOT NULL CHECK (color BETWEEN 0 AND 16777215)
);
