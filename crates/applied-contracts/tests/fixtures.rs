// The shared fixtures of the formats (packages/contracts/fixtures/, written from the TypeScript
// contracts by scripts/write-fixtures.mjs): the Rust encoders and checks give the same bytes, the
// same batches and the same errors, so the server and the front never drift apart.

use applied_contracts::arrow::{ArrowEnd, ArrowFields, encode_arrows};
use applied_contracts::brick::{Brick, Bricks};
use applied_contracts::change::{BoardChange, BrickRef, parse_changes};
use applied_contracts::chunk::{decode_chunk, encode_chunk};
use applied_contracts::database::{
    Column, Definition, Function, Level, Table, function_at, holds_once, is_definition,
    is_page_def, linking_column, named_at, next_tint, read_definition, read_page_def,
    renamed_function, renamed_word, same_type,
};
use applied_contracts::database_layout::{
    Placed, relation_ends, table_size, text_width, type_size,
};
use applied_contracts::fold::fold;
use applied_contracts::graph::{GraphLink, arrange_graph};
use applied_contracts::grid::{
    cell_text, column_align, grid_plain, is_number_cell, read_grid, write_grid,
};
use applied_contracts::layout::{
    Flow, LayoutBox, LayoutChild, SizedChild, Spacing, hidden_places, hidden_slots, pack_layout,
    place_children, place_sized, read_order, sizes_of, slot_at, unpack_layout, with_spacing,
};
use applied_contracts::layout_more::{
    LayoutMore, Pin, PinnedSide, format_more, is_layout_more, parse_more, pin_side,
};
use applied_contracts::look::{LookBox, LookPoint, anchor_on, look_distance, outline};
use applied_contracts::numbers::json_number;
use applied_contracts::rich_text::{
    LinkKind, RichLine, RunPart, TextLink, link_words, parse_lines, rich_plain, split_runs,
    without_runs, write_lines, write_link,
};
use applied_contracts::stroke::to_base64;
use applied_contracts::style_more::{format_style, is_style_more, parse_style};
use applied_contracts::title::parse_title;
use serde_json::{Map, Value, json};

fn read(name: &str) -> Vec<Value> {
    let path = format!(
        "{}/../../packages/contracts/fixtures/{name}.json",
        env!("CARGO_MANIFEST_DIR")
    );
    let text = std::fs::read_to_string(&path).unwrap_or_else(|error| panic!("{path}: {error}"));

    match serde_json::from_str(&text) {
        Ok(Value::Array(cases)) => cases,
        _ => panic!("{path}: not a list of cases"),
    }
}

// Standard base64, as Buffer writes it
fn bytes_of(base64: &str) -> Vec<u8> {
    let value = |c: u8| match c {
        b'A'..=b'Z' => c - b'A',
        b'a'..=b'z' => c - b'a' + 26,
        b'0'..=b'9' => c - b'0' + 52,
        b'+' => 62,
        _ => 63,
    };
    let clean: Vec<u8> = base64.bytes().filter(|&c| c != b'=').collect();
    let mut out = Vec::with_capacity(clean.len() * 3 / 4);

    for group in clean.chunks(4) {
        let mut bits = 0u32;

        for (i, &c) in group.iter().enumerate() {
            bits |= u32::from(value(c)) << (18 - 6 * i);
        }

        let bytes = bits.to_be_bytes();
        out.extend_from_slice(&bytes[1..group.len()]);
    }

    out
}

fn number(value: &Value) -> f64 {
    value
        .as_f64()
        .unwrap_or_else(|| panic!("not a number: {value}"))
}

// A list of group ids
fn ids_of(value: &Value) -> Vec<u32> {
    value
        .as_array()
        .unwrap()
        .iter()
        .map(|id| number(id) as u32)
        .collect()
}

fn small(value: &Value) -> u8 {
    number(value) as u8
}

