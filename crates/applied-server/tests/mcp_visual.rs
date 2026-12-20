// The agents' visual settings (docs/specs/mcp-visual-settings.md), driven through /mcp as a client
// would: every value of the inspector set and read back under the same name, the refusals that name
// the field and its range, the spec's three use cases (a login screen of nested frames, an
// architecture of icons, a palette and a background), the page's style and pictures, and each step
// undone to the byte.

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
    let error = result["isError"] == json!(true);

    (
        error,
        if error {
            json!(text)
        } else {
            serde_json::from_str(text).expect("JSON text")
        },
    )
}

async fn ok(app: &Arc<App>, name: &str, arguments: Value) -> Value {
    let (error, value) = tool(app, name, arguments).await;
    assert!(!error, "{name} refused: {value}");
    value
}

// The whiteboard's changes made, their ids by key
async fn edit(app: &Arc<App>, changes: Value) -> Value {
    ok(
        app,
        "edit_whiteboard",
        json!({ "page": 1, "changes": changes }),
    )
    .await["ids"]
        .clone()
}

// One change that must be refused: why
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

async fn read(app: &Arc<App>) -> Value {
    ok(app, "read_whiteboard", json!({ "page": 1 })).await
}

async fn undo(app: &Arc<App>) -> StatusCode {
    send_json(app, "POST", "/v1/agents/undo", &json!({}))
        .await
        .status
}

async fn writing(app: &Arc<App>) {
    let answer = send_json(app, "PUT", "/v1/agents", &json!({ "mode": "write" })).await;
    assert_eq!(answer.status, StatusCode::OK);
}

fn of<'a>(read: &'a Value, list: &str, id: &Value) -> &'a Value {
    read[list]
        .as_array()
        .expect("a list")
        .iter()
        .find(|one| one["id"] == *id)
        .expect("one by that id")
}

fn number(value: &Value) -> f64 {
    value.as_f64().expect("a number")
}

// Every field of `wanted` is the one read
fn holds(seen: &Value, wanted: &Value) {
    for (name, value) in wanted.as_object().expect("fields") {
        assert_eq!(&seen[name], value, "{name} of {seen}");
    }
}

// A picture of 60 by 30 pixels, as a PNG
fn picture() -> Vec<u8> {
    let mut bytes = std::io::Cursor::new(Vec::new());
    image::RgbaImage::from_pixel(60, 30, image::Rgba([200, 40, 40, 255]))
        .write_to(&mut bytes, image::ImageFormat::Png)
        .expect("a PNG");
    bytes.into_inner()
}

