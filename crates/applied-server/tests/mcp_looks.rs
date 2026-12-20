// A brick's look past its columns as agents set it (docs/specs/inspector-looks.md, items 1 to 8 and
// 21), driven through /mcp as a client would: each value set and read back under the same name, sent
// back as it was read without a change, refused by its field and range, and undone to the byte; and
// what a frame seen through gives the thumbnails.

use crate::common;

use std::sync::Arc;

use applied_server::http::App;
use axum::http::StatusCode;
use common::{TempBoard, request, send_json, serve};
use serde_json::{Value, json};

async fn tool(app: &Arc<App>, name: &str, arguments: Value) -> (bool, Value) {
    let token = format!("Bearer {}", app.agents.token());
    let message = json!({ "jsonrpc": "2.0", "id": 1, "method": "tools/call",
                          "params": { "name": name, "arguments": arguments } });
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
    assert_eq!(answer.status, StatusCode::OK, "{name} answered");
    let result = answer.json()["result"].clone();
    let text = result["content"][0]["text"].as_str().expect("a text");

    if result["isError"] == json!(true) {
        (true, json!(text))
    } else {
        (false, serde_json::from_str(text).expect("JSON text"))
    }
}

async fn ok(app: &Arc<App>, name: &str, arguments: Value) -> Value {
    let (error, value) = tool(app, name, arguments).await;
    assert!(!error, "{name} refused: {value}");
    value
}

async fn edit(app: &Arc<App>, change: Value) -> Value {
    ok(
        app,
        "edit_whiteboard",
        json!({ "page": 1, "changes": [change] }),
    )
    .await["ids"]
        .clone()
}

async fn refused(app: &Arc<App>, change: Value) -> String {
    let (error, value) = tool(
        app,
        "edit_whiteboard",
        json!({ "page": 1, "changes": [change] }),
    )
    .await;
    assert!(error, "not refused: {change} gave {value}");
    value.as_str().expect("a message").to_owned()
}

async fn read(app: &Arc<App>, id: &Value) -> Value {
    ok(app, "read_whiteboard", json!({ "page": 1 })).await["bricks"]
        .as_array()
        .expect("bricks")
        .iter()
        .find(|one| one["id"] == *id)
        .expect("the brick")
        .clone()
}

async fn writing(app: &Arc<App>) {
    let answer = send_json(app, "PUT", "/v1/agents", &json!({ "mode": "write" })).await;
    assert_eq!(answer.status, StatusCode::OK);
}

// A picture of 60 by 30 pixels, kept: its hash
async fn picture(app: &Arc<App>) -> Value {
    use base64::Engine;

    let mut bytes = std::io::Cursor::new(Vec::new());
    image::RgbaImage::from_pixel(60, 30, image::Rgba([200, 40, 40, 255]))
        .write_to(&mut bytes, image::ImageFormat::Png)
        .expect("a PNG");
    let data = base64::engine::general_purpose::STANDARD.encode(bytes.into_inner());

    ok(app, "upload_image", json!({ "data": data })).await["image"].clone()
}

fn stored(board: &TempBoard, id: &Value) -> (String, i64, i64) {
    board
        .connect()
        .query_row(
            "SELECT style_more, look, fill FROM brick WHERE id = ?1",
            [id.as_i64().expect("an id")],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
        )
        .expect("a brick")
}