#[test]
fn reads_each_definition_and_sizes_its_block_as_recorded() {
    let cases = &read("database")[0];
    let list = |name: &str| cases[name].as_array().unwrap().iter();
    let level_of = |case: &Value| Level::named(case["level"].as_str().unwrap()).unwrap();
    let table_of = |case: &Value| match read_definition(case["definition"].as_str().unwrap()) {
        Some(Definition::Table(table)) => table,
        other => panic!("not a table: {other:?}"),
    };

    for case in list("definitions") {
        let text = case["text"].as_str().unwrap();
        assert_eq!(is_definition(text), case["valid"], "{text}");
        assert_eq!(
            read_definition(text).is_none(),
            case["read"].is_null(),
            "{text}"
        );
    }

    for case in list("pages") {
        let text = case["text"].as_str().unwrap();
        assert_eq!(is_page_def(text), case["valid"], "{text}");
        assert_eq!(
            read_page_def(text).is_none(),
            case["read"].is_null(),
            "{text}"
        );
    }

    for case in list("layouts") {
        let table = table_of(case);
        let size = table_size(&table, level_of(case), &ids_of(&case["linked"]));
        let layout = &case["layout"];
        assert_eq!(
            f64::from(size.width),
            number(&layout["width"]),
            "{}",
            table.name
        );
        assert_eq!(
            f64::from(size.height),
            number(&layout["height"]),
            "{}",
            table.name
        );

        let rows = layout["rows"].as_array().unwrap();
        assert_eq!(rows.len(), size.shown.len());

        for (row, id) in rows.iter().zip(&size.shown) {
            assert_eq!(row["column"], json!(id));
            assert_eq!(
                size.middle_of(*id),
                number(&row["box"]["y"]) + number(&row["box"]["height"]) / 2.0
            );
        }
    }

    for case in list("types") {
        let Some(Definition::Type(def)) = read_definition(case["definition"].as_str().unwrap())
        else {
            panic!("not a type");
        };
        let (width, height) = type_size(&def, level_of(case));
        assert_eq!(f64::from(width), number(&case["layout"]["width"]));
        assert_eq!(f64::from(height), number(&case["layout"]["height"]));
    }

    for case in list("drawn") {
        let Some(Definition::Relation(relation)) =
            read_definition(case["definition"].as_str().expect("a text"))
        else {
            panic!("not a relation: {case}");
        };
        let (from, to) = relation.drawn();
        assert_eq!(json!([from, to]), case["pair"], "{case}");
    }

    for case in list("once") {
        let columns: Vec<u32> = case["columns"]
            .as_array()
            .expect("columns")
            .iter()
            .map(|column| number(column) as u32)
            .collect();
        assert_eq!(
            json!(holds_once(&table_of(case), &columns)),
            case["once"],
            "{case}"
        );
    }

    for case in list("ends") {
        let sized = |side: &Value| {
            let column = number(&side["column"]) as u32;
            (
                table_size(&table_of(side), level_of(side), &[column]),
                column,
            )
        };
        let ((from, from_column), (to, to_column)) = (sized(&case["from"]), sized(&case["to"]));
        let place = |side: &Value, size, column| Placed {
            x: number(&side["x"]),
            y: number(&side["y"]),
            size,
            column,
        };
        let (start, end) = relation_ends(
            place(&case["from"], &from, from_column),
            place(&case["to"], &to, to_column),
        );

        for (got, recorded) in [(start, &case["ends"]["start"]), (end, &case["ends"]["end"])] {
            assert_eq!(
                f64::from(got.side),
                number(&recorded["side"]),
                "{}",
                case["name"]
            );
            assert_near(got.at, number(&recorded["at"]), "at");
            assert_eq!(got.x, number(&recorded["x"]), "{}", case["name"]);
            assert_eq!(got.y, number(&recorded["y"]), "{}", case["name"]);
        }
    }

    for case in list("widths") {
        let text = case["text"].as_str().unwrap();
        assert_eq!(
            f64::from(text_width(text, 13, false)),
            number(&case["regular"]),
            "{text}"
        );
        assert_eq!(
            f64::from(text_width(text, 14, true)),
            number(&case["bold"]),
            "{text}"
        );
    }

    let called = |list: &Value| -> Vec<(String, String)> {
        let text = |value: &Value| value.as_str().unwrap().to_owned();
        list.as_array()
            .unwrap()
            .iter()
            .map(|one| (text(&one["schema"]), text(&one["name"])))
            .collect()
    };
    let renames: Vec<&Value> = list("renames").collect();
    let all = called(&renames[0]["before"]);
    let all: Vec<(&str, &str)> = all.iter().map(|(s, n)| (s.as_str(), n.as_str())).collect();

    for case in list("names") {
        let at = named_at(case["word"].as_str().unwrap(), &all).map_or(-1, |at| at as i64);
        assert_eq!(json!(at), case["at"], "{case}");
    }

    for case in renames {
        let after = called(&case["after"]);
        let after: Vec<(&str, &str)> = after
            .iter()
            .map(|(s, n)| (s.as_str(), n.as_str()))
            .collect();
        let at = number(&case["at"]) as usize;
        let now = renamed_word(case["word"].as_str().unwrap(), at, &all, &after);
        assert_eq!(json!(now), case["now"], "{case}");
    }

    let functions = |list: &Value| -> Vec<Function> {
        let text = |value: &Value| value.as_str().unwrap().to_owned();
        list.as_array()
            .unwrap()
            .iter()
            .map(|one| Function {
                schema: text(&one["schema"]),
                name: text(&one["name"]),
                takes: text(&one["takes"]),
                ..Function::default()
            })
            .collect()
    };

    for case in list("called") {
        let at = function_at(
            case["word"].as_str().unwrap(),
            &functions(&case["functions"]),
        );
        assert_eq!(json!(at.map_or(-1, |at| at as i64)), case["at"], "{case}");
    }

    for case in list("recalled") {
        let now = renamed_function(
            case["word"].as_str().unwrap(),
            number(&case["at"]) as usize,
            &functions(&case["before"]),
            &functions(&case["after"]),
        );
        assert_eq!(json!(now), case["now"], "{case}");
    }

    for case in list("tints") {
        let used: Vec<u8> = case["used"].as_array().unwrap().iter().map(small).collect();
        assert_eq!(json!(next_tint(&used)), case["next"], "{case}");
    }

    for case in list("links") {
        let text = |value: &Value| value.as_str().unwrap().to_owned();
        let to = Table {
            name: text(&case["table"]),
            ..Table::default()
        };
        let key = Column {
            kind: text(&case["type"]),
            size: text(&case["size"]),
            ..Column::default()
        };
        let taken: Vec<&str> = case["taken"]
            .as_array()
            .unwrap()
            .iter()
            .map(|name| name.as_str().unwrap())
            .collect();
        let made = linking_column(&to, &key, &taken);
        assert_eq!(json!(made.name), case["column"]["name"]);
        assert_eq!(json!(made.kind), case["column"]["type"]);
        assert_eq!(made.size, key.size);
        assert_eq!(json!(same_type(&key.kind, &made.kind)), case["same"]);
    }
}

#[test]
fn reads_each_look_past_the_columns_as_recorded() {
    for case in read("styles") {
        let text = case["text"].as_str().unwrap();
        assert_eq!(
            is_style_more(text),
            case["valid"].as_bool().unwrap(),
            "{text}"
        );
        // A text refused says nothing; one of another order is written again in the one order
        assert_eq!(
            format_style(&parse_style(text)),
            case["written"].as_str().unwrap(),
            "{text}"
        );
    }
}