#[test]
fn sets_and_reads_back_every_value_of_a_brick() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        writing(&app).await;
        let uploaded = {
            use base64::Engine;
            let data = base64::engine::general_purpose::STANDARD.encode(picture());
            ok(&app, "upload_image", json!({ "data": data })).await
        };
        assert_eq!(uploaded["width"], json!(60));
        ok(
            &app,
            "set_page_style",
            json!({ "page": 1, "textStyles": [{ "name": "Title", "font": { "weight": 700 }, "textSize": 40, "lineHeight": 110 }] }),
        )
        .await;

        // A shape, its values, and what is read of them when it is not what was given
        let cases = [
            ("box", json!({ "corners": 12 }), json!(null)),
            ("box", json!({ "corners": "pill" }), json!(null)),
            (
                "box",
                json!({ "corners": 64 }),
                json!({ "corners": "pill" }),
            ),
            ("box", json!({ "corners": 0 }), json!(null)),
            ("frame", json!({ "corners": 12 }), json!(null)),
            ("frame", json!({ "corners": 8 }), json!(null)),
            ("box", json!({ "slant": -20 }), json!(null)),
            ("box", json!({ "points": 33 }), json!(null)),
            ("note", json!({ "opacity": 35 }), json!(null)),
            (
                "box",
                json!({ "stroke": { "width": 2.5, "style": "dotted" } }),
                json!(null),
            ),
            (
                "box",
                json!({ "stroke": { "color": "#E5E7EB", "width": 1 } }),
                json!({ "stroke": { "width": 1, "style": "solid", "color": "#E5E7EB" } }),
            ),
            // Its border and its text each in its colour (docs/specs/stroke-colour.md)
            (
                "box",
                json!({ "color": "#111827", "stroke": { "color": "#E5E7EB" } }),
                json!({ "color": "#111827", "stroke": { "width": 1.5, "style": "solid", "color": "#E5E7EB" } }),
            ),
            (
                "note",
                json!({ "color": "red", "stroke": { "color": "ink", "width": 2 } }),
                json!({ "color": "red", "stroke": { "width": 2, "style": "solid", "color": "ink" } }),
            ),
            ("box", json!({ "stroke": "none" }), json!(null)),
            ("box", json!({ "angle": 45 }), json!(null)),
            ("box", json!({ "angle": -90 }), json!({ "angle": 270 })),
            (
                "text",
                json!({ "font": { "family": "Caveat", "weight": 700 } }),
                json!(null),
            ),
            (
                "box",
                json!({ "font": { "weight": 600 } }),
                json!({ "font": { "family": "Inter", "weight": 600 } }),
            ),
            (
                "text",
                json!({ "lineHeight": 160, "textSize": 21 }),
                json!(null),
            ),
            ("text", json!({ "align": "right" }), json!(null)),
            (
                "text",
                json!({ "style": "title" }),
                json!({ "style": "Title", "textSize": 40, "lineHeight": 110,
                     "font": { "family": "Inter", "weight": 700 } }),
            ),
            (
                "box",
                json!({ "shadow": { "x": -3, "y": 4, "blur": 12, "color": "#1D212626" } }),
                json!(null),
            ),
            (
                "note",
                json!({ "shadow": "large" }),
                json!({ "shadow": { "x": 0, "y": 12, "blur": 32, "color": "#1D212633" } }),
            ),
            (
                "box",
                json!({ "image": uploaded["image"], "imageFit": "contain" }),
                json!(null),
            ),
        ];

        for (kind, given, seen) in &cases {
            let wanted = if seen.is_null() { given } else { seen };
            // Added with them, then on a brick that had none: the same
            let mut added = given.clone();
            added["op"] = json!("add");
            added["key"] = json!("a");
            added["kind"] = json!(kind);
            let ids = edit(
                &app,
                json!([added, { "op": "add", "key": "b", "kind": kind }]),
            )
            .await;
            holds(of(&read(&app).await, "bricks", &ids["a"]), wanted);
            let before = of(&read(&app).await, "bricks", &ids["b"]).clone();

            let mut updated = given.clone();
            updated["op"] = json!("update");
            updated["id"] = ids["b"].clone();
            edit(&app, json!([updated])).await;
            let after = of(&read(&app).await, "bricks", &ids["b"]).clone();
            holds(&after, wanted);

            // What is read is taken back as it is, and changes nothing
            let mut again = after.clone();
            again["op"] = json!("update");
            edit(&app, json!([again])).await;
            assert_eq!(*of(&read(&app).await, "bricks", &ids["b"]), after);

            // The step undone, nothing of it is left
            assert_eq!(undo(&app).await, StatusCode::OK, "{given}");
            assert_eq!(*of(&read(&app).await, "bricks", &ids["b"]), before);
        }

        // A value taken away
        let ids = edit(
            &app,
            json!([{ "op": "add", "key": "a", "image": uploaded["image"], "shadow": "small" }]),
        )
        .await;
        edit(
            &app,
            json!([{ "op": "update", "id": ids["a"], "image": "none", "shadow": "none" }]),
        )
        .await;
        let seen = read(&app).await;
        let seen = of(&seen, "bricks", &ids["a"]);
        assert!(seen.get("image").is_none() && seen.get("shadow").is_none());

        // A picture lands in its proportions, and keeps them
        let ids = edit(
            &app,
            json!([
                { "op": "add", "key": "p", "kind": "picture", "image": uploaded["image"], "width": 300 },
            ]),
        )
        .await;
        holds(
            of(&read(&app).await, "bricks", &ids["p"]),
            &json!({ "kind": "image", "image": uploaded["image"], "width": 300, "height": 150 }),
        );
    });
}

