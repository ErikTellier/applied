-- What a database page holds that is no block (docs/specs/database-behaviour.md, step BE1): its roles, its
-- functions, the rights on its schemas and its extensions, a short JSON written one way
-- (applied-contracts, database.rs, PageDef), '' for every page that says none of it. Kept with the page rather
-- than on a hidden brick, which the layers would list and the page's bounds count.
ALTER TABLE page ADD COLUMN database TEXT NOT NULL DEFAULT '' CHECK (length(database) <= 100000);

-- How many times it was written: the notebook tells it, never the text itself, so that a window knows
-- when to read it again
ALTER TABLE page ADD COLUMN database_rev INTEGER NOT NULL DEFAULT 0;
