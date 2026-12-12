// The notes' tools (docs/specs/mcp.md, Key functionality 4 and 5): an agent reads a note's
// Markdown and writes it, whole (write_note) or one passage at a time (edit_note, the way agents
// edit files), saved by revision as the page saves it (notes.rs), so a person typing in it at the
// same time never loses a word: the later save sees the conflict.
//
// A note's ink (docs/specs/ribbon-unified.md) follows its text: each stroke's anchor, the start of
// the line it was drawn on, is carried through the change as the editor carries it (notes/ink.ts:
// CodeMirror's mapPos with the anchor kept after text inserted at it, then the start of its line),
// positions counted in UTF-16 units as the editor counts them.

use rusqlite::Connection;
use serde_json::{Value, json};

use super::journal::record;
use super::{ToolError, ToolResult, integer_arg, page_of, refuse, required_integer, required_text};
use crate::notes::{MAX_NOTE_BYTES, NoteSave, ink_rule, read_note as stored_note, write_note};

// A note page's text, revision and ink, or a refusal for a page that is not a note
fn note_of(connection: &Connection, id: i64) -> Result<(String, String, i64, Value), ToolError> {
    let page = page_of(connection, id)?;

    if page.kind != "note" {
        return refuse(format!(
            "Page {id} (\"{}\") is a whiteboard: use read_whiteboard, draw_diagram or edit_whiteboard.",
            page.title
        ));
    }

    let Some(note) = stored_note(connection, id)? else {
        return refuse(format!("There is no note {id}."));
    };

    Ok((
        page.title,
        note.get("text")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_owned(),
        note.get("revision").and_then(Value::as_i64).unwrap_or(0),
        note.get("ink").cloned().unwrap_or_else(|| json!([])),
    ))
}

/// read_note
///
/// Args:    connection: the reader; args: `{ page }`
/// Returns: the note's title, Markdown, revision (to write it back from) and how many strokes of
///          ink are drawn on it
pub fn read_note(connection: &Connection, args: &Value) -> ToolResult {
    let id = required_integer(args, "page")?;
    let (title, text, revision, ink) = note_of(connection, id)?;

    Ok(json!({
        "page": id,
        "title": title,
        "revision": revision,
        "text": text,
        "inkStrokes": ink.as_array().map_or(0, Vec::len),
    }))
}

/// write_note
///
/// Args:    connection: the writer, in the step's transaction; args: `{ page, text, revision }`
/// Returns: the new revision; refused with the revision as it is now when the note was written
///          since the one given (read it again, then write)
pub fn write_note_tool(connection: &Connection, args: &Value) -> ToolResult {
    let id = required_integer(args, "page")?;
    let text = required_text(args, "text")?;
    let Some(revision) = integer_arg(args, "revision")? else {
        return refuse("revision: missing (read_note gives it; it keeps a person's typing safe)");
    };
    let (title, old, now, ink) = note_of(connection, id)?;

    if now != revision {
        return refuse(format!(
            "Note {id} was written since revision {revision} (it is at {now}): read it again, then write."
        ));
    }

    let (start, old_end, new_end) = changed_span(&old, &text);
    let summary = format!("Wrote the note “{title}”");
    save(
        connection,
        id,
        &old,
        &text,
        &ink,
        now,
        (start, old_end, new_end),
        &summary,
        "write_note",
    )
}

/// edit_note
///
/// Args:    connection: the writer, in the step's transaction; args: `{ page, old_text, new_text,
///          revision? }`
/// Returns: the new revision; refused when the passage is not found exactly once (give more of
///          the text around it), or when the note was written since the revision given
pub fn edit_note(connection: &Connection, args: &Value) -> ToolResult {
    let id = required_integer(args, "page")?;
    let old_text = required_text(args, "old_text")?;
    let new_text = required_text(args, "new_text")?;
    let (title, old, now, ink) = note_of(connection, id)?;

    if let Some(revision) = integer_arg(args, "revision")?
        && revision != now
    {
        return refuse(format!(
            "Note {id} was written since revision {revision} (it is at {now}): read it again."
        ));
    }

    if old_text.is_empty() {
        return refuse(
            "old_text: empty (to add at the end, give the note's last line and repeat it in new_text)",
        );
    }

    let found: Vec<usize> = old.match_indices(&old_text).map(|(at, _)| at).collect();

    match found.len() {
        1 => {}
        0 => {
            return refuse(format!(
                "old_text was not found in note {id}: read_note gives its exact text."
            ));
        }
        times => {
            return refuse(format!(
                "old_text is found {times} times in note {id}: give more of the text around it so it is found once."
            ));
        }
    }

    let at = found[0];
    let text = format!("{}{}{}", &old[..at], new_text, &old[at + old_text.len()..]);
    let start = utf16_len(&old[..at]);
    let span = (
        start,
        start + utf16_len(&old_text),
        start + utf16_len(&new_text),
    );
    let summary = format!("Edited the note “{title}”");

    save(
        connection,
        id,
        &old,
        &text,
        &ink,
        now,
        span,
        &summary,
        "edit_note",
    )
}

