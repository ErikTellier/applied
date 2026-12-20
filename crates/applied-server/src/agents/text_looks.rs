// A text's looks past its font and a brick's pins, as agents set and read them
// (docs/specs/inspector-looks.md, item 21): letterSpacing, case, verticalAlign and maxLines, words of
// the brick's style (style_more.rs), and pins, a word of its settings (layout_more.rs). A value out of
// its range is refused with the range, and what read_whiteboard shows can be sent back as it is.

use applied_contracts::brick::{
    SHAPE_CARD, SHAPE_FRAME, SHAPE_ICON, SHAPE_IMAGE, SHAPE_STROKE, SIZING_FIXED, SIZING_HUG,
};
use applied_contracts::change::BrickFields;
use applied_contracts::layout::{Sizes, stored_sizes};
use applied_contracts::layout_more::{Pin, format_more, parse_more};
use applied_contracts::style_more::{
    MAX_LETTER_SPACING, MAX_LINES, MIN_SPACING, TextCase, VerticalAlign, format_style, parse_style,
};
use serde_json::{Map, Value, json};

use super::pins::{own_sizes, stretches};
use super::visual::{choice, known_fields, ranged};
use super::{ToolError, refuse, text_arg};

/// The cases, "typed" for as typed, then TextCase's in their order.
pub const CASE_NAMES: [&str; 4] = ["typed", "upper", "lower", "title"];

/// The places from top to bottom, in VerticalAlign's order.
pub const VERTICAL_NAMES: [&str; 3] = ["top", "middle", "bottom"];

/// What a brick may follow of its frame, across then down, in the pins' order.
pub const ACROSS_NAMES: [&str; 5] = ["left", "right", "both", "center", "scale"];
pub const DOWN_NAMES: [&str; 5] = ["top", "bottom", "both", "center", "scale"];

/// The fields that change how large a text is, for the boxes that follow it.
pub const LETTERING: [&str; 3] = ["letterSpacing", "case", "maxLines"];

const CASES: [TextCase; 3] = [TextCase::Upper, TextCase::Lower, TextCase::Title];
const VERTICALS: [VerticalAlign; 3] = [
    VerticalAlign::Top,
    VerticalAlign::Middle,
    VerticalAlign::Bottom,
];
const PINS: [Pin; 5] = [Pin::Start, Pin::End, Pin::Both, Pin::Centre, Pin::Scaled];

/// apply_text_looks
///
/// Args:    args: what an agent gave; brick: the brick as it is, its shape settled
/// Returns: once each value given is in its style, the others left as they are; a refusal for one out
///          of its range, and for a brick whose text takes none
pub fn apply_text_looks(args: &Value, brick: &mut BrickFields) -> Result<(), ToolError> {
    let given = ["letterSpacing", "case", "verticalAlign", "maxLines"]
        .into_iter()
        .find(|name| args.get(*name).is_some_and(|value| !value.is_null()));
    let Some(given) = given else {
        return Ok(());
    };

    match brick.shape {
        SHAPE_FRAME | SHAPE_CARD => {
            return refuse(format!("{given}: a frame's or a card's title has none"));
        }
        SHAPE_IMAGE | SHAPE_ICON | SHAPE_STROKE => {
            return refuse(format!("{given}: this brick has no text"));
        }
        _ => {}
    }

    let mut style = parse_style(&brick.style_more);

    if let Some(spacing) = ranged(
        args,
        "letterSpacing",
        "letterSpacing",
        f64::from(MIN_SPACING),
        f64::from(MAX_LETTER_SPACING),
    )? {
        style.spacing = Some(spacing.round() as i32).filter(|&spacing| spacing != 0);
    }

    if let Some(name) = text_arg(args, "case")? {
        style.case = usize::from(choice(&name, &CASE_NAMES, "case")?)
            .checked_sub(1)
            .map(|index| CASES[index]);
    }

    if let Some(name) = text_arg(args, "verticalAlign")? {
        let place = VERTICALS[usize::from(choice(&name, &VERTICAL_NAMES, "verticalAlign")?)];
        style.vertical = Some(place).filter(|&place| place != VerticalAlign::Middle);
    }

    if let Some(lines) = ranged(args, "maxLines", "maxLines", 0.0, f64::from(MAX_LINES))? {
        style.lines = Some(lines.round() as i32).filter(|&lines| lines > 0);
    }

    brick.style_more = format_style(&style);

    Ok(())
}

