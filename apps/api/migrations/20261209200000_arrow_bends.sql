-- An arrow's route shaped by hand (docs/specs/arrow-shaping.md): its bends, the inner corners of
-- the route from start to end, x then y, 16 at most; none for the route the page computes from the
-- ends. They replace the three segment offsets, dropped: those arrows take the computed route.
ALTER TABLE public.arrow DROP COLUMN offsets;
ALTER TABLE public.arrow
  ADD COLUMN bends real[] NOT NULL DEFAULT '{}'
  CHECK (cardinality(bends) % 2 = 0 AND cardinality(bends) <= 32);

-- A deleted arrow's change leaves them null, as its other columns
ALTER TABLE public.arrow_change DROP COLUMN offsets;
ALTER TABLE public.arrow_change ADD COLUMN bends real[];
