// The board's own colours (docs/specs/free-values.md): the custom colours its bricks use, ids 8 to
// 254 in the `colour` table, a plain colour held once; a colour variable's is a row of its own,
// `named`, never given for a hex (docs/specs/variables-and-prefabs.md). A change may name a colour by its hex, as agents
// do; it is found or added here before the batch is checked, so the contracts see only ids. The
// page registers a colour the same way before it paints with it, so its own copy of the bricks
// holds the id the server keeps.

use applied_contracts::brick::{
    FIRST_BOARD_COLOR, MAX_BOARD_COLORS, MAX_PAINT, Paints, hex_of, parse_hex,
};
use applied_contracts::style_more::parse_style;
use rusqlite::{Connection, OptionalExtension, TransactionBehavior, params};
use serde_json::{Value, json};

use crate::changes::BatchError;
use crate::db::DbError;

/// board_colours
///
/// Args:    connection
/// Returns: the board's own colours, (id, 0xRRGGBBAA), by id
pub fn board_colours(connection: &Connection) -> Result<Vec<(u8, u32)>, DbError> {
    let mut statement = connection.prepare_cached("SELECT id, rgba FROM colour ORDER BY id")?;
    let colours = statement
        .query_map([], |row| Ok((row.get::<_, u8>(0)?, row.get::<_, u32>(1)?)))?
        .collect::<Result<_, _>>()?;

    Ok(colours)
}

/// board_paints
///
/// Args:    connection
/// Returns: the paints of the board's bricks: the theme's and the board's own colours
/// Purpose: the colours the preview and the thumbnails paint with.
pub fn board_paints(connection: &Connection) -> Result<Paints, DbError> {
    Ok(Paints::new(&board_colours(connection)?))
}

/// colours_json
///
/// Args:    connection
/// Returns: the board's own colours as its description gives them: `[{ "id", "rgba": "#…" }]`
pub fn colours_json(connection: &Connection) -> Result<Value, DbError> {
    Ok(Value::Array(
        board_colours(connection)?
            .into_iter()
            .map(|(id, rgba)| json!({ "id": id, "rgba": hex_of(rgba) }))
            .collect(),
    ))
}

/// colour_id
///
/// Args:    connection: in a write transaction; rgba: a colour, 0xRRGGBBAA
/// Returns: its id on the board: the theme's index when it is one of the theme's `theme` colours
/// (fills or lines, as the field says), else the board's id for it, added when it is new; a
/// BatchError (400) when the board holds MAX_BOARD_COLORS already
pub fn colour_id(connection: &Connection, rgba: u32, theme: &[u32]) -> Result<u8, DbError> {
    if rgba & 0xff == 0xff
        && let Some(index) = theme.iter().position(|&rgb| rgb == rgba >> 8)
    {
        return Ok(index as u8);
    }

    if let Some(id) = connection
        .query_row(
            "SELECT id FROM colour WHERE rgba = ?1 AND named = 0",
            [rgba],
            |row| row.get::<_, u8>(0),
        )
        .optional()?
    {
        return Ok(id);
    }

    // The first id free, so ids freed by a compaction are used again; a board that holds them all
    // frees those nothing uses first (docs/specs/variables-and-prefabs.md: the variables share the
    // board's colours)
    let mut free = first_free(connection)?;

    if free.is_none() && free_unused(connection)? > 0 {
        free = first_free(connection)?;
    }

    let Some(id) = free else {
        return Err(Box::new(BatchError {
            status: 400,
            message: format!("This board holds {MAX_BOARD_COLORS} colours: use one of them."),
        }));
    };
    connection.execute(
        "INSERT INTO colour (id, rgba) VALUES (?1, ?2)",
        params![id, rgba],
    )?;

    Ok(id)
}

// The first id no colour holds
fn first_free(connection: &Connection) -> Result<Option<u8>, DbError> {
    let taken: std::collections::HashSet<u8> = board_colours(connection)?
        .into_iter()
        .map(|(id, _)| id)
        .collect();

    Ok((FIRST_BOARD_COLOR..=MAX_PAINT).find(|id| !taken.contains(id)))
}

