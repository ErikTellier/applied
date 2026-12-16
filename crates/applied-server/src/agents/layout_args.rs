// A frame's layout as agents write it and read it, and what a brick asks of the layout it is in
// (docs/specs/container-layout.md, docs/specs/layouts-without-limits.md, step 4): the `layout` of a
// frame (its mode, gaps, paddings, columns, wrapping, where its children are packed), and a brick's
// own `alignSelf`, `minWidth` to `maxHeight`, `columnSpan` and `rowSpan`. What the packed number does
// not hold goes in the brick's settings' text (the contracts' layout_more.rs), one way to write each.

use applied_contracts::brick::{
    MAX_BRICK_SIDE, SHAPE_FRAME, SHAPE_TEXT, SIZING_FILL, SIZING_FIXED, SIZING_HUG,
};
use applied_contracts::change::BrickFields;
use applied_contracts::layout::{
    CHILDREN_FILL, DIRECTION_DOWN, DIRECTION_RIGHT, LAYOUT_COLUMN, LAYOUT_GRID, LAYOUT_LAYERS,
    LAYOUT_NONE, LAYOUT_ROW, LAYOUT_TREE, Layout, MIN_LAYOUT_COLUMNS, Paddings, Sizes, Spacing,
    columns_of, gap_of, pack_layout, paddings_of, sizes_of, stored_sizes, unpack_layout,
    with_spacing,
};
use applied_contracts::layout_more::{
    ALIGN_FILL, JUSTIFY_START, LayoutMore, MAX_GRID_COLUMNS, MAX_SPACING, Track, format_more,
    parse_more,
};
use serde_json::{Map, Value, json};

use super::board::{LAYOUT_NAMES, named, number};
use super::visual::{choice, default_sizes, known_fields, mode_of, ranged};
use super::{ToolError, flag_arg, refuse, text_arg};

/// Where a frame's children lie across it, by value (CHILDREN_FILL to CHILDREN_END).
pub const CHILDREN_NAMES: [&str; 4] = ["stretch", "start", "center", "end"];

/// Where the children are packed along their frame, by value (JUSTIFY_START to JUSTIFY_BETWEEN).
pub const JUSTIFY_NAMES: [&str; 4] = ["start", "center", "end", "between"];

/// A child's own alignment across its frame, by value (ALIGN_FRAME to ALIGN_FILL).
pub const ALIGN_SELF_NAMES: [&str; 5] = ["auto", "start", "center", "end", "stretch"];

/// The layout's settings, as agents name them.
const LAYOUT_FIELDS: [&str; 9] = [
    "mode",
    "gap",
    "lineGap",
    "padding",
    "direction",
    "columns",
    "align",
    "wrap",
    "justify",
];

const SIDES: [&str; 4] = ["top", "right", "bottom", "left"];

