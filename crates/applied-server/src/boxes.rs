// The boxes whose text is a number (docs/specs/formulas-for-people.md, items 13 and 47): "12", "1 200",
// "3,5", "12 kg" or "Width = 12" is a value that a formula may read, and nothing of it changes to the eye.
// Its first line may be its title. A box read gets a line, which follows its text as its text follows the
// line when something else changes it: the slider, a value found, an agent.
//
// And what else a formula may read without a name: the values that a section or a frame holds, and a box
// named in a formula by the brick it is.

use applied_contracts::brick::{SHAPE_FRAME, inside_at};
use applied_contracts::rich_text::{LINE_NAME, parse_lines, untoned, write_lines};
use applied_formulas::lex::{BRICK_PIECE, PIECE, piece, piece_at};
use applied_formulas::parse::{Node, Ref};
use applied_formulas::{Formula, Group, Quantity, Titled, Unit};
use rusqlite::{Connection, OptionalExtension, params};
use serde_json::{Value, json};

use crate::blocks::{block_name, free_name, page_of};
use crate::db::DbError;
use crate::lines::{Input, read_input, read_line_text};

// How deep frames in frames are read for what one holds
const DEEPEST: usize = 12;

/// BoxText
///
/// Usage:  a box's text as a value: its title, if it has one, and its number with its unit.
#[derive(Debug, Clone, PartialEq)]
pub struct BoxText {
    pub title: Option<String>,
    pub value: Option<(f64, Option<String>)>,
}

// The title and the content of a box's text
fn parts(text: &str, rich: bool) -> (Option<String>, String) {
    if !rich {
        return (None, text.to_owned());
    }

    let lines = parse_lines(text);
    let titled = lines.first().is_some_and(|line| line.kind == LINE_NAME);
    let content: Vec<String> = lines
        .iter()
        .skip(usize::from(titled))
        .map(|line| untoned(&line.text))
        .collect();

    (
        titled
            .then(|| untoned(&lines[0].text).trim().to_owned())
            .filter(|title| !title.is_empty()),
        content.join("\n"),
    )
}

/// read_box
///
/// Args:    text, rich: a brick's
/// Returns: its title, and its number when its content is one and nothing else
pub fn read_box(text: &str, rich: bool) -> BoxText {
    let (title, content) = parts(text, rich);
    let content = content.trim();
    let number = |text: &str| match read_input(text) {
        Input::Number { value, unit } => Some((value, unit)),
        _ => None,
    };

    // A long text is no number
    if content.chars().count() > 120 {
        return BoxText { title, value: None };
    }

    match read_line_text(content) {
        (Some(name), rest) if title.is_none() => {
            let value = number(&rest);
            BoxText {
                title: value.is_some().then_some(name),
                value,
            }
        }
        _ => BoxText {
            title,
            value: number(content),
        },
    }
}

/// write_box
///
/// Args:    text, rich: a brick's, whose content is a number; value: what it becomes, "13.5 kg"
/// Returns: its text with that in place of its number, its title and its look kept
pub fn write_box(text: &str, rich: bool, value: &str) -> String {
    let put = |line: &str| match line.rfind('=') {
        Some(at) => format!("{}= {value}", &line[..at]),
        None => value.to_owned(),
    };

    if !rich {
        return put(text);
    }

    let mut lines = parse_lines(text);

    if let Some(line) = lines
        .iter_mut()
        .filter(|line| line.kind != LINE_NAME)
        .find(|line| !untoned(&line.text).trim().is_empty())
    {
        line.text = put(&untoned(&line.text));
    }

    write_lines(&lines)
}

/// title_line
///
/// Args:    text, rich: a brick's
/// Returns: the title its first line is, if any
pub fn title_line(text: &str, rich: bool) -> Option<String> {
    parts(text, rich).0
}

/// commas
///
/// Args:    text: what a block or an arrow shows
/// Returns: its numbers with a comma for their point: not a name's, "R1.2"
pub fn commas(text: &str) -> String {
    let chars: Vec<char> = text.chars().collect();
    let mut out = String::with_capacity(text.len());
    // Whether the figures being read are a number's, and not the end of a name
    let mut number = false;

    for (at, &c) in chars.iter().enumerate() {
        let before = at.checked_sub(1).map(|at| chars[at]);

        if c.is_ascii_digit() {
            if !before.is_some_and(|c| c.is_ascii_digit()) {
                number = !before.is_some_and(|c| c.is_alphanumeric() || c == '_' || c == '.');
            }

            out.push(c);
        } else if c == '.'
            && number
            && before.is_some_and(|c| c.is_ascii_digit())
            && chars.get(at + 1).is_some_and(char::is_ascii_digit)
        {
            out.push(',');
        } else {
            out.push(c);
        }
    }

    out
}