#[test]
fn sets_and_reads_back_every_value_of_an_arrow() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        writing(&app).await;

        for (given, wanted) in [
            (json!({ "width": 2.5 }), json!({ "width": 2.5 })),
            (json!({ "width": 3 }), json!({ "width": 3 })),
            (json!({ "style": "dotted" }), json!({ "style": "dotted" })),
            (
                json!({ "stroke": { "color": "#FF000080", "width": 6, "style": "dashed" } }),
                json!({ "color": "#FF000080", "width": 6, "style": "dashed" }),
            ),
            (
                json!({ "text": "reads", "textSize": 20, "lineHeight": 150 }),
                json!({ "textSize": 20, "lineHeight": 150 }),
            ),
            (
                json!({ "text": "reads", "textSize": 96 }),
                json!({ "textSize": 96 }),
            ),
        ] {
            let mut added = given.clone();
            added["op"] = json!("add_arrow");
            added["key"] = json!("a");
            added["from"] = json!({ "x": 0, "y": 0 });
            added["to"] = json!({ "x": 200, "y": 0 });
            let ids = edit(
                &app,
                json!([
                    added,
                    { "op": "add_arrow", "key": "b", "from": { "x": 0, "y": 90 }, "to": { "x": 200, "y": 90 } },
                ]),
            )
            .await;
            holds(of(&read(&app).await, "arrows", &ids["a"]), &wanted);
            let before = of(&read(&app).await, "arrows", &ids["b"]).clone();

            let mut updated = given.clone();
            updated["op"] = json!("update_arrow");
            updated["id"] = ids["b"].clone();
            edit(&app, json!([updated])).await;
            holds(of(&read(&app).await, "arrows", &ids["b"]), &wanted);
            assert_eq!(undo(&app).await, StatusCode::OK, "{given}");
            assert_eq!(*of(&read(&app).await, "arrows", &ids["b"]), before);
        }
    });
}

#[test]
fn refuses_a_value_by_its_field_and_range() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        writing(&app).await;

        for (change, words) in [
            (json!({ "corners": 90 }), "corners: 0 to 64"),
            (json!({ "slant": 50 }), "slant: -40 to 40"),
            (json!({ "points": -1 }), "points: 0 to 50"),
            (json!({ "opacity": 101 }), "opacity: 0 to 100"),
            (json!({ "textSize": 6 }), "textSize: 8 to 512"),
            (json!({ "lineHeight": 90 }), "lineHeight: 100 to 200"),
            (
                json!({ "stroke": { "width": 40 } }),
                "stroke.width: 0 to 12",
            ),
            (
                json!({ "stroke": { "colour": "red" } }),
                "stroke.colour: unknown",
            ),
            (
                json!({ "stroke": { "style": "wavy" } }),
                "solid, dashed, dotted",
            ),
            (json!({ "shadow": { "blur": 80 } }), "shadow.blur: 0 to 64"),
            (json!({ "shadow": "huge" }), "small, medium, large"),
            (json!({ "font": { "weight": 450 } }), "400, 500, 600 or 700"),
            (json!({ "font": { "family": "Comic Sans" } }), "Inter"),
            (json!({ "style": "Title" }), "set_page_style"),
            (json!({ "image": "nothing" }), "upload_image"),
            (json!({ "kind": "picture" }), "image: missing"),
            (json!({ "kind": "icon", "icon": "aws/lambada" }), "aws-"),
            (
                json!({ "kind": "icon", "icon": "database", "text": "x" }),
                "text",
            ),
            (
                json!({ "kind": "note", "corners": 4 }),
                "corners: only a rectangle or a frame",
            ),
            (
                json!({ "kind": "frame", "slant": 4 }),
                "slant: only a rectangle",
            ),
            (json!({ "kind": "frame", "angle": 4 }), "angle"),
            (json!({ "kind": "text", "shadow": "small" }), "shadow"),
            (json!({ "sizing": { "width": "fill" } }), "sizing.width"),
            (
                json!({ "kind": "frame", "layout": { "mode": "column", "gap": 2001 } }),
                "layout.gap: 0 to 2000",
            ),
            (
                json!({ "kind": "frame", "layout": { "mode": "grid" }, "sizing": { "width": "hug" } }),
                "sizing.width",
            ),
        ] {
            let mut change = change;
            change["op"] = json!("add");
            let message = refused(&app, change.clone()).await;
            assert!(message.contains(words), "{change}: {message}");
        }

        // Nothing of them is left
        assert_eq!(read(&app).await["total"], json!(0));
    });
}

