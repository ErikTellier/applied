// A brick's look past its columns as agents set and read it (docs/specs/inspector-looks.md, item 21):
// its fills, gradients among them, its corners one by one, the sides of its stroke, its whole
// opacity, its flip and its picture's crop. As the rest of the inspector's values (visual.rs), each
// is named as a designer names it, refused with its range, and read back as it may be sent.
//
// `fills` is the whole list, the first one included, from the lowest to the highest: what the
// brick's columns hold and what its style lists over them are told apart here alone, as the
// inspector's fill-list.ts does it. `fill` stays the first of them.

use applied_contracts::brick::{
    IMAGE_FIT_COVER, Paints, SHAPE_DIAMOND, SHAPE_ELLIPSE, SHAPE_FRAME, SHAPE_ICON, SHAPE_IMAGE,
    SHAPE_NOTE, SHAPE_RECTANGLE, border_of_width, has_image_fill, hex_of,
};
use applied_contracts::change::BrickFields;
use applied_contracts::corners::is_plain_box;
use applied_contracts::look::{NO_LOOK, PILL_RADIUS, free_look_of, pack_free_look};
use applied_contracts::style_more::{
    ALL_SIDES, CROP_PLACES, Crop, Fill, FillKind, GradientStop, MAX_CORNER, MAX_CROP_ZOOM,
    MAX_FILLS, MAX_STOPS, MIN_STOPS, SIDE_BOTTOM, SIDE_LEFT, SIDE_RIGHT, SIDE_TOP, StyleMore,
    format_style, is_style_more, parse_style,
};
use rusqlite::Connection;
use serde_json::{Map, Value, json};

use super::board::{FILL_NAMES, fill_named};
use super::visual::{choice, known_fields, picture_size, plain as hundredths, ranged};
use super::{ToolError, flag_arg, refuse, text_arg};

/// The flips, by value (FLIP_ACROSS and FLIP_DOWN as bits).
pub const FLIP_NAMES: [&str; 4] = ["none", "horizontal", "vertical", "both"];

/// The sides of a stroke, in their bits' order.
pub const SIDE_NAMES: [&str; 4] = ["top", "right", "bottom", "left"];

const SIDE_BITS: [u8; 4] = [SIDE_TOP, SIDE_RIGHT, SIDE_BOTTOM, SIDE_LEFT];

/// The gradients, by name.
pub const GRADIENT_NAMES: [&str; 2] = ["linear", "radial"];

const FILL_FIELDS: [&str; 7] = [
    "color", "gradient", "angle", "stops", "image", "opacity", "hidden",
];

// A line as thin as a box's, for a stroke whose sides are given to a brick that has none
const THIN_HALVES: u8 = 3;

fn given<'a>(args: &'a Value, name: &str) -> Option<&'a Value> {
    args.get(name).filter(|value| !value.is_null())
}

fn opacity_of(brick: &BrickFields) -> i32 {
    free_look_of(brick.look.unwrap_or(NO_LOOK)).opacity as i32
}

// A refusal that says where in the arguments it happened
fn within<T>(at: &str, result: Result<T, ToolError>) -> Result<T, ToolError> {
    result.map_err(|ToolError(message)| {
        ToolError(if message.starts_with(at) {
            message
        } else {
            format!("{at}: {message}")
        })
    })
}

/// Before
///
/// Usage:  what a brick had before an agent's values: its picture, and its first fill's opacity.
pub struct Before {
    image: String,
    opacity: i32,
}

impl Before {
    /// of
    ///
    /// Args:    brick: before the values given
    /// Returns: what apply_looks needs of it
    pub fn of(brick: &BrickFields) -> Self {
        Self {
            image: brick.image.clone(),
            opacity: opacity_of(brick),
        }
    }
}

