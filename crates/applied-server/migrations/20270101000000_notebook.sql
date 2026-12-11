-- The notebook (docs/specs/notebook.md): a project's sections, each with its pages. A page is a
-- free whiteboard whose bricks live in a region of the plane: the board itself (region 0) for the
-- first page, else an inside's region, its id taken from the groups' reservation (meta.group_seq)
-- as a frame's inside is, so ids never meet. A page's parent is the page it is indented under (0,
-- none); pages are listed by `ord` within their section, sections by theirs. A page keeps the view
-- last had on it. The board's title is the project's name; `notebook_rev` changes the board's
-- description at every change of the notebook, so every page open on it reads it again.
ALTER TABLE board ADD COLUMN notebook_rev INTEGER NOT NULL DEFAULT 0;

CREATE TABLE section (
  id     INTEGER PRIMARY KEY AUTOINCREMENT,
  name   TEXT    NOT NULL CHECK (length(name) BETWEEN 1 AND 100),
  colour INTEGER NOT NULL DEFAULT 0 CHECK (colour BETWEEN 0 AND 7),
  ord    INTEGER NOT NULL
);

CREATE TABLE page (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  section   INTEGER NOT NULL REFERENCES section (id) ON DELETE CASCADE,
  parent    INTEGER NOT NULL DEFAULT 0,
  ord       INTEGER NOT NULL,
  title     TEXT    NOT NULL DEFAULT '' CHECK (length(title) <= 100),
  created   TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  kind      TEXT    NOT NULL DEFAULT 'whiteboard' CHECK (kind IN ('whiteboard')),
  region    INTEGER NOT NULL UNIQUE CHECK (region >= 0),
  view_x    REAL,
  view_y    REAL,
  view_zoom REAL CHECK (view_zoom IS NULL OR view_zoom > 0)
);

CREATE INDEX page_section_idx ON page (section, ord);

-- A board already there becomes a project of one section and one page on its board
INSERT INTO section (name, colour, ord) SELECT 'Notes', 2, 0 FROM board;
INSERT INTO page (section, ord, title, region) SELECT id, 0, 'Untitled page', 0 FROM section;
