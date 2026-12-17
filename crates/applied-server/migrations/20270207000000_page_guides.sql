-- The guides of a page (docs/specs/variables-and-prefabs.md, item 8): lines dragged out of the
-- rulers, which moves and resizes snap to. Each is vertical (axis 0, an x) or horizontal (axis 1, a
-- y), at a place counted from the page's origin, as the inspector's X and Y are. A page made
-- before holds none.
CREATE TABLE page_guide (
  page INTEGER NOT NULL,
  ord  INTEGER NOT NULL CHECK (ord BETWEEN 0 AND 199),
  axis INTEGER NOT NULL CHECK (axis IN (0, 1)),
  at   REAL    NOT NULL CHECK (abs(at) <= 1048576),
  PRIMARY KEY (page, ord)
) WITHOUT ROWID;

-- A page goes with its guides, whatever deletes it (its deletion's answer carries them, so its undo
-- gives them back)
CREATE TRIGGER page_guides_gone AFTER DELETE ON page BEGIN
  DELETE FROM page_guide WHERE page = OLD.id;
END;
