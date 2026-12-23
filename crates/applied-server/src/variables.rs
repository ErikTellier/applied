// The project's variables (docs/specs/variables-and-prefabs.md, step 2): values with a name that
// bricks point to, a colour, a number or a text style, the project's and not a page's.
//
// A colour variable is an entry of the board's colours (colours.rs), marked `named`: a brick holds
// its id as it holds any colour's, so changing it writes the colour's row alone, never a brick nor a
// chunk, and every page draws it at its next frame once it reads the description. Its dark value is
// the variable's, drawn on a page set to Dark. A number or a text style is written on the bricks
// that follow it, the link kept beside in `brick_link`: a change of the variable goes to those
// bricks in one batch, each logged as any change so that open pages and the chunks take it. A link
// holds while its brick holds the variable's value: a batch that gives the field another value
// cuts it (`cut_differing`).
//
// The pages' own colours and text styles (docs/specs/page-settings.md) are variables too, named in
// a group of the page's title and marked with their page: what is drawn on the page in exactly one
// of those colours or styles is linked to it once, at the first start (`from_page_lists`), drawing
// the same pixels.
//
// The colours used on a page are counted here too, for the inspector's "Colours" section: by the
// bricks' and arrows' own columns and their looks past them. A plain colour changed on a whole page
// is written on its bricks in one step (`recolour_page`), its row alone when no other page paints
// with it.

use std::collections::{BTreeMap, HashMap, HashSet};
use std::io::Read;
use std::sync::atomic::{AtomicUsize, Ordering};

use applied_contracts::brick::{
    BRICK_COLORS, BRICK_FILLS, FIRST_BOARD_COLOR, MAX_BRICK_SIDE, MAX_FONT, SHAPE_FRAME,
    SHAPE_ICON, SHAPE_IMAGE, SHAPE_STROKE, border_halves, border_of_width, hex_of, parse_hex,
    text_of_size, text_size_code, text_units,
};
use applied_contracts::chunk::chunk_paints;
use applied_contracts::layout::{
    LAYOUT_NONE, MAX_FREE_SPACING, layout_gap, layout_padding, pack_layout, unpack_layout,
};
use applied_contracts::look::{PILL_RADIUS, frame_radius, free_look_of, pack_free_look};
use applied_contracts::style_more::{EffectKind, FillKind, StyleMore, format_style, parse_style};
use applied_formulas::plot::Sight;
use flate2::read::GzDecoder;
use rusqlite::{Connection, OptionalExtension, params};
use serde_json::{Value, json};

use crate::changes::{BatchError, log_as_it_is};
use crate::db::DbError;

/// A link as written or read: the brick, its field and the variable, None for no link
pub type Link = (i64, String, Option<i64>);

/// A page's own lists, as its settings give them: its colours, then its text styles
pub type PageLists = (Vec<Value>, Vec<Value>);

/// The kinds of a variable, as stored.
pub const KIND_COLOUR: i64 = 0;
pub const KIND_NUMBER: i64 = 1;
pub const KIND_STYLE: i64 = 2;
pub use crate::lines::KIND_TEST;

/// The most variables a project holds, and the longest name.
pub const MAX_VARIABLES: usize = 20_000;
pub const MAX_NAME: usize = 161;
/// The longest note.
pub const MAX_NOTE: usize = 200;

/// The fields a number variable may be linked to, as the inspector names them.
pub const NUMBER_FIELDS: [&str; 7] = [
    "width",
    "height",
    "corners",
    "gap",
    "padding",
    "borderWidth",
    "textSize",
];

/// The field a text style is linked to.
pub const STYLE_FIELD: &str = "textStyle";

// A brick's region, in the words of layers.rs (the board itself 0, else an inside's)
const REGION: &str = "(CASE WHEN x < 1073741824.0 OR y < 1073741824.0 THEN 0
        ELSE CAST((y - 1073741824.0) / 1048576.0 AS INTEGER) * 1024
           + CAST((x - 1073741824.0) / 1048576.0 AS INTEGER) + 1 END)";
const ARROW_REGION: &str = "(CASE WHEN start_x < 1073741824.0 OR start_y < 1073741824.0 THEN 0
        ELSE CAST((start_y - 1073741824.0) / 1048576.0 AS INTEGER) * 1024
           + CAST((start_x - 1073741824.0) / 1048576.0 AS INTEGER) + 1 END)";

// A chunk's, as its bricks': an inside's region is 2^20 a side, 32 chunks of 32 768
const CHUNK_REGION: &str = "(CASE WHEN cx < 32768 OR cy < 32768 THEN 0
        ELSE (cy - 32768) / 32 * 1024 + (cx - 32768) / 32 + 1 END)";

// The bricks without a text a style applies to (text-style-edits.ts)
const WITHOUT_TEXT: [u8; 4] = [SHAPE_FRAME, SHAPE_ICON, SHAPE_IMAGE, SHAPE_STROKE];

// A number held as the bricks hold it: closer than this is the same
const SAME_NUMBER: f64 = 0.01;

/// TextStyle
///
/// Usage:  a text style variable's values: the brick's font (family and weight), the size in units
/// and the line height (0 for the default, else percent).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct TextStyle {
    pub font: u8,
    pub size: f64,
    pub line_height: u8,
}

impl TextStyle {
    fn json(self) -> Value {
        json!({ "font": self.font, "size": self.size, "lineHeight": self.line_height })
    }

    fn parse(value: &Value) -> Result<Self, String> {
        let number = |key: &str| value.get(key).and_then(Value::as_f64);
        let font = number("font").unwrap_or(0.0);
        let size = number("size").ok_or("size: not a number")?;
        let line_height = number("lineHeight").unwrap_or(0.0);

        if !(0.0..=f64::from(MAX_FONT)).contains(&font) || font.fract() != 0.0 {
            return Err("font: not a font".into());
        }

        if !(8.0..=512.0).contains(&size) {
            return Err("size: from 8 to 512".into());
        }

        if line_height != 0.0 && !(100.0..=200.0).contains(&line_height) {
            return Err("lineHeight: 0, or from 100 to 200".into());
        }

        Ok(Self {
            font: font as u8,
            size: size.round(),
            line_height: line_height as u8,
        })
    }
}

/// Variable
///
/// Usage:  a variable as stored: its value is the colour's id and value, the number or the style,
/// as its kind says.
#[derive(Clone, Debug, PartialEq)]
pub struct Variable {
    pub id: i64,
    pub name: String,
    pub kind: i64,
    pub colour: Option<u8>,
    pub rgba: Option<u32>,
    pub dark: Option<u32>,
    pub number: Option<f64>,
    pub style: Option<TextStyle>,
    pub ord: i64,
    pub page: Option<i64>,
    /// Its variables page and its section there (docs/specs/variables-pages.md)
    pub home: Option<i64>,
    pub section: Option<i64>,
    /// A number's or a test's formula as stored, with ids; a number's unit (given, or chosen for a
    /// formula's result); its note
    pub formula: Option<String>,
    pub unit: Option<String>,
    pub note: Option<String>,
    /// What a value given may be off by, as typed: "2 %", "0.1 mm"
    pub tolerance: Option<String>,
    /// The unit a formula's result was last in, as `number` holds it
    pub result_unit: Option<String>,
    /// The calculation's line a copy's follows, what it is there, the arrows that carry its value and
    /// whether each may have its own (docs/specs/formulas.md, step 4)
    pub source: Option<i64>,
    pub part: Option<i64>,
    pub given: i64,
    pub per_arrow: bool,
    /// What it is shown as when that is not its name, "" for a box without a title; and whether its formula
    /// is calculated without units (docs/specs/formulas-for-people.md, step 2)
    pub title: Option<String>,
    pub loose: bool,
    /// Whether its formula is only written, without a value (step 4 of the same)
    pub written: bool,
    /// What its plot was zoomed or panned to (docs/specs/plots-and-algebra.md, item 14)
    pub view: Option<Sight>,
    /// How its result is shown when it is known exactly: 0 both ways, 1 exact, 2 as a number (item 26 of the same)
    pub form: i64,
}

/// What a request calls the ways of showing a result, by their numbers.
const FORMS: [&str; 3] = ["both", "exact", "decimal"];

// The `form` an entry gives, None when it says nothing; null is both
fn form_of(entry: &Value) -> Result<Option<i64>, String> {
    match entry.get("form") {
        None => Ok(None),
        Some(Value::Null) => Ok(Some(0)),
        Some(form) => FORMS
            .iter()
            .position(|one| form.as_str() == Some(one))
            .map(|at| Some(at as i64))
            .ok_or_else(|| "form: exact, decimal or both".to_owned()),
    }
}

const VARIABLE_COLUMNS: &str = "variable.id, variable.name, variable.kind, variable.colour,
    colour.rgba, variable.dark, variable.number, variable.style, variable.ord, variable.page,
    variable.home, variable.section, variable.formula, variable.unit, variable.note,
    variable.tolerance, variable.result_unit, variable.source, variable.part, variable.given,
    variable.per_arrow, variable.title, variable.loose, variable.written, variable.view,
    variable.form";

fn variable_of(row: &rusqlite::Row) -> rusqlite::Result<Variable> {
    let style: Option<String> = row.get(7)?;

    Ok(Variable {
        id: row.get(0)?,
        name: row.get(1)?,
        kind: row.get(2)?,
        colour: row.get(3)?,
        rgba: row.get(4)?,
        dark: row.get(5)?,
        number: row.get(6)?,
        style: style
            .and_then(|text| serde_json::from_str::<Value>(&text).ok())
            .and_then(|value| TextStyle::parse(&value).ok()),
        ord: row.get(8)?,
        page: row.get(9)?,
        home: row.get(10)?,
        section: row.get(11)?,
        // An empty one is a value to fill
        formula: row
            .get::<_, Option<String>>(12)?
            .filter(|formula| !formula.is_empty()),
        unit: row.get(13)?,
        note: row.get(14)?,
        tolerance: row.get(15)?,
        result_unit: row.get(16)?,
        source: row.get(17)?,
        part: row.get(18)?,
        given: row.get(19)?,
        per_arrow: row.get(20)?,
        title: row.get(21)?,
        loose: row.get(22)?,
        written: row.get(23)?,
        view: row
            .get::<_, Option<String>>(24)?
            .and_then(|text| read_view(&text)),
        form: row.get(25)?,
    })
}

impl Variable {
    /// How its result is shown, by its name in a request.
    pub fn form_name(&self) -> &'static str {
        FORMS[usize::try_from(self.form).unwrap_or(0).min(2)]
    }

    /// json
    ///
    /// Returns: the variable as the description and the agents give it: its id, name, kind
    /// ("colour", "number" or "textStyle"), value (a hex, a number or a style), the colour's id
    /// and its dark value for a colour
    pub fn json(&self) -> Value {
        let mut value = json!({
            "id": self.id,
            "name": self.name,
            "kind": kind_name(self.kind),
            "ord": self.ord,
        });

        match self.kind {
            KIND_COLOUR => {
                value["colour"] = json!(self.colour);
                value["value"] = json!(hex_of(self.rgba.unwrap_or(0xff)));
                value["dark"] = self.dark.map_or(Value::Null, |dark| json!(hex_of(dark)));
            }
            KIND_NUMBER if self.empty() => value["value"] = Value::Null,
            KIND_NUMBER => value["value"] = json!(self.number.unwrap_or(0.0)),
            KIND_TEST => value["value"] = Value::Null,
            _ => value["value"] = self.style.map_or(Value::Null, TextStyle::json),
        }

        if let Some(page) = self.page {
            value["page"] = json!(page);
        }

        let (_, line) = crate::lines::split_name(&self.name);
        value["line"] = json!(line);
        value["home"] = json!(self.home);
        value["section"] = json!(self.section);

        if let Some(unit) = &self.unit {
            value["unit"] = json!(unit);
        }

        if let Some(note) = &self.note {
            value["note"] = json!(note);
        }

        if let Some(tolerance) = &self.tolerance {
            value["tolerance"] = json!(tolerance);
        }

        if let Some(source) = self.source {
            value["source"] = json!(source);
        }

        if let Some(part) = self.part {
            value["part"] = json!(crate::calculations::part_name(part));
        }

        if let Some(given) = crate::calculations::given_name(self.given) {
            value["given"] = json!(given);
        }

        if self.per_arrow {
            value["perArrow"] = json!(true);
        }

        if let Some(title) = &self.title {
            value["title"] = json!(title);
        }

        if self.loose {
            value["loose"] = json!(true);
        }

        if self.written {
            value["written"] = json!(true);
        }

        if let Some(view) = &self.view {
            value["view"] = json!(view.ends());
        }

        if self.form != 0 {
            value["form"] = json!(self.form_name());
        }

        if self.empty() {
            value["empty"] = json!(true);
        }

        value
    }

    /// json_with
    ///
    /// Args:    engine: the project's lines calculated
    /// Returns: as `json`, with a number's or a test's `formula` written with names from its place,
    ///          its `result` (crate::lines::Engine::outcome_json) and its `input`, what its cell of
    ///          "Value or formula" shows to be changed: "10 nF", "= (Vs - Vf) / If", "#FF6B3D"
    pub fn json_with(&self, engine: &crate::lines::Engine) -> Value {
        let mut value = self.json();

        if self.kind == KIND_NUMBER || self.kind == KIND_TEST {
            value["result"] = engine.result(self.id);
        }

        // The lines its formula reads, for the inspector's "Depends on" and "Used by"
        if self.formula.is_some() {
            value["reads"] = json!(engine.reads(self.id));
        }

        let input = match (self.kind, &self.formula) {
            (KIND_NUMBER | KIND_TEST, Some(_)) => {
                let shown = engine.formula_text(self.id).unwrap_or_default();
                value["formula"] = json!(shown);

                // As its field shows it, where that is not the same
                if let Some(typed) = engine.typed_text(self.id).filter(|typed| *typed != shown) {
                    value["typed"] = json!(format!("= {typed}"));
                }

                format!("= {shown}")
            }
            (KIND_NUMBER, None) if self.empty() => String::new(),
            (KIND_NUMBER, None) => {
                let number = self.number.unwrap_or(0.0);
                match &self.unit {
                    Some(unit) => format!("{number} {unit}"),
                    None => format!("{number}"),
                }
            }
            // Light and dark when they differ, as they are typed back
            (KIND_COLOUR, _) => match self.dark {
                Some(dark) if Some(dark) != self.rgba => {
                    format!("{} / {}", hex_of(self.rgba.unwrap_or(0xff)), hex_of(dark))
                }
                _ => hex_of(self.rgba.unwrap_or(0xff)),
            },
            _ => String::new(),
        };
        value["input"] = json!(input);

        value
    }

    /// Whether it is a value nobody has filled yet.
    pub fn empty(&self) -> bool {
        self.kind == KIND_NUMBER && self.formula.is_none() && self.number.is_none()
    }

    /// The number in millimetres, when it is a length.
    pub fn millimetres(&self) -> Option<f64> {
        let unit = match self.formula {
            Some(_) => self.result_unit.as_deref(),
            None => self.unit.as_deref(),
        }
        .filter(|unit| !unit.is_empty())?;
        let quantity = applied_formulas::Quantity::read(&format!("{}", self.number?), unit).ok()?;
        let millimetre = applied_formulas::Quantity::read("1", "mm").ok()?;

        (quantity.dims == millimetre.dims).then(|| quantity.value / millimetre.value)
    }

    /// stored_json
    ///
    /// Returns: the variable as `set_variables` makes it again, its id kept: a page deleted and
    ///          given back (crate::lines::give_back)
    pub fn stored_json(&self) -> Value {
        let mut value = self.json();
        value["section"] = json!(self.section);

        if let Some(formula) = &self.formula {
            value["stored"] = json!(formula);
            value.as_object_mut().map(|fields| fields.remove("value"));
        }

        value
    }
}

