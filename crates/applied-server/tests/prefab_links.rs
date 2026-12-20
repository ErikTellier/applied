// The prefabs and Play joined in the server (docs/specs/variables-and-prefabs.md, items 33, 35 and
// 36): an original's link carried to its copies and to those made after, a copy's own link kept,
// counted, given back and given to the original, with their undo; the links of a copy duplicated, of
// objects made again by an undo, of a copy detached or switched; "change a variant" read with what it
// changes, refused and renamed with the prefab's properties; and the variants Play switches shown
// exactly as the board would have them, with nothing written; the agents' share of it, the undo of
// their deletions included. A copy an agent deleted is a copy again once undone: following its original,
// its own changes and their marks kept. An agent's change of a link is undone as any other field is.
// An original deleted, then made again by the page's undo or the agents', is its prefab's original
// again, its copies following it.

use crate::common;

use std::collections::HashMap;
use std::sync::Arc;

use applied_server::http::App;
use axum::http::StatusCode;
use common::{TempBoard, describe, get, plain, request, send_json, serve};
use serde_json::{Value, json};

const FRAME: u8 = 5;

async fn post(app: &Arc<App>, body: Value) -> Value {
    let version = describe(app).await["version"].clone();
    let answer = send_json(app, "POST", &format!("/v1/board/{version}/changes"), &body).await;
    assert_eq!(answer.status, StatusCode::OK, "{}", answer.json());
    answer.json()["ids"].clone()
}

async fn change(app: &Arc<App>, changes: Value) -> Value {
    post(app, json!({ "changes": changes })).await
}

async fn sent(app: &Arc<App>, method: &str, uri: &str, body: Value) -> Value {
    let answer = send_json(app, method, uri, &body).await;
    assert_eq!(answer.status, StatusCode::OK, "{uri}: {}", answer.json());
    answer.json()
}

async fn read(app: &Arc<App>, uri: &str) -> Value {
    let answer = get(app, uri, &[]).await;
    assert_eq!(answer.status, StatusCode::OK, "{uri}");
    answer.json()
}

fn frame(x: i64, y: i64, title: &str) -> Value {
    let mut brick = plain(x, y);
    brick["width"] = json!(300);
    brick["height"] = json!(200);
    brick["shape"] = json!(FRAME);
    brick["text"] = json!(title);
    brick
}

fn frame_of(x: i64, y: i64, width: i64, height: i64) -> Value {
    let mut brick = frame(x, y, "Row");
    brick["width"] = json!(width);
    brick["height"] = json!(height);
    brick
}

fn within(x: i64, y: i64, text: &str, parent: Value) -> Value {
    let mut brick = plain(x, y);
    brick["text"] = json!(text);
    brick["parent"] = parent;
    brick
}

fn id(ids: &Value, key: &str) -> i64 {
    ids[key].as_i64().expect("an id")
}

// A prefab drawn at the corner, a frame holding a label; its id, its frame's and its label's
async fn kit(app: &Arc<App>) -> (i64, i64, i64) {
    let ids = change(
        app,
        json!([
            { "op": "create", "ref": "f", "brick": frame(0, 0, "Button") },
            { "op": "create", "ref": "l", "brick": within(20, 20, "Book", json!("f")) },
        ]),
    )
    .await;
    change(
        app,
        json!([{ "op": "update", "id": id(&ids, "l"), "fields": { "name": "Label" } }]),
    )
    .await;
    let made = sent(
        app,
        "POST",
        "/v1/prefabs",
        json!({ "bricks": [id(&ids, "f")] }),
    )
    .await;

    (id(&made, "prefab"), id(&ids, "f"), id(&ids, "l"))
}

// Screens to go to, right of everything
async fn screens(app: &Arc<App>, count: i64) -> Vec<i64> {
    let creates: Vec<Value> = (0..count)
        .map(|k| json!({ "op": "create", "ref": format!("s{k}"), "brick": frame(k * 400, 5000, "Screen") }))
        .collect();
    let ids = change(app, json!(creates)).await;
    (0..count).map(|k| id(&ids, &format!("s{k}"))).collect()
}

// A copy placed as the page places one; its bricks by the original's
async fn place(app: &Arc<App>, prefab: i64, x: f64, parent: Option<i64>) -> HashMap<i64, i64> {
    let template = read(app, &format!("/v1/prefabs/{prefab}/template")).await;
    let bricks = template["bricks"].as_array().expect("bricks");
    let dx = x - bricks[0]["fields"]["x"].as_f64().expect("x");
    let dy = 1000.0 - bricks[0]["fields"]["y"].as_f64().expect("y");
    let mut changes = Vec::new();
    let mut parts = serde_json::Map::new();

    for brick in bricks {
        let source = brick["source"].as_i64().expect("a source");
        let mut fields = brick["fields"].clone();
        fields["x"] = json!(fields["x"].as_f64().expect("x") + dx);
        fields["y"] = json!(fields["y"].as_f64().expect("y") + dy);

        if let Some(frame) = fields["parent"].as_i64() {
            fields["parent"] = json!(format!("c{frame}"));
        } else if let Some(parent) = parent {
            fields["parent"] = json!(parent);
        }

        changes.push(json!({ "op": "create", "ref": format!("c{source}"), "brick": fields }));
        parts.insert(format!("c{source}"), json!(source));
    }

    let ids = post(app, json!({ "changes": changes, "parts": parts })).await;
    ids.as_object()
        .expect("ids")
        .iter()
        .map(|(key, id)| {
            (
                key[1..].parse().expect("a source"),
                id.as_i64().expect("an id"),
            )
        })
        .collect()
}