#[test]
fn encodes_each_chunk_to_the_bytes_recorded() {
    for fixture in read("chunks") {
        let mut bricks = Bricks::default();

        for row in fixture["bricks"].as_array().unwrap() {
            bricks.push(&Brick {
                x: number(&row["x"]),
                y: number(&row["y"]),
                width: number(&row["width"]) as f32,
                height: number(&row["height"]) as f32,
                fill: small(&row["fill"]),
                border: small(&row["border"]),
                border_width: row["borderWidth"].as_f64().unwrap_or_default() as u8,
                text_px: row["textPx"].as_f64().unwrap_or_default() as u8,
                dashed: small(&row["dashed"]),
                text_size: small(&row["textSize"]),
                align: small(&row["align"]),
                shape: small(&row["shape"]),
                hand_sized: small(&row["handSized"]),
                color: small(&row["color"]),
                text: row["text"].as_str().unwrap().to_owned(),
                points: bytes_of(row["points"].as_str().unwrap()),
                order: number(&row["order"]) as u32,
                groups: ids_of(&row["groups"]),
                angle: number(&row["angle"]) as u16,
                locked: small(&row["locked"]),
                image: row["image"].as_str().unwrap_or_default().to_owned(),
                image_average: number(&row["imageAverage"]) as u32,
                inside: number(&row["inside"]) as u32,
                inside_scale: number(&row["insideScale"]) as f32,
                layout: number(&row["layout"]) as u32,
                look: row["look"].as_f64().unwrap_or_default() as u32,
                rich: row["rich"].as_f64().unwrap_or_default() as u8,
                // Only in the case of extras (docs/specs/figma-like-pocs.md)
                font: row["font"].as_f64().unwrap_or_default() as u8,
                line_height: row["lineHeight"].as_f64().unwrap_or_default() as u8,
                shadow: row["shadow"].as_f64().unwrap_or_default() as u32,
                sizing: row["sizing"].as_f64().unwrap_or_default() as u8,
                image_fit: row["imageFit"].as_f64().unwrap_or_default() as u8,
                // Only in the case of borders' colours (docs/specs/stroke-colour.md)
                stroke_color: row["strokeColor"].as_u64().map(|color| color as u8),
                // Only in the case of children (docs/specs/layouts-without-limits.md)
                parent: row["parent"].as_u64().unwrap_or_default() as u32,
                absolute: row["absolute"].as_u64().unwrap_or_default() as u8,
                clip: row["clip"].as_u64().unwrap_or_default() as u8,
                layout_more: row["layoutMore"].as_str().unwrap_or_default().to_owned(),
                hidden: row["hidden"].as_u64().unwrap_or_default() as u8,
                name: row["name"].as_str().unwrap_or_default().to_owned(),
                style_more: row["styleMore"].as_str().unwrap_or_default().to_owned(),
                definition: row["definition"].as_str().unwrap_or_default().to_owned(),
            });
        }

        let ids: Vec<u64> = fixture["ids"]
            .as_array()
            .unwrap()
            .iter()
            .map(|id| id.as_u64().unwrap())
            .collect();
        let cx = fixture["cx"].as_i64().unwrap();
        let cy = fixture["cy"].as_i64().unwrap();
        let bytes = encode_chunk(cx, cy, &bricks, &ids).unwrap();

        assert_eq!(
            bytes,
            bytes_of(fixture["bytes"].as_str().unwrap()),
            "{}",
            fixture["name"]
        );
        let decoded = decode_chunk(&bytes).unwrap();
        assert_eq!(decoded.ids, ids, "{}", fixture["name"]);
        // The borders' own widths read back (docs/specs/free-values.md)
        assert_eq!(
            decoded.bricks.border_width, bricks.border_width,
            "{}",
            fixture["name"]
        );
        // The texts' own sizes read back (docs/specs/free-values.md)
        assert_eq!(
            decoded.bricks.text_px, bricks.text_px,
            "{}",
            fixture["name"]
        );
        // The POCs' values, the dots and the pictures filling boxes read back
        // (docs/specs/figma-like-pocs.md)
        let name = &fixture["name"];
        assert_eq!(decoded.bricks.dashed, bricks.dashed, "{name}");
        assert_eq!(decoded.bricks.font, bricks.font, "{name}");
        assert_eq!(decoded.bricks.line_height, bricks.line_height, "{name}");
        assert_eq!(decoded.bricks.shadow, bricks.shadow, "{name}");
        assert_eq!(decoded.bricks.sizing, bricks.sizing, "{name}");
        assert_eq!(decoded.bricks.image_fit, bricks.image_fit, "{name}");
        assert_eq!(decoded.bricks.stroke_color, bricks.stroke_color, "{name}");
        assert_eq!(decoded.bricks.parent, bricks.parent, "{name}");
        assert_eq!(decoded.bricks.absolute, bricks.absolute, "{name}");
        assert_eq!(decoded.bricks.clip, bricks.clip, "{name}");
        assert_eq!(decoded.bricks.layout_more, bricks.layout_more, "{name}");
        assert_eq!(decoded.bricks.style_more, bricks.style_more, "{name}");
        assert_eq!(decoded.bricks.definitions, bricks.definitions, "{name}");
        assert_eq!(decoded.bricks.shape, bricks.shape, "{name}");
        assert_eq!(decoded.bricks.hidden, bricks.hidden, "{name}");
        assert_eq!(decoded.bricks.name, bricks.name, "{name}");
        assert_eq!(decoded.bricks.color, bricks.color, "{name}");
        assert_eq!(decoded.bricks.image, bricks.image, "{name}");
    }
}

fn end_of(value: &Value) -> ArrowEnd {
    ArrowEnd {
        brick: value["brick"].as_u64(),
        side: small(&value["side"]),
        at: number(&value["at"]),
        x: number(&value["x"]),
        y: number(&value["y"]),
        // Left out for an end on no arrow and not carried (docs/specs/free-anchors.md)
        arrow: value["arrow"].as_u64(),
        carried: value["carried"].as_bool().unwrap_or(false),
    }
}

