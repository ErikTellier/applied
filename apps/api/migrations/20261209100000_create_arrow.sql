-- The arrows (docs/specs/arrows.md, Data and API): one row an arrow, in drawing order by id. An
-- end is anchored to a brick (its id, no foreign key: a brick deleted leaves the end where it
-- was, the page frees it) and a place along one of its sides, or free (no brick); x, y is a free
-- end's place, an anchored end's place when last saved. Offsets are the segments moved by hand,
-- three entries, null where none.
CREATE TABLE public.arrow (
  id          bigint   GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  start_brick bigint,
  start_side  smallint NOT NULL CHECK (start_side BETWEEN 0 AND 3),
  start_at    real     NOT NULL CHECK (start_at BETWEEN 0 AND 1),
  start_x     real     NOT NULL,
  start_y     real     NOT NULL,
  end_brick   bigint,
  end_side    smallint NOT NULL CHECK (end_side BETWEEN 0 AND 3),
  end_at      real     NOT NULL CHECK (end_at BETWEEN 0 AND 1),
  end_x       real     NOT NULL,
  end_y       real     NOT NULL,
  width       smallint NOT NULL CHECK (width BETWEEN 1 AND 2),
  dashed      boolean  NOT NULL,
  heads       smallint NOT NULL CHECK (heads BETWEEN 0 AND 3),
  offsets     real[]   NOT NULL CHECK (cardinality(offsets) = 3)
);

-- The changes to the arrows not yet baked into the snapshot, as public.brick_change holds the
-- bricks': numbered from the same sequence, so a batch's changes, bricks' and arrows', are in one
-- order and a page that saw change n has seen every change before it, of either kind. Emptied up
-- to `board.baked` at each bake, and by the seed.
CREATE TABLE public.arrow_change (
  seq         bigint      PRIMARY KEY DEFAULT nextval('public.brick_change_seq_seq'),
  arrow_id    bigint      NOT NULL,
  -- 0 put (a create or an update), 1 delete
  op          smallint    NOT NULL CHECK (op BETWEEN 0 AND 1),
  start_brick bigint,
  start_side  smallint,
  start_at    real,
  start_x     real,
  start_y     real,
  end_brick   bigint,
  end_side    smallint,
  end_at      real,
  end_x       real,
  end_y       real,
  width       smallint,
  dashed      boolean,
  heads       smallint,
  offsets     real[],
  at          timestamptz NOT NULL DEFAULT now(),
  CHECK (op = 1 OR width IS NOT NULL)
);

-- Every arrow, baked into one snapshot (packages/contracts/src/board.arrow.ts, gzipped) with the
-- last change it holds: at most one row, none before the first arrow is baked.
CREATE TABLE public.board_arrows (
  rev   bigint  NOT NULL,
  count integer NOT NULL,
  bytes bytea   NOT NULL
);
