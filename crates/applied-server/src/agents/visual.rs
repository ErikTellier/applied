// The inspector's values as agents set and read them (docs/specs/mcp-visual-settings.md): every
// setting a person has in a brick's or an arrow's panel is a field of the agents' tools, named as a
// designer names it (corners, stroke, shadow, font, sizing), in units, percents and degrees, and
// refused with its range when it is out of it. Each is read into the brick's own fields here and
// given back here, so what read_whiteboard shows can be sent back as it is.

use applied_contracts::arrow::{ARROW_TEXT_SIZE, ARROW_THICK, ARROW_THIN, ArrowFields};
use applied_contracts::brick::{
    ALIGN_CENTER, ALIGN_LEFT, BORDER_THICK, FONT_FAMILIES, FONT_WEIGHTS, IMAGE_FIT_CONTAIN,
    IMAGE_FIT_COVER, MAX_BORDER_HALVES, MAX_LABEL_TEXT_SIZE, MAX_LINE_HEIGHT, MAX_SHADOW_BLUR,
    MAX_SHADOW_OFFSET, MAX_TEXT_UNITS, MIN_LINE_HEIGHT, MIN_SHADOW_OFFSET, MIN_TEXT_PX, NO_SHADOW,
    Paints, SHAPE_CARD, SHAPE_DIAMOND, SHAPE_ELLIPSE, SHAPE_FRAME, SHAPE_ICON, SHAPE_IMAGE,
    SHAPE_NOTE, SHAPE_RECTANGLE, SHAPE_STROKE, SHAPE_TEXT, SIZING_FILL, SIZING_FIXED, SIZING_HUG,
    Shadow, angle_of, angle_step, border_halves, border_of_width, font_of, has_image_fill,
    has_stroke_color, hex_of, is_image_hash, pack_shadow, text_of_size, text_size_code, text_units,
    unpack_shadow,
};
use applied_contracts::change::BrickFields;
use applied_contracts::layout::{
    CHILDREN_FILL, LAYOUT_COLUMN, LAYOUT_GRID, LAYOUT_NONE, LAYOUT_ROW, Layout, Sizes,
    is_graph_mode, sizes_of, stored_sizes, unpack_layout,
};
use applied_contracts::layout_more::parse_more;
use applied_contracts::look::{
    FIGURE_NONE, MAX_POINTS, MAX_SLANT, NO_LOOK, PILL_RADIUS, figure_rounds, frame_radius,
    free_look_of, pack_free_look,
};
use rusqlite::{Connection, OptionalExtension};
use serde_json::{Map, Value, json};

use super::board::{COLOR_NAMES, color_named, name_arg};
use super::looks::{Before, apply_looks, looks_view};
use super::text_looks::apply_text_looks;
use super::{ToolError, flag_arg, number_arg, refuse, text_arg};

/// The lines' styles, by name.
pub const LINE_STYLES: [&str; 3] = ["solid", "dashed", "dotted"];

/// The texts' alignments, by value (ALIGN_CENTER to ALIGN_RIGHT).
pub const ALIGN_NAMES: [&str; 3] = ["center", "left", "right"];

/// How a side is sized, by value (SIZING_FIXED to SIZING_FILL).
pub const SIZING_NAMES: [&str; 3] = ["fixed", "hug", "fill"];

/// How a picture fills its box, by value (IMAGE_FIT_COVER, IMAGE_FIT_CONTAIN).
pub const IMAGE_FIT_NAMES: [&str; 2] = ["cover", "contain"];

/// The shadows the inspector offers, by name: x, y, blur and colour (shadow-edits.ts).
pub const SHADOW_PRESETS: [(&str, i8, i8, u8, &str); 3] = [
    ("small", 0, 1, 3, "#1D21261A"),
    ("medium", 0, 4, 12, "#1D212626"),
    ("large", 0, 12, 32, "#1D212633"),
];

// Every icon of the library, by name, one a line (packages/icons, `pnpm icons` writes it)
const ICON_NAMES: &str = include_str!("icon-names.txt");

// How many names a refused icon's answer suggests
const SUGGESTED_ICONS: usize = 12;

/// choice
///
/// Args:    given: what an agent wrote; names: what it may be; at: the field, for the refusal
/// Returns: the index of the name given, case ignored; or a refusal listing the names
pub fn choice(given: &str, names: &[&str], at: &str) -> Result<u8, ToolError> {
    let wanted = given.trim().to_lowercase();

    match names.iter().position(|name| name.to_lowercase() == wanted) {
        Some(index) => Ok(index as u8),
        None => refuse(format!(
            "{at}: \"{given}\" is not one of {}",
            names.join(", ")
        )),
    }
}

/// ranged
///
/// Args:    args; name: a number's field; at: it, for the refusal; min, max: its range
/// Returns: the number given, None when it is left out; a refusal with the range otherwise
pub fn ranged(
    args: &Value,
    name: &str,
    at: &str,
    min: f64,
    max: f64,
) -> Result<Option<f64>, ToolError> {
    match args.get(name).filter(|value| !value.is_null()) {
        None => Ok(None),
        Some(value) => match value.as_f64().filter(|n| (min..=max).contains(n)) {
            Some(number) => Ok(Some(number)),
            None => refuse(format!("{at}: {min} to {max}")),
        },
    }
}

