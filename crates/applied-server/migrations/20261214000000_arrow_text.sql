-- A text on an arrow (docs/specs/arrow-text.md): an arrow gains its label, its text (empty for
-- none, 500 characters at most, as a brick's), the text's size (M by default) and its place along
-- the route (0 at the start to 1 at the end, the middle by default). SQLite adds a column with a
-- default in place, its CHECK holding for the rows there, so the table is not rebuilt. The change
-- log carries the label as it carries the other fields: null for a delete.
ALTER TABLE arrow ADD COLUMN text TEXT NOT NULL DEFAULT '' CHECK (length(text) <= 500);
ALTER TABLE arrow ADD COLUMN text_size INTEGER NOT NULL DEFAULT 1 CHECK (text_size BETWEEN 0 AND 3);
ALTER TABLE arrow ADD COLUMN label_at REAL NOT NULL DEFAULT 0.5 CHECK (label_at BETWEEN 0 AND 1);

ALTER TABLE arrow_change ADD COLUMN text TEXT;
ALTER TABLE arrow_change ADD COLUMN text_size INTEGER;
ALTER TABLE arrow_change ADD COLUMN label_at REAL;
