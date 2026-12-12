-- The page tree (docs/specs/page-tree.md): whether a page's subpages are folded in the pages list,
-- kept in the project so the tree looks the same at the next start, in the browser and in the
-- desktop app alike. Not undone by Ctrl+Z (a view, as the lists' widths), but the description
-- carries it, so a fold changes the notebook's revision.
ALTER TABLE page ADD COLUMN folded INTEGER NOT NULL DEFAULT 0 CHECK (folded IN (0, 1));
