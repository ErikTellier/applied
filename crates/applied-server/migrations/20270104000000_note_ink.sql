-- Ink on a note (docs/specs/ribbon-unified.md, items 14 to 19): the strokes drawn over a note's
-- text, kept with its text in its page's row as a JSON list, so a save writes the text and the
-- ink at one revision and a save from an older revision refuses both. Each stroke follows the
-- line it starts on: its anchor is that line's offset in the text.
ALTER TABLE page ADD COLUMN ink TEXT NOT NULL DEFAULT '[]';
