// The gallery's check sheets (docs/specs/gallery.md): a page's title, then groups of samples, each the thing
// itself, its name and, when there is something to do, what to try and what should then be seen. A page's
// file says only that; the places are given here, so that every sheet has one look and a feature added is a
// few lines in a file.

use serde_json::{Map, Value, json};

use crate::agents::ToolError;

const TITLE_SIZE: f64 = 44.0;
const LEAD_SIZE: f64 = 18.0;
const HEAD: f64 = 152.0;
const PAD: f64 = 32.0;
const GAP: f64 = 28.0;
const BETWEEN: f64 = 56.0;
const NAME_SIZE: f64 = 15.0;
const HINT_SIZE: f64 = 13.0;
const HINT_LINE: f64 = 19.0;
// A letter's width on average, as a share of its size: enough to know how many lines a hint takes
const LETTER: f64 = 0.54;
// What a free text leaves around its lines
const ROOM: f64 = 12.0;
const INK: &str = "#111827";
const GREY: &str = "#5B6472";
const ACCENT: &str = "#2563EB";
const EDGE: &str = "#DDE1E8";

/// sheet_changes
///
/// Args:    step: `{ title, lead, groups: [{ title, column?, columns, cell: [width, height], with?,
///          samples: [{ name, try?, see?, span?, draw }] }] }`; a group goes under the last of its
///          column (0 by default); `draw` is a change of edit_whiteboard or several, placed from the
///          sample's corner, `with` the fields they all take, a box filling its cell by default. A
///          sheet drawn in two times (copies wait for their original) gives no title to the second, and the
///          `left` its groups start from.
///          A `{ "stroke": { points, width, color, highlighter? } }` among them is a pencil's
/// Returns: the sheet as edit_whiteboard's changes, then its strokes as `draw_strokes` takes them
pub fn sheet_changes(step: &Value) -> Result<(Vec<Value>, Vec<Value>), ToolError> {
    let mut strokes = Vec::new();
    let mut changes = Vec::new();

    // A sheet drawn in two times has its title once
    if step["title"].is_string() {
        changes = vec![
            json!({ "op": "add", "kind": "text", "x": 0, "y": 0, "width": 1200, "height": 56,
                "text": step["title"], "textSize": TITLE_SIZE, "color": INK, "font": { "weight": 700 } }),
            json!({ "op": "add", "kind": "text", "x": 0, "y": 66, "width": 1200, "height": 26,
                "text": step["lead"], "textSize": LEAD_SIZE, "color": GREY }),
        ];
    }

    // Each column's left and the place of its next group
    let mut columns: Vec<(f64, f64)> = Vec::new();

    for group in step["groups"].as_array().into_iter().flatten() {
        let across = group["columns"].as_u64().unwrap_or(1).max(1) as usize;
        let cell = (
            number(&group["cell"][0], 200.0),
            number(&group["cell"][1], 110.0),
        );
        let width = across as f64 * cell.0 + (across - 1) as f64 * GAP + 2.0 * PAD;
        let column = group["column"].as_u64().unwrap_or(0) as usize;

        if columns.len() <= column {
            let left = columns
                .last()
                .map_or(number(&step["left"], 0.0), |last| last.0);
            columns.push((left, HEAD));
        }

        let (left, top) = columns[column];
        let mut inside = Vec::new();
        let mut y = top + PAD;
        let (mut at, mut tallest) = (0, 0.0_f64);

        for sample in group["samples"].as_array().into_iter().flatten() {
            let span = (sample["span"].as_u64().unwrap_or(1).max(1) as usize).min(across);

            if at + span > across {
                y += tallest + GAP;
                (at, tallest) = (0, 0.0);
            }

            let x = left + PAD + at as f64 * (cell.0 + GAP);
            let room = span as f64 * cell.0 + (span - 1) as f64 * GAP;
            let height = number(&sample["height"], cell.1);
            draw(
                (&mut inside, &mut strokes),
                sample,
                &group["with"],
                (x, y, room, height),
            )?;
            tallest = tallest.max(height + words(&mut inside, sample, (x, y + height, room)));
            at += span;
        }

        let bottom = y + tallest + PAD;
        changes.push(
            json!({ "op": "add", "kind": "frame", "x": left, "y": top, "width": width,
            "height": bottom - top, "text": group["title"], "textSize": 18, "color": INK, "corners": 16,
            "fill": group["fill"].as_str().unwrap_or("#FFFFFF"), "stroke": { "color": EDGE, "width": 1 } }),
        );
        changes.append(&mut inside);
        columns[column].1 = bottom + BETWEEN;

        // The next column starts past the widest group of this one
        let next = left + width + BETWEEN;

        if let Some(after) = columns.get_mut(column + 1) {
            after.0 = after.0.max(next);
        } else {
            columns.push((next, HEAD));
        }
    }

    Ok((changes, strokes))
}

