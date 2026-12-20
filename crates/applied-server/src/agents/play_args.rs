// The agents' share of playing the screens (docs/specs/variables-and-prefabs.md, item 50): a frame's
// scroll and where it starts, what of a frame that scrolls stays while it does, and an object's
// links. The scroll and the stay are written in the brick's layout text, as the inspector writes
// them; the links in their own table (play.rs), once the call's bricks have their ids.

use applied_contracts::brick::SHAPE_FRAME;
use applied_contracts::change::BrickFields;
use applied_contracts::layout_more::{ScrollAxes, Stay, format_more, parse_more};
use rusqlite::Connection;
use serde_json::{Map, Value, json};

use super::journal::Recorder;
use super::visual::known_fields;
use super::{ToolError, refuse};
use crate::play::{EVENTS, parse_link, write_link};

// The scroll's directions as the agents name them, beside the axes they stand for
const DIRECTIONS: [(&str, Option<ScrollAxes>); 4] = [
    ("none", None),
    ("vertical", Some(ScrollAxes::Y)),
    ("horizontal", Some(ScrollAxes::X)),
    ("both", Some(ScrollAxes::Both)),
];
const MOST_START: u64 = 32_000;

/// apply_play
///
/// Args:    args: an add's or an update's arguments; brick: the brick they make or change
/// Returns: once the brick's layout text holds the scroll and the stay given (a frame that
///          scrolls clips what it holds, as the inspector makes it); a refusal for a wrong value
/// Purpose: "scroll" is a direction, or `{ direction, startX?, startY? }`; "fixed" is true, false
///          or "sticky".
pub fn apply_play(args: &Value, brick: &mut BrickFields) -> Result<(), ToolError> {
    let scroll = args.get("scroll").filter(|value| !value.is_null());
    let fixed = args.get("fixed").filter(|value| !value.is_null());

    if scroll.is_none() && fixed.is_none() {
        return Ok(());
    }

    let mut more = parse_more(&brick.layout_more);

    if let Some(scroll) = scroll {
        if brick.shape != SHAPE_FRAME {
            return refuse("scroll: only a frame scrolls");
        }

        let (direction, starts) = match scroll {
            Value::String(direction) => (direction.as_str(), None),
            Value::Object(_) => {
                known_fields(scroll, "scroll", &["direction", "startX", "startY"])?;
                let direction = scroll
                    .get("direction")
                    .and_then(Value::as_str)
                    .unwrap_or("vertical");
                (direction, Some(scroll))
            }
            _ => return refuse("scroll: a direction, or { direction, startX, startY }"),
        };
        let Some((_, axes)) = DIRECTIONS.iter().find(|(name, _)| *name == direction) else {
            return refuse("scroll: none, vertical, horizontal or both");
        };

        more.scroll = *axes;

        if axes.is_some() {
            brick.clip = true;
        }

        let start = |name: &str| -> Result<Option<u32>, ToolError> {
            match starts.and_then(|starts| starts.get(name)) {
                None | Some(Value::Null) => Ok(None),
                Some(value) => match value.as_u64().filter(|start| *start <= MOST_START) {
                    Some(start) => Ok(u32::try_from(start).ok().filter(|start| *start > 0)),
                    None => refuse(format!("scroll.{name}: 0 to {MOST_START}")),
                },
            }
        };
        more.scroll_x = start("startX")?;
        more.scroll_y = start("startY")?;

        if axes.is_none() {
            (more.scroll_x, more.scroll_y) = (None, None);
        }
    }

    if let Some(fixed) = fixed {
        more.stay = match fixed {
            Value::Bool(true) => Some(Stay::Fixed),
            Value::Bool(false) => None,
            Value::String(word) if word == "sticky" => Some(Stay::Sticky),
            Value::String(word) if word == "fixed" => Some(Stay::Fixed),
            _ => return refuse("fixed: true, false or \"sticky\""),
        };
    }

    brick.layout_more = format_more(&more);
    Ok(())
}

/// play_view
///
/// Args:    brick: any; record: its view
/// Returns: once the view holds its scroll and its stay, when they are not the default, as
///          apply_play takes them
pub fn play_view(brick: &BrickFields, record: &mut Map<String, Value>) {
    let more = parse_more(&brick.layout_more);

    if let Some(axes) = more.scroll.filter(|_| brick.shape == SHAPE_FRAME) {
        let direction = DIRECTIONS
            .iter()
            .find(|(_, one)| *one == Some(axes))
            .map_or("vertical", |(name, _)| *name);

        if more.scroll_x.is_none() && more.scroll_y.is_none() {
            record.insert("scroll".into(), json!(direction));
        } else {
            let mut scroll = Map::new();
            scroll.insert("direction".into(), json!(direction));

            for (name, start) in [("startX", more.scroll_x), ("startY", more.scroll_y)] {
                if let Some(start) = start {
                    scroll.insert(name.into(), json!(start));
                }
            }

            record.insert("scroll".into(), Value::Object(scroll));
        }
    }

    match more.stay {
        Some(Stay::Fixed) => record.insert("fixed".into(), json!(true)),
        Some(Stay::Sticky) => record.insert("fixed".into(), json!("sticky")),
        None => None,
    };
}