async fn link(app: &Arc<App>, brick: i64, links: Value) {
    sent(app, "PUT", &format!("/v1/bricks/{brick}/links"), links).await;
}

fn to(screen: i64) -> Value {
    json!({ "action": "screen", "target": screen })
}

// An object's links as Play reads them: by event, its target, else its variant
async fn links(app: &Arc<App>, brick: i64) -> Value {
    let play = read(app, "/v1/play").await;
    let mut found = serde_json::Map::new();

    for one in play["links"].as_array().expect("links") {
        if one["brick"] == json!(brick) {
            let leads = one.get("target").or(one.get("variant")).cloned();
            found.insert(
                one["event"].as_str().expect("an event").into(),
                leads.unwrap_or(Value::Null),
            );
        }
    }

    Value::Object(found)
}

async fn part(app: &Arc<App>, brick: i64) -> Value {
    read(app, &format!("/v1/bricks/{brick}/prefab")).await
}

#[test]
fn an_originals_link_is_its_copies_and_a_copy_has_its_own() {
    serve(&TempBoard::new(), async |app| {
        let (prefab, _, label) = kit(&app).await;
        let s = screens(&app, 4).await;
        let before = place(&app, prefab, 1000.0, None).await;
        link(&app, label, json!({ "press": to(s[0]) })).await;

        // Carried to the copy there was, and had by one placed after
        let after = place(&app, prefab, 1400.0, None).await;
        let (first, second) = (before[&label], after[&label]);
        assert_eq!(links(&app, first).await, json!({ "press": s[0] }));
        assert_eq!(links(&app, second).await, json!({ "press": s[0] }));
        assert_eq!(part(&app, second).await["changes"], json!(0));

        // A copy leads elsewhere: one change of its own, kept when the original changes, for that event
        // alone
        link(&app, second, json!({ "press": to(s[1]) })).await;
        let info = part(&app, second).await;
        assert_eq!(info["changes"], json!(1));
        assert_eq!(info["changed"][0]["fields"], json!(["pressLink"]));
        assert_eq!(
            info["changed"][0]["links"]["press"],
            json!({ "now": to(s[1]), "back": to(s[0]) })
        );
        link(&app, label, json!({ "press": to(s[2]), "hover": to(s[3]) })).await;
        assert_eq!(
            links(&app, first).await,
            json!({ "press": s[2], "hover": s[3] })
        );
        assert_eq!(
            links(&app, second).await,
            json!({ "press": s[1], "hover": s[3] })
        );

        // A change of the original's values leaves it alone too, its own mark with it
        change(
            &app,
            json!([{ "op": "update", "id": label, "fields": { "fill": 4 } }]),
        )
        .await;
        change(
            &app,
            json!([{ "op": "update", "id": second, "fields": { "text": "Pay" } }]),
        )
        .await;
        assert_eq!(links(&app, second).await["press"], json!(s[1]));
        assert_eq!(part(&app, second).await["changes"], json!(2));

        // Given back: it follows again, and again when the original's link goes
        link(&app, second, json!({ "press": to(s[2]) })).await;
        assert_eq!(part(&app, second).await["changes"], json!(1));
        link(&app, label, json!({ "press": null })).await;
        assert_eq!(links(&app, first).await, json!({ "hover": s[3] }));
        assert_eq!(links(&app, second).await, json!({ "hover": s[3] }));

        // A link taken away in a copy is its own change as well
        link(&app, second, json!({ "hover": null })).await;
        link(&app, label, json!({ "hover": to(s[0]) })).await;
        assert_eq!(links(&app, second).await, json!({}));
        assert_eq!(links(&app, first).await, json!({ "hover": s[0] }));
    });
}

#[test]
fn a_copys_link_is_given_to_the_original_and_taken_back() {
    serve(&TempBoard::new(), async |app| {
        let (prefab, button, label) = kit(&app).await;
        let s = screens(&app, 2).await;
        link(&app, label, json!({ "press": to(s[0]) })).await;
        let one = place(&app, prefab, 1000.0, None).await;
        let other = place(&app, prefab, 1400.0, None).await;
        link(&app, one[&label], json!({ "press": to(s[1]) })).await;

        let undo = sent(
            &app,
            "POST",
            &format!("/v1/bricks/{}/prefab/push", one[&button]),
            json!({}),
        )
        .await;
        assert_eq!(links(&app, label).await, json!({ "press": s[1] }));
        assert_eq!(links(&app, other[&label]).await, json!({ "press": s[1] }));
        assert_eq!(part(&app, one[&label]).await["changes"], json!(0));

        sent(&app, "POST", "/v1/prefabs/restore", undo).await;
        assert_eq!(links(&app, label).await, json!({ "press": s[0] }));
        assert_eq!(links(&app, other[&label]).await, json!({ "press": s[0] }));
        assert_eq!(links(&app, one[&label]).await, json!({ "press": s[1] }));
        assert_eq!(part(&app, one[&label]).await["changes"], json!(1));

        // Detached, it keeps its links and follows no more
        sent(
            &app,
            "POST",
            &format!("/v1/bricks/{}/prefab/detach", other[&button]),
            json!({}),
        )
        .await;
        link(&app, label, json!({ "press": null })).await;
        assert_eq!(links(&app, other[&label]).await, json!({ "press": s[0] }));
    });
}

