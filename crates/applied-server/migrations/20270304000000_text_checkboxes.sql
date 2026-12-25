-- Checkboxes in the rich texts (docs/specs/one-simple-app.md, item 23): "- [ ] " at a line's start is one from now
-- on. A text written before that has it was drawn as a bullet and brackets, and stays so: its lines are written again
-- with a second space, which is not drawn, by the opening right after (keep_old_brackets, src/text_links.rs), where
-- each change is logged for its chunk to be baked again; the mark is then taken away.
INSERT INTO meta (key, value)
SELECT 'checkbox_lines_to_keep', 1
WHERE EXISTS (SELECT 1 FROM brick WHERE rich = 1 AND (instr(text, '- [ ] ') OR instr(text, '- [x] ')));
