-- Portals (docs/specs/portals.md): a frame with an inside is shown on its board by a thumbnail of
-- what its inside holds, baked by the server (thumbs.rs). One row an inside: its revision (from
-- meta.thumb_seq, never reused, so a thumbnail's URL names one picture for ever), the signature of
-- what it was painted from (a bake whose sources are unchanged paints nothing), its PNG, its size,
-- the bounds of its contents in the region's units and the count of its objects, the levels below
-- included. An empty inside keeps a row without a picture or bounds, so it is not painted again.
CREATE TABLE inside_thumb (
  inside INTEGER PRIMARY KEY,
  rev    INTEGER NOT NULL,
  src    TEXT    NOT NULL,
  png    BLOB,
  width  INTEGER NOT NULL,
  height INTEGER NOT NULL,
  min_x  REAL,
  min_y  REAL,
  max_x  REAL,
  max_y  REAL,
  count  INTEGER NOT NULL
);

INSERT INTO meta (key, value) VALUES ('thumb_seq', 0);

-- The portals are found after every bake and in every description: a partial index holds the few
-- frames with an inside, so neither scans a board of a million bricks.
CREATE INDEX brick_inside_idx ON brick (inside) WHERE inside > 0;

-- The arrows of the insides' regions, read for each bake of the thumbnails, likewise apart from
-- the board's own.
CREATE INDEX arrow_inside_idx ON arrow (start_y, start_x) WHERE start_x >= 1073741824.0;
