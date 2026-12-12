-- Notes (docs/specs/notes.md): a page is a whiteboard or a note. A note's text is Markdown, kept in
-- the page's row with the revision it is at, so a save made from an older text is refused rather
-- than written over another window's. SQLite cannot change a CHECK in place: the table is made
-- again, its rows copied, its index made again.
CREATE TABLE page_new (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  section   INTEGER NOT NULL REFERENCES section (id) ON DELETE CASCADE,
  parent    INTEGER NOT NULL DEFAULT 0,
  ord       INTEGER NOT NULL,
  title     TEXT    NOT NULL DEFAULT '' CHECK (length(title) <= 100),
  created   TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  kind      TEXT    NOT NULL DEFAULT 'whiteboard' CHECK (kind IN ('whiteboard', 'note')),
  region    INTEGER NOT NULL UNIQUE CHECK (region >= 0),
  view_x    REAL,
  view_y    REAL,
  view_zoom REAL CHECK (view_zoom IS NULL OR view_zoom > 0),
  body      TEXT    NOT NULL DEFAULT '',
  revision  INTEGER NOT NULL DEFAULT 0 CHECK (revision >= 0)
);

INSERT INTO page_new (id, section, parent, ord, title, created, kind, region, view_x, view_y, view_zoom)
  SELECT id, section, parent, ord, title, created, kind, region, view_x, view_y, view_zoom FROM page;

DROP TABLE page;
ALTER TABLE page_new RENAME TO page;
CREATE INDEX page_section_idx ON page (section, ord);