/// link_given
///
/// Args:    args: an add's or an update's arguments; keys: the call's keys, each with the reference
///          made for it
/// Returns: the link given, its targets named by a key replaced by that key's reference, to be
///          written once the ids are known (write_links); None when none is given
pub fn link_given(
    args: &Value,
    keys: &std::collections::HashMap<String, String>,
) -> Result<Option<Value>, ToolError> {
    let Some(given) = args.get("link").filter(|value| !value.is_null()) else {
        return Ok(None);
    };
    known_fields(given, "link", &EVENTS)?;
    let mut link = given.clone();

    for event in EVENTS {
        let Some(one) = link.get_mut(event).filter(|one| !one.is_null()) else {
            continue;
        };

        if let Some(Value::String(key)) = one.get("target").cloned() {
            let Some(reference) = keys.get(&key) else {
                return refuse(format!(
                    "link.{event}.target: no brick was added under the key \"{key}\" before in this call"
                ));
            };

            one["target"] = json!(reference);
        }

        // Checked now, a target standing in for the one to come, so a wrong link stops the call
        // before anything is written
        let mut checked = one.clone();

        if checked.get("target").is_some_and(Value::is_string) {
            checked["target"] = json!(1);
        }

        parse_link(&checked).map_err(|reason| ToolError(format!("link.{event}: {reason}")))?;
    }

    Ok(Some(link))
}

/// write_links
///
/// Args:    connection: the writer, in the step's transaction; links: each brick's (its id or its
///          reference) and the link given; resolve: a reference's id; recorder: the step's, which
///          keeps each brick's links as they were, for the journal's undo
/// Returns: once each link is written, or the reason one is refused (the whole step is undone)
pub fn write_links(
    connection: &Connection,
    links: &[(Value, Value)],
    resolve: &dyn Fn(&Value) -> Option<i64>,
    recorder: &mut Recorder,
) -> Result<(), ToolError> {
    for (brick, given) in links {
        let Some(id) = resolve(brick) else {
            continue;
        };
        recorder.touch_links(connection, id)?;

        for (event, name) in EVENTS.iter().enumerate() {
            let Some(one) = given.get(*name) else {
                continue;
            };
            let mut one = one.clone();

            if let Some(target) = one.get("target").filter(|target| target.is_string()) {
                let Some(target) = resolve(target) else {
                    return refuse(format!("link.{name}.target: not made"));
                };
                one["target"] = json!(target);
            }

            let link =
                parse_link(&one).map_err(|reason| ToolError(format!("link.{name}: {reason}")))?;
            let event = i64::try_from(event).unwrap_or(0);

            write_link(connection, id, event, link.as_ref())?
                .map_err(|reason| ToolError(format!("link.{name}: {reason}")))?;
        }
    }

    Ok(())
}

/// play_schema
///
/// Returns: the fields above as the tools' schemas give them
pub fn play_schema() -> Value {
    let link = json!({
        "type": ["object", "null"],
        "properties": {
            "action": { "type": "string", "enum": crate::play::ACTIONS, "description": "screen goes to a frame, overlay opens a frame over the screen, close closes it, back goes back, page opens a page, variant changes the variant of the prefab's copy (or original) that holds the object, as a switch goes to On." },
            "target": { "type": ["integer", "string"], "description": "For screen and overlay: a frame's id, or the key of a frame added before in this call; for page: a page's id." },
            "transition": { "type": "string", "enum": crate::play::TRANSITIONS, "description": "How the screen comes: fade, or a slide from a side (left, right, up: from the top, down: from the bottom). instant by default." },
            "duration": { "type": "integer", "minimum": 0, "maximum": crate::play::MAX_DURATION, "description": "In ms; 200 by default." },
            "variant": { "type": "object", "additionalProperties": { "type": "string" }, "description": "For variant: the values the prefab's properties take, { property: value } as list_prefabs names them; those left out stay as they are. A link of a prefab's original is its copies' too: give it to the originals (Off leads to On, On to Off)." },
        },
        "required": ["action"],
        "additionalProperties": false,
    });

    json!({
        "link": {
            "type": ["object", "null"],
            "properties": { "press": link, "hover": link },
            "additionalProperties": false,
            "description": "What a press on it, or the mouse over it, does in Play (the screens played as a prototype). null removes the event's link.",
        },
        "scroll": {
            "oneOf": [
                { "type": "string", "enum": ["none", "vertical", "horizontal", "both"] },
                {
                    "type": "object",
                    "properties": {
                        "direction": { "type": "string", "enum": ["none", "vertical", "horizontal", "both"] },
                        "startX": { "type": "integer", "minimum": 0, "maximum": MOST_START },
                        "startY": { "type": "integer", "minimum": 0, "maximum": MOST_START },
                    },
                    "additionalProperties": false,
                },
            ],
            "description": "A frame's: in Play, what it holds scrolls inside it along these axes (it clips). startX and startY: how far it is scrolled when its screen shows.",
        },
        "fixed": {
            "type": ["boolean", "string"],
            "enum": [true, false, "sticky"],
            "description": "A child of a frame that scrolls: true stays in place while the rest scrolls (a header, a tab bar); sticky scrolls until it meets the frame's edge, then stays.",
        },
    })
}
