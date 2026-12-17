-- Playing the screens (docs/specs/variables-and-prefabs.md, step 5). A link of an object: on a press
-- (event 0) or with the mouse over it (event 1), an action: go to a screen, open a frame over this
-- one, close it, go back, change a variant, open a page. Its target is a frame's brick for a screen
-- or a frame opened over, a page's id for a page, none for the others; a target deleted leaves the
-- link where it is, broken (play.rs). A screen comes at once, by a fade or by a slide from a side, in
-- `duration` ms. `value` is the variant chosen by "change a variant", whose properties the prefabs
-- name. An object has one link at most for each event.
CREATE TABLE brick_action (
  brick INTEGER NOT NULL,
  event INTEGER NOT NULL CHECK (event IN (0, 1)),
  action TEXT NOT NULL CHECK (action IN ('screen', 'overlay', 'close', 'back', 'variant', 'page')),
  target INTEGER,
  transition TEXT NOT NULL DEFAULT 'instant'
    CHECK (transition IN ('instant', 'fade', 'left', 'right', 'up', 'down')),
  duration INTEGER NOT NULL DEFAULT 200 CHECK (duration BETWEEN 0 AND 5000),
  value TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (brick, event)
) WITHOUT ROWID;

-- The screen a page's Play starts from when none is selected, marked by a flag on it
CREATE TABLE play_start (
  page INTEGER PRIMARY KEY,
  brick INTEGER NOT NULL
);
