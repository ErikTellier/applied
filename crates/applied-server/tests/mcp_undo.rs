// An agent's delete undone (docs/specs/mcp.md, Key functionality 8): the bricks and the arrows it
// took off come back under new ids with every other value they had, the newer ones too (a border's
// own width, a text's own size, corners, effects, opacity, the layers' names). Each column of the
// tables is compared, so one added later that the journal does not write fails here.

use crate::common;

use std::collections::BTreeMap;
use std::sync::Arc;

use applied_contracts::brick::{SIZING_HUG, Shadow, font_of, pack_shadow, sizing_of};
use applied_contracts::layout::{DEFAULT_LAYOUT, pack_layout};
use applied_contracts::look::{FreeLook, pack_free_look};
use applied_server::http::App;
use axum::http::StatusCode;
use common::{TempBoard, describe, plain, post_changes, request, send_json, serve};
use rusqlite::types::Value as Stored;
use serde_json::{Value, json};

type Row = BTreeMap<String, Stored>;

// A table's rows by what they are called, every column but the id: the ends' and the parents' ids
// are named too, as they come back under new ones
fn rows(board: &TempBoard, table: &str) -> BTreeMap<String, Row> {
    let connection = board.connect();
    let names: BTreeMap<i64, String> = connection
        .prepare("SELECT id, text FROM brick")
        .expect("prepared")
        .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))
        .expect("bricks")
        .collect::<Result<_, _>>()
        .expect("names");
    let mut statement = connection
        .prepare(&format!("SELECT * FROM {table}"))
        .expect("prepared");
    let columns: Vec<String> = statement
        .column_names()
        .iter()
        .map(|name| (*name).to_owned())
        .collect();

    statement
        .query_map([], |row| {
            let mut values = Row::new();

            for (at, column) in columns.iter().enumerate() {
                let value: Stored = row.get(at)?;
                let value = match (column.as_str(), value) {
                    ("id", _) => continue,
                    ("parent" | "start_brick" | "end_brick", Stored::Integer(id)) => {
                        Stored::Text(names[&id].clone())
                    }
                    (_, value) => value,
                };
                values.insert(column.clone(), value);
            }

            Ok((row.get::<_, String>("text")?, values))
        })
        .expect("rows")
        .collect::<Result<_, _>>()
        .expect("rows")
}

async fn edit(app: &Arc<App>, changes: Value) {
    let token = format!("Bearer {}", app.agents.token());
    let message = json!({ "jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {
        "name": "edit_whiteboard", "arguments": { "page": 1, "changes": changes } } });
    let answer = request(
        app,
        "POST",
        "/mcp",
        &[
            ("content-type", "application/json"),
            ("authorization", token.as_str()),
        ],
        serde_json::to_vec(&message).expect("JSON"),
    )
    .await;
    assert_eq!(answer.status, StatusCode::OK);
    let result = answer.json()["result"].clone();
    assert_ne!(result["isError"], json!(true), "{result}");
}

// A brick to create: a plain one with the fields given, named by its text
fn brick(name: &str, x: i64, fields: Value) -> Value {
    let mut brick = plain(x, 0);
    let record = brick.as_object_mut().expect("an object");
    record.insert("text".into(), json!(name));
    record.extend(fields.as_object().expect("fields").clone());

    json!({ "op": "create", "ref": name, "brick": brick })
}

#[test]
fn a_delete_undone_gives_every_value_back() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let answer = send_json(&app, "PUT", "/v1/agents", &json!({ "mode": "write" })).await;
        assert_eq!(answer.status, StatusCode::OK);
        let shadow = pack_shadow(Shadow {
            x: 2,
            y: 4,
            blur: 8,
            color: 4,
        });
        let look = pack_free_look(FreeLook {
            radius: 12,
            slant: -10,
            points: 20,
            opacity: 40,
            figure: 0,
        });
        let layout = pack_layout(DEFAULT_LAYOUT);
        let end = |brick: &str| json!({ "brick": brick, "side": 1, "at": 0.25, "x": 0, "y": 0 });
        let version = describe(&app).await["version"].to_string();
        let saved = post_changes(
            &app,
            &version,
            json!([
                brick("box", 0, json!({
                    "width": 320, "height": 200, "border": 1, "borderWidth": 7, "dashed": true, "dotted": true,
                    "strokeColor": 4, "textPx": 37, "font": font_of(1, 2), "lineHeight": 150,
                    "shadow": shadow, "look": look, "angle": 0.125, "hidden": true,
                    "name": "A box named", "align": 2, "handSized": true, "groups": [1], "order": 9,
                    "styleMore": "fills:l,90,0,1,100,100,2,0 corners:24,0,2000,8 sides:tb flip:hv opacity:40 effects:d,-64,63,64,-32,3,35;l,8 spacing:-10 case:title valign:bottom lines:20",
                })),
                brick("frame", 1000, json!({
                    "width": 600, "height": 400, "shape": 5, "clip": true, "layout": layout,
                    "layoutMore": "pad:30,40,0,20 gap:40", "sizing": sizing_of(SIZING_HUG, 0),
                    "borderWidth": 3, "border": 1, "name": "",
                })),
                brick("child", 1100, json!({
                    "parent": "frame", "absolute": true, "width": 100, "height": 60, "textPx": 11,
                })),
                brick("- *rich*", 2000, json!({ "shape": 2, "rich": true, "textPx": 21 })),
                { "kind": "arrow", "op": "create", "ref": "link", "arrow": {
                    "start": end("box"), "end": end("frame"), "width": 1, "dashed": true, "dotted": true,
                    "startHead": 2, "endHead": 1, "route": 1, "bends": [], "text": "link", "textSize": 2,
                    "labelAt": 0.3, "color": 4, "groups": [], "locked": false, "lineWidth": 9,
                    "textPx": 23, "lineHeight": 130, "order": 10, "hidden": false, "name": "An arrow named",
                } },
            ]),
        )
        .await;
        assert_eq!(saved.status, StatusCode::OK, "{}", saved.json());
        let ids = saved.json()["ids"].clone();
        let (bricks, arrows) = (rows(&board, "brick"), rows(&board, "arrow"));
        assert_eq!(bricks["box"]["border_width"], Stored::Integer(7));
        assert_eq!(bricks["box"]["text_px"], Stored::Integer(37));

        edit(
            &app,
            json!([
                { "op": "delete", "id": ids["box"] },
                { "op": "delete", "id": ids["frame"] },
                { "op": "delete", "id": ids["- *rich*"] },
            ]),
        )
        .await;
        assert!(!rows(&board, "brick").contains_key("box"));
        assert!(rows(&board, "arrow").is_empty());

        let undone = send_json(&app, "POST", "/v1/agents/undo", &json!({})).await;
        assert_eq!(undone.status, StatusCode::OK, "{}", undone.json());
        assert_eq!(rows(&board, "brick"), bricks);
        assert_eq!(rows(&board, "arrow"), arrows);
    });
}