// Every effect of the inspector's list (docs/specs/inspector-looks.md, items 9 to 12 and 21), and
// `shadow` the first drop shadow shown, wherever the brick holds it
#[test]
fn sets_and_reads_back_the_effects_the_first_shadow_among_them() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        writing(&app).await;
        let image = {
            use base64::Engine;
            let data = base64::engine::general_purpose::STANDARD.encode(picture());
            ok(&app, "upload_image", json!({ "data": data })).await["image"].clone()
        };
        let drop = json!({ "kind": "dropShadow", "x": 1, "y": -2, "blur": 3, "spread": 4,
                           "color": "red", "opacity": 50 });
        let plain = json!({ "kind": "dropShadow", "x": 0, "y": 4, "blur": 12, "spread": 0,
                            "color": "#1D2126", "opacity": 15 });
        let inner = json!({ "kind": "innerShadow", "x": 0, "y": 0, "blur": 9, "spread": -6,
                            "color": "#123456", "opacity": 80, "hidden": true });
        let layer = json!({ "kind": "layerBlur", "blur": 8 });
        let behind = json!({ "kind": "backgroundBlur", "blur": 12 });
        let medium = json!({ "x": 0, "y": 4, "blur": 12, "color": "#1D212626" });

        // The whole list, its first one in the column: given, read, given back, undone
        let all = json!([plain, inner, layer, behind]);
        let ids = edit(
            &app,
            json!([{ "op": "add", "key": "a" }, { "op": "add", "key": "b", "kind": "frame" }]),
        )
        .await;
        let before = of(&read(&app).await, "bricks", &ids["a"]).clone();
        assert!(before.get("effects").is_none());
        edit(
            &app,
            json!([{ "op": "update", "id": ids["a"], "effects": all },
                   { "op": "update", "id": ids["b"], "effects": [drop, plain] }]),
        )
        .await;
        let seen = read(&app).await;
        let a = of(&seen, "bricks", &ids["a"]).clone();
        holds(&a, &json!({ "effects": all, "shadow": medium }));
        assert!(number(&a["id"]) > 0.0);
        // A spread: in the look's text, and `shadow` still says it
        let b = of(&seen, "bricks", &ids["b"]);
        assert_eq!(b["effects"], json!([drop, plain]));
        assert_eq!(
            (&b["shadow"]["x"], &b["shadow"]["y"], &b["shadow"]["blur"]),
            (&json!(1), &json!(-2), &json!(3))
        );

        let mut again = a.clone();
        again["op"] = json!("update");
        edit(&app, json!([again])).await;
        assert_eq!(*of(&read(&app).await, "bricks", &ids["a"]), a);
        assert_eq!(undo(&app).await, StatusCode::OK);
        assert_eq!(*of(&read(&app).await, "bricks", &ids["a"]), before);

        // `shadow` sets the first drop shadow shown, keeps its spread and the others; "none" takes it
        let ids = edit(
            &app,
            json!([{ "op": "add", "key": "a", "effects": [layer, drop] }]),
        )
        .await;
        let set = async |shadow: Value| {
            edit(
                &app,
                json!([{ "op": "update", "id": ids["a"], "shadow": shadow }]),
            )
            .await;
            of(&read(&app).await, "bricks", &ids["a"]).clone()
        };
        let mut wider = drop.clone();
        wider["blur"] = json!(20);
        assert_eq!(
            set(json!({ "blur": 20 })).await["effects"],
            json!([layer, wider])
        );
        let without = set(json!("none")).await;
        assert_eq!(without["effects"], json!([layer]));
        assert!(without.get("shadow").is_none());
        // Then one goes under the others, in the column
        let with = set(json!("medium")).await;
        holds(
            &with,
            &json!({ "effects": [plain, layer], "shadow": medium }),
        );
        edit(
            &app,
            json!([{ "op": "update", "id": ids["a"], "effects": [] }]),
        )
        .await;
        let bare = read(&app).await;
        let bare = of(&bare, "bricks", &ids["a"]);
        assert!(bare.get("effects").is_none() && bare.get("shadow").is_none());

        for (change, words) in [
            (json!({ "effects": "blur" }), "effects: a list"),
            (
                json!({ "effects": [drop, drop, drop, drop, drop] }),
                "4 at most",
            ),
            (
                json!({ "effects": [{ "blur": 3 }] }),
                "effects[0].kind: missing",
            ),
            (
                json!({ "effects": [{ "kind": "glow" }] }),
                "dropShadow, innerShadow",
            ),
            (
                json!({ "effects": [layer, { "kind": "dropShadow", "spread": 65 }] }),
                "effects[1].spread: -32 to 64",
            ),
            (
                json!({ "effects": [{ "kind": "layerBlur", "x": 1 }] }),
                "effects[0].x: unknown",
            ),
            (json!({ "effects": [layer, layer] }), "one layerBlur"),
            (
                json!({ "effects": [{ "kind": "dropShadow", "color": "#12" }] }),
                "not a colour",
            ),
            (
                json!({ "effects": [drop, drop, drop, drop], "kind": "text" }),
                "takes no dropShadow",
            ),
            (
                json!({ "kind": "icon", "icon": "database", "effects": [inner] }),
                "takes no innerShadow",
            ),
            (
                json!({ "kind": "picture", "image": image, "effects": [behind] }),
                "takes no backgroundBlur",
            ),
            (
                json!({ "effects": [inner, inner, inner, inner], "shadow": "small" }),
                "4 effects at most",
            ),
        ] {
            let mut change = change;
            change["op"] = json!("add");
            let message = refused(&app, change.clone()).await;
            assert!(message.contains(words), "{change}: {message}");
        }

        // A diagram's nodes, and its frame
        let drawn = ok(
            &app,
            "draw_diagram",
            json!({
                "page": 1, "title": "Soft", "effects": [drop],
                "nodes": [{ "key": "n", "text": "N", "effects": [inner, behind] }],
            }),
        )
        .await;
        let seen = read(&app).await;
        assert_eq!(
            of(&seen, "bricks", &drawn["frame"])["effects"],
            json!([drop])
        );
        assert_eq!(
            of(&seen, "bricks", &drawn["nodes"]["n"])["effects"],
            json!([inner, behind])
        );
    });
}