#[test]
fn links_follow_what_is_duplicated_and_what_an_undo_makes_again() {
    serve(&TempBoard::new(), async |app| {
        let (prefab, _, label) = kit(&app).await;
        let s = screens(&app, 2).await;
        link(&app, label, json!({ "press": to(s[0]) })).await;
        let copy = place(&app, prefab, 1000.0, None).await;
        link(&app, copy[&label], json!({ "press": to(s[1]) })).await;

        // A copy duplicated as the page does, its bricks named beside: its own link with it
        let root = *copy
            .iter()
            .find(|(source, _)| **source != label)
            .expect("a frame")
            .1;
        let button = *copy
            .keys()
            .find(|source| **source != label)
            .expect("a frame");
        let ids = post(
            &app,
            json!({
                "changes": [
                    { "op": "create", "ref": "f", "brick": frame(1400, 1000, "Button") },
                    { "op": "create", "ref": "l", "brick": within(1420, 1020, "Book", json!("f")) },
                ],
                "parts": { "f": button, "l": label },
                "links": { "f": root, "l": copy[&label] },
            }),
        )
        .await;
        assert_eq!(links(&app, id(&ids, "l")).await, json!({ "press": s[1] }));
        let info = part(&app, id(&ids, "l")).await;
        assert!(
            info["changed"]
                .as_array()
                .expect("changes")
                .iter()
                .any(|one| {
                    one["brick"] == ids["l"]
                        && one["fields"]
                            .as_array()
                            .expect("fields")
                            .contains(&json!("pressLink"))
                })
        );

        // The original's label deleted, its copies' with it, then made again by an undo: its link is
        // back, the copies' too
        change(&app, json!([{ "op": "delete", "id": label }])).await;
        assert_eq!(links(&app, copy[&label]).await, json!({}));
        let again = post(
            &app,
            json!({
                "changes": [{ "op": "create", "ref": "l", "brick": within(20, 20, "Book", json!(button)) }],
                "links": { "l": label },
            }),
        )
        .await;
        assert_eq!(links(&app, id(&again, "l")).await, json!({ "press": s[0] }));
        let play = read(&app, "/v1/play").await;
        assert_eq!(
            play["links"].as_array().map(Vec::len),
            Some(3),
            "the original's and its two copies': {play}"
        );

        // A screen deleted then made again: what led to it leads to it again
        change(&app, json!([{ "op": "delete", "id": s[0] }])).await;
        let screen = post(
            &app,
            json!({
                "changes": [{ "op": "create", "ref": "s", "brick": frame(0, 5000, "Screen") }],
                "links": { "s": s[0] },
            }),
        )
        .await;
        assert_eq!(
            links(&app, id(&again, "l")).await,
            json!({ "press": screen["s"] })
        );
    });
}

// A prefab "Button" given a State, Off (the kit's) and On, each leading to the other from its frame;
// the On's frame and its label
async fn switch(app: &Arc<App>, prefab: i64, off: i64) -> (i64, i64) {
    let on = id(
        &sent(
            app,
            "POST",
            &format!("/v1/prefabs/{prefab}/variants"),
            json!({ "from": off }),
        )
        .await,
        "original",
    );
    sent(
        app,
        "PATCH",
        &format!("/v1/prefabs/{prefab}"),
        json!({ "properties": ["State"], "values": { off.to_string(): ["Off"], on.to_string(): ["On"] } }),
    )
    .await;
    link(
        app,
        off,
        json!({ "press": { "action": "variant", "variant": { "State": "On" } } }),
    )
    .await;
    link(
        app,
        on,
        json!({ "press": { "action": "variant", "variant": { "State": "Off" } } }),
    )
    .await;
    let template = read(app, &format!("/v1/prefabs/{prefab}/template?variant={on}")).await;
    let label = template["bricks"][1]["source"].as_i64().expect("a label");
    change(
        app,
        json!([{ "op": "update", "id": on, "fields": { "fill": 7 } }]),
    )
    .await;

    (on, label)
}

// What Play reads of an object's press
async fn press(links: &Value, brick: i64) -> Value {
    links
        .as_array()
        .expect("links")
        .iter()
        .find(|one| one["brick"] == json!(brick) && one["event"] == "press")
        .cloned()
        .unwrap_or(Value::Null)
}

