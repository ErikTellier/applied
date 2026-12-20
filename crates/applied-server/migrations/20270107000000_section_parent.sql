-- Folders in folders (docs/specs/page-tree-nesting.md): a section may lie inside another, its
-- `parent` (0: a section of the first level, the tree's titles). Sections keep one order for the
-- whole project, `ord`: a folder is listed after the folder it lies in. Every section of today is
-- of the first level, so nothing else moves.
ALTER TABLE section ADD COLUMN parent INTEGER NOT NULL DEFAULT 0;
