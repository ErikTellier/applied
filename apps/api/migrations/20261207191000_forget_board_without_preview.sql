-- A board baked before the preview atlas (20261207190000_create_board_preview.sql) has a board row
-- but no preview: its description could not be given. The row goes, so the board reads as empty
-- (as after a seed that did not finish) until the next seed bakes it again; its squares stay.
DELETE FROM public.board WHERE NOT EXISTS (SELECT 1 FROM public.board_preview);