// A brick's two colours (docs/specs/stroke-colour.md): `color` alone sets the text and a border
// that follows it, `stroke.color` the border alone, and what has one colour refuses two
#[test]
fn parts_a_borders_colour_from_its_text() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        writing(&app).await;
        let ids = edit(
            &app,
            json!([
                { "op": "add", "key": "field", "text": "Email", "color": "#6B7280",
                  "stroke": { "color": "#D1D5DB", "width": 1 } },
                { "op": "add", "key": "plain", "text": "Plain", "color": "blue" },
                { "op": "add", "key": "card", "kind": "frame", "text": "Card",
                  "stroke": { "color": "#E5E7EB" } },
            ]),
        )
        .await;
        let seen = read(&app).await;
        holds(
            of(&seen, "bricks", &ids["field"]),
            &json!({ "color": "#6B7280", "stroke": { "width": 1, "style": "solid", "color": "#D1D5DB" } }),
        );
        // Nothing said of a border that follows
        assert!(of(&seen, "bricks", &ids["plain"]).get("stroke").is_none());
        // A frame's title keeps its colour, the line alone is pale
        holds(
            of(&seen, "bricks", &ids["card"]),
            &json!({ "color": "grey", "stroke": { "width": 1.5, "style": "solid", "color": "#E5E7EB" } }),
        );

        // The text's colour alone leaves a border of its own where it is
        edit(
            &app,
            json!([
                { "op": "update", "id": ids["field"], "color": "red" },
                { "op": "update", "id": ids["plain"], "color": "red" },
            ]),
        )
        .await;
        let after = read(&app).await;
        holds(
            of(&after, "bricks", &ids["field"]),
            &json!({ "color": "red", "stroke": { "width": 1, "style": "solid", "color": "#D1D5DB" } }),
        );
        assert!(of(&after, "bricks", &ids["plain"]).get("stroke").is_none());

        // A border given then undone follows again: none and Ink are not the same
        edit(
            &app,
            json!([{ "op": "update", "id": ids["plain"], "stroke": { "color": "ink" } }]),
        )
        .await;
        assert_eq!(
            of(&read(&app).await, "bricks", &ids["plain"])["stroke"]["color"],
            json!("ink")
        );
        assert_eq!(undo(&app).await, StatusCode::OK);
        assert_eq!(read(&app).await["bricks"], after["bricks"]);

        // One colour for all: an arrow, a picture
        let uploaded = {
            use base64::Engine;
            let data = base64::engine::general_purpose::STANDARD.encode(picture());
            ok(&app, "upload_image", json!({ "data": data })).await
        };

        for (change, words) in [
            (
                json!({ "op": "add_arrow", "from": { "x": 0, "y": 0 }, "to": { "x": 90, "y": 0 },
                        "color": "red", "stroke": { "color": "blue" } }),
                "an arrow has one colour",
            ),
            (
                json!({ "op": "add", "kind": "picture", "image": uploaded["image"],
                        "color": "red", "stroke": { "color": "blue" } }),
                "a picture has one colour",
            ),
        ] {
            let message = refused(&app, change).await;
            assert!(message.contains(words), "{message}");
        }

        // A picture's border is its one colour
        let ids = edit(
            &app,
            json!([{ "op": "add", "key": "p", "kind": "picture", "image": uploaded["image"],
                     "stroke": { "color": "blue" } }]),
        )
        .await;
        holds(
            of(&read(&app).await, "bricks", &ids["p"]),
            &json!({ "color": "blue", "stroke": { "width": 1.5, "style": "solid" } }),
        );
    });
}

