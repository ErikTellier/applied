// A board's title (docs/specs/interface-shell.md, Key functionality 6), checked as
// packages/contracts/src/board.title.ts checks it: trimmed, 1 to MAX_TITLE_LENGTH characters.

use serde_json::Value;

/// The most characters (code points) a title holds.
pub const MAX_TITLE_LENGTH: usize = 100;

/// The name of a project never named (the board's title, docs/specs/notebook.md).
pub const DEFAULT_TITLE: &str = "My notebook";

/// The name of a project's first section.
pub const DEFAULT_SECTION_NAME: &str = "Notes";

/// The title of a page made without one.
pub const DEFAULT_PAGE_TITLE: &str = "Untitled page";

/// The title of a card whose page was deleted (docs/specs/notebook.md, item 4).
pub const DELETED_PAGE_TITLE: &str = "Deleted page";

/// parse_title
///
/// Args:    body: a request's body, `{ title }`
/// Returns: the title trimmed (as String.prototype.trim does, the byte order mark included); the
/// reason it is refused otherwise
pub fn parse_title(body: &Value) -> Result<String, String> {
    let Some(title) = body
        .as_object()
        .and_then(|record| record.get("title"))
        .and_then(Value::as_str)
    else {
        return Err("title: not a string".into());
    };
    let trimmed = title.trim_matches(|c: char| c.is_whitespace() || c == '\u{feff}');

    if trimmed.is_empty() {
        return Err("title: empty".into());
    }

    if trimmed.chars().count() > MAX_TITLE_LENGTH {
        return Err(format!("title: longer than {MAX_TITLE_LENGTH} characters"));
    }

    Ok(trimmed.to_owned())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn trims_and_checks_a_title() {
        assert_eq!(
            parse_title(&json!({ "title": "  Plan  " })),
            Ok("Plan".into())
        );
        assert_eq!(
            parse_title(&json!({ "title": "   " })),
            Err("title: empty".into())
        );
        assert_eq!(parse_title(&json!({})), Err("title: not a string".into()));
        assert!(parse_title(&json!({ "title": "x".repeat(101) })).is_err());
    }
}