// ---------------------------------------------------------------------------------------------
// The line of a box

// A box's text and whether it is rich
fn text_of(connection: &Connection, brick: i64) -> Result<Option<(String, bool)>, DbError> {
    Ok(connection
        .prepare_cached("SELECT text, rich FROM brick WHERE id = ?1")?
        .query_row([brick], |row| Ok((row.get(0)?, row.get(1)?)))
        .optional()?)
}

/// is_plain
///
/// Args:    connection; brick: an id
/// Returns: the line of the box when it is one read as a person wrote it
pub fn plain_line(connection: &Connection, brick: i64) -> Result<Option<i64>, DbError> {
    Ok(connection
        .prepare_cached(
            "SELECT line FROM brick_formula WHERE brick = ?1 AND plain = 1 AND gone IS NULL",
        )?
        .query_row([brick], |row| row.get(0))
        .optional()?)
}

/// titled_as
///
/// Args:    wanted: the title a person gave; name: the name the page had free for it
/// Returns: what the line keeps as its title: nothing when it is its name
pub fn titled_as(wanted: &str, name: &str) -> Value {
    if wanted == name {
        Value::Null
    } else {
        json!(wanted)
    }
}

/// follow
///
/// Args:    connection: in a write transaction; brick: a box read by its text
/// Returns: whether its line changed: its title, its number and its unit as the text now says them; one
///          that is no more a number has none, and what reads it waits
pub fn follow(connection: &Connection, brick: i64) -> Result<bool, DbError> {
    let (Some(line), Some((text, rich)), Some(home)) = (
        plain_line(connection, brick)?,
        text_of(connection, brick)?,
        page_of(connection, brick)?,
    ) else {
        return Ok(false);
    };
    type Row = (String, Option<String>, Option<f64>, Option<String>);
    let Some((name, title, number, unit)): Option<Row> = connection
        .query_row(
            "SELECT name, title, number, unit FROM variable WHERE id = ?1",
            [line],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
        )
        .optional()?
    else {
        return Ok(false);
    };
    let read = read_box(&text, rich);
    let wanted = read.title.unwrap_or_default().replace('/', " ");
    let shown = title.clone().unwrap_or_else(|| name.clone());
    let (now, its_title) = if shown == wanted {
        (name.clone(), title.clone())
    } else if wanted.is_empty() {
        (block_name(connection, home)?, Some(String::new()))
    } else {
        let free = free_name(connection, home, &wanted, line)?;
        let title = (free != wanted).then_some(wanted);
        (free, title)
    };
    let (value, its_unit) = match read.value {
        Some((value, unit)) => (Some(value), unit),
        None => (None, None),
    };

    if (&now, &its_title, value, &its_unit) == (&name, &title, number, &unit) {
        return Ok(false);
    }

    connection.execute(
        "UPDATE variable SET name = ?2, title = ?3, number = ?4, unit = ?5,
                formula = CASE WHEN ?4 IS NULL THEN '' END
         WHERE id = ?1",
        params![line, now, its_title, value, its_unit],
    )?;

    if let Some(value) = value {
        crate::variables::write_followers(connection, line, &json!(value))?;
    }

    Ok(true)
}

/// resolved
///
/// Args:    connection; text: a formula typed, its pieces maybe of boxes that were not lines yet
/// Returns: it with those boxes' lines in their place, nothing else moved
pub fn resolved(connection: &Connection, text: &str) -> Result<String, DbError> {
    if !text.contains(BRICK_PIECE) {
        return Ok(text.to_owned());
    }

    let chars: Vec<char> = text.chars().collect();
    let mut out = String::with_capacity(text.len());
    let mut at = 0;

    while at < chars.len() {
        if let Some((true, brick, shown, end)) = piece_at(&chars, at) {
            let line: Option<i64> = connection
                .prepare_cached("SELECT line FROM brick_formula WHERE brick = ?1 AND gone IS NULL")?
                .query_row([brick], |row| row.get(0))
                .optional()?;

            if let Some(line) = line {
                let shown: String = chars[shown..end - 1].iter().collect();
                out.push_str(&piece(line, &shown));
                at = end;
                continue;
            }
        }

        out.push(chars[at]);
        at += 1;
    }

    debug_assert!(!out.is_empty() || !text.contains(PIECE));
    Ok(out)
}