#[test]
fn a_variant_is_switched_with_its_links() {
    serve(&TempBoard::new(), async |app| {
        let (prefab, off, label) = kit(&app).await;
        let s = screens(&app, 2).await;
        let (on, on_label) = switch(&app, prefab, off).await;
        let copy = place(&app, prefab, 1000.0, None).await;
        link(&app, copy[&label], json!({ "hover": to(s[0]) })).await;

        // Where it leads, and what the inspector offers
        let play = read(&app, "/v1/play").await;
        let read_press = press(&play["links"], copy[&off]).await;
        assert_eq!(read_press["instance"], json!(copy[&off]));
        assert_eq!(read_press["original"], json!(on));
        let choices = read(&app, &format!("/v1/bricks/{}/variants", copy[&label])).await;
        assert_eq!(
            choices,
            json!([{ "instance": copy[&off], "prefab": prefab, "name": "Button",
                     "properties": [{ "name": "State", "values": ["Off", "On"], "now": "Off" }] }])
        );

        // Refused where no prefab has it
        for (brick, variant) in [
            (s[0], json!({ "State": "On" })),
            (copy[&off], json!({ "State": "Half" })),
            (copy[&off], json!({ "Kind": "On" })),
        ] {
            let answer = send_json(
                &app,
                "PUT",
                &format!("/v1/bricks/{brick}/links"),
                &json!({ "press": { "action": "variant", "variant": variant } }),
            )
            .await;
            assert_eq!(answer.status, StatusCode::BAD_REQUEST);
        }

        // Switched on the board: the On's link, and the copy's own hover kept, as its label has the
        // same name; then back
        let uri = format!("/v1/bricks/{}/prefab/variant", copy[&off]);
        sent(&app, "POST", &uri, json!({ "original": on })).await;
        assert_eq!(
            links(&app, copy[&off]).await,
            json!({ "press": { "State": "Off" } })
        );
        assert_eq!(links(&app, copy[&label]).await, json!({ "hover": s[0] }));
        link(
            &app,
            on_label,
            json!({ "press": to(s[1]), "hover": to(s[1]) }),
        )
        .await;
        assert_eq!(
            links(&app, copy[&label]).await,
            json!({ "press": s[1], "hover": s[0] })
        );
        sent(&app, "POST", &uri, json!({ "original": off })).await;
        assert_eq!(
            links(&app, copy[&off]).await,
            json!({ "press": { "State": "On" } })
        );
        assert_eq!(links(&app, copy[&label]).await, json!({ "hover": s[0] }));

        // The property and its values renamed: the links say the new names
        sent(
            &app,
            "PATCH",
            &format!("/v1/prefabs/{prefab}"),
            json!({ "properties": ["Power"], "values": { off.to_string(): ["Out"], on.to_string(): ["Lit"] } }),
        )
        .await;
        for (brick, value) in [(off, "Lit"), (on, "Out"), (copy[&off], "Lit")] {
            assert_eq!(
                links(&app, brick).await,
                json!({ "press": { "Power": value } })
            );
        }
        assert_eq!(part(&app, copy[&off]).await["changes"], json!(1));
    });
}

// The board's own state: its bricks, its links, its change number
async fn state(app: &Arc<App>) -> Value {
    json!([
        describe(app).await["seq"],
        describe(app).await["prefabRev"],
        read(app, "/v1/play").await,
        read(app, "/v1/pages/1/prefabs").await,
    ])
}

fn shown(answer: &Value, brick: i64) -> &Value {
    &answer["bricks"]
        .as_array()
        .expect("bricks")
        .iter()
        .find(|one| one["id"] == json!(brick))
        .unwrap_or_else(|| panic!("{brick} in {answer}"))["brick"]
}

#[test]
fn the_variants_play_switches_are_shown_and_never_written() {
    serve(&TempBoard::new(), async |app| {
        let (prefab, off, label) = kit(&app).await;
        let (on, on_label) = switch(&app, prefab, off).await;
        // The On holds one object more, and a row of its own in the screen
        change(
            &app,
            json!([{ "op": "create", "ref": "k", "brick": within(400, 100, "Knob", json!(on)) }]),
        )
        .await;
        let copy = place(&app, prefab, 1000.0, None).await;
        change(
            &app,
            json!([{ "op": "update", "id": copy[&label], "fields": { "text": "Wi-Fi" } }]),
        )
        .await;
        let before = state(&app).await;

        let uri = format!("/v1/play/variants?switches={}:{on}", copy[&off]);
        let answer = read(&app, &uri).await;
        assert_eq!(shown(&answer, copy[&off])["fill"], json!(7));
        assert_eq!(shown(&answer, copy[&off])["x"], json!(1000.0));
        // Its own text is kept, as a variant chosen on the board keeps it
        let label_now = answer["bricks"]
            .as_array()
            .expect("bricks")
            .iter()
            .find(|one| one["id"] == json!(copy[&label]));
        assert!(label_now.is_none_or(|one| one["brick"]["text"] == "Wi-Fi"));
        // The knob it has not, in its frame, named the same each time
        let knob = answer["bricks"]
            .as_array()
            .expect("bricks")
            .iter()
            .find(|one| one.get("path").is_some())
            .expect("a knob");
        assert_eq!(knob["brick"]["text"], json!("Knob"));
        assert_eq!(knob["brick"]["parent"], json!(copy[&off]));
        assert_eq!(knob["path"][0], json!(copy[&off]));
        // The link is the On's now, back to the Off it follows
        let back = press(&answer["links"], copy[&off]).await;
        assert_eq!(back["variant"], json!({ "State": "Off" }));
        assert_eq!(back["original"], json!(off));

        // Switched back, and with a switch of no copy: nothing differs
        let same = read(
            &app,
            &format!(
                "/v1/play/variants?switches={}:{off},999999:{on}",
                copy[&off]
            ),
        )
        .await;
        assert_eq!(same["bricks"], json!([]));

        // The original itself played: shown as its other variant, its copies left alone
        let answer = read(&app, &format!("/v1/play/variants?switches={off}:{on}")).await;
        assert_eq!(shown(&answer, off)["fill"], json!(7));
        assert_eq!(
            press(&answer["links"], off).await["original"],
            json!(off),
            "back to itself"
        );
        assert!(
            answer["bricks"]
                .as_array()
                .expect("bricks")
                .iter()
                .all(|one| one["id"] != json!(copy[&off])),
            "{answer}"
        );

        assert_eq!(state(&app).await, before, "nothing written");
        assert_ne!(on_label, label);
        assert_eq!(
            get(&app, "/v1/play/variants?switches=4", &[]).await.status,
            StatusCode::BAD_REQUEST
        );
    });
}