/// read_view
///
/// Args:    text: a plot's view as stored, a JSON list: its four ends, and for a surface turned how it is turned and
///          tilted, in radians, the four being null when its range is its formula's
/// Returns: the view; None for one that cannot be drawn
pub fn read_view(text: &str) -> Option<Sight> {
    serde_json::from_str::<Vec<Option<f64>>>(text)
        .ok()
        .and_then(|ends| Sight::new(&ends))
}

/// view_of
///
/// Args:    entry: a line's change, or a line tried
/// Returns: the `view` it gives its plot, as stored: None when it says nothing, Some(None) for null, its
///          formula's own range
pub fn view_of(entry: &Value) -> Result<Option<Option<String>>, String> {
    match entry.get("view") {
        None => Ok(None),
        Some(Value::Null) => Ok(Some(None)),
        Some(view) => {
            let text = view.to_string();
            match read_view(&text) {
                Some(_) => Ok(Some(Some(text))),
                None => Err("view: needs the ends of x, then those of y, the smaller first, and for a surface turned its turn and its tilt in radians, the four ends then being null to keep the formula's range".into()),
            }
        }
    }
}

fn kind_name(kind: i64) -> &'static str {
    match kind {
        KIND_COLOUR => "colour",
        KIND_NUMBER => "number",
        KIND_TEST => "test",
        _ => "textStyle",
    }
}

fn kind_of(name: &str) -> Option<i64> {
    match name {
        "colour" | "color" => Some(KIND_COLOUR),
        "number" => Some(KIND_NUMBER),
        "textStyle" => Some(KIND_STYLE),
        "test" => Some(KIND_TEST),
        _ => None,
    }
}

/// read_variables
///
/// Args:    connection
/// Returns: the project's variables, in their order
pub fn read_variables(connection: &Connection) -> Result<Vec<Variable>, DbError> {
    let mut statement = connection.prepare_cached(&format!(
        "SELECT {VARIABLE_COLUMNS} FROM variable LEFT JOIN colour ON colour.id = variable.colour
         ORDER BY variable.ord, variable.id"
    ))?;
    let variables = statement
        .query_map([], variable_of)?
        .collect::<Result<_, _>>()?;

    Ok(variables)
}

/// variable_named
///
/// Args:    connection; name: a variable's whole name ("Brand/Main"), a "$" before it or not
/// Returns: the variable, None when the project holds none so named
pub fn variable_named(connection: &Connection, name: &str) -> Result<Option<Variable>, DbError> {
    let name = name.strip_prefix('$').unwrap_or(name);
    let found: Vec<Variable> = connection
        .prepare_cached(&format!(
            "SELECT {VARIABLE_COLUMNS} FROM variable
             LEFT JOIN colour ON colour.id = variable.colour WHERE variable.name = ?1
             ORDER BY variable.id"
        ))?
        .query_map([name], variable_of)?
        .collect::<Result<_, _>>()?;

    // Two pages with one of that name: the answer asks which (docs/specs/variables-pages.md, Names)
    if found.len() > 1 {
        let mut pages = Vec::new();

        for variable in &found {
            let title: Option<String> = connection
                .query_row(
                    "SELECT title FROM page WHERE id = ?1",
                    [variable.home.unwrap_or(0)],
                    |row| row.get(0),
                )
                .optional()?;
            pages.push(format!(
                "{} (id {})",
                title.unwrap_or_default(),
                variable.id
            ));
        }

        return Err(refused(format!(
            "${name}: several pages have a variable of that name: {}. Give its id.",
            pages.join(", ")
        )));
    }

    Ok(found.into_iter().next())
}

/// variable_by_id
///
/// Args:    connection; id: a variable's
/// Returns: it, None when there is none
pub(crate) fn variable_by_id(
    connection: &Connection,
    id: i64,
) -> Result<Option<Variable>, DbError> {
    Ok(connection
        .query_row(
            &format!(
                "SELECT {VARIABLE_COLUMNS} FROM variable
                 LEFT JOIN colour ON colour.id = variable.colour WHERE variable.id = ?1"
            ),
            [id],
            variable_of,
        )
        .optional()?)
}

/// variable_in
///
/// Args:    connection; home: a variables page; name: a variable's whole name, "$" first or not
/// Returns: the variable of that name on that page
pub fn variable_in(
    connection: &Connection,
    home: i64,
    name: &str,
) -> Result<Option<Variable>, DbError> {
    let name = name.strip_prefix('$').unwrap_or(name);

    Ok(connection
        .query_row(
            &format!(
                "SELECT {VARIABLE_COLUMNS} FROM variable
                 LEFT JOIN colour ON colour.id = variable.colour
                 WHERE variable.name = ?1 AND variable.home = ?2"
            ),
            params![name, home],
            variable_of,
        )
        .optional()?)
}

/// variables_json
///
/// Args:    connection
/// Returns: the variables as the board's description gives them
pub fn variables_json(connection: &Connection) -> Result<Value, DbError> {
    Ok(lines_json(connection)?["variables"].take())
}

/// lines_json
///
/// Args:    connection
/// Returns: `{ variables, sections, arrows, cases }`: the variables as the board's description gives them, the
///          sections (crate::lines::sections_json) and the values the arrows carry
///          (crate::flows::arrows_json), and the pages' cases, calculated once for them all
pub fn lines_json(connection: &Connection) -> Result<Value, DbError> {
    lines_json_with(connection, &crate::lines::Engine::load(connection)?)
}

/// lines_json_with
///
/// Args:    connection; engine: the project's lines as they are in it
/// Returns: as lines_json
pub fn lines_json_with(
    connection: &Connection,
    engine: &crate::lines::Engine,
) -> Result<Value, DbError> {
    let mut variables: Vec<Value> = read_variables(connection)?
        .iter()
        .map(|variable| variable.json_with(engine))
        .collect();
    crate::blocks::add_places(connection, &mut variables)?;
    crate::calculations::add_parts(connection, &mut variables)?;
    let cases = crate::cases::add_cases(connection, engine, &mut variables)?;

    Ok(json!({
        "variables": variables,
        "sections": crate::lines::sections_json(connection)?,
        "arrows": crate::flows::arrows_json(connection, engine)?,
        "comma": engine.comma,
        "cases": cases,
    }))
}

/// bump
///
/// Args:    connection: in a write transaction
/// Returns: once the board's description says the variables changed
pub fn bump(connection: &Connection) -> Result<(), DbError> {
    connection.execute("UPDATE board SET variables_rev = variables_rev + 1", [])?;
    Ok(())
}

/// repaint_preview
///
/// Args:    connection: in a write transaction
/// Returns: once the preview is to be baked whole again, and every thumbnail looked at again: a colour's
///          value changed, which no chunk tells and no thumbnail's signature names
pub fn repaint_preview(connection: &Connection) -> Result<(), DbError> {
    connection.execute(
        "UPDATE board_preview SET rev = min(rev, (SELECT baked FROM board) - 1)",
        [],
    )?;
    connection.execute("DELETE FROM board_preview_dirty", [])?;
    crate::thumbs::forget_thumbs(connection)
}

fn refused(message: impl Into<String>) -> DbError {
    Box::new(BatchError {
        status: 400,
        message: message.into(),
    })
}

/// VariablesSet
///
/// Usage:  what a set of variables did: the variables created, by the order given, and the last
/// change logged on a brick that follows one (0 for none), the links cut by a deletion, and
/// whether a colour's value changed (the preview is painted again).
#[derive(Debug, Default)]
pub struct VariablesSet {
    pub created: Vec<i64>,
    pub seq: i64,
    pub links: Vec<(i64, String, i64)>,
    pub repainted: bool,
    /// The sections made, by the order given
    pub sections: Vec<i64>,
    /// The empty values made for the letters of the formulas ended (`fill`)
    pub filled: Vec<i64>,
}

// A formula typed, bound once its whole set is written
struct Typed {
    id: i64,
    /// What was typed; None for the line's own, asked to calculate or to be only written.
    text: Option<String>,
    /// Whether it is only written, when a person says so.
    written: Option<bool>,
    /// The formula the line had, when it was only written.
    was: Option<String>,
}

/// set_variables
///
/// Args:    connection: in a write transaction; body: `{ "variables": [{ "id"?, "name"?, "kind"?,
///          "value"?, "dark"?, "ord"? }], "delete"?: [ids] }`: a variable with an id it does not
///          have yet is made with that id (an undone deletion), one without an id made new. A line takes
///          `written` (its formula is only written, or is to calculate) and `empty` (a value to fill); `fill:
///          true` beside them makes the letters nobody has made, of the formulas typed on a variables page,
///          empty lines above each
/// Returns: what was done; a BatchError (400) naming what is refused, nothing written then
/// Purpose: the Variables panel, the inspector and the agents' `set_variables`
pub fn set_variables(connection: &Connection, body: &Value) -> Result<VariablesSet, DbError> {
    let mut done = VariablesSet::default();
    let empty = Vec::new();
    let list = match body.get("variables") {
        None | Some(Value::Null) => &empty,
        Some(Value::Array(list)) => list,
        Some(_) => return Err(refused("variables: not a list")),
    };
    let deleted = match body.get("delete") {
        None | Some(Value::Null) => Vec::new(),
        Some(Value::Array(ids)) => ids
            .iter()
            .map(|id| {
                id.as_i64()
                    .ok_or_else(|| refused("delete: not a list of ids"))
            })
            .collect::<Result<Vec<_>, _>>()?,
        Some(_) => return Err(refused("delete: not a list of ids")),
    };

    for id in deleted {
        done.links.extend(delete_variable(connection, id)?);
    }

    done.sections = crate::lines::set_sections(connection, body)?;
    // The formulas typed, bound once every line of the set is there: lines pasted together read
    // one another
    let mut unbound: Vec<Typed> = Vec::new();

    for (index, entry) in list.iter().enumerate() {
        let at = |message: String| refused(format!("variables[{index}]: {message}"));
        let given = entry.get("id").and_then(Value::as_i64);
        let known = match given {
            Some(id) => variable_by_id(connection, id)?,
            None => None,
        };

        match known {
            Some(variable) => {
                crate::calculations::check_copy(connection, variable.id, &variable.name, entry)
                    .map_err(|error| at(error.to_string()))?;
                let seq =
                    update_variable(connection, &variable, entry, &mut unbound).map_err(at)?;
                done.repainted |= variable.kind == KIND_COLOUR
                    && (entry.get("value").is_some() || entry.get("dark").is_some());
                done.seq = done.seq.max(seq?);
                crate::calculations::write_marks(connection, variable.id, entry)?;
            }
            None => {
                let id = create_variable(connection, given, entry, &mut unbound).map_err(at)??;
                crate::calculations::write_marks(connection, id, entry)?;
                done.created.push(id);
            }
        }
    }

    // The cases after the lines they give values to
    crate::cases::set_cases(connection, body)?;

    // One reading of the names for the whole set: lines pasted by the thousand stay quick
    let names = if unbound.is_empty() {
        None
    } else {
        Some(crate::lines::Engine::bound(connection)?)
    };

    let typed: Vec<i64> = unbound.iter().map(|typed| typed.id).collect();

    for typed in unbound {
        if let Some(engine) = &names {
            bind_formula(connection, engine, typed)?;
        }
    }

    if body.get("fill") == Some(&json!(true)) && !typed.is_empty() {
        done.filled = fill_letters(connection, &typed)?;
    }

    let count: i64 = connection.query_row("SELECT count(*) FROM variable", [], |row| row.get(0))?;

    if count as usize > MAX_VARIABLES {
        return Err(refused(format!(
            "A project holds {MAX_VARIABLES} variables at most."
        )));
    }

    if done.repainted {
        repaint_preview(connection)?;
    }

    // The formulas calculated again, the numbers whose result changed written on their followers
    let (engine, seq) = crate::lines::recalculate(connection)?;
    crate::lines::hand_engine(connection, engine)?;
    done.seq = done.seq.max(seq);
    bump(connection)?;

    Ok(done)
}