// ---------------------------------------------------------------------------------------------
// What a section or a frame holds

// Each frame that holds something, one after the other in its index: never the million bricks
const FRAMES: &str = "WITH RECURSIVE holder (id) AS (
      SELECT min(parent) FROM brick WHERE parent IS NOT NULL
      UNION ALL
      SELECT (SELECT min(parent) FROM brick WHERE parent > holder.id) FROM holder
        WHERE holder.id IS NOT NULL
    )
    SELECT brick.id, brick.text, brick.x, brick.y FROM holder JOIN brick ON brick.id = holder.id
    WHERE brick.shape = ?1 AND brick.text <> ''";

/// groups
///
/// Args:    connection
/// Returns: the sections and the frames a function may take whole, with their titles and their pages'
pub fn groups(connection: &Connection) -> Result<Vec<Titled>, DbError> {
    let mut groups: Vec<Titled> = connection
        .prepare_cached(
            "SELECT variable_section.id, variable_section.title, page.title FROM variable_section
             JOIN page ON page.id = variable_section.page WHERE variable_section.title <> ''",
        )?
        .query_map([], |row| {
            Ok(Titled {
                group: Group {
                    frame: false,
                    id: row.get(0)?,
                },
                title: row.get(1)?,
                page: row.get(2)?,
            })
        })?
        .collect::<Result<_, _>>()?;
    let mut statement = connection.prepare_cached(FRAMES)?;
    let mut rows = statement.query([SHAPE_FRAME])?;
    let mut page = connection.prepare_cached("SELECT title FROM page WHERE region = ?1")?;

    while let Some(row) = rows.next()? {
        let text: String = row.get(1)?;
        let page: Option<String> = page
            .query_row([inside_at(row.get(2)?, row.get(3)?)], |row| row.get(0))
            .optional()?;

        if let Some(page) = page {
            groups.push(Titled {
                group: Group {
                    frame: true,
                    id: row.get(0)?,
                },
                title: text.lines().next().unwrap_or("").to_owned(),
                page,
            });
        }
    }

    Ok(groups)
}

/// held
///
/// Args:    connection; group: a section or a frame; except: the line that reads it, which may be in it
/// Returns: its values: its lines that are numbers, and the numbers of its boxes nothing read yet; a frame's
///          in their order on the board, top to bottom then left to right, as `values(Frame)` lists them
///          (docs/specs/plots-and-algebra.md, item 23)
pub fn held(connection: &Connection, group: Group, except: i64) -> Result<Vec<Node>, DbError> {
    let mut nodes = Vec::new();

    if group.frame {
        held_in(connection, group.id, except, DEEPEST, &mut nodes)?;
    } else {
        let mut statement = connection.prepare_cached(
            "SELECT id FROM variable WHERE section = ?1 AND kind = 1 AND id <> ?2 ORDER BY ord, id",
        )?;
        let mut rows = statement.query(params![group.id, except])?;

        while let Some(row) = rows.next()? {
            nodes.push(Node::Ref(Ref::Id(row.get(0)?)));
        }
    }

    Ok(nodes)
}

fn held_in(
    connection: &Connection,
    frame: i64,
    except: i64,
    deep: usize,
    nodes: &mut Vec<Node>,
) -> Result<(), DbError> {
    type Row = (i64, u8, String, bool, Option<i64>, Option<i64>);
    let rows: Vec<Row> = connection
        .prepare_cached(
            "SELECT brick.id, brick.shape, brick.text, brick.rich, brick_formula.line, variable.kind
             FROM brick LEFT JOIN brick_formula ON brick_formula.brick = brick.id AND gone IS NULL
             LEFT JOIN variable ON variable.id = brick_formula.line
             WHERE brick.parent = ?1 ORDER BY brick.y, brick.x, brick.id",
        )?
        .query_map([frame], |row| {
            Ok((
                row.get(0)?,
                row.get(1)?,
                row.get(2)?,
                row.get(3)?,
                row.get(4)?,
                row.get(5)?,
            ))
        })?
        .collect::<Result<_, _>>()?;

    for (brick, shape, text, rich, line, kind) in rows {
        match line {
            Some(line) => {
                if kind == Some(1) && line != except {
                    nodes.push(Node::Ref(Ref::Id(line)));
                }
            }
            None if shape == SHAPE_FRAME => {
                if deep > 0 {
                    held_in(connection, brick, except, deep - 1, nodes)?;
                }
            }
            None => nodes.extend(number_node(&text, rich)),
        }
    }

    Ok(())
}