// The text saved with its ink carried through the change, the step recorded
#[allow(clippy::too_many_arguments)]
fn save(
    connection: &Connection,
    id: i64,
    old: &str,
    text: &str,
    ink: &Value,
    revision: i64,
    span: (usize, usize, usize),
    summary: &str,
    tool: &str,
) -> ToolResult {
    if text.len() > MAX_NOTE_BYTES {
        return refuse(format!(
            "A note holds {MAX_NOTE_BYTES} bytes at most: split it into several notes."
        ));
    }

    if old == text {
        return Ok(json!({ "page": id, "revision": revision, "changed": false }));
    }

    let carried = carry_ink(ink, text, span);
    let kept = match ink_rule(&carried) {
        Ok(kept) => kept,
        Err(reason) => return refuse(format!("The note's ink could not follow: {reason}")),
    };

    match write_note(connection, id, text, Some(&kept), revision)? {
        NoteSave::Saved(now) => {
            let undo = json!({
                "notes": [{ "page": id, "revision": now, "text": old, "ink": ink }],
            });
            record(connection, tool, Some(id), summary, &undo)?;

            Ok(json!({ "page": id, "revision": now, "changed": true }))
        }
        NoteSave::Stale(_, _, now) => refuse(format!(
            "Note {id} was written meanwhile (it is at revision {now}): read it again, then write."
        )),
        NoteSave::Missing => refuse(format!("There is no note {id}.")),
    }
}

/// utf16_len
///
/// Args:    text
/// Returns: its length in UTF-16 units, the editor's positions
pub fn utf16_len(text: &str) -> usize {
    text.chars().map(char::len_utf16).sum()
}

/// changed_span
///
/// Args:    old, new: a note's text before and after
/// Returns: the one span that changed, in UTF-16 units: where it starts, where it ended in the old
///          text and where it ends in the new (the text before and after it alike in both)
pub fn changed_span(old: &str, new: &str) -> (usize, usize, usize) {
    let old_units: Vec<u16> = old.encode_utf16().collect();
    let new_units: Vec<u16> = new.encode_utf16().collect();
    let prefix = old_units
        .iter()
        .zip(&new_units)
        .take_while(|(a, b)| a == b)
        .count();
    let most = old_units.len().min(new_units.len()) - prefix;
    let suffix = old_units
        .iter()
        .rev()
        .zip(new_units.iter().rev())
        .take(most)
        .take_while(|(a, b)| a == b)
        .count();

    (prefix, old_units.len() - suffix, new_units.len() - suffix)
}

/// carry_ink
///
/// Args:    ink: a note's strokes; text: its new text; span: the change (start, old end, new end)
/// Returns: the strokes, each anchor carried through the change and set to its line's start: a
///          stroke above the change stays, one below moves with its line, and one on a line the
///          change rewrote goes to the line that follows what was written
pub fn carry_ink(ink: &Value, text: &str, span: (usize, usize, usize)) -> Value {
    let (start, old_end, new_end) = span;
    let units: Vec<u16> = text.encode_utf16().collect();
    let line_start = |at: usize| -> usize {
        let at = at.min(units.len());
        units[..at]
            .iter()
            .rposition(|&unit| unit == u16::from(b'\n'))
            .map_or(0, |found| found + 1)
    };
    let strokes: Vec<Value> = ink
        .as_array()
        .into_iter()
        .flatten()
        .map(|stroke| {
            let anchor = stroke.get("anchor").and_then(Value::as_u64).unwrap_or(0) as usize;
            let mapped = if anchor < start {
                anchor
            } else {
                anchor.max(old_end) - old_end + new_end
            };
            let mut stroke = stroke.clone();

            if let Some(record) = stroke.as_object_mut() {
                record.insert("anchor".into(), json!(line_start(mapped)));
            }

            stroke
        })
        .collect();

    json!(strokes)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_changed_span_is_what_differs_between_the_texts() {
        assert_eq!(changed_span("abc\ndef", "abc\nXdef"), (4, 4, 5));
        assert_eq!(changed_span("same", "same"), (4, 4, 4));
        assert_eq!(changed_span("aXa", "aa"), (1, 2, 1));
    }

    #[test]
    fn a_stroke_moves_with_its_line_and_stays_above_a_change() {
        let ink = json!([{ "anchor": 0 }, { "anchor": 4 }]);
        let text = "abc\nnew\ndef";
        // "new\n" inserted at the start of the second line
        let carried = carry_ink(&ink, text, (4, 4, 8));

        assert_eq!(carried[0]["anchor"], json!(0));
        assert_eq!(carried[1]["anchor"], json!(8));
    }

    #[test]
    fn positions_are_counted_in_utf16_units() {
        assert_eq!(utf16_len("é😀"), 3);
    }
}