/// apply_looks
///
/// Args:    connection: in the step's transaction; args: what an agent gave; before: the brick
///          before them; brick: the brick, its other values settled (visual.rs)
/// Returns: once its look past its columns holds what is given, the rest of it left as it was; a
///          refusal naming the field, and its range, for what the brick cannot take
pub fn apply_looks(
    connection: &Connection,
    args: &Value,
    before: &Before,
    brick: &mut BrickFields,
) -> Result<(), ToolError> {
    let mut style = parse_style(&brick.style_more);

    apply_fills(connection, args, before, brick, &mut style)?;
    apply_corners(args, brick, &mut style)?;
    apply_sides(args, brick, &mut style)?;

    if let Some(opacity) = ranged(args, "layerOpacity", "layerOpacity", 0.0, 100.0)? {
        style.opacity = Some(opacity.round() as i32);
    }

    if let Some(flip) = text_arg(args, "flip")? {
        let flip = choice(&flip, &FLIP_NAMES, "flip")?;

        if flip != 0
            && !has_image_fill(brick.shape)
            && !matches!(brick.shape, SHAPE_IMAGE | SHAPE_ICON)
        {
            return refuse("flip: only a picture, an icon or a box (not a note nor a frame)");
        }

        style.flip = Some(flip);
    }

    // A crop is its picture's: another picture is seen whole
    if brick.image != before.image {
        style.crop = None;
    }

    apply_crop(args, brick, &mut style)?;

    // Kept in the order and within the length a brick's text has
    let text = format_style(&style);

    if !is_style_more(&text) {
        return refuse("fills: too long a look; use fewer stops");
    }

    brick.style_more = text;

    Ok(())
}

// The whole list of a brick's fills, from the lowest to the highest, as the inspector shows it
// (fill-list.ts, readFills)
fn fills_of(brick: &BrickFields, style: &StyleMore) -> Vec<Fill> {
    let opacity = opacity_of(brick);
    let listed = style.fills.iter().any(is_picture);
    let mut fills = Vec::new();

    if opacity > 0 {
        fills.push(Fill {
            hidden: false,
            kind: FillKind::Colour {
                color: brick.fill,
                opacity,
            },
        });

        if has_image_fill(brick.shape) && !brick.image.is_empty() && !listed {
            fills.push(Fill {
                hidden: false,
                kind: FillKind::Picture { opacity },
            });
        }
    }

    fills.extend(style.fills.iter().cloned());
    fills
}

const fn is_picture(fill: &Fill) -> bool {
    matches!(fill.kind, FillKind::Picture { .. })
}

// A list given to a brick (fill-list.ts, writeFills): the first colour in its columns when it is
// drawn, with the picture right over it as clear as it; the others, or all of them, in its style
fn write_fills(brick: &mut BrickFields, style: &mut StyleMore, mut fills: Vec<Fill>) {
    let first = match fills.first() {
        Some(Fill {
            hidden: false,
            kind: FillKind::Colour { color, opacity },
        }) if *opacity > 0 => Some((*color, *opacity)),
        _ => None,
    };

    if has_image_fill(brick.shape) && !fills.iter().any(is_picture) {
        brick.image = String::new();
        brick.image_fit = IMAGE_FIT_COVER;
    }

    if let Some((color, opacity)) = first {
        brick.fill = color;
        fills.remove(0);

        if fills.first().is_some_and(|fill| {
            !fill.hidden
                && matches!(fill.kind, FillKind::Picture { opacity: over } if over == opacity)
        }) {
            fills.remove(0);
        }
    }

    let mut look = free_look_of(brick.look.unwrap_or(NO_LOOK));
    look.opacity = first.map_or(0, |(_, opacity)| opacity as u32);
    let look = pack_free_look(look);
    brick.look = (look != NO_LOOK).then_some(look);
    style.fills = fills;
}

