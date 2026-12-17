-- The remarks (docs/specs/variables-and-prefabs.md, step 7): what an element should do or what is
-- wrong with it, left on a brick, an arrow or a place of a page, by a person or an agent. A remark
-- is on one of the three: its brick, its arrow, or its place (x, y in the board's units, as the
-- bricks are). An answer names the remark it answers and is on that remark's object, so that it
-- goes with it. `author` is '' for the person, the agent's name otherwise; `day` is when it was
-- written. `done` puts a remark away without deleting it.
--
-- A remark goes with its object: when the brick or the arrow is deleted, its remarks are marked
-- `gone`, not deleted, so that an undo re-creating the object brings them back on its new id
-- (POST /v1/remarks/carry). A page deleted takes its remarks with it. `meta.remark_rev` grows at
-- each change of a remark, and the board's description gives it, so that every page open reads
-- its remarks again.
CREATE TABLE remark (
  id      INTEGER PRIMARY KEY AUTOINCREMENT,
  page    INTEGER NOT NULL,
  brick   INTEGER,
  arrow   INTEGER,
  x       REAL,
  y       REAL,
  text    TEXT    NOT NULL CHECK (length(text) BETWEEN 1 AND 2000),
  author  TEXT    NOT NULL DEFAULT '' CHECK (length(author) <= 60),
  agent   INTEGER NOT NULL DEFAULT 0 CHECK (agent IN (0, 1)),
  day     TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  done    INTEGER NOT NULL DEFAULT 0 CHECK (done IN (0, 1)),
  answers INTEGER,
  gone    INTEGER NOT NULL DEFAULT 0 CHECK (gone IN (0, 1)),
  CHECK ((brick IS NOT NULL) + (arrow IS NOT NULL) + (x IS NOT NULL AND y IS NOT NULL) = 1)
);

CREATE INDEX remark_page_idx ON remark (page, id);
CREATE INDEX remark_brick_idx ON remark (brick) WHERE brick IS NOT NULL;
CREATE INDEX remark_arrow_idx ON remark (arrow) WHERE arrow IS NOT NULL;

INSERT INTO meta (key, value) VALUES ('remark_rev', 0);

-- A brick or an arrow deleted: its remarks put aside with it. The WHEN asks the index first, so a
-- board without remarks pays one empty lookup per object deleted.
CREATE TRIGGER remark_brick_gone AFTER DELETE ON brick
WHEN EXISTS (SELECT 1 FROM remark WHERE brick = OLD.id AND gone = 0)
BEGIN
  UPDATE remark SET gone = 1 WHERE brick = OLD.id;
  UPDATE meta SET value = value + 1 WHERE key = 'remark_rev';
END;

CREATE TRIGGER remark_arrow_gone AFTER DELETE ON arrow
WHEN EXISTS (SELECT 1 FROM remark WHERE arrow = OLD.id AND gone = 0)
BEGIN
  UPDATE remark SET gone = 1 WHERE arrow = OLD.id;
  UPDATE meta SET value = value + 1 WHERE key = 'remark_rev';
END;

CREATE TRIGGER remark_page_gone AFTER DELETE ON page
BEGIN
  DELETE FROM remark WHERE page = OLD.id;
END;