/// layout_named
///
/// Args:    value: a layout as agents give it: a mode's name, or an object of LAYOUT_FIELDS (gaps
///          and paddings in board units); now: the layout the frame has, packed, none for one that
///          is made; more: its settings' text
/// Returns: the layout packed and the settings' text, or a refusal; without a mode, the one it has
///          with the settings given
pub fn layout_named(
    value: &Value,
    now: Option<u32>,
    more: &str,
) -> Result<(u32, String), ToolError> {
    let (mode, settings) = match value {
        Value::String(mode) => (Some(mode.clone()), &Value::Null),
        Value::Object(_) => {
            known_fields(value, "layout", &LAYOUT_FIELDS)?;
            (text_arg(value, "mode")?, value)
        }
        _ => return refuse("layout: not a mode's name nor { mode, ... }"),
    };
    let more = parse_more(more);
    let (base, mut more) = match &mode {
        Some(mode) => {
            let mode = u32::from(named(mode, &LAYOUT_NAMES, "layout")?);
            // Another layout: what it asks of its own frame stays, what the old one said does not
            let more = LayoutMore {
                gap: None,
                line_gap: None,
                padding: None,
                wrap: false,
                justify: None,
                columns: None,
                tracks: Vec::new(),
                ..more
            };

            if mode == LAYOUT_NONE {
                return Ok((0, format_more(&more)));
            }

            let layout = Layout {
                mode,
                // A graph's gap is the space its siblings need to read apart; a table's rows touch
                gap: 2,
                padding: 2,
                columns: MIN_LAYOUT_COLUMNS,
                children: CHILDREN_FILL,
                direction: DIRECTION_DOWN,
                free: false,
            };
            (layout, more)
        }
        None => match now.filter(|&now| now != 0) {
            Some(now) => (unpack_layout(now), more),
            None => return refuse("layout.mode: missing"),
        },
    };
    let most = f64::from(MAX_SPACING);

    if let Some(line_gap) = ranged(settings, "lineGap", "layout.lineGap", 0.0, most)? {
        more.line_gap = Some(line_gap.round() as u32);
    }

    if let Some(wrap) = flag_arg(settings, "wrap")? {
        more.wrap = wrap;
    }

    if let Some(justify) = text_arg(settings, "justify")? {
        let justify = u32::from(choice(&justify, &JUSTIFY_NAMES, "layout.justify")?);
        more.justify = Some(justify).filter(|&justify| justify != JUSTIFY_START);
    }

    let direction = match text_arg(settings, "direction")?.as_deref() {
        None => base.direction,
        Some("down") => DIRECTION_DOWN,
        Some("right") => DIRECTION_RIGHT,
        Some(other) => {
            return refuse(format!(
                "layout.direction: \"{other}\" is not down or right"
            ));
        }
    };
    let children = match text_arg(settings, "align")? {
        Some(align) => u32::from(choice(&align, &CHILDREN_NAMES, "layout.align")?),
        None => base.children,
    };
    let columns = columns_given(settings, &mut more)?;
    let pads = paddings_of(base, &more);
    let (layout, more) = with_spacing(
        Layout {
            children,
            direction,
            ..base
        },
        more,
        Spacing {
            gap: ranged(settings, "gap", "layout.gap", 0.0, most)?,
            padding: padding_given(settings, pads)?,
            columns,
        },
    );

    Ok((pack_layout(layout), format_more(&more)))
}

// The paddings given: one for the four sides, or { top, right, bottom, left }, a side left out as it
// is
fn padding_given(settings: &Value, now: Paddings) -> Result<Option<[f64; 4]>, ToolError> {
    let most = f64::from(MAX_SPACING);

    match settings.get("padding").filter(|value| !value.is_null()) {
        Some(sides) if sides.is_object() => {
            known_fields(sides, "layout.padding", &SIDES)?;
            let mut pads = [now.top, now.right, now.bottom, now.left];

            for (pad, side) in pads.iter_mut().zip(SIDES) {
                if let Some(units) =
                    ranged(sides, side, &format!("layout.padding.{side}"), 0.0, most)?
                {
                    *pad = units;
                }
            }

            Ok(Some(pads))
        }
        _ => Ok(ranged(settings, "padding", "layout.padding", 0.0, most)?.map(|units| [units; 4])),
    }
}

// The columns given: a count, its columns then equal, or each one's width ("share", "hug" or units)
fn columns_given(settings: &Value, more: &mut LayoutMore) -> Result<Option<f64>, ToolError> {
    let Some(widths) = settings.get("columns").and_then(Value::as_array) else {
        let columns = ranged(
            settings,
            "columns",
            "layout.columns",
            1.0,
            f64::from(MAX_GRID_COLUMNS),
        )?;

        if columns.is_some() {
            more.tracks = Vec::new();
        }

        return Ok(columns);
    };

    if widths.is_empty() || widths.len() > MAX_GRID_COLUMNS as usize {
        return refuse(format!("layout.columns: 1 to {MAX_GRID_COLUMNS} columns"));
    }

    more.tracks = widths
        .iter()
        .map(|width| match width {
            Value::String(name) if name == "share" => Ok(Track::Shared),
            Value::String(name) if name == "hug" => Ok(Track::Hug),
            other => match other
                .as_f64()
                .map(f64::round)
                .filter(|units| (1.0..=MAX_BRICK_SIDE).contains(units))
            {
                Some(units) => Ok(Track::Fixed(units as u32)),
                None => refuse(format!(
                    "layout.columns: {other} is not \"share\", \"hug\" nor 1 to {MAX_BRICK_SIDE:.0} units"
                )),
            },
        })
        .collect::<Result<_, _>>()?;

    Ok(Some(widths.len() as f64))
}