// A name given, checked: one to MAX_NAME characters, no "/" at either end nor two together
fn name_of(entry: &Value) -> Result<Option<String>, String> {
    let Some(name) = entry.get("name") else {
        return Ok(None);
    };
    let Some(name) = name.as_str().map(str::trim) else {
        return Err("name: not a text".into());
    };
    let parts_fine = name.split('/').all(|part| !part.trim().is_empty());

    if name.is_empty() || name.chars().count() > MAX_NAME || !parts_fine {
        return Err(format!(
            "name: 1 to {MAX_NAME} characters, groups apart with \"/\""
        ));
    }

    Ok(Some(
        name.split('/').map(str::trim).collect::<Vec<_>>().join("/"),
    ))
}

// A line's own name given apart from its section's: a "/" would be read as the end of a section's name
fn own_name(line: &str) -> Result<String, String> {
    let line = line.trim();

    if line.contains('/') {
        return Err("name: a name without \"/\"".into());
    }

    Ok(line.to_owned())
}

// A colour given as a hex
fn colour_of(value: &Value, field: &str) -> Result<u32, String> {
    value
        .as_str()
        .and_then(parse_hex)
        .ok_or_else(|| format!("{field}: not a colour (#RRGGBB or #RRGGBBAA)"))
}

// A number given: any finite one, as a line of a variables page may be 70 GPa or a prime past a
// million; the bricks that follow it clamp it to what they hold
fn number_of(value: &Value) -> Result<f64, String> {
    value
        .as_f64()
        .filter(|number| number.is_finite())
        .ok_or_else(|| "value: not a number".into())
}

// The name taken by another variable of the same page (those without a page yet among them)
fn name_taken(
    connection: &Connection,
    home: i64,
    name: &str,
    except: i64,
) -> Result<bool, DbError> {
    Ok(connection
        .query_row(
            "SELECT 1 FROM variable WHERE name = ?1 AND id <> ?2 AND (home = ?3 OR home IS NULL)",
            params![name, except, home],
            |_| Ok(()),
        )
        .optional()?
        .is_some())
}

// A text field of an entry: absent, null (to take it away) or a text of a length at most
// A title given, null for one that is its name
fn title_of(entry: &Value) -> Result<Option<Option<String>>, String> {
    match entry.get("title") {
        None => Ok(None),
        Some(Value::Null) => Ok(Some(None)),
        Some(Value::String(title)) if title.chars().count() <= 200 => {
            Ok(Some(Some(title.trim().to_owned())))
        }
        Some(_) => Err("title: a text of 200 characters at most".into()),
    }
}

fn text_of(entry: &Value, field: &str, most: usize) -> Result<Option<Option<String>>, String> {
    match entry.get(field) {
        None => Ok(None),
        Some(Value::Null) => Ok(Some(None)),
        Some(Value::String(text)) => {
            let text = text.trim();

            if text.chars().count() > most {
                return Err(format!("{field}: {most} characters at most"));
            }

            Ok(Some((!text.is_empty()).then(|| text.to_owned())))
        }
        Some(_) => Err(format!("{field}: not a text")),
    }
}

/// Where a line goes and what it is given, as an entry says it (docs/specs/variables-pages.md).
struct Placed {
    home: i64,
    section: Option<i64>,
    name: String,
}

// The section a whole name says, made when the page has none of that title: only of a title that could be typed, as
// it could not be renamed nor read in a formula otherwise. One of before is found all the same
fn section_named(
    connection: &Connection,
    home: i64,
    group: &str,
) -> Result<Result<i64, String>, DbError> {
    if group.contains('/') || group.chars().count() > 80 {
        let there: bool = connection.query_row(
            "SELECT EXISTS (SELECT 1 FROM variable_section WHERE page = ?1 AND title = ?2)",
            params![home, group],
            |row| row.get(0),
        )?;

        if !there {
            return Ok(Err(
                "name: one section, of up to 80 characters, and a name, as \"Brand/Main\"".into(),
            ));
        }
    }

    Ok(Ok(crate::lines::section_for(connection, home, group)?))
}

// A line's page, section and whole name: its section given, or its page and the group of its name,
// or the first variables page (made when there is none) and that group. A number or a test may be on
// a whiteboard too, a block's, in no section (docs/specs/formulas.md, step 3)
fn place_of(
    connection: &Connection,
    entry: &Value,
    name: &str,
    calculates: bool,
) -> Result<Result<Placed, String>, DbError> {
    let (group, line) = crate::lines::split_name(name);
    let mut section = entry.get("section").and_then(Value::as_i64);

    // One of the sections a page without any is offered in, by its title
    if let (None, Some(home), Some(title)) = (
        section,
        entry.get("home").and_then(Value::as_i64),
        entry.get("offered").and_then(Value::as_str),
    ) {
        if !crate::lines::OFFERED.contains(&title) || !crate::lines::is_home(connection, home)? {
            return Ok(Err("offered: not a section a page is offered in".into()));
        }

        crate::lines::offer_sections(connection, home)?;
        section = Some(crate::lines::section_for(connection, home, title)?);
    }

    if let Some(section) = section {
        let Some((home, title)) = crate::lines::section_of(connection, section)? else {
            return Ok(Err("section: no such section".into()));
        };
        return Ok(Ok(Placed {
            home,
            section: Some(section),
            name: crate::lines::whole_name(&title, line),
        }));
    }

    let home = match entry.get("home").and_then(Value::as_i64) {
        Some(home) if crate::lines::is_home(connection, home)? => home,
        Some(home) if calculates && is_page(connection, home)? => {
            let section = match group {
                "" => None,
                group => match section_named(connection, home, group)? {
                    Ok(section) => Some(section),
                    Err(message) => return Ok(Err(message)),
                },
            };
            return Ok(Ok(Placed {
                home,
                section,
                name: name.to_owned(),
            }));
        }
        Some(_) => return Ok(Err("home: not a variables page".into())),
        None => crate::lines::default_home(connection)?,
    };
    let section = match section_named(connection, home, group)? {
        Ok(section) => Some(section),
        Err(message) => return Ok(Err(message)),
    };

    Ok(Ok(Placed {
        home,
        section,
        name: name.to_owned(),
    }))
}

// A formula typed kept: with the ids of what it reads when it calculates, as typed when it is only written
fn bind_formula(
    connection: &Connection,
    engine: &crate::lines::Engine,
    typed: Typed,
) -> Result<(), DbError> {
    use crate::formulas_set::{only_written, without_pieces};

    let id = typed.id;
    let place = engine.place_of(id);
    let names = &engine.names;
    let text = match typed.text {
        Some(text) => text,
        None => engine.typed_text(id).unwrap_or_default(),
    };
    // One a person made only written stays so when it is changed
    let written = typed.written.unwrap_or_else(|| {
        only_written(&text, names, &place)
            || typed
                .was
                .is_some_and(|was| !only_written(&was, names, &place))
    });

    if written {
        connection.execute(
            "UPDATE variable SET formula = ?2, written = 1, kind = ?3, number = NULL, unit = NULL
             WHERE id = ?1",
            params![id, without_pieces(&text), KIND_NUMBER],
        )?;
        return Ok(());
    }

    let stored = match applied_formulas::bind_typed(&text, names, &place, false) {
        Ok(formula) => formula.stored(),
        Err(_) => text,
    };

    keep_formula(connection, id, &stored)
}

/// keep_formula
///
/// Args:    connection: in a write transaction; id: a line; stored: its formula, the lines it reads by their ids, or
///          as typed when it cannot be read
/// Purpose: its row, a number's or a test's by what the formula ends in
pub fn keep_formula(connection: &Connection, id: i64, stored: &str) -> Result<(), DbError> {
    let kind = if crate::formulas_set::tests(stored) {
        KIND_TEST
    } else {
        KIND_NUMBER
    };
    connection.execute(
        "UPDATE variable SET formula = ?2, written = 0, kind = ?3,
                number = CASE WHEN ?3 = 3 THEN NULL ELSE number END,
                unit = CASE WHEN ?3 = 3 THEN NULL ELSE unit END
         WHERE id = ?1",
        params![id, stored, kind],
    )?;

    Ok(())
}

// The letters nobody has made, of formulas typed on the variables pages, made empty lines above each: those
// made, in their order
fn fill_letters(connection: &Connection, formulas: &[i64]) -> Result<Vec<i64>, DbError> {
    let mut made = Vec::new();

    for &id in formulas {
        let place: Option<(String, i64, i64, i64)> = connection
            .query_row(
                "SELECT name, home, section, ord FROM variable
                 WHERE id = ?1 AND section IN (SELECT id FROM variable_section WHERE copy_of IS NULL)",
                [id],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
            )
            .optional()?;
        let Some((name, home, section, ord)) = place else {
            continue;
        };
        // Read again for each: two formulas typed together may read the same letter
        let letters = crate::lines::Engine::bound(connection)?.unknown(id);

        if letters.is_empty() {
            continue;
        }

        connection.execute(
            "UPDATE variable SET ord = ord + ?2 WHERE ord >= ?1",
            params![ord, letters.len() as i64],
        )?;
        let (group, _) = crate::lines::split_name(&name);

        for (at, letter) in letters.iter().enumerate() {
            connection.execute(
                "INSERT INTO variable (name, kind, ord, home, section, formula)
                 VALUES (?1, ?2, ?3, ?4, ?5, '')",
                params![
                    crate::lines::whole_name(group, letter),
                    KIND_NUMBER,
                    ord + at as i64,
                    home,
                    section
                ],
            )?;
            made.push(connection.last_insert_rowid());
        }
    }

    Ok(made)
}

fn is_page(connection: &Connection, page: i64) -> Result<bool, DbError> {
    Ok(connection.query_row(
        "SELECT EXISTS (SELECT 1 FROM page WHERE id = ?1)",
        [page],
        |row| row.get(0),
    )?)
}

// A tolerance given, checked: a percentage or a length of its line's unit, "" or null for none
fn tolerance_of(entry: &Value) -> Result<Option<Option<String>>, String> {
    let given = text_of(entry, "tolerance", 40)?;

    if let Some(Some(text)) = &given
        && applied_formulas::doubt::Tolerance::read(text).is_none()
    {
        return Err(format!(
            "tolerance: {text} is not a percentage nor a value, like 2 % or 0.1 mm"
        ));
    }

    Ok(given)
}

/// What a line is given, read from an entry's `input` (a cell's text), `text` (the field at the end
/// of a section, "C = 10 nF"), `formula` (typed with names) or `stored` (with ids).
#[derive(Debug, Default)]
struct Given {
    name: Option<String>,
    kind: Option<i64>,
    value: Option<Value>,
    unit: Option<Option<String>>,
    /// A formula as typed (bound later, once every line of the set is there), or as stored.
    formula: Option<Option<String>>,
    stored: bool,
    /// A colour's dark value, typed after its light one: "#2563EB / #60A5FA".
    dark: Option<u32>,
    /// A value nobody has filled yet.
    empty: bool,
}

fn given_of(entry: &Value) -> Result<Given, String> {
    let mut given = Given::default();
    let mut input = entry
        .get("input")
        .and_then(Value::as_str)
        .map(str::to_owned);

    if let Some(text) = entry.get("text").and_then(Value::as_str) {
        let (name, rest) = crate::lines::read_line_text(text);
        given.name = name;
        input = Some(rest);
    }

    if let Some(input) = input {
        match crate::lines::read_input(&input) {
            crate::lines::Input::Number { value, unit } => {
                given.kind = Some(KIND_NUMBER);
                given.value = Some(json!(value));
                given.unit = Some(unit);
                given.formula = Some(None);
            }
            crate::lines::Input::Colour { rgba, dark } => {
                given.kind = Some(KIND_COLOUR);
                given.value = Some(json!(hex_of(rgba)));
                given.dark = dark;
            }
            crate::lines::Input::Formula(text) => {
                given.formula = Some(Some(text));
            }
        }
    }

    if entry.get("empty") == Some(&json!(true)) {
        return Ok(Given {
            kind: Some(KIND_NUMBER),
            unit: text_of(entry, "unit", 40)?,
            empty: true,
            ..Given::default()
        });
    }

    if let Some(formula) = entry.get("formula") {
        given.formula = Some(formula.as_str().map(str::to_owned));
    }

    if let Some(stored) = entry.get("stored").and_then(Value::as_str) {
        given.formula = Some(Some(stored.to_owned()));
        given.stored = true;
    }

    if let Some(unit) = text_of(entry, "unit", 40)? {
        given.unit = Some(unit);
    }

    // A formula is a test when it ends in true or false
    if let Some(Some(text)) = &given.formula {
        let test = if entry.get("written") == Some(&json!(true)) {
            false
        } else if given.stored {
            applied_formulas::Formula::read(text)
                .is_ok_and(|formula| crate::lines::is_test(&formula))
        } else {
            applied_formulas::typed::is_test(text)
        };
        given.kind = Some(if test { KIND_TEST } else { KIND_NUMBER });
    }

    Ok(given)
}

// A free name for a test typed alone: "Check", then "Check 2"
fn check_name(connection: &Connection, home: i64, group: &str) -> Result<String, DbError> {
    let mut n = 1;

    loop {
        let line = if n == 1 {
            "Check".to_owned()
        } else {
            format!("Check {n}")
        };
        let name = crate::lines::whole_name(group, &line);

        if !name_taken(connection, home, &name, 0)? {
            return Ok(name);
        }

        n += 1;
    }
}