fn apply_fills(
    connection: &Connection,
    args: &Value,
    before: &Before,
    brick: &mut BrickFields,
    style: &mut StyleMore,
) -> Result<(), ToolError> {
    if let Some(list) = given(args, "fills") {
        if !matches!(
            brick.shape,
            SHAPE_RECTANGLE | SHAPE_ELLIPSE | SHAPE_DIAMOND | SHAPE_NOTE | SHAPE_FRAME
        ) {
            return refuse("fills: this brick has none");
        }

        let Some(list) = list.as_array() else {
            return refuse("fills: a list, from the lowest to the highest; [] for none");
        };

        if list.len() > MAX_FILLS {
            return refuse(format!("fills: {MAX_FILLS} at most"));
        }

        let mut fills = Vec::with_capacity(list.len());

        for (index, fill) in list.iter().enumerate() {
            let at = format!("fills[{index}]");
            fills.push(within(&at, fill_given(connection, fill, brick))?);
        }

        if fills.iter().filter(|fill| is_picture(fill)).count() > 1 {
            return refuse("fills: one picture at most");
        }

        write_fills(brick, style, fills);

        return Ok(());
    }

    if style.fills.is_empty() {
        return Ok(());
    }

    // A picture given alone is seen, over a list that would hide it
    if before.image.is_empty()
        && !brick.image.is_empty()
        && style.fills.len() < MAX_FILLS
        && !style.fills.iter().any(is_picture)
    {
        style.fills.push(Fill {
            hidden: false,
            kind: FillKind::Picture { opacity: 100 },
        });
    }

    // `fill` and `opacity` are the first fill's. The columns hold it, unless it is one they cannot
    // hold, as a gradient: the colour given then takes its place in the list
    let coloured = given(args, "fill").is_some();

    if before.opacity > 0 || !(coloured || given(args, "opacity").is_some()) {
        return Ok(());
    }

    let mut fills = std::mem::take(&mut style.fills);
    let opacity = ranged(args, "opacity", "opacity", 0.0, 100.0)?.map(|it| it.round() as i32);

    if coloured {
        fills[0].kind = FillKind::Colour {
            color: brick.fill,
            opacity: opacity.unwrap_or(100),
        };
        fills[0].hidden = false;
    } else if let (
        FillKind::Colour { opacity: held, .. } | FillKind::Picture { opacity: held },
        Some(opacity),
    ) = (&mut fills[0].kind, opacity)
    {
        *held = opacity;
    } else {
        return refuse(
            "opacity: its first fill is a gradient, whose stops have their own; layerOpacity is the whole object's",
        );
    }

    write_fills(brick, style, fills);

    Ok(())
}

// One fill of a list: a colour by its name or hex, or an object of one kind
fn fill_given(
    connection: &Connection,
    value: &Value,
    brick: &mut BrickFields,
) -> Result<Fill, ToolError> {
    if let Some(name) = value.as_str() {
        return Ok(Fill {
            hidden: false,
            kind: FillKind::Colour {
                color: fill_named(connection, name)?,
                opacity: 100,
            },
        });
    }

    known_fields(value, "fill", &FILL_FIELDS)?;
    let kinds = ["color", "gradient", "image"]
        .into_iter()
        .filter(|name| given(value, name).is_some())
        .count();

    if kinds != 1 {
        return refuse("give one of color, gradient and image");
    }

    let hidden = flag_arg(value, "hidden")?.unwrap_or(false);
    let percent = ranged(value, "opacity", "opacity", 0.0, 100.0)?;
    let opacity = percent.map_or(100, |opacity| opacity.round() as i32);
    let gradient = text_arg(value, "gradient")?
        .map(|name| choice(&name, &GRADIENT_NAMES, "gradient"))
        .transpose()?;

    for name in ["angle", "stops"] {
        if given(value, name).is_some() && gradient.is_none() {
            return refuse(format!("{name}: only for a gradient"));
        }
    }

    let kind = if let Some(gradient) = gradient {
        if percent.is_some() {
            return refuse("opacity: a gradient's is its stops' own");
        }

        let stops = stops_given(connection, value)?;
        let angle = ranged(value, "angle", "angle", -360.0, 360.0)?;

        if gradient == 1 {
            if angle.is_some() {
                return refuse("angle: a radial gradient has none");
            }

            FillKind::Radial { stops }
        } else {
            FillKind::Linear {
                // Top to bottom when it is not said, as in CSS
                angle: (angle.unwrap_or(180.0).round() as i32).rem_euclid(360),
                stops,
            }
        }
    } else if let Some(hash) = text_arg(value, "image")? {
        if !has_image_fill(brick.shape) {
            return refuse("image: only a box (not a note nor a frame) holds one");
        }

        picture_size(connection, &hash)?;
        brick.image = hash;
        FillKind::Picture { opacity }
    } else {
        let name = text_arg(value, "color")?.unwrap_or_default();
        FillKind::Colour {
            color: fill_named(connection, &name)?,
            opacity,
        }
    };

    Ok(Fill { hidden, kind })
}