// A column far past 2 047 units, and bricks smaller than 8: nothing is refused for its size
// (docs/specs/layouts-without-limits.md)
#[test]
fn draws_a_column_past_2_047_units_and_a_bar_of_2() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        writing(&app).await;
        let mut changes = vec![
            json!({ "op": "add", "key": "list", "kind": "frame", "text": "Orders", "x": 0, "y": 0,
                "width": 400, "layout": { "mode": "column", "gap": 8, "padding": 16 } }),
            json!({ "op": "add", "key": "bar", "x": 600, "y": 0, "width": 120, "height": 2 }),
            json!({ "op": "add", "key": "title", "kind": "text", "x": 600, "y": 100, "text": "Big",
                "textSize": 300 }),
        ];

        for i in 0..110 {
            changes.push(
                json!({ "op": "add", "key": format!("row{i}"), "frame": "list",
                "text": format!("Order {i}"), "height": 72 }),
            );
        }

        let ids = edit(&app, json!(changes)).await;
        let seen = read(&app).await;
        let list = of(&seen, "bricks", &ids["list"]);
        assert_eq!(number(&list["height"]), 110.0 * 72.0 + 109.0 * 8.0 + 32.0);
        assert_eq!(number(&of(&seen, "bricks", &ids["bar"])["height"]), 2.0);
        assert_eq!(
            number(&of(&seen, "bricks", &ids["title"])["textSize"]),
            300.0
        );
    });
}

// The spec's first use case: a screen of frames nested in one another, made in one call
#[test]
fn draws_a_login_screen_of_nested_frames_in_one_call() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        writing(&app).await;
        let fill = json!({ "width": "fill", "height": "fixed" });
        let ids = edit(
            &app,
            json!([
                { "op": "add", "key": "screen", "kind": "frame", "text": "Login", "x": 0, "y": 0, "width": 390,
                  "layout": { "mode": "column", "gap": 24, "padding": 23 }, "fill": "#F8FAFC",
                  "sizing": { "width": "fixed", "height": "hug" } },
                { "op": "add", "key": "title", "frame": "screen", "kind": "text", "text": "Welcome back",
                  "textSize": 28, "font": { "weight": 700 } },
                { "op": "add", "key": "card", "frame": "screen", "kind": "frame",
                  "layout": { "mode": "column", "gap": 12, "padding": 20 }, "corners": 12,
                  "sizing": { "width": "fill", "height": "hug" },
                  "fill": "#FFFFFF", "stroke": { "color": "#E5E7EB", "width": 1 },
                  "shadow": { "y": 4, "blur": 12, "color": "#1D212626" } },
                { "op": "add", "key": "row", "frame": "card", "kind": "frame",
                  "layout": { "mode": "row", "gap": 8, "padding": 0, "align": "center" },
                  "sizing": { "width": "fill", "height": "hug" }, "stroke": "none" },
                { "op": "add", "key": "icon", "frame": "row", "kind": "icon", "icon": "mail", "width": 20 },
                { "op": "add", "key": "label", "frame": "row", "kind": "text", "text": "Email",
                  "font": { "family": "Inter", "weight": 600 }, "textSize": 20 },
                { "op": "add", "key": "field", "frame": "card", "height": 44, "corners": 8, "sizing": fill },
                { "op": "add", "key": "help", "frame": "card", "kind": "text", "textSize": 13,
                  "text": "We will send you a link to sign in: no password to remember, nothing to type again on this computer." },
                { "op": "add", "key": "button", "frame": "card", "text": "Send the link", "height": 44,
                  "fill": "#2563EB", "color": "#FFFFFF", "stroke": "none", "corners": "pill", "sizing": fill },
            ]),
        )
        .await;
        let seen = read(&app).await;
        let at = |key: &str| {
            let brick = of(&seen, "bricks", &ids[key]);
            ["x", "y", "width", "height"].map(|name| number(&brick[name]))
        };
        let [screen, title, card, row, icon, label, field, help, button] = [
            "screen", "title", "card", "row", "icon", "label", "field", "help", "button",
        ]
        .map(at);

        // Across: each fills its frame within its padding
        assert_eq!(screen[2], 390.0);
        assert_eq!([title[0], title[2]], [23.0, 344.0]);
        assert_eq!([card[0], card[2]], [23.0, 344.0]);

        for child in [row, field, help, button] {
            assert_eq!([child[0], child[2]], [43.0, 304.0]);
        }

        // Down: one under the other, a gap apart, each frame as tall as what it holds
        assert_eq!(title[1], 23.0);
        assert_eq!(card[1], title[1] + title[3] + 24.0);
        assert_eq!(row[1], card[1] + 20.0);
        assert_eq!(field[1], row[1] + row[3] + 12.0);
        assert_eq!([field[3], button[3]], [44.0, 44.0]);
        assert_eq!(help[1], field[1] + field[3] + 12.0);
        assert_eq!(button[1], help[1] + help[3] + 12.0);
        assert_eq!(card[3], button[1] + button[3] + 20.0 - card[1]);
        assert_eq!(screen[3], card[1] + card[3] + 23.0);

        // The text wraps in its width, and the row holds its icon and its label side by side
        assert!(help[3] > 2.0 * 13.0 * 1.3, "wrapped: {help:?}");
        assert_eq!([icon[0], icon[2]], [43.0, 20.0]);
        assert_eq!(label[0], icon[0] + 20.0 + 8.0);
        assert!(
            (icon[1] + 10.0 - (label[1] + label[3] / 2.0)).abs() <= 1.0,
            "centred"
        );

        // Each in its frame, and read as it was given
        for (key, frame) in [
            ("card", "screen"),
            ("row", "card"),
            ("label", "row"),
            ("button", "card"),
        ] {
            assert_eq!(of(&seen, "bricks", &ids[key])["frame"], ids[frame], "{key}");
        }

        holds(
            of(&seen, "bricks", &ids["card"]),
            &json!({
                "corners": 12, "fill": "white", "color": "grey",
                "stroke": { "width": 1, "style": "solid", "color": "#E5E7EB" },
                "sizing": { "width": "fill", "height": "hug" },
                "layout": { "mode": "column", "gap": 12, "padding": 20 },
                "shadow": { "x": 0, "y": 4, "blur": 12, "color": "#1D212626" },
            }),
        );

        // A longer text pushes what is under it, and every frame around follows
        edit(
            &app,
            json!([{ "op": "update", "id": ids["help"], "text": "Short." }]),
        )
        .await;
        let after = read(&app).await;
        let shorter = help[3] - number(&of(&after, "bricks", &ids["help"])["height"]);
        assert!(shorter > 0.0);
        assert_eq!(
            number(&of(&after, "bricks", &ids["button"])["y"]),
            button[1] - shorter
        );
        assert_eq!(
            number(&of(&after, "bricks", &ids["screen"])["height"]),
            screen[3] - shorter
        );

        // A frame's layout changed by one setting keeps the others
        edit(
            &app,
            json!([{ "op": "update", "id": ids["card"], "layout": { "gap": 30 } }]),
        )
        .await;
        assert_eq!(
            of(&read(&app).await, "bricks", &ids["card"])["layout"],
            json!({ "mode": "column", "gap": 30, "padding": 20 })
        );

        for _ in 0..2 {
            assert_eq!(undo(&app).await, StatusCode::OK);
        }

        assert_eq!(read(&app).await["bricks"], seen["bricks"]);
        assert_eq!(undo(&app).await, StatusCode::OK);
        assert_eq!(read(&app).await["total"], json!(0));
    });
}

