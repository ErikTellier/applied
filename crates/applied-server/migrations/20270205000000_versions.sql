-- The project's versions (docs/specs/variables-and-prefabs.md, step 6): each a copy of the project's
-- file in the folder beside it (`<project>.versions/`), listed here with its name, its day, its size
-- and who saved it, a person or an agent. The list is the project's: going back to a version keeps
-- it, and the copy's own list, as it was then, is never read.
CREATE TABLE project_version (
  id    INTEGER PRIMARY KEY AUTOINCREMENT,
  name  TEXT NOT NULL,
  file  TEXT NOT NULL UNIQUE,
  made  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  size  INTEGER NOT NULL,
  by    TEXT NOT NULL DEFAULT 'person' CHECK (by IN ('person', 'agent'))
);