// A sample's name and hints under it; the height they take
fn words(changes: &mut Vec<Value>, sample: &Value, (x, y, width): (f64, f64, f64)) -> f64 {
    let Some(name) = sample["name"].as_str() else {
        return 0.0;
    };
    let mut line = |y: f64, text: &str, size: f64, color: &str, weight: u32| {
        let letters = text.chars().count() as f64 * size * LETTER;
        let lines = (letters / (width - ROOM)).ceil().max(1.0);
        changes.push(json!({ "op": "add", "kind": "text", "x": x, "y": y, "width": width,
            "height": lines * HINT_LINE + ROOM, "text": text, "textSize": size, "color": color, "font": { "weight": weight } }));
        lines * HINT_LINE + ROOM
    };
    let mut below = 6.0;
    below += line(y + below, name, NAME_SIZE, INK, 600) - 6.0;

    if let Some(tried) = sample["try"].as_str() {
        below += line(y + below, &format!("Try: {tried}"), HINT_SIZE, ACCENT, 400) - 10.0;
    }

    if let Some(seen) = sample["see"].as_str() {
        below += line(
            y + below,
            &format!("You should see: {seen}"),
            HINT_SIZE,
            GREY,
            400,
        );
    }

    below
}

// What a sample shows, its places counted from the sample's corner
fn draw(
    (changes, strokes): (&mut Vec<Value>, &mut Vec<Value>),
    sample: &Value,
    with: &Value,
    (x, y, width, height): (f64, f64, f64, f64),
) -> Result<(), ToolError> {
    let one = [sample["draw"].clone()];
    let given: &[Value] = sample["draw"].as_array().map_or(&one, Vec::as_slice);

    for change in given {
        if change["stroke"]["points"].is_array() {
            let mut stroke = change["stroke"].clone();

            for point in stroke["points"].as_array_mut().into_iter().flatten() {
                *point = json!([number(&point[0], 0.0) + x, number(&point[1], 0.0) + y]);
            }

            strokes.push(stroke);
            continue;
        }

        let mut fields: Map<String, Value> = with.as_object().cloned().unwrap_or_default();
        let arrow = change.get("from").is_some();

        if arrow {
            fields.retain(|name, _| ["color", "width", "textSize"].contains(&name.as_str()));
        }

        fields.extend(
            change
                .as_object()
                .ok_or_else(|| ToolError(format!("{}: nothing to draw", sample["name"])))?
                .clone(),
        );
        // null takes a field of `with` away
        fields.retain(|_, value| !value.is_null());
        fields
            .entry("op")
            .or_insert(json!(if arrow { "add_arrow" } else { "add" }));

        if arrow {
            for end in ["from", "to"] {
                if let Some(end) = fields.get_mut(end).filter(|end| end.is_object()) {
                    end["x"] = json!(number(&end["x"], 0.0) + x);
                    end["y"] = json!(number(&end["y"], 0.0) + y);
                }
            }
        } else if fields["op"] == "add" {
            // A child of a frame that places it says no place
            if !fields.contains_key("frame") || fields.contains_key("x") {
                let moved = fields.get("position") == Some(&json!("absolute"));
                let (dx, dy) = if moved { (0.0, 0.0) } else { (x, y) };
                let at = |name: &str| fields.get(name).map_or(0.0, |value| number(value, 0.0));
                let place = (at("x") + dx, at("y") + dy);
                fields.insert("x".into(), json!(place.0));
                fields.insert("y".into(), json!(place.1));

                if !fields.contains_key("prefab") {
                    fields.entry("width").or_insert(json!(width));
                    fields.entry("height").or_insert(json!(height));
                }
            }
        }

        changes.push(Value::Object(fields));
    }

    Ok(())
}

fn number(value: &Value, default: f64) -> f64 {
    value.as_f64().unwrap_or(default)
}