// A variable made: its colour a row of the board's colours of its own (the one given back when it
// was its own before, an undone deletion), its place at the end of its section. A line of a page
// takes its name and its value or formula from what was typed (`text`, `input`); a formula is bound
// once the whole set is written (`bind_formulas`)
fn create_variable(
    connection: &Connection,
    id: Option<i64>,
    entry: &Value,
    unbound: &mut Vec<Typed>,
) -> Result<Result<i64, DbError>, String> {
    let given = given_of(entry)?;
    let named = match name_of(entry)? {
        Some(name) => Some(name),
        None => match (entry.get("line").and_then(Value::as_str), &given.name) {
            (Some(line), _) => Some(own_name(line)?),
            (None, Some(name)) => Some(own_name(name)?),
            (None, None) => None,
        },
    };
    let kind = match given.kind {
        Some(kind) => kind,
        None => entry
            .get("kind")
            .and_then(Value::as_str)
            .and_then(kind_of)
            .ok_or("kind: colour, number, textStyle or test")?,
    };
    let formula = given.formula.clone().flatten();

    if kind == KIND_TEST && formula.is_none() {
        return Err("formula: a test needs one".into());
    }

    let value = match (
        given.value.as_ref(),
        entry.get("value").filter(|_| !given.empty),
        &formula,
    ) {
        (Some(value), _, _) | (None, Some(value), _) => Some(value.clone()),
        (None, None, Some(_)) => None,
        (None, None, None) if given.empty => None,
        (None, None, None) => return Err("value: needed".into()),
    };
    let dark = match entry.get("dark") {
        None | Some(Value::Null) => given.dark,
        Some(dark) => Some(colour_of(dark, "dark")?),
    };
    let (rgba, number, style) = match (kind, &value) {
        (KIND_COLOUR, Some(value)) => (Some(colour_of(value, "value")?), None, None),
        (KIND_NUMBER, Some(value)) if formula.is_none() => (None, Some(number_of(value)?), None),
        (KIND_NUMBER | KIND_TEST, _) => (None, None, None),
        (_, Some(value)) => (None, None, Some(TextStyle::parse(value)?)),
        (_, None) => return Err("value: needed".into()),
    };
    let unit = given.unit.clone().flatten();
    let note = text_of(entry, "note", MAX_NOTE)?.flatten();
    let title = title_of(entry)?.flatten();
    let loose = entry.get("loose") == Some(&json!(true));
    let tolerance = tolerance_of(entry)?.flatten();
    let view = view_of(entry)?;
    let form = form_of(entry)?;

    if let Some(unit) = &unit
        && applied_formulas::Unit::read(unit).is_err()
    {
        return Err(format!("unit: {unit} is not a unit"));
    }

    Ok((|| -> Result<i64, DbError> {
        let name = match &named {
            Some(name) => name.clone(),
            None if kind == KIND_TEST => String::new(),
            None => return Err(refused("name: needed")),
        };
        let placed = match place_of(
            connection,
            entry,
            if name.is_empty() { "Check" } else { &name },
            matches!(kind, KIND_NUMBER | KIND_TEST),
        )? {
            Ok(placed) => placed,
            Err(message) => return Err(refused(message)),
        };
        let name = if name.is_empty() {
            let (group, _) = crate::lines::split_name(&placed.name);
            check_name(connection, placed.home, group)?
        } else {
            placed.name.clone()
        };
        let valid = name_of(&json!({ "name": name })).map_err(refused)?;

        if valid.is_none() {
            return Err(refused("name: needed"));
        }

        if name_taken(connection, placed.home, &name, id.unwrap_or(0))? {
            return Err(refused(format!("{name}: a variable has that name already")));
        }

        let colour = match rgba {
            Some(rgba) => Some(named_colour(
                connection,
                rgba,
                entry.get("colour").and_then(Value::as_u64),
            )?),
            None => None,
        };
        let ord = match entry.get("ord").and_then(Value::as_i64) {
            Some(ord) => ord,
            None => connection.query_row(
                "SELECT coalesce(max(ord), -1) + 1 FROM variable",
                [],
                |row| row.get(0),
            )?,
        };
        let stored = if given.stored { formula.clone() } else { None };
        connection.execute(
            "INSERT INTO variable (id, name, kind, colour, number, style, dark, ord, page, home,
                                   section, formula, unit, note, tolerance, title, loose, written, view,
                                   form)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20)",
            params![
                id,
                name,
                kind,
                colour,
                number,
                style.map(|style| style.json().to_string()),
                dark,
                ord,
                entry.get("page").and_then(Value::as_i64),
                placed.home,
                placed.section,
                stored
                    .clone()
                    .or_else(|| formula.clone())
                    .or_else(|| given.empty.then(String::new)),
                unit,
                note,
                tolerance,
                title,
                loose,
                given.stored && entry.get("written") == Some(&json!(true)),
                view.flatten(),
                form.unwrap_or(0),
            ],
        )?;
        let made = connection.last_insert_rowid();
        connection.execute("DELETE FROM variable_deleted WHERE id = ?1", [made])?;

        if let (Some(text), false) = (&formula, given.stored) {
            unbound.push(Typed {
                id: made,
                text: Some(text.clone()),
                written: entry.get("written").and_then(Value::as_bool),
                was: None,
            });
        }

        Ok(made)
    })())
}

// The colour row of a new colour variable: `given` when it is a row nothing else names (the
// variable's own, given back), else a new row, ids shared with the plain colours
fn named_colour(connection: &Connection, rgba: u32, given: Option<u64>) -> Result<u8, DbError> {
    if let Some(id) = given.and_then(|id| u8::try_from(id).ok())
        && id >= FIRST_BOARD_COLOR
    {
        let free: Option<i64> = connection
            .query_row(
                "SELECT 1 FROM colour WHERE id = ?1
                 AND NOT EXISTS (SELECT 1 FROM variable WHERE variable.colour = ?1)",
                [id],
                |row| row.get(0),
            )
            .optional()?;

        if free.is_some() {
            connection.execute(
                "UPDATE colour SET rgba = ?2, named = 1 WHERE id = ?1",
                params![id, rgba],
            )?;
            return Ok(id);
        }

        let unused: Option<i64> = connection
            .query_row("SELECT 1 FROM colour WHERE id = ?1", [id], |row| row.get(0))
            .optional()?;

        if unused.is_none() {
            connection.execute(
                "INSERT INTO colour (id, rgba, named) VALUES (?1, ?2, 1)",
                params![id, rgba],
            )?;
            return Ok(id);
        }
    }

    // A plain colour of that value is never this one: the row is the variable's alone
    let placeholder = crate::colours::colour_id(connection, unique_placeholder(connection)?, &[])?;
    connection.execute(
        "UPDATE colour SET rgba = ?2, named = 1 WHERE id = ?1",
        params![placeholder, rgba],
    )?;

    Ok(placeholder)
}

// A value no plain colour holds, to number a row before it is named (colour_id numbers plain
// colours by their value)
fn unique_placeholder(connection: &Connection) -> Result<u32, DbError> {
    let mut candidate: u32 = 0x0102_0300;

    loop {
        let taken: Option<i64> = connection
            .query_row(
                "SELECT 1 FROM colour WHERE rgba = ?1 AND named = 0",
                [candidate],
                |row| row.get(0),
            )
            .optional()?;

        if taken.is_none() {
            return Ok(candidate);
        }

        candidate += 1;
    }
}

// A variable changed: its name, place, value or dark value, those given alone; the bricks that
// follow a number or a style written. Gives the last change logged (0 for none)
fn update_variable(
    connection: &Connection,
    variable: &Variable,
    entry: &Value,
    unbound: &mut Vec<Typed>,
) -> Result<Result<i64, DbError>, String> {
    let given = given_of(entry)?;
    let line = entry
        .get("line")
        .and_then(Value::as_str)
        .or(given.name.as_deref())
        .map(own_name)
        .transpose()?;
    let whole = name_of(entry)?;
    let note = text_of(entry, "note", MAX_NOTE)?;
    let title = title_of(entry)?;
    let tolerance = tolerance_of(entry)?;
    let view = view_of(entry)?;
    let form = form_of(entry)?;

    if let Some(Some(unit)) = &given.unit
        && applied_formulas::Unit::read(unit).is_err()
    {
        return Err(format!("unit: {unit} is not a unit"));
    }

    // A number made a formula, a test or a value again: its kind follows what it holds
    let kind = match (variable.kind, given.kind) {
        (KIND_NUMBER | KIND_TEST, Some(kind @ (KIND_NUMBER | KIND_TEST))) => kind,
        (own, Some(other)) if own != other => {
            return Err("input: a colour stays a colour, a number a number".into());
        }
        (own, _) => own,
    };
    let value = given
        .value
        .as_ref()
        .or_else(|| entry.get("value").filter(|_| !given.empty));
    let written = entry.get("written").and_then(Value::as_bool);
    let dark = match entry.get("dark") {
        None => given.dark.map(Some),
        Some(Value::Null) => Some(None),
        Some(dark) => Some(Some(colour_of(dark, "dark")?)),
    };
    let rgba = match (variable.kind, value) {
        (KIND_COLOUR, Some(value)) => Some(colour_of(value, "value")?),
        _ => None,
    };
    let number = match (kind, value) {
        (KIND_NUMBER, Some(value)) => Some(number_of(value)?),
        _ => None,
    };
    let style = match (variable.kind, value) {
        (KIND_STYLE, Some(value)) => Some(TextStyle::parse(value)?),
        _ => None,
    };

    Ok((|| -> Result<i64, DbError> {
        // Moved to another section, of this page or another
        let mut home = variable.home.unwrap_or(0);
        let (own_group, _) = crate::lines::split_name(&variable.name);
        let held = match variable.section {
            Some(section) => crate::lines::section_of(connection, section)?.map(|(_, title)| title),
            None => None,
        };
        let mut name = match (whole, line) {
            (Some(name), _) => Some(name),
            (None, Some(line)) => Some(crate::lines::whole_name(
                held.as_deref().unwrap_or(own_group),
                &line,
            )),
            (None, None) => None,
        };

        // A line of a whiteboard is in no section: its state, given back, says the page alone
        let in_section = entry.get("section").is_some_and(Value::is_number)
            || (entry.get("section").is_some() && entry.get("home").is_none());
        let mut to_home = entry.get("home").cloned();

        // A name given alone never leaves the line in a section its name does not say: without a section's, or
        // with the one it had, it stays there; with another's, it goes to that one
        if !in_section
            && to_home.is_none()
            && let (Some(held), Some(given)) = (&held, &mut name)
        {
            let (group, own) = crate::lines::split_name(given);

            if group.is_empty() || group == own_group || group == held {
                *given = crate::lines::whole_name(held, own);
            } else {
                to_home = variable.home.map(|home| json!(home));
            }
        }

        if in_section || to_home.is_some() {
            let whole = name.clone().unwrap_or_else(|| variable.name.clone());
            let (_, line) = crate::lines::split_name(&whole);
            let entry_place = if in_section {
                json!({ "section": entry["section"] })
            } else {
                json!({ "home": to_home })
            };
            let (group, _) = crate::lines::split_name(&whole);
            let target = if in_section {
                line.to_owned()
            } else {
                crate::lines::whole_name(group, line)
            };
            let placed = match place_of(
                connection,
                &entry_place,
                &target,
                matches!(variable.kind, KIND_NUMBER | KIND_TEST),
            )? {
                Ok(placed) => placed,
                Err(message) => return Err(refused(message)),
            };
            home = placed.home;
            name = Some(placed.name.clone());
            connection.execute(
                "UPDATE variable SET home = ?2, section = ?3 WHERE id = ?1",
                params![variable.id, placed.home, placed.section],
            )?;

            if variable.home != Some(placed.home) {
                crate::blocks::rehomed(connection, variable.id, placed.home)?;
            }
        }

        if let Some(name) = &name {
            if name_of(&json!({ "name": name }))
                .map_err(refused)?
                .is_none()
            {
                return Err(refused("name: needed"));
            }

            if name_taken(connection, home, name, variable.id)? {
                return Err(refused(format!("{name}: a variable has that name already")));
            }

            connection.execute(
                "UPDATE variable SET name = ?2 WHERE id = ?1",
                params![variable.id, name],
            )?;
        }

        // A line renamed is shown by its name, unless another title is given with it
        if title.is_some() || name.as_ref().is_some_and(|name| *name != variable.name) {
            connection.execute(
                "UPDATE variable SET title = ?2 WHERE id = ?1",
                params![variable.id, title.clone().flatten()],
            )?;
        }

        if let Some(form) = form {
            connection.execute(
                "UPDATE variable SET form = ?2 WHERE id = ?1",
                params![variable.id, form],
            )?;
        }

        if let Some(loose) = entry.get("loose") {
            connection.execute(
                "UPDATE variable SET loose = ?2 WHERE id = ?1",
                params![variable.id, *loose == json!(true)],
            )?;
        }

        if let Some(note) = &note {
            connection.execute(
                "UPDATE variable SET note = ?2 WHERE id = ?1",
                params![variable.id, note],
            )?;
        }

        if let Some(tolerance) = &tolerance {
            connection.execute(
                "UPDATE variable SET tolerance = ?2 WHERE id = ?1",
                params![variable.id, tolerance],
            )?;
        }

        if let Some(unit) = &given.unit {
            connection.execute(
                "UPDATE variable SET unit = ?2 WHERE id = ?1",
                params![variable.id, unit],
            )?;
        }

        // A formula given or taken away; a value given takes it away
        match &given.formula {
            Some(Some(text)) => {
                connection.execute(
                    "UPDATE variable SET kind = ?2, formula = ?3 WHERE id = ?1",
                    params![variable.id, kind, text],
                )?;

                if kind == KIND_TEST {
                    connection.execute(
                        "UPDATE variable SET number = NULL, unit = NULL WHERE id = ?1",
                        [variable.id],
                    )?;
                }

                if given.stored {
                    connection.execute(
                        "UPDATE variable SET written = ?2 WHERE id = ?1",
                        params![variable.id, written == Some(true)],
                    )?;
                } else {
                    unbound.push(Typed {
                        id: variable.id,
                        text: Some(text.clone()),
                        written,
                        was: variable.formula.clone().filter(|_| variable.written),
                    });
                }
            }
            Some(None) if number.is_some() => {
                connection.execute(
                    "UPDATE variable SET kind = 1, formula = NULL, number = ?2, written = 0
                     WHERE id = ?1",
                    params![variable.id, number],
                )?;
            }
            _ if given.empty => {
                connection.execute(
                    "UPDATE variable SET kind = 1, formula = '', number = NULL, written = 0
                     WHERE id = ?1",
                    [variable.id],
                )?;
            }
            // The switch alone: "Only written", or back to calculating
            None if written.is_some_and(|written| written != variable.written)
                && variable.formula.is_some() =>
            {
                unbound.push(Typed {
                    id: variable.id,
                    text: None,
                    written,
                    was: None,
                });
            }
            _ => {}
        }

        // A plot zoomed or panned; a formula or a value typed over it shows its own range
        if let Some(view) =
            view.or_else(|| (given.formula.is_some() || given.empty).then_some(None))
        {
            connection.execute(
                "UPDATE variable SET view = ?2 WHERE id = ?1",
                params![variable.id, view],
            )?;
        }

        // A page's colour or style adopted again by its page (a page deleted, then restored)
        if let Some(page) = entry.get("page").and_then(Value::as_i64) {
            connection.execute(
                "UPDATE variable SET page = ?2 WHERE id = ?1",
                params![variable.id, page],
            )?;
        }

        if let Some(ord) = entry.get("ord").and_then(Value::as_i64) {
            connection.execute(
                "UPDATE variable SET ord = ?2 WHERE id = ?1",
                params![variable.id, ord],
            )?;
        }

        if let Some(dark) = dark {
            connection.execute(
                "UPDATE variable SET dark = ?2 WHERE id = ?1",
                params![variable.id, dark],
            )?;
        }

        // A colour: its row alone, whatever paints with it
        if let (Some(rgba), Some(colour)) = (rgba, variable.colour) {
            connection.execute(
                "UPDATE colour SET rgba = ?2 WHERE id = ?1",
                params![colour, rgba],
            )?;
        }

        let mut seq = 0;

        if let Some(number) = number {
            connection.execute(
                "UPDATE variable SET number = ?2 WHERE id = ?1",
                params![variable.id, number],
            )?;
            seq = write_followers(connection, variable.id, &Value::from(number))?;
        }

        // A value whose unit alone changes: 5 mm made 5 cm is drawn ten times as wide
        if number.is_none()
            && given.unit.is_some()
            && let Some(number) = variable.number
            && variable.formula.is_none()
        {
            seq = write_followers(connection, variable.id, &Value::from(number))?;
        }

        if let Some(style) = style {
            connection.execute(
                "UPDATE variable SET style = ?2 WHERE id = ?1",
                params![variable.id, style.json().to_string()],
            )?;
            seq = write_followers(connection, variable.id, &style.json())?;
        }

        Ok(seq)
    })())
}