/// layout_view
///
/// Args:    layout: a frame's, packed; more: its settings' text
/// Returns: it as agents read it, and as layout_named takes it
pub fn layout_view(layout: u32, more: &str) -> Value {
    let layout = unpack_layout(layout);
    let more = parse_more(more);
    let pads = paddings_of(layout, &more);
    let sides = [pads.top, pads.right, pads.bottom, pads.left];
    let padding = if sides == [sides[0]; 4] {
        number(sides[0])
    } else {
        Value::Object(
            SIDES
                .iter()
                .zip(sides)
                .map(|(side, units)| ((*side).to_owned(), number(units)))
                .collect(),
        )
    };
    let mut record = Map::new();
    record.insert(
        "mode".into(),
        json!(
            LAYOUT_NAMES
                .get(layout.mode as usize)
                .copied()
                .unwrap_or("none")
        ),
    );
    record.insert("gap".into(), number(gap_of(layout, &more)));
    record.insert("padding".into(), padding);

    if matches!(layout.mode, LAYOUT_TREE | LAYOUT_LAYERS) {
        let direction = if layout.direction == DIRECTION_RIGHT {
            "right"
        } else {
            "down"
        };
        record.insert("direction".into(), json!(direction));
    }

    if layout.mode == LAYOUT_GRID {
        let columns = columns_of(layout, &more);
        let widths: Vec<Value> = (0..columns as usize)
            .map(|column| match more.tracks.get(column) {
                None | Some(Track::Shared) => json!("share"),
                Some(Track::Hug) => json!("hug"),
                Some(Track::Fixed(units)) => json!(units),
            })
            .collect();
        record.insert(
            "columns".into(),
            if more.tracks.is_empty() {
                json!(columns)
            } else {
                json!(widths)
            },
        );
    }

    if more.wrap && matches!(layout.mode, LAYOUT_COLUMN | LAYOUT_ROW) {
        record.insert("wrap".into(), json!(true));
    }

    if let Some(line_gap) = more.line_gap {
        record.insert("lineGap".into(), json!(line_gap));
    }

    if let Some(justify) = more.justify
        && matches!(layout.mode, LAYOUT_COLUMN | LAYOUT_ROW)
    {
        record.insert("justify".into(), json!(JUSTIFY_NAMES[justify as usize]));
    }

    if layout.children != CHILDREN_FILL
        && let Some(align) = CHILDREN_NAMES.get(layout.children as usize)
    {
        record.insert("align".into(), json!(align));
    }

    Value::Object(record)
}

/// apply_child
///
/// Args:    args: maybe holding an `alignSelf`, a `minWidth`, `maxWidth`, `minHeight`, `maxHeight`
///          (units, 0 for none), a `columnSpan`, a `rowSpan`; brick: the brick; parent: the layout of
///          the frame it is in or joins
/// Returns: once the brick asks this of its layout; a refusal for a value out of its range, and for
///          an alignment where nothing places it
pub fn apply_child(
    args: &Value,
    brick: &mut BrickFields,
    parent: Option<Layout>,
) -> Result<(), ToolError> {
    let mut more = parse_more(&brick.layout_more);

    for (name, side) in [
        ("minWidth", &mut more.min_width),
        ("maxWidth", &mut more.max_width),
        ("minHeight", &mut more.min_height),
        ("maxHeight", &mut more.max_height),
    ] {
        if let Some(units) = ranged(args, name, name, 0.0, MAX_BRICK_SIDE)? {
            *side = Some(units.round() as u32).filter(|&units| units > 0);
        }
    }

    for (name, span) in [
        ("columnSpan", &mut more.span_columns),
        ("rowSpan", &mut more.span_rows),
    ] {
        if let Some(cells) = ranged(args, name, name, 1.0, f64::from(MAX_GRID_COLUMNS))? {
            *span = Some(cells.round() as u32).filter(|&cells| cells > 1);
        }
    }

    if let Some(align) = text_arg(args, "alignSelf")? {
        let align = u32::from(choice(&align, &ALIGN_SELF_NAMES, "alignSelf")?);
        let Some(parent) =
            parent.filter(|parent| matches!(parent.mode, LAYOUT_COLUMN | LAYOUT_ROW | LAYOUT_GRID))
        else {
            return refuse(
                "alignSelf: only a brick in a column, row or grid frame (put it there in a call before)",
            );
        };
        more.align = Some(align).filter(|&align| align > 0);
        align_across(brick, parent, align);
    }

    brick.layout_more = format_more(&more);

    Ok(())
}

