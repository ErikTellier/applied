// A brick's effects as agents set and read them (docs/specs/inspector-looks.md, items 9 to 12 and 21):
// `effects`, the whole list from the lowest to the highest, and `shadow`, its first drop shadow shown.
// A brick holds that list in two places: its first one in the `shadow` column whenever the column can
// say it (a drop shadow shown, without a spread), the others in the text of its look. Both fields
// read that list whole, change it and write it back, as the inspector does (effect-edits.ts).

use applied_contracts::brick::{
    NO_SHADOW, Paints, SHAPE_ICON, SHAPE_IMAGE, SHAPE_STROKE, SHAPE_TEXT, Shadow, hex_of,
    pack_shadow, parse_hex, unpack_shadow,
};
use applied_contracts::change::BrickFields;
use applied_contracts::style_more::{
    Effect, EffectKind, MAX_EFFECT_BLUR, MAX_EFFECT_OFFSET, MAX_EFFECTS, MAX_SPREAD,
    MIN_EFFECT_OFFSET, MIN_SPREAD, Shade, format_style, parse_style,
};
use rusqlite::Connection;
use serde_json::{Map, Value, json};

use super::board::{COLOR_NAMES, color_named};
use super::visual::{choice, known_fields, ranged};
use super::{ToolError, flag_arg, refuse, text_arg};
use crate::colours::board_paints;

/// The kinds of effects, by name: a drop and an inner shadow, the blur of the box, and of what lies
/// behind it.
pub const EFFECT_NAMES: [&str; 4] = ["dropShadow", "innerShadow", "layerBlur", "backgroundBlur"];

/// The shadows the inspector offers, by name: x, y, blur and colour (shadow-edits.ts).
pub const SHADOW_PRESETS: [(&str, i32, i32, i32, u32); 3] = [
    ("small", 0, 1, 3, 0x1d21_261a),
    ("medium", 0, 4, 12, 0x1d21_2626),
    ("large", 0, 12, 32, 0x1d21_2633),
];

const MEDIUM: usize = 1;

// The blur a box or what lies behind it takes when none is said, as the inspector's
const FIRST_BLUR: i32 = 8;

// Places in EFFECT_NAMES
const DROP: usize = 0;
const INNER: usize = 1;
const LAYER: usize = 2;
const BACKGROUND: usize = 3;

// An effect as agents see it: its kind's place in EFFECT_NAMES; a blur has its `blur` alone, a shadow's
// colour is 0xRRGGBBAA with its whole opacity, numbered among the board's only once it is written
#[derive(Clone, Copy)]
struct Item {
    kind: usize,
    hidden: bool,
    x: i32,
    y: i32,
    blur: i32,
    spread: i32,
    rgba: u32,
}

impl Item {
    fn is_shown_drop(&self) -> bool {
        self.kind == DROP && !self.hidden
    }
}

/// apply_effects
///
/// Args:    connection: in the step's transaction, which numbers the colours; args: what an agent
///          gave, its `effects` and its `shadow`; brick: the brick as it is, its shape settled
/// Returns: once its effects are those given, then its first drop shadow the one given; a refusal
///          naming the field for what it cannot take
pub fn apply_effects(
    connection: &Connection,
    args: &Value,
    brick: &mut BrickFields,
) -> Result<(), ToolError> {
    let given = |name: &str| args.get(name).filter(|value| !value.is_null());
    let (effects, shadow) = (given("effects"), given("shadow"));

    if effects.is_none() && shadow.is_none() {
        return Ok(());
    }

    let mut items = match effects {
        Some(value) => effects_given(value, brick.shape)?,
        None => items_of(brick, &board_paints(connection)?),
    };

    if let Some(value) = shadow {
        apply_shadow(value, brick.shape, &mut items)?;
    }

    store(connection, &items, brick)
}