fn stops_given(connection: &Connection, fill: &Value) -> Result<Vec<GradientStop>, ToolError> {
    let count = format!("stops: {MIN_STOPS} to {MAX_STOPS}, each {{ at, color, opacity? }}");
    let Some(list) = fill
        .get("stops")
        .and_then(Value::as_array)
        .filter(|list| (MIN_STOPS..=MAX_STOPS).contains(&list.len()))
    else {
        return refuse(count);
    };
    let mut stops = Vec::with_capacity(list.len());

    for (index, stop) in list.iter().enumerate() {
        let at = format!("stops[{index}]");
        let read = || -> Result<GradientStop, ToolError> {
            known_fields(stop, "stop", &["at", "color", "opacity"])?;
            let (Some(place), Some(color)) = (
                ranged(stop, "at", "at", 0.0, 100.0)?,
                text_arg(stop, "color")?,
            ) else {
                return refuse("at (0 to 100) and color are both needed");
            };

            Ok(GradientStop {
                place: place.round() as i32,
                color: fill_named(connection, &color)?,
                opacity: ranged(stop, "opacity", "opacity", 0.0, 100.0)?
                    .map_or(100, |opacity| opacity.round() as i32),
            })
        };
        stops.push(within(&at, read())?);
    }

    // As they lie, whatever the order they were given in
    stops.sort_by_key(|stop| stop.place);

    Ok(stops)
}

// The four corners, or one radius for them all, which the look holds (visual.rs) and which takes
// their place; a brick that is no more a box of four sides has no corners of its own
fn apply_corners(
    args: &Value,
    brick: &BrickFields,
    style: &mut StyleMore,
) -> Result<(), ToolError> {
    let plain = is_plain_box(brick.shape, brick.look.unwrap_or(NO_LOOK));

    if let Some(corners) = given(args, "corners") {
        let Some(list) = corners.as_array() else {
            style.corners = None;
            return Ok(());
        };

        if !plain {
            return refuse("corners: four of them only for a frame or a rectangle of four sides");
        }

        let radii: Vec<i32> = list
            .iter()
            .filter_map(Value::as_f64)
            .filter(|radius| (0.0..=f64::from(MAX_CORNER)).contains(radius))
            .map(|radius| radius.round() as i32)
            .collect();

        match <[i32; 4]>::try_from(radii) {
            Ok(radii) if list.len() == 4 => style.corners = Some(radii),
            _ => {
                return refuse(format!(
                    "corners: 0 to {PILL_RADIUS} units, \"pill\", or four numbers of 0 to {MAX_CORNER}: top left, top right, bottom right, bottom left"
                ));
            }
        }
    } else if !plain {
        style.corners = None;
    }

    Ok(())
}

// The sides a stroke is drawn on; a stroke given to a brick without one shows, and one taken away
// takes its sides with it
fn apply_sides(
    args: &Value,
    brick: &mut BrickFields,
    style: &mut StyleMore,
) -> Result<(), ToolError> {
    let stroke = given(args, "stroke");

    if stroke.and_then(Value::as_str) == Some("none") {
        style.sides = None;
    }

    let Some(sides) = stroke.and_then(|stroke| given(stroke, "sides")) else {
        return Ok(());
    };

    if !is_plain_box(brick.shape, brick.look.unwrap_or(NO_LOOK)) {
        return refuse("stroke.sides: only a frame or a rectangle of four sides has some");
    }

    let list = match sides {
        Value::String(all) if all == "all" => {
            style.sides = None;
            return Ok(());
        }
        Value::Array(list) if !list.is_empty() => list,
        _ => {
            return refuse(format!(
                "stroke.sides: \"all\", or a list of {}; stroke \"none\" for no side",
                SIDE_NAMES.join(", ")
            ));
        }
    };
    let mut bits = 0;

    for side in list {
        let side = choice(
            side.as_str().unwrap_or_default(),
            &SIDE_NAMES,
            "stroke.sides",
        )?;
        bits |= SIDE_BITS[usize::from(side)];
    }

    style.sides = Some(bits);

    if brick.border == 0 && stroke.is_some_and(|stroke| given(stroke, "width").is_none()) {
        (brick.border, brick.border_width) = border_of_width(THIN_HALVES);
    }

    Ok(())
}