// A variable deleted: what used it keeps its last value. A colour's row becomes a plain colour (or
// stays named, no variable's, while a plain colour holds its value; freed once nothing paints with
// it); a number's or a style's links are cut, and given back
pub(crate) fn delete_variable(
    connection: &Connection,
    id: i64,
) -> Result<Vec<(i64, String, i64)>, DbError> {
    let Some(variable) = variable_by_id(connection, id)? else {
        return Ok(Vec::new());
    };
    let links: Vec<(i64, String, i64)> = connection
        .prepare_cached("SELECT brick, field, variable FROM brick_link WHERE variable = ?1")?
        .query_map([id], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)))?
        .collect::<Result<_, _>>()?;
    connection.execute("DELETE FROM brick_link WHERE variable = ?1", [id])?;
    connection.execute("DELETE FROM variable WHERE id = ?1", [id])?;
    // What still reads it says "Cables was deleted"
    connection.execute(
        "INSERT OR REPLACE INTO variable_deleted (id, name) VALUES (?1, ?2)",
        params![
            id,
            match variable.title.as_deref() {
                Some("") => "The value",
                Some(title) => title,
                None => &variable.name,
            }
        ],
    )?;

    if let Some(colour) = variable.colour {
        connection.execute(
            "UPDATE colour SET named = 0 WHERE id = ?1 AND NOT EXISTS
               (SELECT 1 FROM colour AS plain WHERE plain.rgba = colour.rgba AND plain.named = 0)",
            [colour],
        )?;
    }

    Ok(links)
}

/// set_links
///
/// Args:    connection: in a write transaction; links: (brick, field, variable), the variable None
///          to cut the field's link
/// Returns: the links as they were before, (brick, field, variable or None), for an undo, and the
///          last change logged; the variable's value written on each brick linked; a BatchError
///          (400) for a field or a variable that is not one
pub fn set_links(connection: &Connection, links: &[Link]) -> Result<(Vec<Link>, i64), DbError> {
    let mut before = Vec::with_capacity(links.len());
    let mut seq = 0;

    for (brick, field, variable) in links {
        let was: Option<i64> = connection
            .query_row(
                "SELECT variable FROM brick_link WHERE brick = ?1 AND field = ?2",
                params![brick, field],
                |row| row.get(0),
            )
            .optional()?;
        before.push((*brick, field.clone(), was));

        let Some(variable) = variable else {
            connection.execute(
                "DELETE FROM brick_link WHERE brick = ?1 AND field = ?2",
                params![brick, field],
            )?;
            continue;
        };
        let Some(found) = variable_by_id(connection, *variable)? else {
            return Err(refused(format!("No variable {variable}.")));
        };
        let fits = match found.kind {
            KIND_NUMBER => NUMBER_FIELDS.contains(&field.as_str()),
            KIND_STYLE => field == STYLE_FIELD,
            _ => false,
        };

        if !fits {
            return Err(refused(format!(
                "{field}: not a field {} links to",
                found.name
            )));
        }

        connection.execute(
            "INSERT INTO brick_link (brick, field, variable) VALUES (?1, ?2, ?3)
             ON CONFLICT (brick, field) DO UPDATE SET variable = excluded.variable",
            params![brick, field, variable],
        )?;
        let value = match found.style {
            Some(style) => style.json(),
            None => Value::from(found.number.unwrap_or(0.0)),
        };

        let value = drawn_value(connection, *brick, field, found.millimetres(), &value)?;

        if write_value(connection, *brick, field, &value)? {
            seq = log_as_it_is(connection, *brick)?;
        }
    }

    Ok((before, seq))
}

/// links_of
///
/// Args:    connection; bricks: ids
/// Returns: their links, (brick, field, variable), by brick then field
pub fn links_of(
    connection: &Connection,
    bricks: &[i64],
) -> Result<Vec<(i64, String, i64)>, DbError> {
    let mut statement = connection
        .prepare_cached("SELECT field, variable FROM brick_link WHERE brick = ?1 ORDER BY field")?;
    let mut links = Vec::new();

    for &brick in bricks {
        for link in statement.query_map([brick], |row| Ok((brick, row.get(0)?, row.get(1)?)))? {
            links.push(link?);
        }
    }

    Ok(links)
}

/// link_counts
///
/// Args:    connection
/// Returns: how many bricks follow each number or style variable, by its id
pub fn link_counts(connection: &Connection) -> Result<HashMap<i64, i64>, DbError> {
    let counts = connection
        .prepare_cached(
            "SELECT variable, count(*) FROM brick_link
             WHERE EXISTS (SELECT 1 FROM brick WHERE brick.id = brick_link.brick)
             GROUP BY variable",
        )?
        .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?
        .collect::<Result<_, _>>()?;

    Ok(counts)
}

/// linked_bricks
///
/// Args:    connection; variable: a variable's id; region: a page's, None for the whole project
/// Returns: the bricks that use it: those painting with its colour, or linked to its number or
///          style
/// Purpose: a variable's count pressed selects what uses it on the page
pub fn linked_bricks(
    connection: &Connection,
    variable: i64,
    region: Option<i64>,
) -> Result<Vec<i64>, DbError> {
    let Some(found) = variable_by_id(connection, variable)? else {
        return Ok(Vec::new());
    };
    let within = region.map_or(String::new(), |region| format!(" AND {REGION} = {region}"));
    let ids = match found.colour {
        Some(colour) => connection
            .prepare(&format!(
                "SELECT id FROM brick WHERE (fill = ?1 OR color = ?1 OR stroke_color = ?1
                   OR (style_more <> '' AND instr(style_more, ?2) > 0)){within} ORDER BY id"
            ))?
            .query_map(params![colour, colour.to_string()], |row| row.get(0))?
            .collect::<Result<Vec<i64>, _>>()?,
        None => connection
            .prepare(&format!(
                "SELECT brick.id FROM brick_link JOIN brick ON brick.id = brick_link.brick
                 WHERE brick_link.variable = ?1{within} ORDER BY brick.id"
            ))?
            .query_map([variable], |row| row.get(0))?
            .collect::<Result<Vec<i64>, _>>()?,
    };

    // A look past the columns names its colours among other numbers: read it to be sure
    if let Some(colour) = found.colour {
        let mut kept = Vec::with_capacity(ids.len());
        let mut read = connection.prepare_cached(
            "SELECT fill, color, coalesce(stroke_color, -1), style_more FROM brick WHERE id = ?1",
        )?;

        for id in ids {
            let (fill, color, stroke, style): (i64, i64, i64, String) = read
                .query_row([id], |row| {
                    Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?))
                })?;
            let painted = [fill, color, stroke].contains(&i64::from(colour))
                || parse_style(&style).paints().contains(&colour);

            if painted {
                kept.push(id);
            }
        }

        return Ok(kept);
    }

    Ok(ids)
}

/// PageUses
///
/// Usage:  the objects of one page that use a variable: their ids, in order, and the box that holds
///         them all, so that a press in "Used by" opens the page there and selects them
pub struct PageUses {
    pub page: i64,
    pub bricks: Vec<i64>,
    /// `(x, y, width, height)`, in the board's coordinates
    pub bounds: (f64, f64, f64, f64),
}

/// uses_by_page
///
/// Args:    connection; bricks: those that use a variable (linked_bricks, of the whole project)
/// Returns: the bricks each page holds, with their box, in the pages' order of ids
/// Purpose: the inspector's "Used by" names the pages and counts the objects of each, and a press
///          on one opens it with its objects selected (docs/specs/variables-pages.md, item 11)
pub fn uses_by_page(connection: &Connection, bricks: &[i64]) -> Result<Vec<PageUses>, DbError> {
    let mut found: BTreeMap<i64, PageUses> = BTreeMap::new();
    let mut place_of = connection.prepare_cached(&format!(
        "SELECT page.id, brick.x, brick.y, brick.width, brick.height
         FROM brick JOIN page ON page.region = {REGION} WHERE brick.id = ?1"
    ))?;

    for brick in bricks {
        let place = place_of
            .query_row([brick], |row| {
                Ok((
                    row.get::<_, i64>(0)?,
                    row.get::<_, f64>(1)?,
                    row.get::<_, f64>(2)?,
                    row.get::<_, f64>(3)?,
                    row.get::<_, f64>(4)?,
                ))
            })
            .optional()?;

        if let Some((page, x, y, width, height)) = place {
            let uses = found.entry(page).or_insert(PageUses {
                page,
                bricks: Vec::new(),
                bounds: (x, y, width, height),
            });
            let (left, top, wide, high) = uses.bounds;
            let (right, bottom) = ((left + wide).max(x + width), (top + high).max(y + height));
            let (left, top) = (left.min(x), top.min(y));
            uses.bounds = (left, top, right - left, bottom - top);
            uses.bricks.push(*brick);
        }
    }

    Ok(found.into_values().collect())
}

// The value a field takes from a variable: a width or a height linked to a length is drawn at its
// page's scale (docs/specs/formulas.md, item 23), any other value as it is
fn drawn_value(
    connection: &Connection,
    brick: i64,
    field: &str,
    millimetres: Option<f64>,
    value: &Value,
) -> Result<Value, DbError> {
    let (Some(length), "width" | "height") = (millimetres, field) else {
        return Ok(value.clone());
    };
    let Some(page) = crate::blocks::page_of(connection, brick)? else {
        return Ok(json!(length));
    };
    let scale: f64 = connection
        .prepare_cached("SELECT mm FROM page WHERE id = ?1")?
        .query_row([page], |row| row.get(0))?;

    Ok(json!(length * scale))
}

/// write_lengths
///
/// Args:    connection: in a write transaction
/// Returns: the last change logged (0 for none): every width and height linked to a length drawn again
/// Purpose: a page's scale changed
pub fn write_lengths(connection: &Connection) -> Result<i64, DbError> {
    let variables: Vec<i64> = connection
        .prepare("SELECT DISTINCT variable FROM brick_link WHERE field IN ('width', 'height')")?
        .query_map([], |row| row.get(0))?
        .collect::<Result<_, _>>()?;
    let mut seq = 0;

    for id in variables {
        if let Some(variable) = variable_by_id(connection, id)?
            && variable.millimetres().is_some()
            && let Some(number) = variable.number
        {
            seq = seq.max(write_followers(connection, id, &json!(number))?);
        }
    }

    Ok(seq)
}

// The bricks that follow a variable given its new value, each logged; the last change's number
pub(crate) fn write_followers(
    connection: &Connection,
    variable: i64,
    value: &Value,
) -> Result<i64, DbError> {
    let links: Vec<(i64, String)> = connection
        .prepare_cached("SELECT brick, field FROM brick_link WHERE variable = ?1 ORDER BY brick")?
        .query_map([variable], |row| Ok((row.get(0)?, row.get(1)?)))?
        .collect::<Result<_, _>>()?;
    let mut seq = 0;
    let mut gone = Vec::new();
    let length = if links.is_empty() {
        None
    } else {
        variable_by_id(connection, variable)?.and_then(|variable| variable.millimetres())
    };

    for (brick, field) in links {
        let exists: Option<i64> = connection
            .query_row("SELECT 1 FROM brick WHERE id = ?1", [brick], |row| {
                row.get(0)
            })
            .optional()?;

        if exists.is_none() {
            gone.push((brick, field));
            continue;
        }

        let value = drawn_value(connection, brick, &field, length, value)?;

        if write_value(connection, brick, &field, &value)? {
            seq = log_as_it_is(connection, brick)?;
        }
    }

    // The links of bricks deleted since go with them
    for (brick, field) in gone {
        connection.execute(
            "DELETE FROM brick_link WHERE brick = ?1 AND field = ?2",
            params![brick, field],
        )?;
    }

    Ok(seq)
}

// The values a field reads on a brick: (shape, width, height, look, layout, border, border_width,
// text_size, text_px, font, line_height)
type Held = (u8, f64, f64, u32, u32, u8, u8, u8, u8, u8, u8);