/// known_fields
///
/// Args:    value: an object an agent gave; at: its field; names: the fields it may have
/// Returns: a refusal when it is no object or has another: a name mistyped would otherwise be
///          ignored without a word
pub fn known_fields(value: &Value, at: &str, names: &[&str]) -> Result<(), ToolError> {
    let Some(record) = value.as_object() else {
        return refuse(format!("{at}: an object of {}", names.join(", ")));
    };

    match record.keys().find(|name| !names.contains(&name.as_str())) {
        Some(name) => refuse(format!(
            "{at}.{name}: unknown; it takes {}",
            names.join(", ")
        )),
        None => Ok(()),
    }
}

/// text_px_of
///
/// Args:    args: holding a `textSize`
/// Returns: the size in units, as a text is given it (whole, past 128 a multiple of 4), None when it
///          is left out; a refusal out of 8 to 512
pub fn text_px_of(args: &Value) -> Result<Option<f64>, ToolError> {
    let size = ranged(
        args,
        "textSize",
        "textSize",
        f64::from(MIN_TEXT_PX),
        MAX_TEXT_UNITS,
    )?;

    Ok(size.map(|size| {
        let (preset, own) = text_of_size(size);
        text_units(text_size_code(preset, own))
    }))
}

/// line_height_of
///
/// Args:    args: holding a `lineHeight`
/// Returns: the line height stored (0 for "auto", the default), None when it is left out; a
///          refusal out of its range
pub fn line_height_of(args: &Value) -> Result<Option<u8>, ToolError> {
    if args.get("lineHeight").and_then(Value::as_str) == Some("auto") {
        return Ok(Some(0));
    }

    match ranged(
        args,
        "lineHeight",
        "lineHeight",
        f64::from(MIN_LINE_HEIGHT),
        f64::from(MAX_LINE_HEIGHT),
    ) {
        Ok(percent) => Ok(percent.map(|percent| percent.round() as u8)),
        Err(ToolError(message)) => refuse(format!("{message} (percent of the size), or \"auto\"")),
    }
}

/// font_given
///
/// Args:    args: holding a `font`, a family's name or `{ family?, weight? }`; now: the font it
///          changes
/// Returns: the font stored, None when it is left out; a refusal naming the families or weights
pub fn font_given(args: &Value, now: u8) -> Result<Option<u8>, ToolError> {
    let Some(font) = args.get("font").filter(|value| !value.is_null()) else {
        return Ok(None);
    };
    let (family, weight) = match font {
        Value::String(family) => (Some(family.clone()), None),
        _ => {
            known_fields(font, "font", &["family", "weight"])?;
            (text_arg(font, "family")?, number_arg(font, "weight")?)
        }
    };
    let family = match family {
        Some(name) => choice(&name, &FONT_FAMILIES, "font.family")?,
        None => now & 3,
    };
    let weight = match weight {
        Some(weight) => match FONT_WEIGHTS
            .iter()
            .position(|one| f64::from(*one) == weight)
        {
            Some(index) => index as u8,
            None => return refuse("font.weight: 400, 500, 600 or 700"),
        },
        None => (now >> 2) & 3,
    };

    Ok(Some(font_of(family, weight)))
}

/// font_view
///
/// Args:    font: as stored
/// Returns: it as agents give it
pub fn font_view(font: u8) -> Value {
    json!({
        "family": FONT_FAMILIES[usize::from(font & 3)],
        "weight": FONT_WEIGHTS[usize::from((font >> 2) & 3)],
    })
}

/// icon_given
///
/// Args:    args: holding an `icon`, "aws/lambda" or "aws-lambda"
/// Returns: the icon's name in the library, None when it is left out; a refusal naming those near
///          it when the library holds none by that name, as the brick would else draw nothing
pub fn icon_given(args: &Value) -> Result<Option<String>, ToolError> {
    let Some(given) = text_arg(args, "icon")? else {
        return Ok(None);
    };
    let name = given.trim().to_lowercase().replace(['/', ' ', '_'], "-");

    if ICON_NAMES.lines().any(|known| known == name) {
        return Ok(Some(name));
    }

    // Those holding the most of its words first, then the shortest
    let words: Vec<&str> = name.split('-').filter(|word| word.len() > 1).collect();
    let mut near: Vec<(usize, usize, &str)> = ICON_NAMES
        .lines()
        .filter_map(|known| {
            let held = words.iter().filter(|word| known.contains(**word)).count();
            (held > 0).then_some((words.len() - held, known.len(), known))
        })
        .collect();
    near.sort_unstable();
    let near: Vec<&str> = near
        .into_iter()
        .take(SUGGESTED_ICONS)
        .map(|(_, _, known)| known)
        .collect();

    refuse(if near.is_empty() {
        format!(
            "icon: the library has no \"{given}\". Names are Lucide's (\"database\"), or begin with logo-, aws-, azure-, gcp- or k8s-"
        )
    } else {
        format!(
            "icon: the library has no \"{given}\". Near it: {}",
            near.join(", ")
        )
    })
}