/// used_paints
///
/// Args:    connection
/// Returns: every board colour's id a brick or an arrow paints with: fills, colours, borders, and
///          the fills and effects of the looks past the columns
pub fn used_paints(connection: &Connection) -> Result<std::collections::HashSet<u8>, DbError> {
    let mut used = std::collections::HashSet::new();
    let mut ids = connection.prepare(
        "SELECT fill FROM brick WHERE fill >= 8 UNION SELECT color FROM brick WHERE color >= 8
         UNION SELECT stroke_color FROM brick WHERE stroke_color >= 8
         UNION SELECT color FROM arrow WHERE color >= 8",
    )?;

    for id in ids.query_map([], |row| row.get::<_, i64>(0))? {
        used.insert(u8::try_from(id?).unwrap_or(0));
    }

    let mut styles = connection.prepare("SELECT style_more FROM brick WHERE style_more <> ''")?;

    for style in styles.query_map([], |row| row.get::<_, String>(0))? {
        used.extend(parse_style(&style?).paints());
    }

    Ok(used)
}

/// free_unused
///
/// Args:    connection: in a write transaction
/// Returns: how many of the board's plain colours were freed: those no brick nor arrow paints
///          with; a variable's colour is kept, used or not
pub fn free_unused(connection: &Connection) -> Result<usize, DbError> {
    let used = used_paints(connection)?;
    let mut freed = 0;

    for (id, _) in board_colours(connection)? {
        if !used.contains(&id) {
            freed += connection.execute("DELETE FROM colour WHERE id = ?1 AND named = 0", [id])?;
        }
    }

    Ok(freed)
}

/// register_colour
///
/// Args:    connection; hex: a colour as `#RRGGBB` or `#RRGGBBAA`
/// Returns: its id on the board and the colour as stored, in one write transaction; a BatchError
/// (400) when it is not a colour or the board is full
/// Purpose: POST /v1/board/colours: the page has a colour numbered before it paints with it.
pub fn register_colour(connection: &mut Connection, hex: &str) -> Result<(u8, u32), DbError> {
    let Some(rgba) = parse_hex(hex) else {
        return Err(Box::new(BatchError {
            status: 400,
            message: format!("Not a colour: {hex}."),
        }));
    };
    let transaction = connection.transaction_with_behavior(TransactionBehavior::Immediate)?;
    // A custom colour is the board's even when it equals a theme's: the page asks for an id to
    // paint any field with
    let id = colour_id(&transaction, rgba, &[])?;
    transaction.commit()?;

    Ok((id, rgba))
}

/// names_colours
///
/// Args:    body: a batch of changes, as received
/// Returns: whether one of its `fill`, `color` or `strokeColor` is a hex or one of the board's own ids, or
/// its `styleMore` holds such an id (docs/specs/inspector-looks.md): only then is the writer taken to resolve them, so a batch in the theme's colours costs nothing more
pub fn names_colours(body: &Value) -> bool {
    let Some(changes) = body.get("changes").and_then(Value::as_array) else {
        return false;
    };

    changes.iter().any(|change| {
        ["brick", "fields"].iter().any(|record| {
            change.get(record).is_some_and(|fields| {
                ["fill", "color", "strokeColor"].iter().any(|name| {
                    fields.get(name).is_some_and(|value| {
                        value.is_string()
                            || value
                                .as_u64()
                                .is_some_and(|id| id >= u64::from(FIRST_BOARD_COLOR))
                    })
                }) || style_paints(fields.get("styleMore").and_then(Value::as_str))
                    .next()
                    .is_some()
            })
        })
    })
}

