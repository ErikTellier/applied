-- The agent journal (docs/specs/mcp.md, Key functionality 8): each write an agent makes, what it
-- did in a line, and what puts it back (JSON), the latest kept (agents/journal.rs keeps 200). An
-- undone step keeps the numbers of the board's changes its undo wrote, so that undoing the step
-- before it does not take them for a person's.
CREATE TABLE agent_step (
  id      INTEGER PRIMARY KEY AUTOINCREMENT,
  at      TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  tool    TEXT    NOT NULL,
  page    INTEGER,
  summary TEXT    NOT NULL,
  undo    TEXT    NOT NULL,
  undone  INTEGER NOT NULL DEFAULT 0 CHECK (undone IN (0, 1)),
  undo_from INTEGER,
  undo_to   INTEGER
);