// The second: an architecture of the providers' icons, its arrows styled
#[test]
fn draws_an_architecture_of_icons() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        writing(&app).await;
        let drawn = ok(
            &app,
            "draw_diagram",
            json!({
                "page": 1, "title": "Orders", "corners": 16, "fill": "#F8FAFC",
                "layout": { "mode": "layers", "direction": "right" },
                "nodes": [
                    { "key": "api", "kind": "icon", "icon": "aws/lambda" },
                    { "key": "pod", "kind": "icon", "icon": "k8s-pod", "width": 80 },
                    { "key": "db", "text": "Orders", "corners": "pill", "shadow": "small" },
                ],
                "edges": [
                    { "from": "api", "to": "pod", "width": 2, "style": "dotted" },
                    { "from": "pod", "to": "db", "text": "writes", "textSize": 16 },
                ],
            }),
        )
        .await;
        let seen = read(&app).await;
        holds(
            of(&seen, "bricks", &drawn["nodes"]["api"]),
            &json!({ "kind": "icon", "icon": "aws-lambda", "width": 64, "height": 64 }),
        );
        holds(
            of(&seen, "bricks", &drawn["nodes"]["pod"]),
            &json!({ "icon": "k8s-pod", "width": 80, "height": 80 }),
        );
        holds(
            of(&seen, "bricks", &drawn["frame"]),
            &json!({ "corners": 16, "fill": "#F8FAFC" }),
        );
        holds(
            of(&seen, "arrows", &drawn["edges"][0]),
            &json!({ "width": 2, "style": "dotted" }),
        );
        holds(
            of(&seen, "arrows", &drawn["edges"][1]),
            &json!({ "textSize": 16 }),
        );

        // Another icon in its place
        edit(
            &app,
            json!([{ "op": "update", "id": drawn["nodes"]["api"], "icon": "azure/function-apps" }]),
        )
        .await;
        assert_eq!(
            of(&read(&app).await, "bricks", &drawn["nodes"]["api"])["icon"],
            json!("azure-function-apps")
        );
    });
}