// The whole list an agent gave, each effect with every value it holds
fn effects_given(given: &Value, shape: u8) -> Result<Vec<Item>, ToolError> {
    let Some(list) = given.as_array() else {
        return refuse("effects: a list, from the lowest to the highest, [] for none");
    };

    if list.len() > MAX_EFFECTS {
        return refuse(format!("effects: {MAX_EFFECTS} at most"));
    }

    let mut items: Vec<Item> = Vec::with_capacity(list.len());

    for (i, value) in list.iter().enumerate() {
        let at = format!("effects[{i}]");
        let item = item_given(value, &at)?;

        if !takes(shape, item.kind) {
            return refuse(format!(
                "{at}: this brick takes no {}",
                EFFECT_NAMES[item.kind]
            ));
        }

        // A box is softened once, and what lies behind it too
        if item.kind >= LAYER && items.iter().any(|other| other.kind == item.kind) {
            return refuse(format!("{at}: one {} a brick", EFFECT_NAMES[item.kind]));
        }

        items.push(item);
    }

    Ok(items)
}

// Whether a shape takes an effect, as the inspector offers them (effect-kinds.ts)
fn takes(shape: u8, kind: usize) -> bool {
    match shape {
        SHAPE_TEXT | SHAPE_STROKE => false,
        SHAPE_ICON => kind == DROP,
        SHAPE_IMAGE => kind < LAYER,
        _ => true,
    }
}

fn item_given(given: &Value, at: &str) -> Result<Item, ToolError> {
    let Some(name) = text_arg(given, "kind")? else {
        return refuse(format!("{at}.kind: missing: {}", EFFECT_NAMES.join(", ")));
    };
    let kind = usize::from(choice(&name, &EFFECT_NAMES, &format!("{at}.kind"))?);
    let hidden = flag_arg(given, "hidden")?.unwrap_or(false);
    let whole = |name: &str, (min, max): (i32, i32), usual: i32| {
        let at = format!("{at}.{name}");
        ranged(given, name, &at, f64::from(min), f64::from(max))
            .map(|value| value.map_or(usual, |value| value.round() as i32))
    };
    let blurs = (0, MAX_EFFECT_BLUR);

    if kind >= LAYER {
        known_fields(given, at, &["kind", "blur", "hidden"])?;

        return Ok(Item {
            kind,
            hidden,
            x: 0,
            y: 0,
            blur: whole("blur", blurs, FIRST_BLUR)?,
            spread: 0,
            rgba: 0,
        });
    }

    known_fields(
        given,
        at,
        &[
            "kind", "x", "y", "blur", "spread", "color", "opacity", "hidden",
        ],
    )?;
    let usual = preset(MEDIUM);
    let offsets = (MIN_EFFECT_OFFSET, MAX_EFFECT_OFFSET);
    let rgba = match text_arg(given, "color")? {
        Some(name) => rgba_named(&name)?,
        None => usual.rgba,
    };
    // An opacity given is the shadow's whole one
    let opacity = ranged(given, "opacity", &format!("{at}.opacity"), 0.0, 100.0)?;

    Ok(Item {
        kind,
        hidden,
        x: whole("x", offsets, usual.x)?,
        y: whole("y", offsets, usual.y)?,
        blur: whole("blur", blurs, usual.blur)?,
        spread: whole("spread", (MIN_SPREAD, MAX_SPREAD), 0)?,
        rgba: opacity.map_or(rgba, |opacity| faded(rgba | 0xff, opacity.round())),
    })
}

// A colour by its name in the theme, or by its hex, 0xRRGGBBAA: not numbered yet
fn rgba_named(name: &str) -> Result<u32, ToolError> {
    let name = name.trim();

    match (parse_hex(name), name.starts_with('#')) {
        (Some(rgba), _) => Ok(rgba),
        (None, true) => refuse(format!(
            "color: \"{name}\" is not a colour: give #RRGGBB, #RRGGBBAA or one of {}",
            COLOR_NAMES.join(", ")
        )),
        (None, false) => {
            choice(name, &COLOR_NAMES, "color").map(|color| Paints::default().color(color))
        }
    }
}

// A colour at a percentage of its opacity
fn faded(rgba: u32, percent: f64) -> u32 {
    let alpha = f64::from(rgba & 0xff) * percent / 100.0;
    (rgba & 0xffff_ff00) | alpha.round() as u32
}

fn percent_of(rgba: u32) -> i32 {
    (f64::from(rgba & 0xff) / 255.0 * 100.0).round() as i32
}