#[test]
fn sets_reads_and_undoes_each_value_of_a_look() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        writing(&app).await;
        let image = picture(&app).await;
        let violet = json!({ "gradient": "linear", "angle": 90, "stops": [
            { "at": 0, "color": "#7C3AED" }, { "at": 100, "color": "blue", "opacity": 40 },
        ] });
        let radial = json!({ "gradient": "radial", "stops": [
            { "at": 0, "color": "white" }, { "at": 60, "color": "#7C3AED" }, { "at": 100, "color": "blue" },
        ] });
        // A kind, the values given, and what is read when it is not what was given
        let cases = [
            ("box", json!({ "fills": [violet] }), json!(null)),
            ("note", json!({ "fills": [radial] }), json!(null)),
            (
                "frame",
                json!({ "fills": [{ "color": "blue" }, violet] }),
                json!(null),
            ),
            (
                "box",
                json!({ "fills": ["blue", { "color": "#FF0000", "opacity": 30, "hidden": true }] }),
                json!({ "fills": [{ "color": "blue" }, { "color": "#FF0000", "opacity": 30, "hidden": true }] }),
            ),
            (
                "box",
                json!({ "fills": [{ "color": "blue" }, { "image": image, "opacity": 60 }, violet] }),
                json!(null),
            ),
            ("box", json!({ "corners": [24, 24, 0, 0] }), json!(null)),
            ("frame", json!({ "corners": [0, 100, 0, 8] }), json!(null)),
            (
                "box",
                json!({ "stroke": { "sides": ["bottom"] } }),
                json!({ "stroke": { "sides": ["bottom"] } }),
            ),
            (
                "frame",
                json!({ "stroke": { "width": 2, "style": "dashed", "sides": ["top", "left"] } }),
                json!(null),
            ),
            ("text", json!({ "layerOpacity": 40 }), json!(null)),
            ("frame", json!({ "layerOpacity": 0 }), json!(null)),
            ("box", json!({ "flip": "both", "slant": 20 }), json!(null)),
            (
                "icon",
                json!({ "flip": "horizontal", "icon": "database" }),
                json!(null),
            ),
            (
                "picture",
                json!({ "image": image, "crop": { "x": 25, "y": 100, "zoom": 180 }, "flip": "vertical" }),
                json!(null),
            ),
        ];

        for (kind, values, seen) in cases {
            let mut change = json!({ "op": "add", "key": "it", "kind": kind });
            let fields = change.as_object_mut().expect("an object");
            fields.extend(values.as_object().expect("values").clone());
            let id = edit(&app, change).await["it"].clone();
            let brick = read(&app, &id).await;
            let wanted = if seen.is_null() { &values } else { &seen };

            for (name, value) in wanted.as_object().expect("fields") {
                assert_eq!(&brick[name], value, "{name} of {brick}");
            }

            // What is read, sent back, changes nothing
            let before = stored(&board, &id);
            let mut again = json!({ "op": "update", "id": id });

            for name in [
                "fill",
                "fills",
                "opacity",
                "corners",
                "stroke",
                "layerOpacity",
                "flip",
                "crop",
                "image",
            ] {
                if !brick[name].is_null() {
                    again[name] = brick[name].clone();
                }
            }

            edit(&app, again).await;
            assert_eq!(stored(&board, &id), before, "{brick}");
        }

        // Changed on a brick that is there, and undone to the byte
        let id =
            edit(&app, json!({ "op": "add", "key": "it", "fill": "green" })).await["it"].clone();
        let before = stored(&board, &id);

        for values in [
            json!({ "fills": [violet] }),
            json!({ "corners": [9, 0, 0, 0] }),
            json!({ "stroke": { "sides": ["top"] } }),
            json!({ "layerOpacity": 40 }),
            json!({ "flip": "vertical" }),
        ] {
            let mut change = json!({ "op": "update", "id": id });
            change
                .as_object_mut()
                .expect("an object")
                .extend(values.as_object().expect("values").clone());
            edit(&app, change).await;
            assert_ne!(stored(&board, &id), before, "{values}");
            let undone = send_json(&app, "POST", "/v1/agents/undo", &json!({})).await;
            assert_eq!(undone.status, StatusCode::OK);
            assert_eq!(stored(&board, &id), before, "{values}");
        }
    });
}

