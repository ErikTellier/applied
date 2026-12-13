-- Diagram pages (docs/specs/diagram-pages.md): a page may be a diagram of a type (Database first),
-- locked to it at its creation. `diagram` is the type's id, set on a diagram page and on no other;
-- `settings` is the type's options as JSON (Database: its dialect). SQLite cannot change a CHECK
-- in place: the table is made again, its rows copied, its index made again.
CREATE TABLE page_new (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  section   INTEGER NOT NULL REFERENCES section (id) ON DELETE CASCADE,
  parent    INTEGER NOT NULL DEFAULT 0,
  ord       INTEGER NOT NULL,
  title     TEXT    NOT NULL DEFAULT '' CHECK (length(title) <= 100),
  created   TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  kind      TEXT    NOT NULL DEFAULT 'whiteboard' CHECK (kind IN ('whiteboard', 'note', 'diagram')),
  region    INTEGER NOT NULL UNIQUE CHECK (region >= 0),
  view_x    REAL,
  view_y    REAL,
  view_zoom REAL CHECK (view_zoom IS NULL OR view_zoom > 0),
  body      TEXT    NOT NULL DEFAULT '',
  revision  INTEGER NOT NULL DEFAULT 0 CHECK (revision >= 0),
  folded    INTEGER NOT NULL DEFAULT 0 CHECK (folded IN (0, 1)),
  ink       TEXT    NOT NULL DEFAULT '[]',
  diagram   TEXT    CHECK ((kind = 'diagram') = (diagram IS NOT NULL)),
  settings  TEXT    NOT NULL DEFAULT '{}'
);

INSERT INTO page_new (id, section, parent, ord, title, created, kind, region, view_x, view_y, view_zoom, body, revision, folded, ink)
  SELECT id, section, parent, ord, title, created, kind, region, view_x, view_y, view_zoom, body, revision, folded, ink FROM page;

DROP TABLE page;
ALTER TABLE page_new RENAME TO page;
CREATE INDEX page_section_idx ON page (section, ord);

-- A brick's and an arrow's role on a diagram page (a table, a column, a relation…), 0 for none:
-- an annotation, as every brick of a whiteboard. Its meaning is its page's type's. The change logs
-- keep it too, so undo and the live bricks carry it; a change logged before it is of role 0.
ALTER TABLE brick ADD COLUMN role INTEGER NOT NULL DEFAULT 0 CHECK (role BETWEEN 0 AND 255);
ALTER TABLE brick_change ADD COLUMN role INTEGER;
ALTER TABLE arrow ADD COLUMN role INTEGER NOT NULL DEFAULT 0 CHECK (role BETWEEN 0 AND 255);
ALTER TABLE arrow_change ADD COLUMN role INTEGER;