// The shadow: a preset's name, "none", or its values over those it has (the medium one's at first). It
// is the first drop shadow shown; without one, it goes under the others
fn apply_shadow(given: &Value, shape: u8, items: &mut Vec<Item>) -> Result<(), ToolError> {
    if !takes(shape, DROP) {
        return refuse("shadow: this brick has none");
    }

    let place = items.iter().position(Item::is_shown_drop);

    if given.as_str() == Some("none") {
        if let Some(place) = place {
            items.remove(place);
        }

        return Ok(());
    }

    let item = shadow_given(given, place.map(|place| items[place]))?;

    match place {
        Some(place) => items[place] = item,
        None if items.len() == MAX_EFFECTS => {
            return refuse(format!("shadow: {MAX_EFFECTS} effects at most"));
        }
        None => items.insert(0, item),
    }

    Ok(())
}

fn shadow_given(given: &Value, before: Option<Item>) -> Result<Item, ToolError> {
    if let Some(name) = given.as_str() {
        let names: Vec<&str> = SHADOW_PRESETS.iter().map(|preset| preset.0).collect();

        return match choice(name, &names, "shadow") {
            Ok(index) => Ok(preset(usize::from(index))),
            Err(_) => refuse(format!(
                "shadow: \"{name}\" is not none, {} or {{ x, y, blur, color }}",
                names.join(", ")
            )),
        };
    }

    known_fields(given, "shadow", &["x", "y", "blur", "color"])?;
    let mut item = before.unwrap_or_else(|| preset(MEDIUM));
    let whole = |name: &str, min: i32, max: i32| {
        let at = format!("shadow.{name}");
        ranged(given, name, &at, f64::from(min), f64::from(max))
            .map(|value| value.map(|value| value.round() as i32))
    };
    item.x = whole("x", MIN_EFFECT_OFFSET, MAX_EFFECT_OFFSET)?.unwrap_or(item.x);
    item.y = whole("y", MIN_EFFECT_OFFSET, MAX_EFFECT_OFFSET)?.unwrap_or(item.y);
    item.blur = whole("blur", 0, MAX_EFFECT_BLUR)?.unwrap_or(item.blur);

    if let Some(name) = text_arg(given, "color")? {
        item.rgba = rgba_named(&name)?;
    }

    Ok(item)
}

fn preset(index: usize) -> Item {
    let (_, x, y, blur, rgba) = SHADOW_PRESETS[index];

    Item {
        kind: DROP,
        hidden: false,
        x,
        y,
        blur,
        spread: 0,
        rgba,
    }
}

// A brick's whole list, its column's shadow the lowest
fn items_of(brick: &BrickFields, paints: &Paints) -> Vec<Item> {
    let mut items = Vec::new();

    if brick.shadow != NO_SHADOW {
        let shadow = unpack_shadow(brick.shadow);
        items.push(Item {
            kind: DROP,
            hidden: false,
            x: shadow.x.into(),
            y: shadow.y.into(),
            blur: shadow.blur.into(),
            spread: 0,
            rgba: paints.color(shadow.color),
        });
    }

    for Effect { hidden, kind } in parse_style(&brick.style_more).effects {
        let shade = |kind: usize, shade: Shade| Item {
            kind,
            hidden,
            x: shade.x,
            y: shade.y,
            blur: shade.blur,
            spread: shade.spread,
            rgba: faded(paints.color(shade.color), shade.opacity.into()),
        };
        let blur = |kind: usize, blur: i32| Item {
            kind,
            hidden,
            x: 0,
            y: 0,
            blur,
            spread: 0,
            rgba: 0,
        };
        items.push(match kind {
            EffectKind::Drop(drop) => shade(DROP, drop),
            EffectKind::Inner(inner) => shade(INNER, inner),
            EffectKind::Layer(radius) => blur(LAYER, radius),
            EffectKind::Background(radius) => blur(BACKGROUND, radius),
        });
    }

    items
}

