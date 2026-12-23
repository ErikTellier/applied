-- The tables of a database page drawn smaller, their name over their card (docs/specs/database-diagram.md, step
-- DB6). Their sizes come from their definitions, which SQL cannot read: this only says that the file's pages are to
-- be fitted, which the opening does right after (fit_old_pages, src/database.rs), and takes the mark away.
INSERT INTO meta (key, value)
SELECT 'database_sizes_to_fit', 1
WHERE EXISTS (SELECT 1 FROM brick WHERE definition <> '');