#[test]
fn encodes_each_arrows_snapshot_to_the_bytes_recorded() {
    for fixture in read("arrows") {
        let ids: Vec<u64> = fixture["ids"]
            .as_array()
            .unwrap()
            .iter()
            .map(|id| id.as_u64().unwrap())
            .collect();
        let arrows: Vec<ArrowFields> = fixture["arrows"]
            .as_array()
            .unwrap()
            .iter()
            .map(|arrow| ArrowFields {
                start: end_of(&arrow["start"]),
                end: end_of(&arrow["end"]),
                width: small(&arrow["width"]),
                dashed: arrow["dashed"].as_bool().unwrap(),
                start_head: small(&arrow["startHead"]),
                end_head: small(&arrow["endHead"]),
                route: small(&arrow["route"]),
                bends: arrow["bends"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .map(number)
                    .collect(),
                text: arrow["text"].as_str().unwrap().to_owned(),
                text_size: small(&arrow["textSize"]),
                label_at: number(&arrow["labelAt"]),
                color: small(&arrow["color"]),
                groups: ids_of(&arrow["groups"]),
                locked: arrow["locked"].as_bool().unwrap(),
                // Left out for today's look (docs/specs/figma-like-pocs.md)
                line_width: arrow["lineWidth"].as_f64().unwrap_or_default() as u8,
                text_px: arrow["textPx"].as_f64().unwrap_or_default() as u8,
                line_height: arrow["lineHeight"].as_f64().unwrap_or_default() as u8,
                dotted: arrow["dotted"].as_bool().unwrap_or(false),
                // Left out for an arrow over every brick (docs/specs/layouts-without-limits.md)
                order: arrow["order"].as_u64().map(|order| order as u32),
                hidden: arrow["hidden"].as_bool().unwrap_or_default(),
                name: arrow["name"].as_str().unwrap_or_default().to_owned(),
                definition: arrow["definition"].as_str().unwrap_or_default().to_owned(),
            })
            .collect();

        assert_eq!(
            encode_arrows(&ids, &arrows).unwrap(),
            bytes_of(fixture["bytes"].as_str().unwrap()),
            "{}",
            fixture["name"]
        );
    }
}

// A change as the TypeScript parser gives it
fn change_json(change: &BoardChange) -> Value {
    let brick_json = |brick: &BrickRef| match brick {
        BrickRef::None => Value::Null,
        BrickRef::Id(id) => json!(id),
        BrickRef::Ref(reference) => json!(reference),
    };
    let end = |end: &ArrowEnd<BrickRef>| {
        let mut value = json!({ "brick": brick_json(&end.brick), "side": end.side, "at": json_number(end.at), "x": json_number(end.x), "y": json_number(end.y) });
        let fields = value.as_object_mut().unwrap();

        // The host only when there is one, and the flag only when carried, as parseEnd gives
        // them (docs/specs/free-anchors.md)
        if end.arrow != BrickRef::None {
            fields.insert("arrow".into(), brick_json(&end.arrow));
        }

        if end.carried {
            fields.insert("carried".into(), json!(true));
        }

        value
    };
    let bends = |bends: &[f64]| Value::Array(bends.iter().map(|&v| json_number(v)).collect());

    match change {
        BoardChange::CreateBrick { reference, brick } => json!({
            "op": "create",
            "ref": reference,
            "brick": {
                "x": json_number(brick.x), "y": json_number(brick.y),
                "width": json_number(brick.width), "height": json_number(brick.height),
                "fill": brick.fill, "border": brick.border, "dashed": brick.dashed,
                "text": brick.text, "textSize": brick.text_size, "align": brick.align, "shape": brick.shape,
                "handSized": brick.hand_sized, "color": brick.color,
                "points": to_base64(&brick.points),
                // A create without an order goes on top: ORDER_TOP (-1) in the front's contracts
                "order": brick.order.map_or(json!(-1), |order| json!(order)),
                "groups": brick.groups,
                "angle": json_number(brick.angle),
                "locked": brick.locked,
                "image": brick.image,
            },
        })
        .as_object()
        .cloned()
        .map(|mut change| {
            // The inside and its scale only when the change gives them (docs/specs/insides.md)
            let fields = change["brick"].as_object_mut().unwrap();
            if let Some(inside) = brick.inside {
                fields.insert("inside".into(), json!(inside));
            }
            if let Some(scale) = brick.inside_scale {
                fields.insert("insideScale".into(), json_number(f64::from(scale)));
            }
            // The layout only when the change gives it (docs/specs/container-layout.md)
            if let Some(layout) = brick.layout {
                fields.insert("layout".into(), json!(layout));
            }
            // The look only when the change gives it (docs/specs/shape-settings.md)
            if let Some(look) = brick.look {
                fields.insert("look".into(), json!(look));
            }
            // The rich flag only when the change gives it (docs/specs/rich-text.md)
            if let Some(rich) = brick.rich {
                fields.insert("rich".into(), json!(rich));
            }
            // A border's own width only when it has one (docs/specs/free-values.md)
            if brick.border_width != 0 {
                fields.insert("borderWidth".into(), json!(brick.border_width));
            }
            // A text's own size only when it has one
            if brick.text_px != 0 {
                fields.insert("textPx".into(), json!(brick.text_px));
            }
            // The POCs' values only when they are not today's (docs/specs/figma-like-pocs.md)
            for (name, value) in [
                ("font", u32::from(brick.font)),
                ("lineHeight", u32::from(brick.line_height)),
                ("shadow", brick.shadow),
                ("sizing", u32::from(brick.sizing)),
                ("imageFit", u32::from(brick.image_fit)),
            ] {
                if value != 0 {
                    fields.insert(name.into(), json!(value));
                }
            }
            if brick.dotted {
                fields.insert("dotted".into(), json!(true));
            }
            if let Some(color) = brick.stroke_color {
                fields.insert("strokeColor".into(), json!(color));
            }
            // The parent and the absolute flag only for a child (docs/specs/layouts-without-limits.md)
            if brick.parent != BrickRef::None {
                fields.insert("parent".into(), brick_json(&brick.parent));
            }
            if brick.absolute {
                fields.insert("absolute".into(), json!(true));
            }
            if brick.clip {
                fields.insert("clip".into(), json!(true));
            }
            if !brick.layout_more.is_empty() {
                fields.insert("layoutMore".into(), json!(brick.layout_more));
            }
            if brick.hidden {
                fields.insert("hidden".into(), json!(true));
            }
            if !brick.name.is_empty() {
                fields.insert("name".into(), json!(brick.name));
            }
            if !brick.style_more.is_empty() {
                fields.insert("styleMore".into(), json!(brick.style_more));
            }
            if !brick.definition.is_empty() {
                fields.insert("definition".into(), json!(brick.definition));
            }
            Value::Object(change)
        })
        .unwrap(),
        BoardChange::UpdateBrick { id, fields } => {
            let mut patch = Map::new();
            let mut put = |name: &str, value: Option<Value>| {
                if let Some(value) = value {
                    patch.insert(name.into(), value);
                }
            };
            put("x", fields.x.map(json_number));
            put("y", fields.y.map(json_number));
            put("width", fields.width.map(json_number));
            put("height", fields.height.map(json_number));
            put("fill", fields.fill.map(|v| json!(v)));
            put("border", fields.border.map(|v| json!(v)));
            put("dashed", fields.dashed.map(|v| json!(v)));
            put("text", fields.text.as_ref().map(|v| json!(v)));
            put("textSize", fields.text_size.map(|v| json!(v)));
            put("align", fields.align.map(|v| json!(v)));
            put("shape", fields.shape.map(|v| json!(v)));
            put("handSized", fields.hand_sized.map(|v| json!(v)));
            put("color", fields.color.map(|v| json!(v)));
            put(
                "points",
                fields.points.as_deref().map(|v| json!(to_base64(v))),
            );
            put("order", fields.order.map(|v| json!(v)));
            put("hidden", fields.hidden.map(|v| json!(v)));
            put("name", fields.name.as_ref().map(|v| json!(v)));
            put("groups", fields.groups.as_ref().map(|v| json!(v)));
            put("angle", fields.angle.map(json_number));
            put("locked", fields.locked.map(|v| json!(v)));
            put("image", fields.image.as_ref().map(|v| json!(v)));
            put("inside", fields.inside.map(|v| json!(v)));
            put(
                "insideScale",
                fields.inside_scale.map(|v| json_number(f64::from(v))),
            );
            put("layout", fields.layout.map(|v| json!(v)));
            put("look", fields.look.map(|v| json!(v)));
            put("rich", fields.rich.map(|v| json!(v)));
            put("borderWidth", fields.border_width.map(|v| json!(v)));
            put("textPx", fields.text_px.map(|v| json!(v)));
            put("font", fields.font.map(|v| json!(v)));
            put("lineHeight", fields.line_height.map(|v| json!(v)));
            put("shadow", fields.shadow.map(|v| json!(v)));
            put("sizing", fields.sizing.map(|v| json!(v)));
            put("imageFit", fields.image_fit.map(|v| json!(v)));
            put("dotted", fields.dotted.map(|v| json!(v)));
            put("strokeColor", fields.stroke_color.map(|v| json!(v)));
            put("parent", fields.parent.as_ref().map(brick_json));
            put("absolute", fields.absolute.map(|v| json!(v)));
            put("clip", fields.clip.map(|v| json!(v)));
            put("layoutMore", fields.layout_more.as_ref().map(|v| json!(v)));
            put("hidden", fields.hidden.map(|v| json!(v)));
            put("name", fields.name.as_ref().map(|v| json!(v)));
            put("styleMore", fields.style_more.as_ref().map(|v| json!(v)));
            put("definition", fields.definition.as_ref().map(|v| json!(v)));

            json!({ "op": "update", "id": id, "fields": patch })
        }
        BoardChange::DeleteBrick { id } => json!({ "op": "delete", "id": id }),
        BoardChange::CreateArrow { reference, arrow } => json!({
            "op": "create",
            "kind": "arrow",
            "ref": reference,
            "arrow": {
                "start": end(&arrow.start), "end": end(&arrow.end), "width": arrow.width,
                "dashed": arrow.dashed, "startHead": arrow.start_head, "endHead": arrow.end_head,
                "route": arrow.route, "bends": bends(&arrow.bends),
                "text": arrow.text, "textSize": arrow.text_size,
                "labelAt": json_number(arrow.label_at), "color": arrow.color,
                "groups": arrow.groups,
                "locked": arrow.locked,
            },
        })
        .as_object()
        .cloned()
        .map(|mut change| {
            // The POCs' values only when they are not today's (docs/specs/figma-like-pocs.md)
            let fields = change["arrow"].as_object_mut().unwrap();
            for (name, value) in [
                ("lineWidth", arrow.line_width),
                ("textPx", arrow.text_px),
                ("lineHeight", arrow.line_height),
            ] {
                if value != 0 {
                    fields.insert(name.into(), json!(value));
                }
            }
            if arrow.dotted {
                fields.insert("dotted".into(), json!(true));
            }
            if let Some(order) = arrow.order {
                fields.insert("order".into(), json!(order));
            }
            if arrow.hidden {
                fields.insert("hidden".into(), json!(true));
            }
            if !arrow.name.is_empty() {
                fields.insert("name".into(), json!(arrow.name));
            }
            if !arrow.definition.is_empty() {
                fields.insert("definition".into(), json!(arrow.definition));
            }
            Value::Object(change)
        })
        .unwrap(),
        BoardChange::UpdateArrow { id, fields } => {
            let mut patch = Map::new();
            let mut put = |name: &str, value: Option<Value>| {
                if let Some(value) = value {
                    patch.insert(name.into(), value);
                }
            };
            put("start", fields.start.as_ref().map(end));
            put("end", fields.end.as_ref().map(end));
            put("width", fields.width.map(|v| json!(v)));
            put("dashed", fields.dashed.map(|v| json!(v)));
            put("startHead", fields.start_head.map(|v| json!(v)));
            put("endHead", fields.end_head.map(|v| json!(v)));
            put("route", fields.route.map(|v| json!(v)));
            put("bends", fields.bends.as_deref().map(bends));
            put("text", fields.text.as_ref().map(|v| json!(v)));
            put("textSize", fields.text_size.map(|v| json!(v)));
            put("labelAt", fields.label_at.map(json_number));
            put("color", fields.color.map(|v| json!(v)));
            put("groups", fields.groups.as_ref().map(|v| json!(v)));
            put("locked", fields.locked.map(|v| json!(v)));
            put("lineWidth", fields.line_width.map(|v| json!(v)));
            put("textPx", fields.text_px.map(|v| json!(v)));
            put("lineHeight", fields.line_height.map(|v| json!(v)));
            put("dotted", fields.dotted.map(|v| json!(v)));
            put("order", fields.order.map(|v| json!(v)));
            put("hidden", fields.hidden.map(|v| json!(v)));
            put("name", fields.name.as_ref().map(|v| json!(v)));
            put("definition", fields.definition.as_ref().map(|v| json!(v)));

            json!({ "op": "update", "kind": "arrow", "id": id, "fields": patch })
        }
        BoardChange::DeleteArrow { id } => json!({ "op": "delete", "kind": "arrow", "id": id }),
    }
}

#[test]
fn checks_each_batch_of_changes_as_recorded() {
    for fixture in read("changes") {
        let got = match parse_changes(&fixture["body"]) {
            Ok(changes) => json!({ "result": changes.iter().map(change_json).collect::<Vec<_>>() }),
            Err(error) => json!({ "error": error.0 }),
        };
        let mut expected = fixture.as_object().unwrap().clone();
        expected.remove("body");

        assert_eq!(got, Value::Object(expected), "body {}", fixture["body"]);
    }
}

#[test]
fn checks_each_title_as_recorded() {
    for fixture in read("titles") {
        let got = match parse_title(&fixture["body"]) {
            Ok(title) => json!({ "result": title }),
            Err(error) => json!({ "error": error }),
        };
        let mut expected = fixture.as_object().unwrap().clone();
        expected.remove("body");

        assert_eq!(got, Value::Object(expected), "body {}", fixture["body"]);
    }
}

fn box_of(value: &Value) -> LayoutBox {
    LayoutBox {
        x: number(&value["x"]),
        y: number(&value["y"]),
        width: number(&value["width"]),
        height: number(&value["height"]),
    }
}

// What a layout or a child says past its number, none for a case without
fn more_of(value: &Value) -> LayoutMore {
    parse_more(value["more"].as_str().unwrap_or(""))
}

fn boxes_of(value: &Value) -> Vec<LayoutBox> {
    value.as_array().unwrap().iter().map(box_of).collect()
}

#[test]
fn places_each_layout_reads_each_order_and_finds_each_slot_as_recorded() {
    let path = format!(
        "{}/../../packages/contracts/fixtures/layouts.json",
        env!("CARGO_MANIFEST_DIR")
    );
    let layouts: Value = serde_json::from_str(&std::fs::read_to_string(&path).unwrap()).unwrap();

    for case in layouts["places"].as_array().unwrap() {
        let children: Vec<LayoutChild> = case["children"]
            .as_array()
            .unwrap()
            .iter()
            .map(|child| LayoutChild {
                x: number(&child["x"]),
                y: number(&child["y"]),
                width: number(&child["width"]),
                height: number(&child["height"]),
                border: number(&child["border"]),
            })
            .collect();
        // A brick's sizes as it stores them, none for a case without (docs/specs/frame-sizing.md)
        let sizes = |of: &Value| {
            sizes_of(
                of["sizing"].as_u64().unwrap_or(0) as u8,
                of["handSized"].as_bool().unwrap_or(false),
            )
        };
        let sized: Vec<SizedChild> = case["children"]
            .as_array()
            .unwrap()
            .iter()
            .zip(&children)
            .map(|(value, &child)| SizedChild {
                child,
                sizes: sizes(value),
                least: value["least"]
                    .as_object()
                    .map(|least| (number(&least["width"]), number(&least["height"]))),
                more: more_of(value),
            })
            .collect();
        let frame = box_of(&case["frame"]);
        let layout = unpack_layout(number(&case["layout"]) as u32);
        let placed = place_sized(frame, sizes(case), layout, &more_of(case), &sized);

        if sizes(case).is_none()
            && case["more"].is_null()
            && sized.iter().all(|one| one.sizes.is_none())
        {
            assert_eq!(place_children(frame, layout, &children), placed);
        }

        assert_eq!(
            placed.frame,
            box_of(&case["placed"]["frame"]),
            "{}",
            case["name"]
        );
        assert_eq!(
            placed.children,
            boxes_of(&case["placed"]["children"]),
            "{}",
            case["name"]
        );
    }

    for case in layouts["orders"].as_array().unwrap() {
        let boxes: Vec<(LayoutBox, u32)> = case["boxes"]
            .as_array()
            .unwrap()
            .iter()
            .map(|b| (box_of(b), number(&b["id"]) as u32))
            .collect();
        let order: Vec<usize> = case["order"]
            .as_array()
            .unwrap()
            .iter()
            .map(|i| number(i) as usize)
            .collect();

        let flow = case["flow"]
            .as_object()
            .map(|flow| Flow {
                wraps: flow["wraps"].as_bool().unwrap(),
                spans: flow["spans"].as_bool().unwrap(),
                overlap: number(&flow["overlap"]),
            })
            .unwrap_or_default();

        assert_eq!(
            read_order(number(&case["mode"]) as u32, &boxes, flow),
            order
        );
    }

    for case in layouts["spacings"].as_array().unwrap() {
        let spacing = &case["spacing"];
        let (layout, more) = with_spacing(
            unpack_layout(number(&case["layout"]) as u32),
            more_of(case),
            Spacing {
                gap: spacing["gap"].as_f64(),
                padding: spacing["padding"]
                    .as_array()
                    .map(|sides| std::array::from_fn(|i| number(&sides[i]))),
                columns: spacing["columns"].as_f64(),
            },
        );

        assert_eq!(
            (f64::from(pack_layout(layout)), json!(format_more(&more))),
            (
                number(&case["spaced"]["layout"]),
                case["spaced"]["more"].clone()
            ),
            "{case}"
        );
    }

    for case in layouts["mores"].as_array().unwrap() {
        let text = case["text"].as_str().unwrap();
        assert_eq!(
            is_layout_more(text),
            case["valid"].as_bool().unwrap(),
            "{text}"
        );
    }

    for case in layouts["hiddens"].as_array().unwrap() {
        let mode = number(&case["mode"]) as u32;
        let shown = boxes_of(&case["shown"]);
        let hidden: Vec<(f64, f64)> = case["hidden"]
            .as_array()
            .unwrap()
            .iter()
            .map(|place| (number(&place["x"]), number(&place["y"])))
            .collect();

        assert_eq!(json!(hidden_slots(mode, &shown, &hidden)), case["slots"]);

        if let Some(places) = case["places"].as_array() {
            let slots: Vec<usize> = places.iter().map(|slot| number(slot) as usize).collect();
            assert_eq!(
                hidden_places(mode, &slots, &shown, &box_of(&case["frame"])),
                hidden
            );
        }
    }

    for case in layouts["pins"].as_array().unwrap() {
        let placed = pin_side(
            Pin::named(case["pin"].as_str().unwrap()).unwrap(),
            number(&case["at"]),
            number(&case["side"]),
            number(&case["was"]),
            number(&case["now"]),
            PinnedSide {
                own: case["own"].as_f64(),
                least: number(&case["least"]),
                most: number(&case["most"]),
            },
        );
        let gives = (number(&case["gives"][0]), number(&case["gives"][1]));
        assert_eq!(placed, gives, "{case}");
    }

    for case in layouts["slots"].as_array().unwrap() {
        assert_eq!(
            slot_at(
                number(&case["mode"]) as u32,
                &boxes_of(&case["children"]),
                number(&case["x"]),
                number(&case["y"]),
            ),
            number(&case["slot"]) as usize,
            "{case}"
        );
    }
}

#[test]
fn arranges_each_graph_as_recorded() {
    let graphs = read("graph-layouts");
    assert!(graphs.len() > 5);

    for case in graphs {
        let links: Vec<GraphLink> = case["links"]
            .as_array()
            .unwrap()
            .iter()
            .map(|link| GraphLink {
                from: number(&link["from"]) as usize,
                to: number(&link["to"]) as usize,
            })
            .collect();
        let placed = arrange_graph(
            box_of(&case["frame"]),
            unpack_layout(number(&case["layout"]) as u32),
            &boxes_of(&case["children"]),
            &links,
            &more_of(&case),
        );
        let sides: Vec<(u8, u8)> = case["placed"]["sides"]
            .as_array()
            .unwrap()
            .iter()
            .map(|pair| (small(&pair[0]), small(&pair[1])))
            .collect();

        assert_eq!(
            placed.frame,
            box_of(&case["placed"]["frame"]),
            "{}",
            case["name"]
        );
        assert_eq!(
            placed.children,
            boxes_of(&case["placed"]["children"]),
            "{}",
            case["name"]
        );
        assert_eq!(placed.sides, sides, "{}", case["name"]);
        let bends: Vec<Vec<f64>> = case["placed"]["bends"]
            .as_array()
            .unwrap()
            .iter()
            .map(|list| list.as_array().unwrap().iter().map(number).collect())
            .collect();
        assert_eq!(placed.bends, bends, "{}", case["name"]);
    }
}

// The tolerance of the looks' numbers: both sides run the same steps in float64, but their hypot
// may differ in its last bit
const LOOK_TOLERANCE: f64 = 1e-9;

fn look_point(value: &Value) -> LookPoint {
    LookPoint {
        x: number(&value["x"]),
        y: number(&value["y"]),
    }
}

fn assert_near(got: f64, expected: f64, what: &str) {
    assert!(
        (got - expected).abs() <= LOOK_TOLERANCE,
        "{what}: {got} rather than {expected}"
    );
}

fn assert_points(got: &[LookPoint], expected: &Value, what: &str) {
    let expected = expected.as_array().unwrap();
    assert_eq!(got.len(), expected.len(), "{what}");

    for (point, recorded) in got.iter().zip(expected) {
        let recorded = look_point(recorded);
        assert_near(point.x, recorded.x, what);
        assert_near(point.y, recorded.y, what);
    }
}

#[test]
fn gives_each_looks_outline_distances_and_anchors_as_recorded() {
    let looks = read("looks");
    assert!(looks.len() > 10);

    for case in looks {
        let name = case["name"].as_str().unwrap();
        let look_box = LookBox {
            x: number(&case["box"]["x"]),
            y: number(&case["box"]["y"]),
            width: number(&case["box"]["width"]),
            height: number(&case["box"]["height"]),
        };
        let look = number(&case["look"]) as u32;
        let shape = outline(look_box, look);
        assert_points(&shape.points, &case["outline"]["points"], name);
        assert_points(&shape.inner, &case["outline"]["inner"], name);
        assert_near(shape.radius, number(&case["outline"]["radius"]), name);

        for probe in case["distances"].as_array().unwrap() {
            let point = look_point(&probe["point"]);
            assert_near(
                look_distance(look_box, look, point),
                number(&probe["distance"]),
                &format!("{name}, the distance at {point:?}"),
            );
        }

        for anchor in case["anchors"].as_array().unwrap() {
            let side = small(&anchor["side"]);
            let at = number(&anchor["at"]);
            let got = anchor_on(look_box, look, side, at);
            let recorded = look_point(&anchor["point"]);
            let what = format!("{name}, the anchor of side {side} at {at}");
            assert_near(got.x, recorded.x, &what);
            assert_near(got.y, recorded.y, &what);
        }
    }
}

// A rich text's lines as the fixtures record them
fn rich_lines(value: &Value) -> Vec<RichLine> {
    value
        .as_array()
        .unwrap()
        .iter()
        .map(|line| RichLine {
            kind: small(&line["kind"]),
            bold: line["bold"].as_bool().unwrap(),
            underline: line["underline"].as_bool().unwrap(),
            strike: line["strike"].as_bool().unwrap(),
            italic: line["italic"].as_bool().unwrap(),
            mono: line["mono"].as_bool().unwrap(),
            text: line["text"].as_str().unwrap().to_owned(),
            set: line["set"].as_str().unwrap_or_default().to_owned(),
        })
        .collect()
}

#[test]
fn reads_each_rich_text_as_recorded_and_writes_its_lines_back() {
    let cases = read("rich-text");
    assert!(cases.len() > 20);

    for case in cases {
        let name = &case["name"];
        let lines = rich_lines(&case["lines"]);
        let written = case["written"].as_str().unwrap();
        assert_eq!(write_lines(&lines), written, "{name}");

        let Some(text) = case["text"].as_str() else {
            // Lines that do not read back as themselves: what their text reads as
            assert_eq!(parse_lines(written), rich_lines(&case["reads"]), "{name}");
            continue;
        };

        assert_eq!(parse_lines(text), lines, "{name}");
        assert_eq!(written, text, "{name}");
        assert_eq!(rich_plain(text), case["plain"].as_str().unwrap(), "{name}");
    }
}

#[test]
fn reads_and_writes_each_grid_as_recorded() {
    let cases = read("grids");
    assert!(cases.len() >= 40);

    for case in cases {
        let text = case["text"].as_str().expect("text");

        // What is typed in a cell
        if let Some(typed) = case["typed"].as_str() {
            assert_eq!(cell_text(typed), text);
            assert_eq!(json!(is_number_cell(text)), case["number"], "{text}");
            continue;
        }

        let grid = read_grid(text);
        assert_eq!(grid.is_some(), case["grid"].is_object(), "{text}");
        assert_eq!(json!(grid_plain(text)), case["plain"]);

        let Some(grid) = grid else { continue };
        let columns: Vec<Value> = (grid.columns.iter())
            .map(|column| match column.align {
                Some(align) => json!({ "width": column.width, "align": align }),
                None => json!({ "width": column.width }),
            })
            .collect();
        let rows: Vec<Vec<Value>> = (grid.rows.iter())
            .map(|row| {
                row.iter()
                    .map(|cell| match cell.fill {
                        Some(fill) => json!({ "text": cell.text, "fill": fill }),
                        None => json!({ "text": cell.text }),
                    })
                    .collect()
            })
            .collect();
        let aligns: Vec<u8> = (0..columns.len())
            .map(|column| column_align(&grid, column))
            .collect();
        assert_eq!(json!({ "columns": columns, "rows": rows }), case["grid"]);
        assert_eq!(json!(write_grid(&grid)), case["written"]);
        assert_eq!(json!(aligns), case["aligns"], "{text}");
    }
}

#[test]
fn folds_each_text_as_recorded() {
    let cases = read("fold");
    assert!(cases.len() >= 10);

    for case in cases {
        let text = case["text"].as_str().expect("text");
        assert_eq!(
            fold(text),
            case["folded"].as_str().expect("folded"),
            "{text}"
        );
    }
}

#[test]
fn reads_each_link_of_a_text_as_recorded_and_writes_it_back() {
    for case in read("text-links") {
        let name = &case["name"];
        let said = |key: &str| case[key].as_str().unwrap();
        let link = TextLink {
            kind: match case["link"]["kind"].as_str().unwrap() {
                "page" => LinkKind::Page,
                "object" => LinkKind::Object,
                "value" => LinkKind::Value,
                _ => LinkKind::Web,
            },
            id: case["link"]["id"].as_i64().unwrap(),
            url: case["link"]["url"].as_str().unwrap_or(""),
            gone: case["link"]["gone"] == json!(true),
            text: said("text"),
        };
        assert_eq!(write_link(&link), said("written"), "{name}");
        assert_eq!(
            split_runs(&format!("a {} b", said("written"))),
            [
                RunPart::Words("a "),
                RunPart::Link(link.clone()),
                RunPart::Words(" b")
            ],
            "{name}"
        );
        assert_eq!(link_words(&link), said("shown"), "{name}");
        assert_eq!(without_runs(said("written")), said("text"), "{name}");
    }
}
