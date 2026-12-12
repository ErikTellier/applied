// A note's text (docs/specs/notes.md): Markdown kept in its page's row, with the revision it is at.
// A save names the revision it was made from; one made from an older text is refused with the text
// as it is now, so a window that missed another's save shows the conflict rather than write over
// it. Each save bumps the notebook's revision, so the notes' cards (their first lines) are read
// again by every window.

use rusqlite::{Connection, OptionalExtension, params};
use serde_json::{Value, json};

use crate::db::DbError;

/// The longest text a note may hold, in bytes.
pub const MAX_NOTE_BYTES: usize = 2 * 1024 * 1024;

/// NoteSave
///
/// Usage:  what a save of a note's text gives: saved at a new revision, refused for an older one
/// (the text and revision as they are now), or no such note.
#[derive(Debug, PartialEq, Eq)]
pub enum NoteSave {
    Saved(i64),
    Stale(String, i64),
    Missing,
}

/// read_note
///
/// Args:    connection; id: a page's
/// Returns: `{ text, revision }` of the note, None when the page is not a note
pub fn read_note(connection: &Connection, id: i64) -> Result<Option<Value>, DbError> {
    Ok(connection
        .query_row(
            "SELECT body, revision FROM page WHERE id = ?1 AND kind = 'note'",
            [id],
            |row| {
                Ok(json!({
                    "text": row.get::<_, String>(0)?,
                    "revision": row.get::<_, i64>(1)?,
                }))
            },
        )
        .optional()?)
}

/// write_note
///
/// Args:    connection; id: a page's; text: its new text; revision: the one it was made from
/// Returns: Saved with the new revision when it was the current one, Stale with the current text
///          and revision otherwise, Missing when the page is not a note
pub fn write_note(
    connection: &Connection,
    id: i64,
    text: &str,
    revision: i64,
) -> Result<NoteSave, DbError> {
    let transaction = connection.unchecked_transaction()?;
    let current: Option<(String, i64)> = transaction
        .query_row(
            "SELECT body, revision FROM page WHERE id = ?1 AND kind = 'note'",
            [id],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()?;
    let Some((body, now)) = current else {
        return Ok(NoteSave::Missing);
    };

    if now != revision {
        return Ok(NoteSave::Stale(body, now));
    }

    // The same text again changes nothing, not even the revision
    if body == text {
        return Ok(NoteSave::Saved(now));
    }

    transaction.execute(
        "UPDATE page SET body = ?2, revision = revision + 1 WHERE id = ?1",
        params![id, text],
    )?;
    transaction.execute("UPDATE board SET notebook_rev = notebook_rev + 1", [])?;
    transaction.commit()?;

    Ok(NoteSave::Saved(now + 1))
}
