// A note's text (docs/specs/notes.md): Markdown kept in its page's row, with the revision it is at,
// and the ink drawn over it (docs/specs/ribbon-unified.md, items 14 to 19), a JSON list of strokes
// kept beside the text. A save names the revision it was made from; one made from an older text
// is refused with the text and ink as they are now, so a window that missed another's save shows
// the conflict rather than write over it. Each save bumps the notebook's revision, so the notes'
// cards (their first lines) are read again by every window.

use applied_contracts::stroke::{from_base64, stroke_rule};
use rusqlite::{Connection, OptionalExtension, params};
use serde_json::{Value, json};

use crate::db::DbError;

/// The longest text a note may hold, in bytes; its ink may be as long again.
pub const MAX_NOTE_BYTES: usize = 2 * 1024 * 1024;

/// The most strokes a note's ink holds.
pub const MAX_NOTE_STROKES: usize = 10_000;

// How far from the column a stroke may lie, and its box's largest side, in CSS pixels
const INK_REACH: f64 = 100_000.0;
const INK_SIDE: f64 = 2_047.0;

/// NoteSave
///
/// Usage:  what a save of a note's text gives: saved at a new revision, refused for an older one
/// (the text, ink and revision as they are now), or no such note.
#[derive(Debug, PartialEq, Eq)]
pub enum NoteSave {
    Saved(i64),
    Stale(String, Value, i64),
    Missing,
}

/// ink_rule
///
/// Args:    ink: a note's strokes as a save carries them
/// Returns: them as JSON text, to keep, or why they are not a note's ink: a list of at most
///          MAX_NOTE_STROKES strokes `{ anchor, x, y, width, height, color, points }`, the anchor
///          an offset in the text, the box in CSS pixels from the column's left and the anchor's
///          line's top, the colour an index of BRICK_COLORS, the points a stroke's (base64)
pub fn ink_rule(ink: &Value) -> Result<String, String> {
    let Some(strokes) = ink.as_array() else {
        return Err("ink: not a list".into());
    };

    if strokes.len() > MAX_NOTE_STROKES {
        return Err(format!("ink: more than {MAX_NOTE_STROKES} strokes"));
    }

    for (index, stroke) in strokes.iter().enumerate() {
        let number = |field: &str, min: f64, max: f64| {
            stroke
                .get(field)
                .and_then(Value::as_f64)
                .filter(|value| value.is_finite() && (min..=max).contains(value))
                .ok_or_else(|| format!("ink[{index}].{field}: not a number from {min} to {max}"))
        };
        let anchor = number("anchor", 0.0, MAX_NOTE_BYTES as f64)?;
        let color = number("color", 0.0, 7.0)?;

        if anchor.fract() != 0.0 || color.fract() != 0.0 {
            return Err(format!("ink[{index}]: anchor and color are integers"));
        }

        number("x", -INK_REACH, INK_REACH)?;
        number("y", -INK_REACH, INK_REACH)?;
        number("width", 0.0, INK_SIDE)?;
        number("height", 0.0, INK_SIDE)?;

        let points = stroke
            .get("points")
            .and_then(Value::as_str)
            .and_then(from_base64)
            .ok_or_else(|| format!("ink[{index}].points: not base64"))?;

        if let Some(why) = stroke_rule(&points) {
            return Err(format!("ink[{index}].points: {why}"));
        }
    }

    let text = ink.to_string();

    if text.len() > MAX_NOTE_BYTES {
        return Err("ink: too long".into());
    }

    Ok(text)
}

// A note's ink as kept, read back: an empty list for one that does not parse
fn ink_of(text: &str) -> Value {
    serde_json::from_str(text).unwrap_or_else(|_| json!([]))
}

/// read_note
///
/// Args:    connection; id: a page's
/// Returns: `{ text, revision, ink }` of the note, None when the page is not a note
pub fn read_note(connection: &Connection, id: i64) -> Result<Option<Value>, DbError> {
    Ok(connection
        .query_row(
            "SELECT body, revision, ink FROM page WHERE id = ?1 AND kind = 'note'",
            [id],
            |row| {
                Ok(json!({
                    "text": row.get::<_, String>(0)?,
                    "revision": row.get::<_, i64>(1)?,
                    "ink": ink_of(&row.get::<_, String>(2)?),
                }))
            },
        )
        .optional()?)
}

/// write_note
///
/// Args:    connection; id: a page's; text: its new text; ink: its new ink as ink_rule kept it,
///          None to keep the ink it has; revision: the one it was made from
/// Returns: Saved with the new revision when it was the current one, Stale with the current text,
///          ink and revision otherwise, Missing when the page is not a note
pub fn write_note(
    connection: &Connection,
    id: i64,
    text: &str,
    ink: Option<&str>,
    revision: i64,
) -> Result<NoteSave, DbError> {
    let transaction = connection.unchecked_transaction()?;
    let current: Option<(String, String, i64)> = transaction
        .query_row(
            "SELECT body, ink, revision FROM page WHERE id = ?1 AND kind = 'note'",
            [id],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
        )
        .optional()?;
    let Some((body, kept, now)) = current else {
        return Ok(NoteSave::Missing);
    };

    if now != revision {
        return Ok(NoteSave::Stale(body, ink_of(&kept), now));
    }

    let ink = ink.unwrap_or(&kept);

    // The same text and ink again change nothing, not even the revision
    if body == text && kept == ink {
        return Ok(NoteSave::Saved(now));
    }

    transaction.execute(
        "UPDATE page SET body = ?2, ink = ?3, revision = revision + 1 WHERE id = ?1",
        params![id, text, ink],
    )?;
    transaction.execute("UPDATE board SET notebook_rev = notebook_rev + 1", [])?;
    transaction.commit()?;

    Ok(NoteSave::Saved(now + 1))
}