/// apply_pins
///
/// Args:    args: maybe holding `pins`, `{ across?, down? }`; brick: the brick, its sizing settled
/// Returns: once its pins are kept, an axis left out as it was; a width that hugged its content is
///          Fixed when it is to stretch, unless the call says how it is sized
pub fn apply_pins(args: &Value, brick: &mut BrickFields) -> Result<(), ToolError> {
    let Some(given) = args.get("pins").filter(|value| !value.is_null()) else {
        return Ok(());
    };
    known_fields(given, "pins", &["across", "down"])?;

    let mut more = parse_more(&brick.layout_more);
    let mut pins = more.pins.unwrap_or([Pin::Start; 2]);

    for (pin, name, names) in [(0, "across", &ACROSS_NAMES), (1, "down", &DOWN_NAMES)] {
        if let Some(value) = text_arg(given, name)? {
            pins[pin] = PINS[usize::from(choice(&value, names, &format!("pins.{name}"))?)];
        }
    }

    more.pins = Some(pins).filter(|pins| *pins != [Pin::Start; 2]);
    brick.layout_more = format_more(&more);

    let sizes = own_sizes(brick);
    let asked = args
        .get("sizing")
        .and_then(|sizing| sizing.get("width"))
        .is_some_and(|value| !value.is_null());

    if stretches(pins[0]) && sizes.width == SIZING_HUG && !asked {
        (brick.sizing, brick.hand_sized) = stored_sizes(Sizes {
            width: SIZING_FIXED,
            ..sizes
        });
    }

    Ok(())
}

/// text_looks_view
///
/// Args:    brick: any; record: its view
/// Returns: once the view holds its text's looks and its pins, those that are not the default, as the
///          two functions above take them
pub fn text_looks_view(brick: &BrickFields, record: &mut Map<String, Value>) {
    let style = parse_style(&brick.style_more);

    if let Some(spacing) = style.spacing {
        record.insert("letterSpacing".into(), json!(spacing));
    }

    if let Some(index) = CASES.iter().position(|one| Some(*one) == style.case) {
        record.insert("case".into(), json!(CASE_NAMES[index + 1]));
    }

    if let Some(index) = VERTICALS
        .iter()
        .position(|one| Some(*one) == style.vertical)
    {
        record.insert("verticalAlign".into(), json!(VERTICAL_NAMES[index]));
    }

    if let Some(lines) = style.lines {
        record.insert("maxLines".into(), json!(lines));
    }

    if let Some([across, down]) = parse_more(&brick.layout_more).pins {
        let named = |pin: Pin, names: [&'static str; 5]| {
            names[PINS.iter().position(|one| *one == pin).unwrap_or(0)]
        };
        record.insert(
            "pins".into(),
            json!({ "across": named(across, ACROSS_NAMES), "down": named(down, DOWN_NAMES) }),
        );
    }
}

/// text_looks_schema
///
/// Returns: the five fields, as the tools' schemas list them
pub fn text_looks_schema() -> Value {
    json!({
        "letterSpacing": { "type": "number", "minimum": MIN_SPACING, "maximum": MAX_LETTER_SPACING, "description": "The space added between a text's letters, in percent of its size: 0 by default, about 6 for small capitals." },
        "case": { "type": "string", "enum": CASE_NAMES, "description": "How the text is drawn; what is typed stays." },
        "verticalAlign": { "type": "string", "enum": VERTICAL_NAMES, "description": "The text's place in its box: middle by default." },
        "maxLines": { "type": "integer", "minimum": 0, "maximum": MAX_LINES, "description": "The text is cut there with \"…\"; 0 for all its lines." },
        "pins": {
            "type": "object",
            "properties": {
                "across": { "type": "string", "enum": ACROSS_NAMES },
                "down": { "type": "string", "enum": DOWN_NAMES },
            },
            "additionalProperties": false,
            "description": "For a brick in a frame without a layout, or absolute in one with a layout: what it follows when the frame is resized. both stretches it, scale scales it with the frame; left and top by default.",
        },
    })
}