// A child's side across its frame sized as its alignment asks: filled for Stretch, else no more than
// its own when it was filled
fn align_across(brick: &mut BrickFields, parent: Layout, align: u32) {
    let sizes = sizes_of(brick.sizing, brick.hand_sized)
        .unwrap_or_else(|| default_sizes(brick, Some(parent), (false, false)));
    // A grid's children lie across their cell's width, as a column's
    let wide = parent.mode != LAYOUT_ROW;
    let now = if wide { sizes.width } else { sizes.height };
    let frame_fills = align == 0 && parent.children == CHILDREN_FILL;
    let side = if align == ALIGN_FILL || frame_fills {
        SIZING_FILL
    } else if now != SIZING_FILL {
        now
    } else if brick.shape == SHAPE_TEXT {
        SIZING_HUG
    } else {
        SIZING_FIXED
    };

    (brick.sizing, brick.hand_sized) = stored_sizes(if wide {
        Sizes {
            width: side,
            ..sizes
        }
    } else {
        Sizes {
            height: side,
            ..sizes
        }
    });
}

/// suit_sizes
///
/// Args:    args: a frame's, maybe with a `layout` and a `sizing`; brick: the frame, its layout and
///          its sizing settled; parent: the layout of the frame it is in or joins
/// Returns: once a frame made to wrap, or to pack its children elsewhere than at the start, has a
///          length of its own to do it in (what fills its frame, or the one it has), unless the call
///          says how it is sized: one that hugs has no room left along itself. One that wraps is as
///          thick as its lines
pub fn suit_sizes(args: &Value, brick: &mut BrickFields, parent: Option<Layout>) {
    let layout = args.get("layout").filter(|layout| layout.is_object());
    let mode = mode_of(brick);
    let more = parse_more(&brick.layout_more);
    let says = |name: &str| {
        layout.is_some_and(|layout| layout.get(name).is_some_and(|value| !value.is_null()))
    };
    let wraps = more.wrap && says("wrap");
    let packs = more.justify.is_some() && says("justify");

    if brick.shape != SHAPE_FRAME
        || !matches!(mode, LAYOUT_COLUMN | LAYOUT_ROW)
        || !(wraps || packs)
    {
        return;
    }

    let asked = |name: &str| {
        args.get("sizing")
            .and_then(|sizing| sizing.get(name))
            .is_some_and(|value| !value.is_null())
    };
    let mut sizes = sizes_of(brick.sizing, brick.hand_sized)
        .unwrap_or_else(|| default_sizes(brick, parent, (false, false)));
    let stretched = parent.is_some_and(|parent| {
        parent.children == CHILDREN_FILL
            && matches!(parent.mode, LAYOUT_COLUMN | LAYOUT_ROW | LAYOUT_GRID)
            && (parent.mode == LAYOUT_ROW) != (mode == LAYOUT_ROW)
    });
    let long = if stretched { SIZING_FILL } else { SIZING_FIXED };
    let (along, across, names, most) = if mode == LAYOUT_ROW {
        (
            &mut sizes.width,
            &mut sizes.height,
            ("width", "height"),
            more.max_width,
        )
    } else {
        (
            &mut sizes.height,
            &mut sizes.width,
            ("height", "width"),
            more.max_height,
        )
    };

    if *along == SIZING_HUG && !asked(names.0) && !(wraps && most.is_some()) {
        *along = long;
    }

    if wraps && !asked(names.1) {
        *across = SIZING_HUG;
    }

    (brick.sizing, brick.hand_sized) = stored_sizes(sizes);
}

/// child_view
///
/// Args:    brick: any; record: its view
/// Returns: once the view holds what it asks of its layout, and its bounds, as apply_child takes them
pub fn child_view(brick: &BrickFields, record: &mut Map<String, Value>) {
    let more = parse_more(&brick.layout_more);

    if let Some(align) = more.align {
        record.insert("alignSelf".into(), json!(ALIGN_SELF_NAMES[align as usize]));
    }

    for (name, value) in [
        ("minWidth", more.min_width),
        ("maxWidth", more.max_width),
        ("minHeight", more.min_height),
        ("maxHeight", more.max_height),
        ("columnSpan", more.span_columns),
        ("rowSpan", more.span_rows),
    ] {
        if let Some(value) = value {
            record.insert(name.into(), json!(value));
        }
    }
}