fn held_of(connection: &Connection, brick: i64) -> Result<Option<Held>, DbError> {
    Ok(connection
        .query_row(
            "SELECT shape, width, height, look, layout, border, border_width, text_size, text_px,
               font, line_height FROM brick WHERE id = ?1",
            [brick],
            |row| {
                Ok((
                    row.get(0)?,
                    row.get(1)?,
                    row.get(2)?,
                    row.get(3)?,
                    row.get(4)?,
                    row.get(5)?,
                    row.get(6)?,
                    row.get(7)?,
                    row.get(8)?,
                    row.get(9)?,
                    row.get(10)?,
                ))
            },
        )
        .optional()?)
}

// A field's value on a brick, as a number or a style's values
fn value_on(held: &Held, field: &str) -> Value {
    let &(
        shape,
        width,
        height,
        look,
        layout,
        border,
        border_width,
        text_size,
        text_px,
        font,
        line_height,
    ) = held;
    let units = text_units(text_size_code(text_size, text_px));

    match field {
        "width" => json!(width),
        "height" => json!(height),
        "corners" => {
            let radius = free_look_of(look).radius;
            json!(if shape == SHAPE_FRAME && radius != PILL_RADIUS {
                frame_radius(radius)
            } else {
                radius
            })
        }
        "gap" => json!(layout_gap(unpack_layout(layout))),
        "padding" => json!(layout_padding(unpack_layout(layout))),
        "borderWidth" => json!(f64::from(border_halves(border, border_width)) / 2.0),
        "textSize" => json!(units),
        STYLE_FIELD => TextStyle {
            font,
            size: units,
            line_height,
        }
        .json(),
        _ => Value::Null,
    }
}

// Whether two values of a field are the same
fn same_value(a: &Value, b: &Value) -> bool {
    match (a.as_f64(), b.as_f64()) {
        (Some(a), Some(b)) => (a - b).abs() < SAME_NUMBER,
        _ => match (TextStyle::parse(a), TextStyle::parse(b)) {
            (Ok(a), Ok(b)) => {
                a.font == b.font
                    && (a.size - b.size).abs() < SAME_NUMBER
                    && a.line_height == b.line_height
            }
            _ => false,
        },
    }
}

// A variable's value written in a field of a brick, as the inspector writes it; whether it changed.
// A field the brick does not take (corners on an ellipse, a gap without a layout, a style on a
// picture) is left
fn write_value(
    connection: &Connection,
    brick: i64,
    field: &str,
    value: &Value,
) -> Result<bool, DbError> {
    let Some(held) = held_of(connection, brick)? else {
        return Ok(false);
    };

    if same_value(&value_on(&held, field), value) {
        return Ok(false);
    }

    let (shape, _, _, look, layout, ..) = held;
    let number = value.as_f64().unwrap_or(0.0);
    let side = number.clamp(1.0, MAX_BRICK_SIDE);

    let written = match field {
        "width" => connection.execute(
            "UPDATE brick SET width = ?2 WHERE id = ?1",
            params![brick, side],
        )?,
        "height" => connection.execute(
            "UPDATE brick SET height = ?2 WHERE id = ?1",
            params![brick, side],
        )?,
        "corners" => {
            let radius = (number.round().max(0.0) as u32).min(PILL_RADIUS);
            let mut free = free_look_of(look);
            free.radius = if shape == SHAPE_FRAME && radius != PILL_RADIUS {
                frame_radius(radius)
            } else {
                radius
            };
            connection.execute(
                "UPDATE brick SET look = ?2 WHERE id = ?1",
                params![brick, pack_free_look(free)],
            )?
        }
        "gap" | "padding" => {
            let mut unpacked = unpack_layout(layout);

            if unpacked.mode == LAYOUT_NONE {
                return Ok(false);
            }

            let spacing = (number.round().max(0.0) as u32).min(MAX_FREE_SPACING);
            let (gap, padding) = (
                layout_gap(unpacked).round() as u32,
                layout_padding(unpacked).round() as u32,
            );
            unpacked.free = true;
            unpacked.gap = if field == "gap" {
                spacing
            } else {
                gap.min(MAX_FREE_SPACING)
            };
            unpacked.padding = if field == "padding" {
                spacing
            } else {
                padding.min(MAX_FREE_SPACING)
            };
            connection.execute(
                "UPDATE brick SET layout = ?2 WHERE id = ?1",
                params![brick, pack_layout(unpacked)],
            )?
        }
        "borderWidth" => {
            let halves = (number * 2.0).round().clamp(0.0, 24.0) as u8;
            let (border, border_width) = border_of_width(halves);
            connection.execute(
                "UPDATE brick SET border = ?2, border_width = ?3 WHERE id = ?1",
                params![brick, border, border_width],
            )?
        }
        "textSize" => {
            let (text_size, text_px) = text_of_size(number);
            connection.execute(
                "UPDATE brick SET text_size = ?2, text_px = ?3 WHERE id = ?1",
                params![brick, text_size, text_px],
            )?
        }
        STYLE_FIELD => {
            if WITHOUT_TEXT.contains(&shape) {
                return Ok(false);
            }

            let Ok(style) = TextStyle::parse(value) else {
                return Ok(false);
            };
            let (text_size, text_px) = text_of_size(style.size);
            connection.execute(
                "UPDATE brick SET font = ?2, line_height = ?3, text_size = ?4, text_px = ?5
                 WHERE id = ?1",
                params![brick, style.font, style.line_height, text_size, text_px],
            )?
        }
        _ => 0,
    };

    Ok(written > 0)
}

/// lengths_drawn
///
/// Args:    connection: not in a transaction; bricks: those a person's batch changed
/// Returns: once the lengths given whose drawing was changed by hand are what it draws at its page's
///          scale, their links kept and all that follows them calculated again
/// Purpose: an arm made longer on its drawing is longer in the calculation (docs/specs/formulas.md, use
///          case 3). A length a formula gives is not typed: its drawing is cut from it, as any value
pub fn lengths_drawn(connection: &Connection, bricks: &[i64]) -> Result<(), DbError> {
    let mut changes: Vec<Value> = Vec::new();
    let mut seen = HashSet::new();

    for (brick, field, id) in links_of(connection, bricks)? {
        if !matches!(field.as_str(), "width" | "height") {
            continue;
        }

        let Some(variable) = variable_by_id(connection, id)? else {
            continue;
        };
        let (None, Some(number), Some(length), Some(held)) = (
            &variable.formula,
            variable.number,
            variable.millimetres(),
            held_of(connection, brick)?,
        ) else {
            continue;
        };
        let drawn = drawn_value(connection, brick, &field, Some(length), &json!(number))?;
        let now = value_on(&held, &field);
        let (Some(was), Some(is)) = (drawn.as_f64(), now.as_f64()) else {
            continue;
        };

        // Several drawings of one length changed at once: the first says it, the others follow
        if was > 0.0 && is > 0.0 && !same_value(&now, &drawn) && seen.insert(id) {
            let given = rounded(number * is / was);
            let unit = variable.unit.as_deref().unwrap_or("");
            changes.push(json!({ "id": id, "input": format!("{given} {unit}") }));
        }
    }

    if !changes.is_empty() {
        let transaction = crate::db::nested(connection)?;
        set_variables(&transaction, &json!({ "variables": changes }))?;
        transaction.commit()?;
    }

    Ok(())
}

// A length read off a drawing, with six figures: a pixel more or less says no more
fn rounded(value: f64) -> f64 {
    format!("{value:.5e}").parse().unwrap_or(value)
}

/// cut_differing
///
/// Args:    connection: in a write transaction; bricks: those a batch changed
/// Returns: how many links were cut: those whose brick no longer holds its variable's value (a
///          value typed, a colour or a size picked that is no variable's)
/// Purpose: typing a value cuts the link of that field alone (docs/specs/variables-and-prefabs.md,
///          item 12), whoever wrote it, with no word of links in the batch. A length given is changed
///          by its drawing instead (`lengths_drawn`, before)
pub fn cut_differing(connection: &Connection, bricks: &[i64]) -> Result<usize, DbError> {
    let any: bool =
        connection.query_row("SELECT EXISTS (SELECT 1 FROM brick_link)", [], |row| {
            row.get(0)
        })?;

    if !any {
        return Ok(0);
    }

    let mut cut = 0;
    // Each variable's value, and its length in millimetres when it is one
    let mut values: HashMap<i64, (Value, Option<f64>)> = HashMap::new();

    for (brick, field, variable) in links_of(connection, bricks)? {
        let Some(held) = held_of(connection, brick)? else {
            continue;
        };

        if let std::collections::hash_map::Entry::Vacant(entry) = values.entry(variable) {
            let found = variable_by_id(connection, variable)?;
            let length = found.as_ref().and_then(Variable::millimetres);
            let value = match found {
                Some(Variable {
                    style: Some(style), ..
                }) => style.json(),
                Some(Variable {
                    number: Some(number),
                    ..
                }) => Value::from(number),
                _ => Value::Null,
            };
            entry.insert((value, length));
        }

        let (value, length) = &values[&variable];
        let value = drawn_value(connection, brick, &field, *length, value)?;

        if !same_value(&value_on(&held, &field), &value) {
            cut += connection.execute(
                "DELETE FROM brick_link WHERE brick = ?1 AND field = ?2",
                params![brick, field],
            )?;
        }
    }

    Ok(cut)
}

/// PaintKey
///
/// Usage:  a colour a page paints with: one of the board's own (8 to 254, the same in every row),
/// or a theme's index in the row of the field (a fill's or a line's).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub enum PaintKey {
    Own(u8),
    Fill(u8),
    Line(u8),
}

impl PaintKey {
    fn json(self, colours: &HashMap<u8, u32>, count: i64) -> Value {
        let (paint, row, rgba) = match self {
            Self::Own(id) => (id, "own", colours.get(&id).copied().unwrap_or(0xff)),
            Self::Fill(index) => (
                index,
                "fill",
                (BRICK_FILLS[usize::from(index) & 7] << 8) | 0xff,
            ),
            Self::Line(index) => (
                index,
                "color",
                (BRICK_COLORS[usize::from(index) & 7] << 8) | 0xff,
            ),
        };

        json!({ "paint": paint, "row": row, "rgba": hex_of(rgba), "count": count })
    }
}

// The objects that paint with each colour, by its index: in the row of the fills, in the lines'
struct PaintTally {
    fill: [i64; 256],
    line: [i64; 256],
}

impl Default for PaintTally {
    fn default() -> Self {
        Self {
            fill: [0; 256],
            line: [0; 256],
        }
    }
}

impl PaintTally {
    // A brick that paints with those: a picture has no fill nor colour of its own, a stroke's and an
    // icon's colour is its line's
    fn brick(&mut self, shape: u8, fill: u8, color: u8, stroke: Option<u8>) {
        if shape == SHAPE_IMAGE {
            return;
        }

        if shape != SHAPE_STROKE && shape != SHAPE_ICON {
            self.fill[usize::from(fill)] += 1;
        }

        self.line[usize::from(color)] += 1;

        if let Some(stroke) = stroke {
            self.line[usize::from(stroke)] += 1;
        }
    }

    // A look past the columns, each of its colours once
    fn style(&mut self, style: &str) {
        let paints: HashSet<u8> = parse_style(style).paints().into_iter().collect();

        for paint in paints {
            self.fill[usize::from(paint)] += 1;
        }
    }

    fn add(&mut self, other: &Self) {
        for (into, from) in [(&mut self.fill, &other.fill), (&mut self.line, &other.line)] {
            for (count, more) in into.iter_mut().zip(from) {
                *count += more;
            }
        }
    }

    // How many objects paint with each colour, those of the board's own the same in both rows
    fn counts(&self) -> HashMap<PaintKey, i64> {
        let mut counts: HashMap<PaintKey, i64> = HashMap::new();

        for paint in 0..=u8::MAX {
            let at = usize::from(paint);
            let keys = if paint >= FIRST_BOARD_COLOR {
                [PaintKey::Own(paint), PaintKey::Own(paint)]
            } else {
                [PaintKey::Fill(paint), PaintKey::Line(paint)]
            };

            for (key, count) in keys.into_iter().zip([self.fill[at], self.line[at]]) {
                if count > 0 {
                    *counts.entry(key).or_default() += count;
                }
            }
        }

        counts
    }
}

// The bricks of a page tallied from its chunks, where their colours are columns of a byte a brick,
// rather than from their rows, a table of 180 MB at a million bricks; those changed after the last
// bake are left out of the chunks and read from their rows
fn tally_bricks(
    connection: &Connection,
    region: i64,
    tally: &mut PaintTally,
) -> Result<(), DbError> {
    let mut changed: Vec<u64> = connection
        .prepare_cached("SELECT brick_id FROM brick_change WHERE seq > (SELECT baked FROM board)")?
        .query_map([], |row| row.get::<_, i64>(0).map(|id| id as u64))?
        .collect::<Result<_, _>>()?;
    changed.sort_unstable();
    changed.dedup();

    const COLUMNS: &str = "SELECT shape, fill, color, stroke_color, style_more FROM brick";

    // A page written whole a moment ago: its rows read in their order, sooner than one by one
    if changed.len() > MANY_CHANGED {
        let mut rows = connection.prepare_cached(&format!("{COLUMNS} WHERE {REGION} = ?1"))?;

        return tally_rows(rows.query([region])?, tally);
    }

    let chunks: Vec<Vec<u8>> = connection
        .prepare_cached(&format!(
            "SELECT bytes FROM board_chunk WHERE {CHUNK_REGION} = ?1"
        ))?
        .query_map([region], |row| row.get(0))?
        .collect::<Result<_, _>>()?;
    tally_chunks(&chunks, &changed, tally)?;

    let mut live =
        connection.prepare_cached(&format!("{COLUMNS} WHERE id = ?1 AND {REGION} = ?2"))?;

    for id in changed {
        tally_rows(live.query(params![id as i64, region])?, tally)?;
    }

    Ok(())
}