/// resolve_colours
///
/// Args:    connection; body: a batch of changes, as received
/// Returns: nothing; every `fill`, `color` or `strokeColor` given as a hex replaced by its id (added to the board
/// when new), every id checked to be the theme's or the board's; a BatchError (400) naming the
/// field when one is not
/// Purpose: agents and the page may name a colour by its hex (docs/specs/free-values.md); the
/// contracts then check ids only.
pub fn resolve_colours(connection: &mut Connection, body: &mut Value) -> Result<(), DbError> {
    let transaction = connection.transaction_with_behavior(TransactionBehavior::Immediate)?;
    resolve_colours_in(&transaction, body)?;
    transaction.commit()?;

    Ok(())
}

/// resolve_colours_in
///
/// Args:    connection: in a transaction of the caller's (an agent's step); body: as
///          resolve_colours takes it
/// Returns: as resolve_colours, the colours numbered in that transaction
pub fn resolve_colours_in(connection: &Connection, body: &mut Value) -> Result<(), DbError> {
    let Some(changes) = body.get_mut("changes").and_then(Value::as_array_mut) else {
        return Ok(());
    };

    for (i, change) in changes.iter_mut().enumerate() {
        for record in ["brick", "fields"] {
            let Some(fields) = change.get_mut(record).and_then(Value::as_object_mut) else {
                continue;
            };

            for (name, theme) in [
                ("fill", &applied_contracts::brick::BRICK_FILLS[..]),
                ("color", &applied_contracts::brick::BRICK_COLORS[..]),
                // A border's own colour, null for none, which passes (docs/specs/stroke-colour.md)
                ("strokeColor", &applied_contracts::brick::BRICK_COLORS[..]),
            ] {
                let Some(value) = fields.get_mut(name) else {
                    continue;
                };
                let at = format!("{i}.{record}.{name}");

                if let Some(text) = value.as_str() {
                    let Some(rgba) = parse_hex(text) else {
                        return Err(refused(&at, "not a colour"));
                    };

                    *value = json!(colour_id(connection, rgba, theme)?);
                } else if let Some(id) = value.as_u64()
                    && id >= u64::from(FIRST_BOARD_COLOR)
                    && id <= u64::from(MAX_PAINT)
                    && !is_known(connection, id)?
                {
                    return Err(refused(&at, "not one of the board's colours"));
                }
            }

            // A look past the columns names its colours by their ids, numbered beforehand
            let style = fields.get("styleMore").and_then(Value::as_str);

            for id in style_paints(style) {
                if !is_known(connection, id)? {
                    let at = format!("{i}.{record}.styleMore");
                    return Err(refused(&at, "not one of the board's colours"));
                }
            }
        }
    }

    Ok(())
}

// The board's own colours that a brick's look past its columns holds (style_more.rs), none for the
// theme's nor for a text the contracts will refuse
fn style_paints(style: Option<&str>) -> impl Iterator<Item = u64> + use<> {
    style
        .map_or_else(Vec::new, |text| parse_style(text).paints())
        .into_iter()
        .filter(|&id| id >= FIRST_BOARD_COLOR)
        .map(u64::from)
}

// Whether the board has numbered a colour so
fn is_known(connection: &Connection, id: u64) -> Result<bool, DbError> {
    // SQLite's integers are signed and rusqlite no longer binds a u64: an id past them is no
    // colour the board numbered
    let Ok(id) = i64::try_from(id) else {
        return Ok(false);
    };

    Ok(connection
        .query_row("SELECT 1 FROM colour WHERE id = ?1", [id], |_| Ok(()))
        .optional()?
        .is_some())
}