#[test]
fn a_switch_within_a_copy_is_switched_there() {
    serve(&TempBoard::new(), async |app| {
        let (prefab, off, label) = kit(&app).await;
        let (on, _) = switch(&app, prefab, off).await;
        // A row holding a copy of the switch, itself a prefab, and a copy of that row
        let row = id(
            &change(
                &app,
                json!([{ "op": "create", "ref": "r", "brick": { "x": 3000, "y": 900, "width": 600,
                         "height": 500, "shape": FRAME, "text": "Row", "fill": 0, "border": 0, "dashed": false,
                         "textSize": 1, "align": 0, "color": 0, "handSized": true, "points": "", "groups": [],
                         "angle": 0, "locked": false, "image": "" } }]),
            )
            .await,
            "r",
        );
        let inner = place(&app, prefab, 3050.0, Some(row)).await;
        let made = sent(&app, "POST", "/v1/prefabs", json!({ "bricks": [row] })).await;
        let outer = place(&app, id(&made, "prefab"), 4000.0, None).await;
        let nested = outer[&inner[&off]];

        // Its link is the switch's, and changes the switch within the row alone
        let play = read(&app, "/v1/play").await;
        let read_press = press(&play["links"], nested).await;
        assert_eq!(read_press["instance"], json!(nested));
        assert_eq!(read_press["original"], json!(on));
        let before = state(&app).await;
        let answer = read(&app, &format!("/v1/play/variants?switches={nested}:{on}")).await;
        assert_eq!(shown(&answer, nested)["fill"], json!(7));
        assert_eq!(
            press(&answer["links"], nested).await["original"],
            json!(off)
        );
        assert_eq!(state(&app).await, before);

        // Chosen on the board in the row's original: its copy's link follows
        sent(
            &app,
            "POST",
            &format!("/v1/bricks/{}/prefab/variant", inner[&off]),
            json!({ "original": on }),
        )
        .await;
        assert_eq!(
            links(&app, nested).await,
            json!({ "press": { "State": "Off" } })
        );
        assert_ne!(inner[&label], label);
    });
}

async fn tool(app: &Arc<App>, name: &str, arguments: Value) -> Value {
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
    let result = answer.json()["result"].clone();
    let text = result["content"][0]["text"].as_str().expect("a text");
    assert_ne!(result["isError"], json!(true), "{name} refused: {text}");
    serde_json::from_str(text).expect("JSON text")
}

#[test]
fn agents_link_variants_and_read_a_copys_links() {
    serve(&TempBoard::new(), async |app| {
        sent(&app, "PUT", "/v1/agents", json!({ "mode": "write" })).await;
        let (prefab, off, label) = kit(&app).await;
        let s = screens(&app, 2).await;
        let (on, _) = switch(&app, prefab, off).await;
        let edit = async |changes: Value| {
            tool(
                &app,
                "edit_whiteboard",
                json!({ "page": 1, "changes": changes }),
            )
            .await["ids"]
                .clone()
        };

        // The original's link by "link", had by a copy placed in the same call, which gives its frame
        // another
        edit(json!([{ "op": "update", "id": label, "link": { "press": to(s[0]) } }])).await;
        let ids = edit(json!([
            { "op": "add", "key": "a", "prefab": "Button", "x": 1000, "y": 1000 },
            { "op": "add", "key": "b", "prefab": "Button", "x": 1500, "y": 1000,
              "link": { "press": { "action": "variant", "variant": { "State": "Off" } } } },
        ]))
        .await;
        let closed = tool(&app, "read_whiteboard", json!({ "page": 1 })).await;
        let seen = |read: &Value, brick: &Value| -> Value {
            read["bricks"]
                .as_array()
                .expect("bricks")
                .iter()
                .find(|one| one["id"] == *brick)
                .cloned()
                .expect("the brick")
        };
        assert_eq!(
            seen(&closed, &ids["a"])["link"],
            json!({ "press": { "action": "variant", "variant": { "State": "On" } } })
        );
        assert_eq!(
            seen(&closed, &ids["b"])["link"],
            json!({ "press": { "action": "variant", "variant": { "State": "Off" } } })
        );
        // Each link on its own brick, the copies' contents being left out
        assert!(seen(&closed, &json!(s[0])).get("link").is_none());
        assert!(seen(&closed, &json!(on)).get("link").is_some());

        // A copy's own link within it, said in its account, and by its brick once opened
        let opened = tool(&app, "read_whiteboard", json!({ "page": 1, "open": true })).await;
        let inside = opened["bricks"]
            .as_array()
            .expect("bricks")
            .iter()
            .find(|one| one["name"] == "Label" && one["frame"] == ids["a"])
            .expect("its label")
            .clone();
        assert_eq!(inside["link"], json!({ "press": to(s[0]) }));
        edit(json!([{ "op": "update", "id": inside["id"], "link": { "press": to(s[1]) } }])).await;
        let closed = tool(&app, "read_whiteboard", json!({ "page": 1 })).await;
        assert_eq!(
            seen(&closed, &ids["a"])["copy"]["links"],
            json!({ "Label": { "press": to(s[1]) } })
        );
    });
}