// Bricks read from their rows tallied: shape, fill, color, stroke_color, style_more
fn tally_rows(mut rows: rusqlite::Rows<'_>, tally: &mut PaintTally) -> Result<(), DbError> {
    while let Some(row) = rows.next()? {
        tally.brick(row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?);
        let style = row.get_ref(4)?.as_str()?;

        if !style.is_empty() {
            tally.style(style);
        }
    }

    Ok(())
}

// The bricks changed since the last bake past which a page's rows are all read: the time of a million
// read in turn is that of some hundreds of thousands looked for one by one
const MANY_CHANGED: usize = 250_000;

// The threads a page's chunks are tallied on: most of the time is their gunzipping, and a few share it
// without taking the machine from the bakes and the page
const TALLY_THREADS: usize = 4;

// The chunks' bricks tallied but those changed since (sorted ids), a large page's on a few threads
fn tally_chunks(
    chunks: &[Vec<u8>],
    changed: &[u64],
    tally: &mut PaintTally,
) -> Result<(), DbError> {
    let threads = TALLY_THREADS.min(chunks.len());

    if threads < 2 {
        for chunk in chunks {
            tally_chunk(chunk, changed, tally)?;
        }

        return Ok(());
    }

    let next = AtomicUsize::new(0);
    let parts = std::thread::scope(|scope| {
        let workers: Vec<_> = (0..threads)
            .map(|_| {
                scope.spawn(|| -> Result<PaintTally, DbError> {
                    let mut part = PaintTally::default();

                    while let Some(chunk) = chunks.get(next.fetch_add(1, Ordering::Relaxed)) {
                        tally_chunk(chunk, changed, &mut part)?;
                    }

                    Ok(part)
                })
            })
            .collect();

        workers
            .into_iter()
            .map(|worker| {
                worker
                    .join()
                    .unwrap_or_else(|_| Err("Counting a page's colours failed.".into()))
            })
            .collect::<Result<Vec<_>, _>>()
    })?;

    for part in &parts {
        tally.add(part);
    }

    Ok(())
}

// A chunk as stored, gzipped, tallied but for the bricks changed since
fn tally_chunk(chunk: &[u8], changed: &[u64], tally: &mut PaintTally) -> Result<(), DbError> {
    let mut bytes = Vec::with_capacity(chunk.len() * 3);
    GzDecoder::new(chunk).read_to_end(&mut bytes)?;
    let paints = chunk_paints(&bytes)?;
    let kept = |i: usize| changed.is_empty() || changed.binary_search(&paints.ids[i]).is_err();

    for i in (0..paints.ids.len()).filter(|&i| kept(i)) {
        tally.brick(
            paints.shape[i],
            paints.fill[i],
            paints.color[i],
            paints.stroke_color[i],
        );
    }

    for (_, style) in paints.styles.iter().filter(|(i, _)| kept(*i)) {
        tally.style(style);
    }

    Ok(())
}

/// page_colours
///
/// Args:    connection: in a transaction, so its chunks and its changes are of one state; region: a
///          page's
/// Returns: the colours its bricks and arrows paint with and how many objects each, the most used
///          first: `[{ "paint", "row": "own" | "fill" | "color", "rgba", "count" }]`. Pictures and
///          icons in their own colours are left out: an icon's colour is its `color`, counted
/// Purpose: the inspector's "Colours" section with nothing selected (item 15)
pub fn page_colours(connection: &Connection, region: i64) -> Result<Value, DbError> {
    let mut tally = PaintTally::default();
    tally_bricks(connection, region, &mut tally)?;

    // Tallied here rather than grouped by SQLite, which sorts them first: half the time
    let mut arrows = connection.prepare_cached(&format!(
        "SELECT color FROM arrow WHERE {ARROW_REGION} = ?1"
    ))?;

    for color in arrows.query_map([region], |row| row.get::<_, u8>(0))? {
        tally.line[usize::from(color?)] += 1;
    }

    let counts = tally.counts();
    let colours: HashMap<u8, u32> = crate::colours::board_colours(connection)?
        .into_iter()
        .collect();
    let mut sorted: Vec<(PaintKey, i64)> = counts.into_iter().collect();
    sorted.sort_by(|a, b| b.1.cmp(&a.1).then(a.0.cmp(&b.0)));

    Ok(Value::Array(
        sorted
            .into_iter()
            .map(|(key, count)| key.json(&colours, count))
            .collect(),
    ))
}

/// Recoloured
///
/// Usage:  a page recoloured: the bricks and arrows rewritten (none when the colour's own row was
/// changed, no other page painting with it), the paint they now hold and the last change logged.
#[derive(Debug, Default, PartialEq)]
pub struct Recoloured {
    pub bricks: Vec<i64>,
    pub arrows: Vec<i64>,
    pub paint: u8,
    pub seq: i64,
}

/// RecolourTo
///
/// Usage:  what a colour of a page becomes: a value (a plain colour, numbered when new), or a paint
/// the board holds (a colour variable's, put in its place).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum RecolourTo {
    Value(u32),
    Paint(u8),
}

/// painted_on_page
///
/// Args:    connection; region: a page's; key: a colour as page_colours keys it
/// Returns: the bricks and the arrows of the page that paint with it, by id
/// Purpose: a colour's row pressed selects what uses it (item 19)
pub fn painted_on_page(
    connection: &Connection,
    region: i64,
    key: PaintKey,
) -> Result<(Vec<i64>, Vec<i64>), DbError> {
    let (fill, line) = match key {
        PaintKey::Own(id) => (Some(id), Some(id)),
        PaintKey::Fill(index) => (Some(index), None),
        PaintKey::Line(index) => (None, Some(index)),
    };
    let (fill, line) = (fill.map_or(-1, i64::from), line.map_or(-1, i64::from));
    let mut bricks = Vec::new();
    let mut read = connection.prepare(&format!(
        "SELECT id, fill, color, stroke_color, shape, style_more FROM brick WHERE {REGION} = ?1
           AND (fill = ?2 OR color = ?3 OR stroke_color = ?3 OR style_more <> '') ORDER BY id"
    ))?;

    for row in read.query_map(params![region, fill, line], |row| {
        Ok((
            row.get::<_, i64>(0)?,
            row.get::<_, i64>(1)?,
            row.get::<_, i64>(2)?,
            row.get::<_, Option<i64>>(3)?,
            row.get::<_, u8>(4)?,
            row.get::<_, String>(5)?,
        ))
    })? {
        let (id, brick_fill, color, stroke, shape, style) = row?;
        let painted = (brick_fill == fill && shape != SHAPE_IMAGE)
            || color == line
            || stroke == Some(line)
            || (fill >= 0
                && parse_style(&style)
                    .paints()
                    .contains(&u8::try_from(fill).unwrap_or(255)));

        if painted {
            bricks.push(id);
        }
    }

    let arrows = connection
        .prepare(&format!(
            "SELECT id FROM arrow WHERE {ARROW_REGION} = ?1 AND color = ?2 ORDER BY id"
        ))?
        .query_map(params![region, line], |row| row.get(0))?
        .collect::<Result<_, _>>()?;

    Ok((bricks, arrows))
}

/// recolour_page
///
/// Args:    connection: in a write transaction; region: a page's; from: the colour changed, as
///          page_colours keys it; to: its new value, 0xRRGGBBAA; only: the bricks and arrows to
///          rewrite, None for all of the page's that paint with it
/// Returns: what was rewritten; a BatchError (400) when the board's colours are full
/// Purpose: a colour that is no variable changed on a whole page, in one step (item 17): its row
///          alone when it is a plain colour of the board no other page paints with (the chunks
///          untouched), else written on the bricks that paint with it
pub fn recolour_page(
    connection: &Connection,
    region: i64,
    from: PaintKey,
    to: RecolourTo,
    only: Option<(&[i64], &[i64])>,
) -> Result<Recoloured, DbError> {
    let paint = match to {
        RecolourTo::Paint(paint) => Some(paint),
        RecolourTo::Value(_) => None,
    };
    let to = match to {
        RecolourTo::Value(rgba) => rgba,
        RecolourTo::Paint(_) => 0,
    };

    if only.is_none()
        && paint.is_none()
        && let PaintKey::Own(id) = from
        && !named(connection, id)?
        && !used_elsewhere(connection, id, region)?
    {
        let holder: Option<u8> = connection
            .query_row(
                "SELECT id FROM colour WHERE rgba = ?1 AND named = 0 AND id <> ?2",
                params![to, id],
                |row| row.get(0),
            )
            .optional()?;

        if holder.is_none() {
            connection.execute("UPDATE colour SET rgba = ?2 WHERE id = ?1", params![id, to])?;
            repaint_preview(connection)?;
            bump(connection)?;

            return Ok(Recoloured {
                paint: id,
                ..Recoloured::default()
            });
        }
    }

    let (fill_to, line_to) = match paint {
        Some(paint) => (paint, paint),
        None => (
            crate::colours::colour_id(connection, to, &BRICK_FILLS)?,
            crate::colours::colour_id(connection, to, &BRICK_COLORS)?,
        ),
    };
    let mut done = Recoloured {
        paint: fill_to,
        ..Recoloured::default()
    };
    let (fill_from, line_from) = match from {
        PaintKey::Own(id) => (Some(id), Some(id)),
        PaintKey::Fill(index) => (Some(index), None),
        PaintKey::Line(index) => (None, Some(index)),
    };
    let bricks: Vec<i64> = match only {
        Some((bricks, _)) => bricks.to_vec(),
        None => connection
            .prepare(&format!(
                "SELECT id FROM brick WHERE {REGION} = ?1 AND (fill = ?2 OR color = ?3
                   OR stroke_color = ?3 OR style_more <> '') ORDER BY id"
            ))?
            .query_map(
                params![
                    region,
                    fill_from.map_or(-1, i64::from),
                    line_from.map_or(-1, i64::from)
                ],
                |row| row.get(0),
            )?
            .collect::<Result<_, _>>()?,
    };
    let mut read = connection
        .prepare_cached("SELECT fill, color, stroke_color, style_more FROM brick WHERE id = ?1")?;

    for id in bricks {
        let Some((fill, color, stroke, style)) = read
            .query_row([id], |row| {
                Ok((
                    row.get::<_, u8>(0)?,
                    row.get::<_, u8>(1)?,
                    row.get::<_, Option<u8>>(2)?,
                    row.get::<_, String>(3)?,
                ))
            })
            .optional()?
        else {
            continue;
        };
        let fill = if Some(fill) == fill_from {
            fill_to
        } else {
            fill
        };
        let color = if Some(color) == line_from {
            line_to
        } else {
            color
        };
        let stroke = stroke.map(|stroke| {
            if Some(stroke) == line_from {
                line_to
            } else {
                stroke
            }
        });
        let mut look = parse_style(&style);
        let swapped = swap_paint(&mut look, fill_from.unwrap_or(255), fill_to);
        let style = if swapped { format_style(&look) } else { style };
        let changed = connection.execute(
            "UPDATE brick SET fill = ?2, color = ?3, stroke_color = ?4, style_more = ?5
             WHERE id = ?1 AND (fill <> ?2 OR color <> ?3 OR stroke_color IS NOT ?4
               OR style_more <> ?5)",
            params![id, fill, color, stroke, style],
        )?;

        if changed > 0 {
            done.seq = log_as_it_is(connection, id)?;
            done.bricks.push(id);
        }
    }

    if let Some(line_from) = line_from {
        let arrows: Vec<i64> = match only {
            Some((_, arrows)) => arrows.to_vec(),
            None => connection
                .prepare(&format!(
                    "SELECT id FROM arrow WHERE {ARROW_REGION} = ?1 AND color = ?2 ORDER BY id"
                ))?
                .query_map(params![region, line_from], |row| row.get(0))?
                .collect::<Result<_, _>>()?,
        };

        for id in arrows {
            let changed = connection.execute(
                "UPDATE arrow SET color = ?2 WHERE id = ?1 AND color = ?3",
                params![id, line_to, line_from],
            )?;

            if changed > 0 {
                done.seq = crate::arrows::log_arrow_as_it_is(connection, id)?;
                done.arrows.push(id);
            }
        }
    }

    Ok(done)
}

fn named(connection: &Connection, id: u8) -> Result<bool, DbError> {
    Ok(connection
        .query_row("SELECT named FROM colour WHERE id = ?1", [id], |row| {
            row.get::<_, bool>(0)
        })
        .optional()?
        .unwrap_or(true))
}

// Whether a brick or an arrow off the page paints with a colour
fn used_elsewhere(connection: &Connection, id: u8, region: i64) -> Result<bool, DbError> {
    let direct: bool = connection.query_row(
        &format!(
            "SELECT EXISTS (SELECT 1 FROM brick WHERE (fill = ?1 OR color = ?1 OR stroke_color = ?1)
               AND {REGION} <> ?2)
             OR EXISTS (SELECT 1 FROM arrow WHERE color = ?1 AND {ARROW_REGION} <> ?2)"
        ),
        params![id, region],
        |row| row.get(0),
    )?;

    if direct {
        return Ok(true);
    }

    let mut styles = connection.prepare(&format!(
        "SELECT style_more FROM brick WHERE style_more <> '' AND {REGION} <> ?1"
    ))?;

    for style in styles.query_map([region], |row| row.get::<_, String>(0))? {
        if parse_style(&style?).paints().contains(&id) {
            return Ok(true);
        }
    }

    Ok(false)
}

/// page_lists
///
/// Args:    connection
/// Returns: each page's own colours and text styles, as its settings give them (`colours`:
///          `[{ name, rgba }]`, `textStyles`: `[{ name, font, size, lineHeight }]`),
///          by page: the variables made from its lists or by its settings, their name without
///          their group
pub fn page_lists(connection: &Connection) -> Result<BTreeMap<i64, PageLists>, DbError> {
    let mut lists: BTreeMap<i64, PageLists> = BTreeMap::new();

    for variable in read_variables(connection)? {
        let Some(page) = variable.page else {
            continue;
        };
        let name = variable
            .name
            .rsplit_once('/')
            .map_or(variable.name.as_str(), |(_, name)| name);
        let entry = lists.entry(page).or_default();

        match (variable.rgba, variable.style) {
            (Some(rgba), _) if variable.kind == KIND_COLOUR => entry.0.push(json!({
                "name": name,
                "rgba": rgba,
            })),
            (_, Some(style)) => entry.1.push(json!({
                "name": name,
                "font": style.font,
                "size": style.size as i64,
                "lineHeight": style.line_height,
            })),
            _ => {}
        }
    }

    Ok(lists)
}

