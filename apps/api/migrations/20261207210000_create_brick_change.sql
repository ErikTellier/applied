-- The live layer (docs/specs/live-layer.md, Database): the changes to the bricks not yet baked
-- into the chunks, one row a change, numbered in the order they were saved (batches take a lock,
-- so a change never commits before one numbered lower). A row holds the brick's state after the
-- change (nothing for a delete) and the chunk its top-left corner lay in before (nothing for a
-- create), so a bake knows every chunk a change touched. Emptied up to `board.baked` at each
-- bake, and by the seed.
CREATE TABLE public.brick_change (
  seq       bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  brick_id  bigint      NOT NULL,
  -- 0 put (a create or an update), 1 delete
  op        smallint    NOT NULL CHECK (op BETWEEN 0 AND 1),
  -- The chunk the brick was in before the change
  from_cx   integer,
  from_cy   integer,
  -- The brick after the change, as public.brick holds it
  x         real,
  y         real,
  width     real,
  height    real,
  fill      smallint,
  border    smallint,
  dashed    boolean,
  text      text,
  text_size smallint,
  at        timestamptz NOT NULL DEFAULT now(),
  CHECK (op = 1 OR x IS NOT NULL)
);

-- The last change baked into every chunk (the board's changes after it are its live layer)
ALTER TABLE public.board ADD COLUMN baked bigint NOT NULL DEFAULT 0;
-- The last change each chunk, and the preview, were baked with: 0 from the seed
ALTER TABLE public.board_chunk ADD COLUMN rev bigint NOT NULL DEFAULT 0;
ALTER TABLE public.board_preview ADD COLUMN rev bigint NOT NULL DEFAULT 0;
