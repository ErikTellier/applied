-- The board's title (docs/specs/interface-shell.md, Key functionality 6): shown in the top bar,
-- put by the page (PUT /v1/board/title); `title_rev` counts its changes, so the description's
-- ETag changes with it. The seed keeps the title of the board it replaces.
ALTER TABLE public.board
  ADD COLUMN title text NOT NULL DEFAULT 'Tableau sans titre'
    CHECK (char_length(title) BETWEEN 1 AND 100),
  ADD COLUMN title_rev integer NOT NULL DEFAULT 0 CHECK (title_rev >= 0);