fn apply_crop(args: &Value, brick: &BrickFields, style: &mut StyleMore) -> Result<(), ToolError> {
    let Some(crop) = given(args, "crop") else {
        return Ok(());
    };

    if crop.as_str() == Some("none") {
        style.crop = None;
        return Ok(());
    }

    if brick.image.is_empty() {
        return refuse("crop: this brick has no picture");
    }

    if brick.shape != SHAPE_IMAGE && brick.image_fit != IMAGE_FIT_COVER {
        return refuse("crop: a picture contained in its box is whole; imageFit cover crops it");
    }

    known_fields(crop, "crop", &["x", "y", "zoom"])?;
    let before = style.crop.unwrap_or(Crop {
        x: CROP_PLACES / 2,
        y: CROP_PLACES / 2,
        zoom: 100,
    });
    let place = |name: &str, now: i32| -> Result<i32, ToolError> {
        Ok(
            ranged(crop, name, &format!("crop.{name}"), 0.0, 100.0)?.map_or(now, |share| {
                (share * f64::from(CROP_PLACES) / 100.0).round() as i32
            }),
        )
    };

    style.crop = Some(Crop {
        x: place("x", before.x)?,
        y: place("y", before.y)?,
        zoom: ranged(crop, "zoom", "crop.zoom", 100.0, f64::from(MAX_CROP_ZOOM))?
            .map_or(before.zoom, |zoom| zoom.round() as i32),
    });

    Ok(())
}

fn fill_name(fill: u8, paints: &Paints) -> Value {
    FILL_NAMES
        .get(usize::from(fill))
        .map_or_else(|| json!(hex_of(paints.fill(fill))), |name| json!(name))
}

fn fill_view(fill: &Fill, image: &str, paints: &Paints) -> Value {
    let stops = |stops: &[GradientStop]| -> Vec<Value> {
        stops
            .iter()
            .map(|stop| {
                let mut value = json!({ "at": stop.place, "color": fill_name(stop.color, paints) });

                if stop.opacity != 100 {
                    value["opacity"] = json!(stop.opacity);
                }

                value
            })
            .collect()
    };
    let (mut value, opacity) = match &fill.kind {
        FillKind::Colour { color, opacity } => {
            (json!({ "color": fill_name(*color, paints) }), *opacity)
        }
        FillKind::Linear { angle, stops: held } => (
            json!({ "gradient": "linear", "angle": angle, "stops": stops(held) }),
            100,
        ),
        FillKind::Radial { stops: held } => {
            (json!({ "gradient": "radial", "stops": stops(held) }), 100)
        }
        FillKind::Picture { opacity } => (json!({ "image": image }), *opacity),
    };

    if opacity != 100 {
        value["opacity"] = json!(opacity);
    }

    if fill.hidden {
        value["hidden"] = json!(true);
    }

    value
}