// A page's group: its title, or "Page <id>" for one without
fn page_group(connection: &Connection, page: i64) -> Result<String, DbError> {
    let title: Option<String> = connection
        .query_row("SELECT title FROM page WHERE id = ?1", [page], |row| {
            row.get(0)
        })
        .optional()?;
    let title = title
        .map(|title| title.replace('/', " ").trim().to_owned())
        .filter(|title| !title.is_empty())
        .unwrap_or_else(|| format!("Page {page}"));

    Ok(title.chars().take(MAX_NAME / 2).collect())
}

// A page's colour or style named in its group, its own name kept: "Title/Brand", else
// "Title 12/Brand" when another page of the same title has one of that name, else a number after it
fn page_name(
    connection: &Connection,
    page: i64,
    group: &str,
    name: &str,
) -> Result<String, DbError> {
    let own = name.replace('/', " ").trim().to_owned();

    let home = crate::lines::default_home(connection)?;

    for candidate in [format!("{group}/{own}"), format!("{group} {page}/{own}")] {
        if candidate.chars().count() <= MAX_NAME && !name_taken(connection, home, &candidate, 0)? {
            return Ok(candidate);
        }
    }

    free_name(connection, &format!("{group} {page}"), name, 0)
}

// A name in a group that no other variable has: "Group/Name", then "Group/Name 2"
fn free_name(
    connection: &Connection,
    group: &str,
    name: &str,
    except: i64,
) -> Result<String, DbError> {
    let base: String = format!("{group}/{}", name.replace('/', " ").trim())
        .chars()
        .take(MAX_NAME - 4)
        .collect();
    let mut candidate = base.clone();
    let mut n = 2;

    let home = crate::lines::default_home(connection)?;

    while name_taken(connection, home, &candidate, except)? {
        candidate = format!("{base} {n}");
        n += 1;
    }

    Ok(candidate)
}

/// write_page_colours
///
/// Args:    connection: in a write transaction; page: its id; colours: its list, (name, rgba),
///          in order
/// Returns: once the page's colour variables are those: one kept by its name takes its new value
///          and place, a new one is made, one left out deleted (what used it keeps its value)
/// Purpose: a page's settings, from the inspector and `set_page_style`
pub fn write_page_colours(
    connection: &Connection,
    page: i64,
    colours: &[(String, i64)],
) -> Result<(), DbError> {
    write_page_list(
        connection,
        page,
        KIND_COLOUR,
        colours
            .iter()
            .map(|(name, rgba)| (name.clone(), json!(hex_of(*rgba as u32))))
            .collect(),
    )
}

/// write_page_styles
///
/// Args:    connection: in a write transaction; page; styles: (name, font, size, line height)
/// Returns: once the page's text style variables are those, as write_page_colours does, the texts
///          linked to one following its new values
pub fn write_page_styles(
    connection: &Connection,
    page: i64,
    styles: &[(String, i64, i64, i64)],
) -> Result<(), DbError> {
    write_page_list(
        connection,
        page,
        KIND_STYLE,
        styles
            .iter()
            .map(|(name, font, size, line_height)| {
                (
                    name.clone(),
                    json!({ "font": font, "size": size, "lineHeight": line_height }),
                )
            })
            .collect(),
    )
}

fn write_page_list(
    connection: &Connection,
    page: i64,
    kind: i64,
    list: Vec<(String, Value)>,
) -> Result<(), DbError> {
    let group = page_group(connection, page)?;
    // The page's own, and those of its group left by a page that is gone: a page deleted and
    // restored takes back its variables, with the links on its bricks
    let pages: HashSet<i64> = connection
        .prepare("SELECT id FROM page")?
        .query_map([], |row| row.get(0))?
        .collect::<Result<_, _>>()?;
    let prefixes = [format!("{group}/"), format!("{group} {page}/")];
    let own: Vec<Variable> = read_variables(connection)?
        .into_iter()
        .filter(|variable| {
            variable.kind == kind
                && match variable.page {
                    Some(held) if held == page => true,
                    Some(held) => {
                        !pages.contains(&held)
                            && prefixes
                                .iter()
                                .any(|prefix| variable.name.starts_with(prefix))
                    }
                    None => false,
                }
        })
        .collect();
    let short = |variable: &Variable| -> String {
        variable
            .name
            .rsplit_once('/')
            .map_or(variable.name.clone(), |(_, name)| name.to_owned())
    };
    let base_ord: i64 = connection.query_row(
        "SELECT coalesce(max(ord), -1) + 1 FROM variable",
        [],
        |row| row.get(0),
    )?;
    let mut kept = HashSet::new();
    let mut changes = Vec::new();

    for (at, (name, value)) in list.iter().enumerate() {
        match own
            .iter()
            .find(|variable| short(variable) == *name && !kept.contains(&variable.id))
        {
            Some(variable) => {
                kept.insert(variable.id);
                changes.push(json!({ "id": variable.id, "value": value, "page": page, "ord": variable.ord.min(base_ord + at as i64) }));
            }
            None => {
                let full = page_name(connection, page, &group, name)?;
                changes.push(json!({
                    "name": full,
                    "kind": kind_name(kind),
                    "value": value,
                    "page": page,
                    "ord": base_ord + at as i64,
                }));
            }
        }
    }

    let deleted: Vec<i64> = own
        .iter()
        .filter(|variable| !kept.contains(&variable.id))
        .map(|variable| variable.id)
        .collect();
    set_variables(
        connection,
        &json!({ "variables": changes, "delete": deleted }),
    )?;

    Ok(())
}

/// from_page_lists
///
/// Args:    connection: in a write transaction
/// Returns: how many colours and styles of the pages became variables
/// Purpose: the pages' colours and text styles of before made variables, in a group of the page's
///          title (item 13): what is drawn on the page in exactly one of those colours (a board's
///          own colour of that value, or a theme's that paints the same in every row it is read
///          from) takes the variable's colour, and a text in exactly one of those styles is linked
///          to it, so that it follows from the first day and draws the same pixels. Run at every
///          start: nothing to do once the lists are emptied
pub fn from_page_lists(connection: &Connection) -> Result<usize, DbError> {
    let colours: Vec<(i64, String, u32)> = connection
        .prepare("SELECT page, name, rgba FROM page_colour ORDER BY page, ord")?
        .query_map([], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)))?
        .collect::<Result<_, _>>()?;
    let styles: Vec<(i64, String, u8, f64, u8)> = connection
        .prepare(
            "SELECT page, name, font, size_px, line_height FROM page_text_style ORDER BY page, ord",
        )?
        .query_map([], |row| {
            Ok((
                row.get(0)?,
                row.get(1)?,
                row.get(2)?,
                row.get(3)?,
                row.get(4)?,
            ))
        })?
        .collect::<Result<_, _>>()?;

    if colours.is_empty() && styles.is_empty() {
        return Ok(0);
    }

    let mut ord: i64 = connection.query_row(
        "SELECT coalesce(max(ord), -1) + 1 FROM variable",
        [],
        |row| row.get(0),
    )?;
    // The colours of one page given once: a page listing a value twice links it to the first
    let mut taken: HashSet<(i64, u32)> = HashSet::new();

    for (page, name, rgba) in &colours {
        let region: Option<i64> = connection
            .query_row("SELECT region FROM page WHERE id = ?1", [page], |row| {
                row.get(0)
            })
            .optional()?;
        let Some(region) = region else {
            continue;
        };
        let group = page_group(connection, *page)?;
        let full = page_name(connection, *page, &group, name)?;
        let colour = named_colour(connection, *rgba, None)?;
        connection.execute(
            "INSERT INTO variable (name, kind, colour, ord, page) VALUES (?1, ?2, ?3, ?4, ?5)",
            params![full, KIND_COLOUR, colour, ord, page],
        )?;
        ord += 1;

        if !taken.insert((*page, *rgba)) {
            continue;
        }

        link_page_colour(connection, region, *rgba, colour)?;
    }

    for (page, name, font, size, line_height) in &styles {
        let region: Option<i64> = connection
            .query_row("SELECT region FROM page WHERE id = ?1", [page], |row| {
                row.get(0)
            })
            .optional()?;
        let Some(region) = region else {
            continue;
        };
        let group = page_group(connection, *page)?;
        let full = page_name(connection, *page, &group, name)?;
        let style = TextStyle {
            font: *font,
            size: *size,
            line_height: *line_height,
        };
        connection.execute(
            "INSERT INTO variable (name, kind, style, ord, page) VALUES (?1, ?2, ?3, ?4, ?5)",
            params![full, KIND_STYLE, style.json().to_string(), ord, page],
        )?;
        let variable = connection.last_insert_rowid();
        ord += 1;
        let (text_size, text_px) = text_of_size(*size);
        connection.execute(
            &format!(
                "INSERT OR IGNORE INTO brick_link (brick, field, variable)
                 SELECT id, ?2, ?3 FROM brick WHERE {REGION} = ?1 AND text <> ''
                   AND shape NOT IN ({SHAPE_FRAME}, {SHAPE_ICON}, {SHAPE_IMAGE}, {SHAPE_STROKE})
                   AND font = ?4 AND line_height = ?5 AND text_size = ?6 AND text_px = ?7"
            ),
            params![
                region,
                STYLE_FIELD,
                variable,
                font,
                line_height,
                text_size,
                text_px
            ],
        )?;
    }

    let count = colours.len() + styles.len();
    connection.execute("DELETE FROM page_colour", [])?;
    connection.execute("DELETE FROM page_text_style", [])?;
    bump(connection)?;

    Ok(count)
}

// What a page paints in exactly one colour given the variable's colour: a fill, a line's colour, a
// border's own and an arrow's, and the colours of the looks past the columns; a theme's index only
// when every row it is read from paints that colour (a line's colour also gives its text's shade)
fn link_page_colour(
    connection: &Connection,
    region: i64,
    rgba: u32,
    colour: u8,
) -> Result<(), DbError> {
    let plain: Option<u8> = connection
        .query_row(
            "SELECT id FROM colour WHERE rgba = ?1 AND named = 0",
            [rgba],
            |row| row.get(0),
        )
        .optional()?;
    let opaque = rgba & 0xff == 0xff;
    let theme_fill = BRICK_FILLS
        .iter()
        .position(|&rgb| opaque && rgb == rgba >> 8)
        .map(|index| index as u8);
    // A line's colour 0 to 7 paints its text in another shade: never the same pixels
    let fills: Vec<u8> = plain.into_iter().chain(theme_fill).collect();
    let lines: Vec<u8> = plain.into_iter().collect();

    if fills.is_empty() && lines.is_empty() {
        return Ok(());
    }

    let list = |ids: &[u8]| {
        if ids.is_empty() {
            "-1".to_owned()
        } else {
            ids.iter().map(u8::to_string).collect::<Vec<_>>().join(",")
        }
    };
    let ids: Vec<i64> = connection
        .prepare(&format!(
            "SELECT id FROM brick WHERE {REGION} = ?1 AND (fill IN ({fills}) OR color IN ({lines})
               OR stroke_color IN ({lines}) OR style_more <> '') ORDER BY id",
            fills = list(&fills),
            lines = list(&lines),
        ))?
        .query_map([region], |row| row.get(0))?
        .collect::<Result<_, _>>()?;

    for id in ids {
        let (fill, color, stroke, style): (u8, u8, Option<u8>, String) = connection.query_row(
            "SELECT fill, color, stroke_color, style_more FROM brick WHERE id = ?1",
            [id],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
        )?;
        let fill = if fills.contains(&fill) { colour } else { fill };
        let color = if lines.contains(&color) {
            colour
        } else {
            color
        };
        let stroke = stroke.map(|stroke| {
            if lines.contains(&stroke) {
                colour
            } else {
                stroke
            }
        });
        let mut look = parse_style(&style);
        let swapped = plain.is_some_and(|plain| swap_paint(&mut look, plain, colour));
        let style = if swapped { format_style(&look) } else { style };
        let changed = connection.execute(
            "UPDATE brick SET fill = ?2, color = ?3, stroke_color = ?4, style_more = ?5
             WHERE id = ?1 AND (fill <> ?2 OR color <> ?3 OR stroke_color IS NOT ?4
               OR style_more <> ?5)",
            params![id, fill, color, stroke, style],
        )?;

        if changed > 0 {
            log_as_it_is(connection, id)?;
        }
    }

    if let Some(plain) = plain {
        let arrows: Vec<i64> = connection
            .prepare(&format!(
                "SELECT id FROM arrow WHERE {ARROW_REGION} = ?1 AND color = ?2 ORDER BY id"
            ))?
            .query_map(params![region, plain], |row| row.get(0))?
            .collect::<Result<_, _>>()?;

        for id in arrows {
            connection.execute(
                "UPDATE arrow SET color = ?2 WHERE id = ?1",
                params![id, colour],
            )?;
            crate::arrows::log_arrow_as_it_is(connection, id)?;
        }
    }

    Ok(())
}

// A look's colour `from` given `to` in its fills, gradients' stops and shadows; whether one was
fn swap_paint(look: &mut StyleMore, from: u8, to: u8) -> bool {
    let mut swapped = false;
    let mut swap = |color: &mut u8| {
        if *color == from {
            *color = to;
            swapped = true;
        }
    };

    for fill in &mut look.fills {
        match &mut fill.kind {
            FillKind::Colour { color, .. } => swap(color),
            FillKind::Linear { stops, .. } | FillKind::Radial { stops } => {
                for stop in stops {
                    swap(&mut stop.color);
                }
            }
            FillKind::Picture { .. } => {}
        }
    }

    for effect in &mut look.effects {
        if let EffectKind::Drop(shade) | EffectKind::Inner(shade) = &mut effect.kind {
            swap(&mut shade.color);
        }
    }

    swapped
}