// A list written on a brick, the rest of its look kept: the first in the column when it can say it, its
// opacity in its paint; the others in the text, their paints opaque, as the inspector writes them
fn store(
    connection: &Connection,
    items: &[Item],
    brick: &mut BrickFields,
) -> Result<(), ToolError> {
    let paint = |rgba: u32| color_named(connection, &hex_of(rgba));
    let (column, rest) = match items.split_first() {
        Some((first, rest)) if first.is_shown_drop() && first.spread == 0 => (Some(first), rest),
        _ => (None, items),
    };

    brick.shadow = match column {
        Some(item) => pack_shadow(Shadow {
            x: item.x as i8,
            y: item.y as i8,
            blur: item.blur as u8,
            color: paint(item.rgba)?,
        }),
        None => NO_SHADOW,
    };

    let mut style = parse_style(&brick.style_more);
    style.effects.clear();

    for item in rest {
        let shade = || -> Result<Shade, ToolError> {
            Ok(Shade {
                x: item.x,
                y: item.y,
                blur: item.blur,
                spread: item.spread,
                color: paint(item.rgba | 0xff)?,
                opacity: percent_of(item.rgba),
            })
        };
        style.effects.push(Effect {
            hidden: item.hidden,
            kind: match item.kind {
                DROP => EffectKind::Drop(shade()?),
                INNER => EffectKind::Inner(shade()?),
                LAYER => EffectKind::Layer(item.blur),
                _ => EffectKind::Background(item.blur),
            },
        });
    }

    brick.style_more = format_style(&style);

    Ok(())
}

/// effects_view
///
/// Args:    brick; paints: the board's colours; value: the brick as agents read it, being written
/// Returns: once `shadow`, its first drop shadow shown, and `effects`, its whole list when it holds
///          more than that one, are in it
pub fn effects_view(brick: &BrickFields, paints: &Paints, value: &mut Map<String, Value>) {
    let items = items_of(brick, paints);

    if let Some(item) = items.iter().find(|item| item.is_shown_drop()) {
        value.insert(
            "shadow".into(),
            json!({ "x": item.x, "y": item.y, "blur": item.blur, "color": colour_view(item.rgba) }),
        );
    }

    if items.len() > usize::from(brick.shadow != NO_SHADOW) {
        value.insert("effects".into(), items.iter().map(item_view).collect());
    }
}

fn item_view(item: &Item) -> Value {
    let mut view = json!({ "kind": EFFECT_NAMES[item.kind], "blur": item.blur });

    if item.kind < LAYER {
        view["x"] = json!(item.x);
        view["y"] = json!(item.y);
        view["spread"] = json!(item.spread);
        // Its opacity is said beside it
        view["color"] = colour_view(item.rgba | 0xff);
        view["opacity"] = json!(percent_of(item.rgba));
    }

    if item.hidden {
        view["hidden"] = json!(true);
    }

    view
}

// A colour's name in the theme, or its hex
fn colour_view(rgba: u32) -> Value {
    let theme = Paints::default();

    (0..COLOR_NAMES.len() as u8)
        .find(|&color| theme.color(color) == rgba)
        .map_or_else(
            || json!(hex_of(rgba)),
            |color| json!(COLOR_NAMES[usize::from(color)]),
        )
}

/// effects_schema
///
/// Args:    color: the schema of a colour
/// Returns: the schema of `effects`, for the tools' list
pub fn effects_schema(color: Value) -> Value {
    json!({
        "type": "array",
        "maxItems": MAX_EFFECTS,
        "items": {
            "type": "object",
            "properties": {
                "kind": { "type": "string", "enum": EFFECT_NAMES },
                "x": { "type": "number", "minimum": MIN_EFFECT_OFFSET, "maximum": MAX_EFFECT_OFFSET },
                "y": { "type": "number", "minimum": MIN_EFFECT_OFFSET, "maximum": MAX_EFFECT_OFFSET },
                "blur": { "type": "number", "minimum": 0, "maximum": MAX_EFFECT_BLUR },
                "spread": { "type": "number", "minimum": MIN_SPREAD, "maximum": MAX_SPREAD },
                "color": color,
                "opacity": { "type": "number", "minimum": 0, "maximum": 100 },
                "hidden": { "type": "boolean", "description": "Kept, not drawn." },
            },
            "required": ["kind"],
            "additionalProperties": false,
        },
        "description": "All its effects, from the lowest to the highest: the list given replaces the one it has, [] for none. A shadow has x, y, blur, spread, color and opacity; a blur has blur alone, one layerBlur (the box softened, its text sharp) and one backgroundBlur (what lies behind seen blurred through a fill seen through) a brick. An icon takes drop shadows, a picture shadows. `shadow` is the first drop shadow shown.",
    })
}