/// looks_view
///
/// Args:    brick; paints: the board's colours; value: the brick as agents read it, its other
///          values written (visual.rs)
/// Returns: once its look past its columns is in it, each value that is not its default. A list of
///          fills says what `fill` and `opacity` would, which are then left out
pub fn looks_view(brick: &BrickFields, paints: &Paints, value: &mut Map<String, Value>) {
    if brick.style_more.is_empty() {
        return;
    }

    let style = parse_style(&brick.style_more);
    let plain = is_plain_box(brick.shape, brick.look.unwrap_or(NO_LOOK));

    if !style.fills.is_empty() {
        let fills: Vec<Value> = fills_of(brick, &style)
            .iter()
            .map(|fill| fill_view(fill, &brick.image, paints))
            .collect();
        value.remove("fill");
        value.remove("opacity");
        value.insert("fills".into(), json!(fills));
    }

    if let Some(corners) = style.corners.filter(|_| plain) {
        value.insert("corners".into(), json!(corners));
    }

    if let Some(sides) = style
        .sides
        .filter(|&sides| plain && sides != ALL_SIDES && brick.border != 0)
    {
        let names: Vec<&str> = SIDE_NAMES
            .into_iter()
            .zip(SIDE_BITS)
            .filter(|(_, bit)| sides & bit != 0)
            .map(|(name, _)| name)
            .collect();

        if let Some(stroke) = value
            .entry("stroke")
            .or_insert_with(|| json!({}))
            .as_object_mut()
        {
            stroke.insert("sides".into(), json!(names));
        }
    }

    if let Some(opacity) = style.opacity {
        value.insert("layerOpacity".into(), json!(opacity));
    }

    if let Some(flip) = style.flip {
        value.insert("flip".into(), json!(FLIP_NAMES[usize::from(flip & 3)]));
    }

    if let Some(crop) = style.crop.filter(|_| !brick.image.is_empty()) {
        let share = |place: i32| hundredths(f64::from(place) * 100.0 / f64::from(CROP_PLACES));
        value.insert(
            "crop".into(),
            json!({ "x": share(crop.x), "y": share(crop.y), "zoom": crop.zoom }),
        );
    }
}

/// looks_schema
///
/// Args:    fill: the schema of a fill's colour (mcp.rs)
/// Returns: the fields of a brick's look past its columns, by name, as the tools' schemas tell them;
///          `corners` and `stroke.sides` are told beside those they extend
pub fn looks_schema(fill: &Value) -> Map<String, Value> {
    let percent = json!({ "type": "number", "minimum": 0, "maximum": 100 });
    let fields = json!({
        "fills": {
            "type": "array",
            "maxItems": MAX_FILLS,
            "items": { "anyOf": [
                fill,
                {
                    "type": "object",
                    "properties": {
                        "color": fill,
                        "gradient": { "type": "string", "enum": GRADIENT_NAMES },
                        "angle": { "type": "number", "minimum": -360, "maximum": 360, "description": "A linear gradient's, in degrees clockwise: 0 goes up, 90 to the right, 180 (the default) down." },
                        "stops": {
                            "type": "array",
                            "minItems": MIN_STOPS,
                            "maxItems": MAX_STOPS,
                            "items": {
                                "type": "object",
                                "properties": { "at": percent, "color": fill, "opacity": percent },
                                "required": ["at", "color"],
                                "additionalProperties": false,
                            },
                        },
                        "image": { "type": "string", "description": "A picture's hash, one in the list at most." },
                        "opacity": percent,
                        "hidden": { "type": "boolean" },
                    },
                    "additionalProperties": false,
                },
            ] },
            "description": "All the fills of a box, a note or a frame, the lowest first, in place of fill and opacity: each a colour, { color, opacity }, { gradient, angle, stops } or { image }. A picture with a gradient from clear to black over it keeps a title readable. [] for none.",
        },
        "layerOpacity": { "type": "number", "minimum": 0, "maximum": 100, "description": "The whole object's, in percent: its fill, stroke and text, and all a frame holds (a disabled group at 40). opacity is the fill's alone." },
        "flip": { "type": "string", "enum": FLIP_NAMES, "description": "Mirrors a picture, an icon or a box's shape; never its text." },
        "crop": {
            "anyOf": [
                { "type": "string", "enum": ["none"] },
                {
                    "type": "object",
                    "properties": {
                        "x": percent,
                        "y": percent,
                        "zoom": { "type": "number", "minimum": 100, "maximum": MAX_CROP_ZOOM },
                    },
                    "additionalProperties": false,
                },
            ],
            "description": "The part of a picture seen in its box: x and y from its start (0) to its end (100), 50 by default; zoom in percent, 100 covering the box.",
        },
    });

    match fields {
        Value::Object(fields) => fields,
        _ => Map::new(),
    }
}