// The third: a page's palette and background, then its undo
#[test]
fn sets_a_pages_style_and_undoes_it() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        writing(&app).await;
        assert_eq!(read(&app).await["page"]["style"], json!({ "grid": "dots" }));
        let style = json!({
            "background": "#F5F3FFFF",
            "grid": "lines",
            "gridStep": 16,
            "snap": true,
            "colours": [{ "name": "Brand", "color": "#7C3AED" }, { "name": "Veil", "color": "#7C3AED40" }],
            "textStyles": [
                { "name": "Title", "font": { "family": "Source Serif 4", "weight": 700 }, "textSize": 40, "lineHeight": 110 },
                { "name": "Body", "font": { "family": "Inter", "weight": 400 }, "textSize": 16, "lineHeight": "auto" },
            ],
        });
        let mut given = style.clone();
        given["page"] = json!(1);
        let mut wanted = style.clone();
        wanted["background"] = json!("#F5F3FF");
        assert_eq!(ok(&app, "set_page_style", given).await["style"], wanted);
        assert_eq!(read(&app).await["page"]["style"], wanted);

        // One setting alone leaves the others, and its undo too
        ok(&app, "set_page_style", json!({ "page": 1, "grid": "none" })).await;
        wanted["grid"] = json!("none");
        assert_eq!(read(&app).await["page"]["style"], wanted);
        assert_eq!(undo(&app).await, StatusCode::OK);
        wanted["grid"] = json!("lines");
        assert_eq!(read(&app).await["page"]["style"], wanted);
        assert_eq!(undo(&app).await, StatusCode::OK);
        assert_eq!(read(&app).await["page"]["style"], json!({ "grid": "dots" }));

        // Changed by the person since: not undone over them
        ok(&app, "set_page_style", json!({ "page": 1, "gridStep": 8 })).await;
        let answer = send_json(&app, "PATCH", "/v1/pages/1", &json!({ "gridStep": 64 })).await;
        assert_eq!(answer.status, StatusCode::OK);
        assert_eq!(undo(&app).await, StatusCode::CONFLICT);

        for (given, words) in [
            (json!({}), "Give one at least"),
            (json!({ "grid": "dotted" }), "dots, none, lines"),
            (json!({ "gridStep": 2 }), "gridStep"),
            (json!({ "background": "sky" }), "background"),
            (json!({ "colours": [{ "name": "a" }] }), "colours[0]"),
            (
                json!({ "textStyles": [{ "name": "a", "textSize": 4 }] }),
                "textStyles[0]: textSize: 8 to 512",
            ),
        ] {
            let mut given = given;
            given["page"] = json!(1);
            let (error, message) = tool(&app, "set_page_style", given).await;
            assert!(
                error && message.as_str().is_some_and(|text| text.contains(words)),
                "{message}"
            );
        }
    });
}

#[test]
fn keeps_a_picture_from_a_file_and_refuses_what_is_not_one() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        writing(&app).await;
        let folder = std::env::temp_dir().join(format!("applied-mcp-{}", std::process::id()));
        std::fs::create_dir_all(&folder).expect("a folder");
        let file = folder.join("red.png");
        std::fs::write(&file, picture()).expect("a file");
        let text = folder.join("notes.txt");
        std::fs::write(&text, "not a picture").expect("a file");

        let kept = ok(&app, "upload_image", json!({ "path": file })).await;
        assert_eq!([&kept["width"], &kept["height"]], [&json!(60), &json!(30)]);
        // The same picture twice is one
        assert_eq!(
            ok(&app, "upload_image", json!({ "path": file })).await["image"],
            kept["image"]
        );

        for (given, words) in [
            (json!({}), "one of them"),
            (json!({ "path": text }), "Only images"),
            (json!({ "path": folder }), "not a file"),
            (json!({ "path": "red.png" }), "whole path"),
            (
                json!({ "path": "\\\\server\\share\\red.png" }),
                "whole path",
            ),
            (json!({ "data": "%%%" }), "base64"),
        ] {
            let (error, message) = tool(&app, "upload_image", given).await;
            assert!(
                error && message.as_str().is_some_and(|text| text.contains(words)),
                "{message}"
            );
        }

        std::fs::remove_dir_all(&folder).expect("removed");
    });
}
