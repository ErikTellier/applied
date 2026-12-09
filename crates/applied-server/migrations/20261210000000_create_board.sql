-- The board in SQLite (docs/specs/tauri-rust-sqlite.md): the tables the PostgreSQL migrations of
-- apps/api had built by 20261209200000_arrow_bends, in one file. A `real` of PostgreSQL is a REAL
-- here holding a float32's value exactly (the server rounds it before writing); a `boolean` an
-- INTEGER 0 or 1; an array of bends a BLOB of float32 pairs. The cells of a brick are written by
-- the server with its place, as PostgreSQL's generated columns computed them.

-- The counters PostgreSQL's sequences held: the board's version (never reused), and the last
-- change's number (bricks' and arrows' alike, started again by a seed)
CREATE TABLE meta (
  key   TEXT    PRIMARY KEY,
  value INTEGER NOT NULL
) WITHOUT ROWID;

INSERT INTO meta (key, value) VALUES ('board_version', 0), ('change_seq', 0);

CREATE TABLE board (
  id        INTEGER PRIMARY KEY CHECK (id = 1),
  version   INTEGER NOT NULL,
  count     INTEGER NOT NULL CHECK (count >= 0),
  min_x     REAL    NOT NULL,
  min_y     REAL    NOT NULL,
  max_x     REAL    NOT NULL,
  max_y     REAL    NOT NULL,
  baked     INTEGER NOT NULL DEFAULT 0,
  title     TEXT    NOT NULL DEFAULT 'Tableau sans titre'
    CHECK (length(title) BETWEEN 1 AND 100),
  title_rev INTEGER NOT NULL DEFAULT 0 CHECK (title_rev >= 0),
  CHECK (min_x <= max_x AND min_y <= max_y)
);

CREATE TABLE brick (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  x         REAL    NOT NULL,
  y         REAL    NOT NULL,
  width     REAL    NOT NULL CHECK (width BETWEEN 40 AND 2047),
  height    REAL    NOT NULL CHECK (height BETWEEN 40 AND 2047),
  fill      INTEGER NOT NULL CHECK (fill BETWEEN 0 AND 7),
  border    INTEGER NOT NULL CHECK (border BETWEEN 0 AND 2),
  dashed    INTEGER NOT NULL CHECK (dashed IN (0, 1)),
  text      TEXT    NOT NULL CHECK (length(text) <= 500),
  text_size INTEGER NOT NULL CHECK (text_size BETWEEN 0 AND 3),
  cell_x    INTEGER NOT NULL,
  cell_y    INTEGER NOT NULL
);

CREATE INDEX brick_cell_idx ON brick (cell_y, cell_x, id);

CREATE TABLE brick_change (
  seq       INTEGER PRIMARY KEY,
  brick_id  INTEGER NOT NULL,
  op        INTEGER NOT NULL CHECK (op BETWEEN 0 AND 1),
  from_cx   INTEGER,
  from_cy   INTEGER,
  from_cx2  INTEGER,
  from_cy2  INTEGER,
  x         REAL,
  y         REAL,
  width     REAL,
  height    REAL,
  fill      INTEGER,
  border    INTEGER,
  dashed    INTEGER,
  text      TEXT,
  text_size INTEGER,
  at        TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  CHECK (op = 1 OR x IS NOT NULL)
);

CREATE INDEX brick_change_brick_idx ON brick_change (brick_id, seq);

CREATE TABLE arrow (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  start_brick INTEGER,
  start_side  INTEGER NOT NULL CHECK (start_side BETWEEN 0 AND 3),
  start_at    REAL    NOT NULL CHECK (start_at BETWEEN 0 AND 1),
  start_x     REAL    NOT NULL,
  start_y     REAL    NOT NULL,
  end_brick   INTEGER,
  end_side    INTEGER NOT NULL CHECK (end_side BETWEEN 0 AND 3),
  end_at      REAL    NOT NULL CHECK (end_at BETWEEN 0 AND 1),
  end_x       REAL    NOT NULL,
  end_y       REAL    NOT NULL,
  width       INTEGER NOT NULL CHECK (width BETWEEN 1 AND 2),
  dashed      INTEGER NOT NULL CHECK (dashed IN (0, 1)),
  heads       INTEGER NOT NULL CHECK (heads BETWEEN 0 AND 3),
  bends       BLOB    NOT NULL DEFAULT x''
    CHECK (length(bends) % 8 = 0 AND length(bends) <= 128)
);

CREATE TABLE arrow_change (
  seq         INTEGER PRIMARY KEY,
  arrow_id    INTEGER NOT NULL,
  op          INTEGER NOT NULL CHECK (op BETWEEN 0 AND 1),
  start_brick INTEGER,
  start_side  INTEGER,
  start_at    REAL,
  start_x     REAL,
  start_y     REAL,
  end_brick   INTEGER,
  end_side    INTEGER,
  end_at      REAL,
  end_x       REAL,
  end_y       REAL,
  width       INTEGER,
  dashed      INTEGER,
  heads       INTEGER,
  bends       BLOB,
  at          TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  CHECK (op = 1 OR width IS NOT NULL)
);

CREATE INDEX arrow_change_arrow_idx ON arrow_change (arrow_id, seq);

CREATE TABLE board_chunk (
  cx    INTEGER NOT NULL,
  cy    INTEGER NOT NULL,
  count INTEGER NOT NULL CHECK (count > 0),
  bytes BLOB    NOT NULL,
  rev   INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (cy, cx)
);

CREATE TABLE board_preview (
  id      INTEGER PRIMARY KEY CHECK (id = 1),
  cx      INTEGER NOT NULL,
  cy      INTEGER NOT NULL,
  columns INTEGER NOT NULL CHECK (columns > 0),
  rows    INTEGER NOT NULL CHECK (rows > 0),
  png     BLOB    NOT NULL,
  rev     INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE board_preview_dirty (
  cx INTEGER NOT NULL,
  cy INTEGER NOT NULL,
  PRIMARY KEY (cy, cx)
) WITHOUT ROWID;

CREATE TABLE board_arrows (
  rev   INTEGER NOT NULL,
  count INTEGER NOT NULL,
  bytes BLOB    NOT NULL
);