// A batch refused for one of its colours, named as the contracts name a field
fn refused(at: &str, why: &str) -> DbError {
    Box::new(BatchError {
        status: 400,
        message: format!("{at}: {why}"),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use applied_contracts::brick::BRICK_FILLS;

    fn board() -> Connection {
        let connection = Connection::open_in_memory().unwrap();
        connection
            .execute_batch(
                "CREATE TABLE colour (id INTEGER PRIMARY KEY CHECK (id BETWEEN 8 AND 254),
                 rgba INTEGER NOT NULL, named INTEGER NOT NULL DEFAULT 0);
                 CREATE UNIQUE INDEX colour_plain_idx ON colour (rgba) WHERE named = 0;
                 CREATE TABLE brick (fill INTEGER, color INTEGER, stroke_color INTEGER,
                   style_more TEXT NOT NULL DEFAULT '');
                 CREATE TABLE arrow (color INTEGER)",
            )
            .unwrap();
        connection
    }

    #[test]
    fn numbers_a_colour_once_and_keeps_the_themes_by_index() {
        let mut connection = board();

        assert_eq!(
            register_colour(&mut connection, "#0B5FFF").unwrap(),
            (8, 0x0b5f_ffff)
        );
        assert_eq!(register_colour(&mut connection, "#0b5fff").unwrap().0, 8);
        assert_eq!(register_colour(&mut connection, "#0B5FFF80").unwrap().0, 9);
        assert_eq!(
            colour_id(&connection, (BRICK_FILLS[2] << 8) | 0xff, &BRICK_FILLS).unwrap(),
            2
        );
        assert!(register_colour(&mut connection, "blue").is_err());
    }

    #[test]
    fn resolves_hexes_and_refuses_an_unknown_id() {
        let mut connection = board();
        let mut body = json!({ "changes": [
            { "op": "update", "id": 1, "fields": { "fill": "#0B5FFF", "color": 2 } },
            { "op": "update", "kind": "arrow", "id": 2, "fields": { "color": "#3366D6" } },
        ] });
        resolve_colours(&mut connection, &mut body).unwrap();
        assert_eq!(body["changes"][0]["fields"]["fill"], json!(8));
        assert_eq!(body["changes"][1]["fields"]["color"], json!(2));

        let mut unknown =
            json!({ "changes": [{ "op": "update", "id": 1, "fields": { "fill": 9 } }] });
        let error = resolve_colours(&mut connection, &mut unknown).unwrap_err();
        assert_eq!(
            error.to_string(),
            "0.fields.fill: not one of the board's colours"
        );

        // A border's own colour is resolved as a line's; null gives it back to the brick's
        let mut border = json!({ "changes": [
            { "op": "update", "id": 1, "fields": { "strokeColor": "#3366D6" } },
            { "op": "update", "id": 2, "fields": { "strokeColor": "#0B5FFF" } },
            { "op": "update", "id": 3, "fields": { "strokeColor": null } },
        ] });
        assert!(names_colours(&border));
        resolve_colours(&mut connection, &mut border).unwrap();
        assert_eq!(border["changes"][0]["fields"]["strokeColor"], json!(2));
        assert_eq!(border["changes"][1]["fields"]["strokeColor"], json!(8));
        assert_eq!(border["changes"][2]["fields"]["strokeColor"], Value::Null);

        // An arrow takes the board's colours as a brick does
        let mut arrow = json!({ "changes": [
            { "op": "update", "kind": "arrow", "id": 2, "fields": { "color": "#0B5FFF" } },
        ] });
        resolve_colours(&mut connection, &mut arrow).unwrap();
        assert_eq!(arrow["changes"][0]["fields"]["color"], json!(8));
    }

    #[test]
    fn refuses_a_colour_past_the_boards_last() {
        let mut connection = board();

        for k in 0..MAX_BOARD_COLORS as u32 {
            let (id, _) =
                register_colour(&mut connection, &format!("#{:06X}", 0x10_0000 + k)).unwrap();
            connection
                .execute("INSERT INTO brick (fill, color) VALUES (?1, 0)", [id])
                .unwrap();
        }

        let error = register_colour(&mut connection, "#ABCDEF").unwrap_err();
        assert_eq!(
            error.to_string(),
            "This board holds 247 colours: use one of them."
        );
        assert_eq!(register_colour(&mut connection, "#100000").unwrap().0, 8);

        // A colour nothing paints with any more is freed for the next
        connection
            .execute("DELETE FROM brick WHERE fill = 9", [])
            .unwrap();
        assert_eq!(register_colour(&mut connection, "#ABCDEF").unwrap().0, 9);
    }
}