#[test]
fn an_agents_deletion_undone_gives_the_links_back() {
    serve(&TempBoard::new(), async |app| {
        sent(&app, "PUT", "/v1/agents", json!({ "mode": "write" })).await;
        let s = screens(&app, 3).await;
        let ids = change(
            &app,
            json!([{ "op": "create", "ref": "b", "brick": within(1220, 5020, "Book", Value::Null) }]),
        )
        .await;
        let button = id(&ids, "b");
        // The button leads to the first screen, which leads to the second; the page starts on the first
        link(
            &app,
            button,
            json!({ "press": to(s[0]), "hover": to(s[1]) }),
        )
        .await;
        link(&app, s[0], json!({ "press": to(s[1]) })).await;
        sent(
            &app,
            "PUT",
            "/v1/pages/1/play-start",
            json!({ "brick": s[0] }),
        )
        .await;

        tool(
            &app,
            "edit_whiteboard",
            json!({ "page": 1, "changes": [
                { "op": "delete", "id": button },
                { "op": "delete", "id": s[0] },
            ] }),
        )
        .await;
        assert_eq!(read(&app, "/v1/play").await["links"], json!([]));
        sent(&app, "POST", "/v1/agents/undo", json!({})).await;

        // Both are back under new ids: each with its links, and what led to the screen leads to it
        let play = read(&app, "/v1/play").await;
        let all = play["links"].as_array().expect("links");
        assert_eq!(all.len(), 3, "{play}");
        let screen = all
            .iter()
            .find(|one| one["event"] == "press" && one["target"] == json!(s[1]))
            .expect("the screen's link")["brick"]
            .as_i64()
            .expect("the screen");
        let hover = all
            .iter()
            .find(|one| one["event"] == "hover")
            .expect("the button's link");
        let button = hover["brick"].as_i64().expect("the button");
        assert_ne!(screen, s[0]);
        assert_eq!(
            links(&app, button).await,
            json!({ "press": screen, "hover": s[1] })
        );
        assert!(all.iter().all(|one| one["broken"] != json!(true)), "{play}");
        assert_eq!(play["starts"]["1"], json!(screen));
    });
}

// The copies' bricks of the page: what each follows, its copy's frame and its marks
async fn parts(app: &Arc<App>) -> Vec<[i64; 4]> {
    let mut rows: Vec<[i64; 4]> =
        serde_json::from_value(read(app, "/v1/pages/1/prefabs").await["parts"].clone())
            .expect("the copies' bricks");
    rows.sort_unstable();
    rows
}

// The only brick that follows an original's
async fn follower(app: &Arc<App>, source: i64) -> i64 {
    let found: Vec<i64> = parts(app)
        .await
        .iter()
        .filter(|row| row[1] == source)
        .map(|row| row[0])
        .collect();
    assert_eq!(found.len(), 1, "what follows {source}: {found:?}");
    found[0]
}

async fn agent_deletes(app: &Arc<App>, bricks: &[i64]) {
    let changes: Vec<Value> = bricks
        .iter()
        .map(|id| json!({ "op": "delete", "id": id }))
        .collect();
    tool(
        app,
        "edit_whiteboard",
        json!({ "page": 1, "changes": changes }),
    )
    .await;
}

async fn agent_undo(app: &Arc<App>) {
    sent(app, "POST", "/v1/agents/undo", json!({})).await;
}

async fn update(app: &Arc<App>, brick: i64, fields: Value) {
    change(
        app,
        json!([{ "op": "update", "id": brick, "fields": fields }]),
    )
    .await;
}

fn stored(board: &TempBoard, id: i64) -> applied_contracts::change::BrickFields {
    let connection = rusqlite::Connection::open(&board.path).expect("the board");
    applied_server::changes::read_brick(&connection, id)
        .expect("a read")
        .expect("the brick")
}

// The marks of the bricks that follow these, in their order
async fn marks(app: &Arc<App>, sources: &[i64]) -> Vec<i64> {
    let rows = parts(app).await;
    sources
        .iter()
        .map(|source| {
            rows.iter()
                .find(|row| row[1] == *source)
                .unwrap_or_else(|| panic!("nothing follows {source}: {rows:?}"))[3]
        })
        .collect()
}

#[test]
fn a_copy_an_agent_deleted_is_a_copy_again_once_undone() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        sent(&app, "PUT", "/v1/agents", json!({ "mode": "write" })).await;
        let (prefab, button, label) = kit(&app).await;
        let s = screens(&app, 2).await;
        link(&app, label, json!({ "press": to(s[0]) })).await;
        let copy = place(&app, prefab, 1000.0, None).await;
        update(&app, copy[&label], json!({ "text": "Pay", "border": 2 })).await;
        link(&app, copy[&label], json!({ "press": to(s[1]) })).await;
        let before = marks(&app, &[button, label]).await;
        assert_ne!(before[1], 0);

        // Its bricks deleted, then its frame alone, what it held left on the board
        for whole in [true, false] {
            let (frame, inner) = (follower(&app, button).await, follower(&app, label).await);
            let gone = [frame, inner];
            agent_deletes(&app, &gone[..if whole { 2 } else { 1 }]).await;
            assert_eq!(parts(&app).await, Vec::<[i64; 4]>::new());

            // The original changed meanwhile: what the copy had not of its own is caught up
            let fill = if whole { 4 } else { 6 };
            update(&app, label, json!({ "fill": fill })).await;
            let hover = s[usize::from(whole)];
            link(&app, label, json!({ "hover": to(hover) })).await;
            agent_undo(&app).await;

            let inner = follower(&app, label).await;
            assert_eq!(marks(&app, &[button, label]).await, before, "{whole}");
            assert_eq!(stored(&board, inner).fill, fill);
            assert_eq!(
                links(&app, inner).await,
                json!({ "press": s[1], "hover": hover })
            );

            // It follows its original's next change, its own changes kept
            update(
                &app,
                label,
                json!({ "fill": 5, "border": 0, "text": "Order" }),
            )
            .await;
            let now = stored(&board, inner);
            assert_eq!(
                (now.fill, now.border, now.text.as_str()),
                (5, 2, "Pay"),
                "{whole}"
            );
            assert_eq!(part(&app, inner).await["changes"], json!(3));
        }
    });
}

