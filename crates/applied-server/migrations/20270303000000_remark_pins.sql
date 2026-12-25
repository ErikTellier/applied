-- The remarks (docs/specs/one-simple-app.md, items 27 to 29): a pin on an object, or on a place of a page when `brick`
-- is null (x and y in the board's units, as the bricks are), and the texts of its thread, the first of which is what
-- was remarked. `author` is '' for the person, an agent's name otherwise. A settled pin is put away, not deleted.
--
-- A pin whose object is deleted is kept, and shown nowhere: an undo makes the object again under another id, which the
-- pin then follows (remarks.rs). `meta.remarks_rev` grows at each change of a remark and is in the board's description,
-- so that every open page reads them again.
--
-- Named apart from the `remark` table of the remarks that were taken away (20270223000000_no_remarks.sql), whose rows
-- are left as they are.
CREATE TABLE remark_pin (
  id      INTEGER PRIMARY KEY AUTOINCREMENT,
  page    INTEGER NOT NULL,
  brick   INTEGER,
  x       REAL    NOT NULL DEFAULT 0,
  y       REAL    NOT NULL DEFAULT 0,
  settled INTEGER NOT NULL DEFAULT 0 CHECK (settled IN (0, 1))
);

CREATE INDEX remark_pin_brick_idx ON remark_pin (brick) WHERE brick IS NOT NULL;

CREATE TABLE remark_text (
  id     INTEGER PRIMARY KEY AUTOINCREMENT,
  pin    INTEGER NOT NULL REFERENCES remark_pin (id) ON DELETE CASCADE,
  author TEXT    NOT NULL DEFAULT '',
  text   TEXT    NOT NULL,
  at     TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX remark_text_pin_idx ON remark_text (pin, id);

INSERT INTO meta (key, value) VALUES ('remarks_rev', 0);