/// picture_size
///
/// Args:    connection; hash: a picture's, from upload_image
/// Returns: its size in pixels, or a refusal when the project holds none by it
pub fn picture_size(connection: &Connection, hash: &str) -> Result<(u32, u32), ToolError> {
    let found = if is_image_hash(hash) {
        connection
            .query_row(
                "SELECT width, height FROM image WHERE hash = ?1",
                [hash],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .optional()?
    } else {
        None
    };

    match found {
        Some(size) => Ok(size),
        None => refuse(format!(
            "image: the project holds no picture \"{hash}\": upload_image gives the hash"
        )),
    }
}

/// apply_visual
///
/// Args:    connection: in the step's transaction; page: the brick's page's id (its text styles);
///          args: what an agent gave; brick: the brick as it is, its shape settled
/// Returns: once every value given is on the brick, the others left as they are; a refusal naming
///          the field, and its range, for one the brick cannot take
pub fn apply_visual(
    connection: &Connection,
    page: i64,
    args: &Value,
    brick: &mut BrickFields,
) -> Result<(), ToolError> {
    let before = Before::of(brick);
    apply_look(args, brick)?;
    apply_stroke(connection, args, brick)?;
    apply_text(connection, page, args, brick)?;
    apply_shadow(connection, args, brick)?;
    apply_text_looks(args, brick)?;

    // The angle, in degrees clockwise
    if let Some(degrees) = ranged(args, "angle", "angle", -360.0, 360.0)? {
        if brick.shape == SHAPE_FRAME {
            return refuse("angle: a frame does not turn");
        }

        brick.angle = angle_of(angle_step(degrees.rem_euclid(360.0) / 360.0));
    }

    if let Some(hash) = text_arg(args, "image")? {
        if brick.shape != SHAPE_IMAGE && !has_image_fill(brick.shape) {
            return refuse("image: only a box (not a note nor a frame) or a picture holds one");
        }

        if hash == "none" {
            if brick.shape == SHAPE_IMAGE {
                return refuse("image: a picture needs one; delete it instead");
            }

            brick.image = String::new();
            brick.image_fit = IMAGE_FIT_COVER;
        } else {
            picture_size(connection, &hash)?;
            brick.image = hash;
        }
    }

    if let Some(fit) = text_arg(args, "imageFit")? {
        let fit = choice(&fit, &IMAGE_FIT_NAMES, "imageFit")?;

        if !has_image_fill(brick.shape) || brick.image.is_empty() {
            return refuse("imageFit: only for a box with an image");
        }

        brick.image_fit = fit;
    }

    apply_looks(connection, args, &before, brick)
}

// The corners of a rectangle or a frame, a rectangle's slant and points, and a fill's opacity
fn apply_look(args: &Value, brick: &mut BrickFields) -> Result<(), ToolError> {
    let corners = match args.get("corners") {
        Some(Value::String(name)) if name == "pill" => Some(f64::from(PILL_RADIUS)),
        // One by one (looks.rs)
        Some(Value::Array(_)) => None,
        _ => match ranged(args, "corners", "corners", 0.0, f64::from(PILL_RADIUS)) {
            Ok(radius) => radius,
            Err(ToolError(message)) => {
                return refuse(format!(
                    "{message} units, \"pill\" (64 is a pill too), or four radii"
                ));
            }
        },
    };
    let slant = ranged(
        args,
        "slant",
        "slant",
        f64::from(-MAX_SLANT),
        f64::from(MAX_SLANT),
    )?;
    let points = ranged(args, "points", "points", 0.0, f64::from(MAX_POINTS))?;
    let opacity = ranged(args, "opacity", "opacity", 0.0, 100.0)?;

    if corners.is_none() && slant.is_none() && points.is_none() && opacity.is_none() {
        return Ok(());
    }

    let mut look = free_look_of(brick.look.unwrap_or(NO_LOOK));

    for (name, given) in [("corners", corners), ("slant", slant), ("points", points)] {
        if given.is_none() {
            continue;
        }

        if brick.shape != SHAPE_RECTANGLE && !(name == "corners" && brick.shape == SHAPE_FRAME) {
            return refuse(format!(
                "{name}: only a rectangle{} has some",
                if name == "corners" { " or a frame" } else { "" }
            ));
        }

        if look.figure != FIGURE_NONE && !(name == "corners" && figure_rounds(look.figure)) {
            return refuse(format!("{name}: this shape has none"));
        }
    }

    if let Some(radius) = corners {
        let radius = radius.round() as u32;
        // A frame without corners is square, and its look counts them so
        look.radius = if brick.shape == SHAPE_FRAME {
            frame_radius(radius)
        } else {
            radius
        };
    }

    if let Some(slant) = slant {
        look.slant = slant.round() as i32;
    }

    if let Some(points) = points {
        look.points = points.round() as u32;
    }

    if let Some(opacity) = opacity {
        if !matches!(
            brick.shape,
            SHAPE_RECTANGLE | SHAPE_ELLIPSE | SHAPE_DIAMOND | SHAPE_NOTE | SHAPE_FRAME
        ) {
            return refuse("opacity: this brick has no fill");
        }

        look.opacity = opacity.round() as u32;
    }

    let packed = pack_free_look(look);
    brick.look = (packed != NO_LOOK).then_some(packed);

    Ok(())
}

/// Line
///
/// Usage:  a line's stroke as an agent gives it, a brick's border's or an arrow's: its colour, its
/// width in half units and its style (an index in LINE_STYLES), each None when left out.
#[derive(Default)]
pub struct Line {
    pub color: Option<u8>,
    pub halves: Option<u8>,
    pub style: Option<u8>,
}

/// stroke_given
///
/// Args:    connection: in the step's transaction; args: holding a `stroke`, "none" or
///          `{ color?, width?, style? }`; min: the least width, in units (0: it may have none)
/// Returns: it read, None when it is left out; a refusal naming the field and its range
/// Purpose: a line as any of them takes it; one_colour refuses a second colour where there is one
pub fn stroke_given(
    connection: &Connection,
    args: &Value,
    min: f64,
) -> Result<Option<Line>, ToolError> {
    let Some(stroke) = args.get("stroke").filter(|value| !value.is_null()) else {
        return Ok(None);
    };

    if stroke.as_str() == Some("none") && min == 0.0 {
        return Ok(Some(Line {
            halves: Some(0),
            ..Line::default()
        }));
    }

    // A brick's has sides too (looks.rs), an arrow's line none
    let names = ["color", "width", "style", "sides"];
    known_fields(stroke, "stroke", &names[..if min == 0.0 { 4 } else { 3 }])?;
    let color = text_arg(stroke, "color")?
        .map(|name| color_named(connection, &name))
        .transpose()?;

    Ok(Some(Line {
        color,
        halves: halves_of(stroke, "stroke.width", min)?,
        style: text_arg(stroke, "style")?
            .map(|style| choice(&style, &LINE_STYLES, "stroke.style"))
            .transpose()?,
    }))
}

// Two colours given to what has one, an arrow, a picture or a page card (`what`): refused rather
// than one of them lost. A brick with a border and a text has two (docs/specs/stroke-colour.md)
fn one_colour(
    connection: &Connection,
    args: &Value,
    line: &Line,
    what: &str,
) -> Result<(), ToolError> {
    if let Some(color) = line.color
        && let Some(other) = text_arg(args, "color")?
        && color_named(connection, &other)? != color
    {
        return refuse(format!(
            "stroke.color: {what} has one colour, so it must be the same as color"
        ));
    }

    Ok(())
}

/// halves_of
///
/// Args:    args: holding a `width`, a line's; at: it, for the refusal; min: the least, in units
/// Returns: the width in half units, None when it is left out
pub fn halves_of(args: &Value, at: &str, min: f64) -> Result<Option<u8>, ToolError> {
    let width = ranged(args, "width", at, min, f64::from(MAX_BORDER_HALVES) / 2.0)?;

    Ok(width.map(|width| (width * 2.0).round() as u8))
}

// The border: its colour, width and style
fn apply_stroke(
    connection: &Connection,
    args: &Value,
    brick: &mut BrickFields,
) -> Result<(), ToolError> {
    let Some(line) = stroke_given(connection, args, 0.0)? else {
        return Ok(());
    };

    if matches!(brick.shape, SHAPE_TEXT | SHAPE_ICON | SHAPE_STROKE) {
        return refuse("stroke: this brick has no border; color is its colour");
    }

    // Its border's alone where the text has its own (docs/specs/stroke-colour.md), else the
    // brick's one colour
    if has_stroke_color(brick.shape) {
        brick.stroke_color = line.color.or(brick.stroke_color);
    } else {
        one_colour(
            connection,
            args,
            &line,
            if brick.shape == SHAPE_IMAGE {
                "a picture"
            } else {
                "a page card"
            },
        )?;
        brick.color = line.color.unwrap_or(brick.color);
    }

    // A stroke given to a brick without one shows: thin, unless its width is said
    let shown = line.color.is_some() || line.style.is_some();
    let halves = line.halves.or((brick.border == 0 && shown).then_some(3));

    if let Some(halves) = halves {
        (brick.border, brick.border_width) = border_of_width(halves);
    }

    if let Some(style) = line.style {
        brick.dashed = style != 0;
        brick.dotted = style == 2;
    }

    Ok(())
}

// The text: a style of the page first, then what is given beside it
fn apply_text(
    connection: &Connection,
    page: i64,
    args: &Value,
    brick: &mut BrickFields,
) -> Result<(), ToolError> {
    if matches!(brick.shape, SHAPE_IMAGE | SHAPE_ICON | SHAPE_STROKE) {
        let given = ["style", "font", "lineHeight", "align", "textSize"]
            .into_iter()
            .find(|name| args.get(*name).is_some_and(|value| !value.is_null()));

        return match given {
            Some(name) => refuse(format!("{name}: this brick has no text")),
            None => Ok(()),
        };
    }

    if let Some(name) = text_arg(args, "style")? {
        let styles = text_styles(connection, page)?;
        let wanted = name.trim().to_lowercase();
        let Some(style) = styles
            .iter()
            .find(|style| style.name.to_lowercase() == wanted)
        else {
            return refuse(if styles.is_empty() {
                format!("style: the page has no text style \"{name}\": set_page_style makes them")
            } else {
                let names: Vec<&str> = styles.iter().map(|style| style.name.as_str()).collect();
                format!("style: \"{name}\" is not one of {}", names.join(", "))
            });
        };
        brick.font = style.font;
        (brick.text_size, brick.text_px) = text_of_size(f64::from(style.size));

        // A frame's title is one line
        if brick.shape != SHAPE_FRAME {
            brick.line_height = style.line_height;
        }
    }

    if let Some(size) = text_px_of(args)? {
        (brick.text_size, brick.text_px) = text_of_size(size);
    }

    if let Some(font) = font_given(args, brick.font)? {
        brick.font = font;
    }

    if let Some(line_height) = line_height_of(args)? {
        if brick.shape == SHAPE_FRAME {
            return refuse("lineHeight: a frame's title is one line");
        }

        brick.line_height = line_height;
    }

    if let Some(align) = text_arg(args, "align")? {
        if brick.shape == SHAPE_FRAME {
            return refuse(
                "align: a frame's title is on the left; layout.align places its children",
            );
        }

        brick.align = choice(&align, &ALIGN_NAMES, "align")?;
    }

    Ok(())
}

// The shadow: a preset's name, "none", or its values over those it has (the medium one's at first)
fn apply_shadow(
    connection: &Connection,
    args: &Value,
    brick: &mut BrickFields,
) -> Result<(), ToolError> {
    let Some(given) = args.get("shadow").filter(|value| !value.is_null()) else {
        return Ok(());
    };

    if matches!(brick.shape, SHAPE_STROKE | SHAPE_TEXT) {
        return refuse("shadow: this brick has none");
    }

    if let Some(name) = given.as_str() {
        if name == "none" {
            brick.shadow = NO_SHADOW;
            return Ok(());
        }

        let names: Vec<&str> = SHADOW_PRESETS.iter().map(|preset| preset.0).collect();
        let Ok(index) = choice(name, &names, "shadow") else {
            return refuse(format!(
                "shadow: \"{name}\" is not none, {} or {{ x, y, blur, color }}",
                names.join(", ")
            ));
        };
        brick.shadow = pack_shadow(shadow_preset(connection, usize::from(index), None)?);

        return Ok(());
    }

    known_fields(given, "shadow", &["x", "y", "blur", "color"])?;
    let offset = |name: &str| {
        ranged(
            given,
            name,
            &format!("shadow.{name}"),
            f64::from(MIN_SHADOW_OFFSET),
            f64::from(MAX_SHADOW_OFFSET),
        )
    };
    let x = offset("x")?;
    let y = offset("y")?;
    let blur = ranged(
        given,
        "blur",
        "shadow.blur",
        0.0,
        f64::from(MAX_SHADOW_BLUR),
    )?;
    let color = text_arg(given, "color")?
        .map(|name| color_named(connection, &name))
        .transpose()?;
    let before = if brick.shadow == NO_SHADOW {
        shadow_preset(connection, 1, color)?
    } else {
        unpack_shadow(brick.shadow)
    };

    brick.shadow = pack_shadow(Shadow {
        x: x.map_or(before.x, |x| x.round() as i8),
        y: y.map_or(before.y, |y| y.round() as i8),
        blur: blur.map_or(before.blur, |blur| blur.round() as u8),
        color: color.unwrap_or(before.color),
    });

    Ok(())
}

// A preset's shadow, in the colour given or in its own, numbered among the board's only then
fn shadow_preset(
    connection: &Connection,
    index: usize,
    color: Option<u8>,
) -> Result<Shadow, ToolError> {
    let (_, x, y, blur, usual) = SHADOW_PRESETS[index];

    Ok(Shadow {
        x,
        y,
        blur,
        color: match color {
            Some(color) => color,
            None => color_named(connection, usual)?,
        },
    })
}

/// hugs_text
///
/// Args:    shape: a brick's
/// Returns: whether the content it hugs is its text
pub fn hugs_text(shape: u8) -> bool {
    matches!(
        shape,
        SHAPE_RECTANGLE | SHAPE_ELLIPSE | SHAPE_DIAMOND | SHAPE_NOTE | SHAPE_TEXT
    )
}

/// mode_of
///
/// Args:    brick
/// Returns: its own layout's mode, LAYOUT_NONE for anything but a frame with one
pub fn mode_of(brick: &BrickFields) -> u32 {
    if brick.shape == SHAPE_FRAME && brick.inside.unwrap_or(0) == 0 {
        unpack_layout(brick.layout.unwrap_or(0)).mode
    } else {
        LAYOUT_NONE
    }
}

/// can_hug
///
/// Args:    brick; wide: along its width, or its height
/// Returns: whether it has a content to hug along that axis (layouts.ts, canHug): its text, or its
///          children for a frame with a layout (not a Grid's width, which its columns are cut from)
pub fn can_hug(brick: &BrickFields, wide: bool) -> bool {
    let mode = mode_of(brick);

    hugs_text(brick.shape) || (mode != LAYOUT_NONE && !(mode == LAYOUT_GRID && wide))
}

// How a brick is sized along each axis when nobody said so (layouts.ts, shownSizes): a frame with
// a layout hugs along its direction; a child fills across a frame that stretches its children; a
// free text's height is its lines'; the rest is as long as it was given, and a text or a frame
// with a layout that was given no length hugs
pub(super) fn default_sizes(
    brick: &BrickFields,
    parent: Option<Layout>,
    given: (bool, bool),
) -> Sizes {
    let mode = mode_of(brick);
    let wraps = matches!(mode, LAYOUT_COLUMN | LAYOUT_ROW) && parse_more(&brick.layout_more).wrap;
    let stretched = parent
        .filter(|parent| parent.children == CHILDREN_FILL && !is_graph_mode(parent.mode))
        .map(|parent| parent.mode != LAYOUT_ROW);
    let side = |wide: bool, given: bool| -> u8 {
        if brick.shape == SHAPE_TEXT && !wide {
            SIZING_HUG
        } else if given {
            SIZING_FIXED
        } else if mode != LAYOUT_NONE && (wide == (mode == LAYOUT_ROW)) != wraps {
            // Along its layout, or across it for one that wraps
            SIZING_HUG
        } else if stretched == Some(wide) {
            SIZING_FILL
        } else if !wraps
            && can_hug(brick, wide)
            && (mode != LAYOUT_NONE || brick.shape == SHAPE_TEXT)
        {
            SIZING_HUG
        } else {
            SIZING_FIXED
        }
    };

    Sizes {
        width: side(true, given.0),
        height: side(false, given.1),
    }
}

/// apply_sizing
///
/// Args:    args: holding a `sizing`, `{ width?, height? }`, maybe a `width` and a `height`;
///          brick: the brick, its layout settled; parent: the layout of the frame it is in or
///          joins; fresh: whether it is being added
/// Returns: once the brick says how it is sized (docs/specs/frame-sizing.md): as asked, the side
///          left out as it was by default; a side given a length is Fixed; a text or a frame that
///          joins a layout without a word takes what a person would expect of it. A refusal for a
///          side that has nothing to hug or to fill
pub fn apply_sizing(
    args: &Value,
    brick: &mut BrickFields,
    parent: Option<Layout>,
    fresh: bool,
) -> Result<(), ToolError> {
    let has = |name: &str| args.get(name).is_some_and(|value| !value.is_null());
    let given = (has("width"), has("height"));
    // As it was set, a side given a length now Fixed, as when a person types it
    let set = sizes_of(brick.sizing, brick.hand_sized)
        .filter(|_| !fresh)
        .map(|sizes| Sizes {
            width: if given.0 { SIZING_FIXED } else { sizes.width },
            height: if given.1 && brick.shape != SHAPE_TEXT {
                SIZING_FIXED
            } else {
                sizes.height
            },
        });

    let Some(asked) = args.get("sizing").filter(|value| !value.is_null()) else {
        if let Some(sizes) = set {
            (brick.sizing, brick.hand_sized) = stored_sizes(sizes);
        } else if fresh && let Some(parent) = parent.filter(|one| !is_graph_mode(one.mode)) {
            let mode = mode_of(brick);
            let nested = mode != LAYOUT_NONE && !is_graph_mode(mode);
            let wraps = brick.shape == SHAPE_TEXT && parent.mode != LAYOUT_ROW;

            if nested || wraps {
                (brick.sizing, brick.hand_sized) =
                    stored_sizes(default_sizes(brick, Some(parent), given));
            }
        }

        return Ok(());
    };

    known_fields(asked, "sizing", &["width", "height"])?;

    if brick.shape == SHAPE_ICON {
        return refuse("sizing: an icon keeps its size");
    }

    if is_graph_mode(mode_of(brick)) {
        return refuse("sizing: a tree, layers or radial frame fits its children by itself");
    }

    let mut sizes = set.unwrap_or_else(|| default_sizes(brick, parent, given));

    for (name, wide) in [("width", true), ("height", false)] {
        let Some(sizing) = text_arg(asked, name)? else {
            continue;
        };
        let sizing = choice(&sizing, &SIZING_NAMES, &format!("sizing.{name}"))?;

        if brick.shape == SHAPE_TEXT && !wide && sizing != SIZING_HUG {
            return refuse("sizing.height: a free text is as tall as its lines (hug)");
        }

        if sizing == SIZING_FILL && parent.is_none_or(|parent| is_graph_mode(parent.mode)) {
            return refuse(format!(
                "sizing.{name}: only a brick in a column, row or grid frame fills it"
            ));
        }

        if sizing == SIZING_HUG && !can_hug(brick, wide) {
            return refuse(if mode_of(brick) == LAYOUT_GRID {
                "sizing.width: a grid's columns are cut from its width, so it is fixed or fill"
                    .to_owned()
            } else {
                format!("sizing.{name}: it has no text nor layout to hug")
            });
        }

        if wide {
            sizes.width = sizing;
        } else {
            sizes.height = sizing;
        }
    }

    (brick.sizing, brick.hand_sized) = stored_sizes(sizes);

    Ok(())
}

/// color_view
///
/// Args:    color: a line's, as stored; paints: the board's colours
/// Returns: its name in the theme, or its hex
pub fn color_view(color: u8, paints: &Paints) -> Value {
    COLOR_NAMES
        .get(usize::from(color))
        .map_or_else(|| json!(hex_of(paints.color(color))), |name| json!(name))
}

/// TextStyle
///
/// Usage:  a page's text style, as a brick that has it stores it.
pub struct TextStyle {
    pub name: String,
    pub font: u8,
    /// In units, as the page's settings keep it.
    pub size: u16,
    pub line_height: u8,
}

/// text_styles
///
/// Args:    connection; page: a page's id
/// Returns: its text styles, in their order
pub fn text_styles(connection: &Connection, page: i64) -> Result<Vec<TextStyle>, ToolError> {
    Ok(connection
        .prepare_cached(
            "SELECT name, font, size_px, line_height FROM page_text_style
             WHERE page = ?1 ORDER BY ord",
        )?
        .query_map([page], |row| {
            Ok(TextStyle {
                name: row.get(0)?,
                font: row.get(1)?,
                size: row.get(2)?,
                line_height: row.get(3)?,
            })
        })?
        .collect::<Result<_, _>>()?)
}

// A number to a hundredth, whole when it is
pub(super) fn plain(value: f64) -> Value {
    let rounded = (value * 100.0).round() / 100.0;

    if rounded.fract() == 0.0 {
        json!(rounded as i64)
    } else {
        json!(rounded)
    }
}

/// visual_view
///
/// Args:    brick; paints: the board's colours; styles: its page's text styles; value: the brick as
///          agents read it, being written
/// Returns: once each value that is not its default is in it, named and measured as agents give it
pub fn visual_view(
    brick: &BrickFields,
    paints: &Paints,
    styles: &[TextStyle],
    value: &mut Map<String, Value>,
) {
    look_view(brick, value);
    stroke_view(brick, paints, value);

    if !matches!(brick.shape, SHAPE_IMAGE | SHAPE_ICON | SHAPE_STROKE) {
        lettering_view(brick, styles, value);
    }

    if brick.angle != 0.0 {
        value.insert("angle".into(), plain(brick.angle * 360.0));
    }

    if brick.shadow != NO_SHADOW {
        let shadow = unpack_shadow(brick.shadow);
        value.insert(
            "shadow".into(),
            json!({
                "x": shadow.x,
                "y": shadow.y,
                "blur": shadow.blur,
                "color": color_view(shadow.color, paints),
            }),
        );
    }

    if !brick.image.is_empty() {
        value.insert("image".into(), json!(brick.image));

        if brick.image_fit == IMAGE_FIT_CONTAIN {
            value.insert("imageFit".into(), json!("contain"));
        }
    }

    if brick.shape == SHAPE_ICON {
        value.insert("icon".into(), json!(brick.text));
    }

    if let Some(sizes) = sizes_of(brick.sizing, brick.hand_sized) {
        value.insert(
            "sizing".into(),
            json!({
                "width": SIZING_NAMES[usize::from(sizes.width).min(2)],
                "height": SIZING_NAMES[usize::from(sizes.height).min(2)],
            }),
        );
    }

    looks_view(brick, paints, value);
}

fn look_view(brick: &BrickFields, value: &mut Map<String, Value>) {
    let look = free_look_of(brick.look.unwrap_or(NO_LOOK));

    if brick.shape == SHAPE_FRAME && look.radius != 8 {
        value.insert(
            "corners".into(),
            if look.radius == PILL_RADIUS {
                json!("pill")
            } else {
                json!(frame_radius(look.radius))
            },
        );
    }

    if brick.shape == SHAPE_RECTANGLE {
        if look.radius == PILL_RADIUS {
            value.insert("corners".into(), json!("pill"));
        } else if look.radius != 8 && figure_rounds(look.figure) {
            value.insert("corners".into(), json!(look.radius));
        }

        if look.slant != 0 {
            value.insert("slant".into(), json!(look.slant));
        }

        if look.points != 0 {
            value.insert("points".into(), json!(look.points));
        }
    }

    if look.opacity != 100 {
        value.insert("opacity".into(), json!(look.opacity));
    }
}

fn stroke_view(brick: &BrickFields, paints: &Paints, value: &mut Map<String, Value>) {
    if matches!(brick.shape, SHAPE_TEXT | SHAPE_ICON | SHAPE_STROKE) {
        return;
    }

    let halves = border_halves(brick.border, brick.border_width);
    // A box and a frame are made with a thin one, the others with none
    let usual = if matches!(brick.shape, SHAPE_NOTE | SHAPE_IMAGE | SHAPE_CARD) {
        0
    } else {
        3
    };

    if halves == 0 {
        if usual != 0 {
            value.insert("stroke".into(), json!("none"));
        }
    } else if halves != usual || brick.dotted || brick.stroke_color.is_some() {
        let style = usize::from(brick.dashed) + usize::from(brick.dotted);
        let mut stroke =
            json!({ "width": plain(f64::from(halves) / 2.0), "style": LINE_STYLES[style] });

        // Left out while it follows `color`
        if let Some(color) = brick.stroke_color {
            stroke["color"] = color_view(color, paints);
        }

        value.insert("stroke".into(), stroke);
    }
}

fn lettering_view(brick: &BrickFields, styles: &[TextStyle], value: &mut Map<String, Value>) {
    let size = text_units(text_size_code(brick.text_size, brick.text_px));
    // The style of the page it has, found by its values, as the inspector finds it
    let style = styles.iter().find(|style| {
        f64::from(style.size) == size
            && style.font == brick.font
            && (brick.shape == SHAPE_FRAME || style.line_height == brick.line_height)
    });

    if let Some(style) = style {
        value.insert("style".into(), json!(style.name));
    }

    if brick.font != 0 {
        value.insert("font".into(), font_view(brick.font));
    }

    if brick.line_height != 0 {
        value.insert("lineHeight".into(), json!(brick.line_height));
    }

    let usual = if matches!(brick.shape, SHAPE_TEXT | SHAPE_FRAME | SHAPE_CARD) {
        ALIGN_LEFT
    } else {
        ALIGN_CENTER
    };

    if brick.align != usual
        && let Some(name) = ALIGN_NAMES.get(usize::from(brick.align))
    {
        value.insert("align".into(), json!(name));
    }
}

/// arrow_visual
///
/// Args:    connection: in the step's transaction; args: what an agent gave an arrow
/// Returns: the arrow's fields those set, as a change carries them: its line's colour, width and
///          style (given alone or in a `stroke`), its label's size and line height, its name and
///          whether it is hidden
pub fn arrow_visual(
    connection: &Connection,
    args: &Value,
) -> Result<Map<String, Value>, ToolError> {
    let mut fields = Map::new();

    if let Some(hidden) = flag_arg(args, "hidden")? {
        fields.insert("hidden".into(), json!(hidden));
    }

    if let Some(name) = name_arg(args)? {
        fields.insert("name".into(), json!(name));
    }

    let mut line = stroke_given(connection, args, 0.5)?.unwrap_or_default();
    one_colour(connection, args, &line, "an arrow")?;

    if let Some(halves) = halves_of(args, "width", 0.5)? {
        line.halves = Some(halves);
    }

    if let Some(style) = text_arg(args, "style")? {
        line.style = Some(choice(&style, &LINE_STYLES, "style")?);
    }

    if let Some(color) = line.color {
        fields.insert("color".into(), json!(color));
    }

    // A preset's width as that preset, any other as its own beside the preset it is nearest
    // (docs/specs/arrow-free-values.md)
    if let Some(halves) = line.halves {
        let (preset, own) = border_of_width(halves);
        fields.insert("width".into(), json!(preset.clamp(ARROW_THIN, ARROW_THICK)));
        fields.insert("lineWidth".into(), json!(own));
    }

    if let Some(style) = line.style {
        fields.insert("dashed".into(), json!(style != 0));
        fields.insert("dotted".into(), json!(style == 2));
    }

    if let Some(size) = text_px_of(args)? {
        let (preset, own) = text_of_size(size);
        // Its presets stop at XL: a larger one's size is its own
        let kept = own == 0 && preset <= MAX_LABEL_TEXT_SIZE;
        fields.insert("textSize".into(), json!(preset.min(MAX_LABEL_TEXT_SIZE)));
        fields.insert(
            "textPx".into(),
            json!(match (kept, own) {
                (true, _) => 0,
                // A preset past XL: its size is its own code
                (false, 0) => size as u8,
                (false, own) => own,
            }),
        );
    }

    if let Some(line_height) = line_height_of(args)? {
        fields.insert("lineHeight".into(), json!(line_height));
    }

    Ok(fields)
}

/// arrow_visual_view
///
/// Args:    arrow; value: the arrow as agents read it, being written
/// Returns: once each value of its line and label that is not its default is in it
pub fn arrow_visual_view(arrow: &ArrowFields, value: &mut Map<String, Value>) {
    let halves = border_halves(arrow.width.min(BORDER_THICK), arrow.line_width);

    if halves != 3 {
        value.insert("width".into(), plain(f64::from(halves) / 2.0));
    }

    if arrow.dotted || arrow.dashed {
        let style = if arrow.dotted { "dotted" } else { "dashed" };
        value.insert("style".into(), json!(style));
    }

    if arrow.text_px != 0 || arrow.text_size != ARROW_TEXT_SIZE {
        value.insert(
            "textSize".into(),
            plain(text_units(text_size_code(arrow.text_size, arrow.text_px))),
        );
    }

    if arrow.line_height != 0 {
        value.insert("lineHeight".into(), json!(arrow.line_height));
    }
}
