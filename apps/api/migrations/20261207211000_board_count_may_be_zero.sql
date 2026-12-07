-- A board whose bricks were all deleted (docs/specs/live-layer.md) keeps its row, its version and
-- its log, and counts none; an empty seed still writes no row.
ALTER TABLE public.board DROP CONSTRAINT board_count_check, ADD CHECK (count >= 0);