#[test]
fn a_variants_copy_and_one_within_another_are_copies_again_once_undone() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        sent(&app, "PUT", "/v1/agents", json!({ "mode": "write" })).await;
        let (prefab, off, _) = kit(&app).await;
        let (on, on_label) = switch(&app, prefab, off).await;

        // A copy of the On
        let copy = place(&app, prefab, 1000.0, None).await;
        sent(
            &app,
            "POST",
            &format!("/v1/bricks/{}/prefab/variant", copy[&off]),
            json!({ "original": on }),
        )
        .await;
        let (frame, label) = (follower(&app, on).await, follower(&app, on_label).await);
        update(&app, label, json!({ "text": "Mine" })).await;
        let before = marks(&app, &[on, on_label]).await;
        agent_deletes(&app, &[frame, label]).await;
        agent_undo(&app).await;
        assert_eq!(marks(&app, &[on, on_label]).await, before);
        update(&app, on_label, json!({ "fill": 5, "text": "Theirs" })).await;
        let frame = follower(&app, on).await;
        let now = stored(&board, follower(&app, on_label).await);
        assert_eq!((now.fill, now.text.as_str()), (5, "Mine"));
        assert_eq!(part(&app, frame).await["variant"], json!(["On"]));

        // A row holding a copy of the Off, made a prefab, and a copy of that row
        let ids = change(
            &app,
            json!([{ "op": "create", "ref": "r", "brick": frame_of(3000, 900, 600, 500) }]),
        )
        .await;
        let row = id(&ids, "r");
        let inner = place(&app, prefab, 3050.0, Some(row)).await;
        let off_label = *inner.keys().find(|id| **id != off).expect("a label");
        let made = sent(&app, "POST", "/v1/prefabs", json!({ "bricks": [row] })).await;
        let outer = place(&app, id(&made, "prefab"), 4000.0, None).await;
        let nested = outer[&inner[&off_label]];
        update(&app, nested, json!({ "text": "Nested" })).await;
        let sources = [row, inner[&off], inner[&off_label]];
        let before = marks(&app, &sources).await;
        agent_deletes(&app, &[outer[&row], outer[&inner[&off]], nested]).await;
        agent_undo(&app).await;
        assert_eq!(marks(&app, &sources).await, before);

        // The switch's original changed: the row's, then the row's copy's
        update(&app, off_label, json!({ "fill": 6, "text": "Off now" })).await;
        let now = stored(&board, follower(&app, inner[&off_label]).await);
        assert_eq!((now.fill, now.text.as_str()), (6, "Nested"));

        // The one within the row's original deleted, which takes it from the row's copy, then undone:
        // a copy of the switch again, and in the row's copy again
        agent_deletes(&app, &[inner[&off], inner[&off_label]]).await;
        assert_eq!(
            parts(&app).await.len(),
            3,
            "the On's copy, and the row's frame"
        );
        agent_undo(&app).await;
        let (again, label) = (follower(&app, off).await, follower(&app, off_label).await);
        update(&app, off_label, json!({ "fill": 3 })).await;
        assert_eq!(stored(&board, label).fill, 3);
        assert_eq!(stored(&board, follower(&app, label).await).fill, 3);
        assert_eq!(
            part(&app, follower(&app, again).await).await["changes"],
            json!(0)
        );
    });
}

// The prefabs' originals: [frame, prefab] each, and the prefab's own original
async fn originals(app: &Arc<App>, prefab: i64) -> (Vec<[i64; 2]>, Value) {
    let page = read(app, "/v1/pages/1/prefabs").await;
    let originals = serde_json::from_value(page["originals"].clone()).expect("the originals");
    let list = read(app, "/v1/prefabs").await;
    let found = list["prefabs"]
        .as_array()
        .expect("prefabs")
        .iter()
        .find(|one| one["id"] == json!(prefab))
        .map_or(Value::Null, |one| one["original"].clone());

    (originals, found)
}

// The ids of the bricks, by their text: the original's first (the lowest id)
fn by_text(board: &TempBoard, text: &str) -> Vec<i64> {
    let connection = rusqlite::Connection::open(&board.path).expect("the board");
    let mut statement = connection
        .prepare("SELECT id FROM brick WHERE text = ?1 ORDER BY id")
        .expect("a query");
    statement
        .query_map([text], |row| row.get(0))
        .expect("the rows")
        .collect::<Result<_, _>>()
        .expect("the ids")
}

// The original made again, under new ids: the prefab's original again, and its copy following it
async fn followed_again(
    app: &Arc<App>,
    board: &TempBoard,
    prefab: i64,
    copy: &HashMap<i64, i64>,
    (button, label): (i64, i64),
) {
    let frame = by_text(board, "Button")
        .into_iter()
        .find(|id| *id != copy[&button])
        .expect("the original's frame");
    let inner = by_text(board, "Book")
        .into_iter()
        .find(|id| *id != copy[&label])
        .expect("the original's label");
    assert_ne!((frame, inner), (button, label), "made again under new ids");

    let (found, original) = originals(app, prefab).await;
    assert_eq!(found, vec![[frame, prefab]]);
    assert_eq!(original, json!(frame));
    assert_eq!(follower(app, frame).await, copy[&button]);
    assert_eq!(follower(app, inner).await, copy[&label]);

    // Its next change is its copy's
    update(app, inner, json!({ "fill": 6 })).await;
    assert_eq!(stored(board, copy[&label]).fill, 6);
}