fn number_node(text: &str, rich: bool) -> Option<Node> {
    let (value, unit) = read_box(text, rich).value?;
    let unit = unit.and_then(|unit| Unit::read(&unit).ok().flatten());

    Some(Node::Number {
        value,
        unit: unit.map(Into::into),
        percent: false,
    })
}

/// quantity_of
///
/// Args:    connection; brick: a box nothing reads yet
/// Returns: its number, when its text is one
pub fn quantity_of(connection: &Connection, brick: i64) -> Result<Option<Quantity>, DbError> {
    Ok(text_of(connection, brick)?
        .and_then(|(text, rich)| read_box(&text, rich).value)
        .and_then(|(value, unit)| {
            Quantity::read(&format!("{value}"), unit.as_deref().unwrap_or("")).ok()
        }))
}

/// frames_read
///
/// Args:    connection
/// Returns: the frames whose values some formula takes together: what is put in one, changed there or taken
///          out changes a result
pub fn frames_read(connection: &Connection) -> Result<Vec<i64>, DbError> {
    let formulas: Vec<String> = connection
        .prepare_cached("SELECT formula FROM variable WHERE formula LIKE '%{f%'")?
        .query_map([], |row| row.get(0))?
        .collect::<Result<_, _>>()?;
    let mut frames: Vec<i64> = formulas
        .iter()
        .filter_map(|formula| Formula::read(formula).ok())
        .flat_map(|formula| formula.groups())
        .filter(|group| group.frame)
        .map(|group| group.id)
        .collect();
    frames.sort_unstable();
    frames.dedup();

    Ok(frames)
}

/// The numbers' sign: whether blocks and arrows write a comma.
pub fn comma(connection: &Connection) -> Result<bool, DbError> {
    Ok(connection
        .prepare_cached("SELECT comma FROM board WHERE id = 1")?
        .query_row([], |row| row.get(0))
        .optional()?
        .unwrap_or(false))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_text_that_is_a_number_is_a_value() {
        let read = |text: &str| read_box(text, false);
        let value = |value: f64, unit: &str| Some((value, (!unit.is_empty()).then(|| unit.into())));

        for (text, found) in [
            ("12", value(12.0, "")),
            ("1 200", value(1200.0, "")),
            ("3,5", value(3.5, "")),
            ("12 kg", value(12.0, "kg")),
            (" 12 \n", value(12.0, "")),
            ("12 boxes", None),
            ("Width", None),
            ("", None),
            ("= 12", None),
            ("12\n13", None),
            ("#123456", None),
        ] {
            assert_eq!(read(text).value, found, "{text}");
        }

        let width = read("Width = 12 mm");
        assert_eq!(width.title.as_deref(), Some("Width"));
        assert_eq!(width.value, value(12.0, "mm"));
        assert_eq!(read("Width = wide").title, None);

        let titled = read_box("\u{E001}Width\n12", true);
        assert_eq!(titled.title.as_deref(), Some("Width"));
        assert_eq!(titled.value, value(12.0, ""));
    }

    #[test]
    fn a_number_is_written_where_it_was() {
        assert_eq!(write_box("12 kg", false, "13 kg"), "13 kg");
        assert_eq!(write_box("Width = 12", false, "13"), "Width = 13");
        assert_eq!(
            write_box("\u{E001}Width\n12", true, "13,5"),
            "\u{E001}Width\n13,5"
        );
    }

    #[test]
    fn numbers_take_a_comma_and_names_none() {
        assert_eq!(
            commas("= 2.5 * R1.2 + max(0.5; 3) = 12.25 mm"),
            "= 2,5 * R1.2 + max(0,5; 3) = 12,25 mm"
        );
        assert_eq!(commas("Arm.L2 1.2.3."), "Arm.L2 1,2.3.");
    }
}