#[test]
fn keeps_the_first_fill_the_fields_of_before_set() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        writing(&app).await;
        let gradient = json!({ "gradient": "linear", "angle": 0, "stops": [
            { "at": 0, "color": "pink" }, { "at": 100, "color": "blue" },
        ] });
        let add = json!({ "op": "add", "key": "it", "fills": [gradient] });
        let id = edit(&app, add).await["it"].clone();

        // A gradient alone leaves the colour of the columns seen through whole
        assert!(read(&app, &id).await["fill"].is_null());
        edit(&app, json!({ "op": "update", "id": id, "fill": "green" })).await;
        let brick = read(&app, &id).await;
        assert_eq!(
            (&brick["fill"], &brick["fills"]),
            (&json!("green"), &json!(null))
        );

        // Under a list, a colour and its opacity are the first's
        edit(
            &app,
            json!({ "op": "update", "id": id, "fills": ["green", gradient] }),
        )
        .await;
        edit(
            &app,
            json!({ "op": "update", "id": id, "fill": "pink", "opacity": 50 }),
        )
        .await;
        assert_eq!(
            read(&app, &id).await["fills"][0],
            json!({ "color": "pink", "opacity": 50 })
        );

        // None, and one corner for all again
        edit(
            &app,
            json!({ "op": "update", "id": id, "fills": [], "corners": [9, 0, 0, 0] }),
        )
        .await;
        edit(&app, json!({ "op": "update", "id": id, "corners": 12 })).await;
        let brick = read(&app, &id).await;
        assert_eq!(
            (&brick["opacity"], &brick["corners"]),
            (&json!(0), &json!(12))
        );
        assert_eq!(stored(&board, &id).0, "");
    });
}

#[test]
fn refuses_a_value_by_its_field_and_range() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        writing(&app).await;
        let stop = json!({ "at": 0, "color": "pink" });

        for (values, words) in [
            (json!({ "fills": "pink" }), "fills: a list"),
            (
                json!({ "fills": [{ "color": "pink", "gradient": "linear" }] }),
                "fills[0]: give one of",
            ),
            (
                json!({ "fills": ["pink", { "gradient": "linear", "stops": [stop] }] }),
                "fills[1]: stops: 2 to 6",
            ),
            (
                json!({ "fills": [{ "gradient": "radial", "stops": [stop, { "at": 101, "color": "pink" }] }] }),
                "stops[1]: at: 0 to 100",
            ),
            (
                json!({ "fills": ["pink", "pink", "pink", "pink", "pink"] }),
                "fills: 4 at most",
            ),
            (
                json!({ "kind": "text", "fills": ["pink"] }),
                "fills: this brick",
            ),
            (json!({ "corners": [1, 2, 3] }), "corners: 0 to 64"),
            (
                json!({ "corners": [1, 2, 3, 4], "shape": "ellipse" }),
                "corners: four of them",
            ),
            (
                json!({ "stroke": { "sides": ["under"] } }),
                "stroke.sides: ",
            ),
            (json!({ "stroke": { "sides": [] } }), "stroke.sides: "),
            (json!({ "layerOpacity": 101 }), "layerOpacity: 0 to 100"),
            (json!({ "kind": "note", "flip": "both" }), "flip: only"),
            (json!({ "flip": "around" }), "flip: "),
            (json!({ "crop": { "zoom": 200 } }), "crop: this brick"),
        ] {
            let mut change = json!({ "op": "add" });
            change
                .as_object_mut()
                .expect("an object")
                .extend(values.as_object().expect("values").clone());
            let why = refused(&app, change).await;
            assert!(why.contains(words), "{values}: {why}");
        }

        // An arrow's line has no side
        let why = refused(
            &app,
            json!({ "op": "add_arrow", "from": { "x": 0, "y": 0 }, "to": { "x": 9, "y": 9 }, "stroke": { "sides": ["top"] } }),
        )
        .await;
        assert!(why.contains("stroke.sides"), "{why}");
    });
}

#[test]
fn draws_a_diagram_with_its_looks() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        writing(&app).await;
        let drawn = ok(
            &app,
            "draw_diagram",
            json!({
                "page": 1,
                "layerOpacity": 80,
                "corners": [20, 20, 0, 0],
                "nodes": [{ "key": "a", "text": "A", "stroke": { "sides": ["bottom"] } }],
            }),
        )
        .await;
        let frame = read(&app, &drawn["frame"]).await;
        assert_eq!(
            (&frame["layerOpacity"], &frame["corners"]),
            (&json!(80), &json!([20, 20, 0, 0]))
        );
        assert_eq!(
            read(&app, &drawn["nodes"]["a"]).await["stroke"]["sides"],
            json!(["bottom"])
        );
    });
}