#[test]
fn an_original_an_agent_deleted_comes_back_with_its_prefab_and_copies() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        sent(&app, "PUT", "/v1/agents", json!({ "mode": "write" })).await;
        let (prefab, button, label) = kit(&app).await;
        let copy = place(&app, prefab, 1000.0, None).await;
        update(&app, copy[&label], json!({ "text": "Pay" })).await;

        // Alone: its copy left as plain objects meanwhile
        agent_deletes(&app, &[button, label]).await;
        assert_eq!(parts(&app).await, Vec::<[i64; 4]>::new());
        assert_eq!(originals(&app, prefab).await, (vec![], Value::Null));
        agent_undo(&app).await;
        followed_again(&app, &board, prefab, &copy, (button, label)).await;

        // The copy's own change kept, and still marked
        assert_eq!(stored(&board, copy[&label]).text, "Pay");
        assert_eq!(part(&app, copy[&label]).await["changes"], json!(1));
    });
}

#[test]
fn an_original_an_agent_deleted_with_its_copy_comes_back_with_it() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        sent(&app, "PUT", "/v1/agents", json!({ "mode": "write" })).await;
        let (prefab, button, label) = kit(&app).await;
        let copy = place(&app, prefab, 1000.0, None).await;

        // With its copy in the same call: both made again, the copy a copy of the original again
        agent_deletes(&app, &[copy[&button], copy[&label], button, label]).await;
        agent_undo(&app).await;
        let frames = by_text(&board, "Button");
        let labels = by_text(&board, "Book");
        assert_eq!((frames.len(), labels.len()), (2, 2));
        let (found, original) = originals(&app, prefab).await;
        assert_eq!(found.len(), 1, "{found:?}");
        let frame = found[0][0];
        let inner = labels
            .iter()
            .copied()
            .find(|id| stored(&board, *id).parent_id() == Some(frame as u64))
            .expect("the original's label");
        assert_eq!(original, json!(frame));
        let copy_frame = follower(&app, frame).await;
        let copy_label = follower(&app, inner).await;
        assert!(frames.contains(&copy_frame) && labels.contains(&copy_label));
        update(&app, inner, json!({ "fill": 6 })).await;
        assert_eq!(stored(&board, copy_label).fill, 6);
    });
}

#[test]
fn an_original_the_page_deleted_comes_back_with_its_prefab_and_copies() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let (prefab, button, label) = kit(&app).await;
        let s = screens(&app, 1).await;
        link(&app, label, json!({ "press": to(s[0]) })).await;
        let copy = place(&app, prefab, 1000.0, None).await;

        // Deleted as the page deletes a frame and what it holds
        change(
            &app,
            json!([{ "op": "delete", "id": label }, { "op": "delete", "id": button }]),
        )
        .await;
        assert_eq!(parts(&app).await, Vec::<[i64; 4]>::new());

        // Made again as the page's undo makes it: each brick under a reference, taking the links of
        // the one deleted (board-editor.ts, carryPart)
        let again = post(
            &app,
            json!({
                "changes": [
                    { "op": "create", "ref": "f", "brick": frame(0, 0, "Button") },
                    { "op": "create", "ref": "l", "brick": within(20, 20, "Book", json!("f")) },
                ],
                "links": { "f": button, "l": label },
            }),
        )
        .await;
        assert_eq!(links(&app, id(&again, "l")).await, json!({ "press": s[0] }));
        followed_again(&app, &board, prefab, &copy, (button, label)).await;
    });
}

// An agent's change of a link, undone: as it was, on the original and so on its copies; one the person
// changed since is not taken back
#[test]
fn an_agents_change_of_a_link_is_undone() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        sent(&app, "PUT", "/v1/agents", json!({ "mode": "write" })).await;
        let (prefab, _, label) = kit(&app).await;
        let s = screens(&app, 3).await;
        let copy = place(&app, prefab, 1000.0, None).await;
        link(&app, label, json!({ "press": to(s[0]) })).await;
        let edit = async |changes: Value| {
            tool(
                &app,
                "edit_whiteboard",
                json!({ "page": 1, "changes": changes }),
            )
            .await;
        };

        // Changed
        edit(json!([{ "op": "update", "id": label, "link": { "press": to(s[1]) } }])).await;
        assert_eq!(links(&app, copy[&label]).await, json!({ "press": s[1] }));
        agent_undo(&app).await;
        assert_eq!(links(&app, label).await, json!({ "press": s[0] }));
        assert_eq!(links(&app, copy[&label]).await, json!({ "press": s[0] }));

        // Removed
        edit(json!([{ "op": "update", "id": label, "link": { "press": null } }])).await;
        assert_eq!(links(&app, copy[&label]).await, json!({}));
        agent_undo(&app).await;
        assert_eq!(links(&app, label).await, json!({ "press": s[0] }));
        assert_eq!(links(&app, copy[&label]).await, json!({ "press": s[0] }));

        // Set where there was none, on a copy: taken away, and with it the copy's own change
        edit(json!([{ "op": "update", "id": copy[&label], "link": { "hover": to(s[2]) } }])).await;
        assert_eq!(part(&app, copy[&label]).await["changes"], json!(1));
        agent_undo(&app).await;
        assert_eq!(links(&app, copy[&label]).await, json!({ "press": s[0] }));
        assert_eq!(part(&app, copy[&label]).await["changes"], json!(0));

        // Changed by the person since: refused, the person's link kept
        edit(json!([{ "op": "update", "id": label, "link": { "press": to(s[1]) } }])).await;
        link(&app, label, json!({ "press": to(s[2]) })).await;
        let answer = send_json(&app, "POST", "/v1/agents/undo", &json!({})).await;
        assert_eq!(answer.status, StatusCode::CONFLICT, "{}", answer.json());
        assert_eq!(links(&app, label).await, json!({ "press": s[2] }));
    });
}
