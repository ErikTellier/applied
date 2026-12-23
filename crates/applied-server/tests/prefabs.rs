// The prefabs in the server (docs/specs/variables-and-prefabs.md, steps 3 and 4): a prefab made from
// a frame or a selection, copies placed from its template, an original's change carried to every
// copy in the same batch (values, objects added, taken away and reordered), a copy keeping what was
// changed in it field by field (acceptance criterion 3), undone and redone as it was done, the
// inspector's counts and actions (give back, give to the original and its undo, detach), an
// original deleted leaving plain objects, a prefab that would hold itself refused, and variants.

use crate::common;

use std::collections::HashMap;
use std::sync::Arc;

use applied_contracts::brick::MAX_ORDER;
use applied_contracts::change::BrickFields;
use applied_server::changes::read_brick;
use applied_server::http::App;
use axum::http::StatusCode;
use common::{TempBoard, describe, get, plain, send_json, serve};
use serde_json::{Value, json};

const FRAME: u8 = 5;

async fn version(app: &Arc<App>) -> i64 {
    describe(app).await["version"].as_i64().expect("a version")
}

// A batch posted, with the parts it creates; its answer
async fn post(app: &Arc<App>, changes: Value, parts: Value) -> (StatusCode, Value) {
    let version = version(app).await;
    let answer = send_json(
        app,
        "POST",
        &format!("/v1/board/{version}/changes"),
        &json!({ "changes": changes, "parts": parts }),
    )
    .await;

    (answer.status, answer.json())
}

async fn ok(app: &Arc<App>, changes: Value) -> Value {
    let (status, answer) = post(app, changes, json!({})).await;
    assert_eq!(status, StatusCode::OK, "{answer}");
    answer
}

fn frame(x: i64, y: i64, title: &str) -> Value {
    let mut brick = plain(x, y);
    brick["width"] = json!(300);
    brick["height"] = json!(200);
    brick["shape"] = json!(FRAME);
    brick["text"] = json!(title);
    brick["fill"] = json!(1);
    brick["border"] = json!(0);
    brick
}

fn child(x: i64, y: i64, text: &str, parent: &str) -> Value {
    let mut brick = plain(x, y);
    brick["text"] = json!(text);
    brick["parent"] = json!(parent);
    brick
}

// A card: a frame holding a title and a box; the ids of the three
async fn card(app: &Arc<App>) -> (i64, i64, i64) {
    let mut box_ = child(20, 100, "", "f");
    box_["fill"] = json!(2);
    let ids = ok(
        app,
        json!([
            { "op": "create", "ref": "f", "brick": frame(0, 0, "Card") },
            { "op": "create", "ref": "t", "brick": child(20, 20, "Title", "f") },
            { "op": "create", "ref": "b", "brick": box_ },
        ]),
    )
    .await["ids"]
        .clone();
    let id = |key: &str| ids[key].as_i64().expect("an id");

    (id("f"), id("t"), id("b"))
}

async fn make(app: &Arc<App>, bricks: &[i64]) -> (i64, i64) {
    let answer = send_json(app, "POST", "/v1/prefabs", &json!({ "bricks": bricks })).await;
    assert_eq!(answer.status, StatusCode::OK, "{}", answer.json());
    let made = answer.json();

    (
        made["prefab"].as_i64().expect("a prefab"),
        made["original"].as_i64().expect("an original"),
    )
}

// A copy placed as the page places one: its template's bricks created at (x, y), each a part of
// the original's brick it follows; the copy's ids by the original's
async fn place(app: &Arc<App>, prefab: i64, x: f64, y: f64) -> (StatusCode, HashMap<i64, i64>) {
    let template = get(app, &format!("/v1/prefabs/{prefab}/template"), &[]).await;
    assert_eq!(template.status, StatusCode::OK);
    let template = template.json();
    let bricks = template["bricks"].as_array().expect("bricks").clone();
    let root = &bricks[0]["fields"];
    let (dx, dy) = (
        x - root["x"].as_f64().expect("x"),
        y - root["y"].as_f64().expect("y"),
    );
    let mut changes = Vec::new();
    let mut parts = serde_json::Map::new();

    for brick in &bricks {
        let source = brick["source"].as_i64().expect("a source");
        let mut fields = brick["fields"].clone();
        fields["x"] = json!(fields["x"].as_f64().expect("x") + dx);
        fields["y"] = json!(fields["y"].as_f64().expect("y") + dy);

        if let Some(parent) = fields["parent"].as_i64() {
            fields["parent"] = json!(format!("c{parent}"));
        }

        changes.push(json!({ "op": "create", "ref": format!("c{source}"), "brick": fields }));
        parts.insert(format!("c{source}"), json!(source));
    }

    let (status, answer) = post(app, Value::Array(changes), Value::Object(parts)).await;
    let ids = answer["ids"]
        .as_object()
        .map(|ids| {
            ids.iter()
                .map(|(reference, id)| {
                    (
                        reference[1..].parse::<i64>().expect("a source"),
                        id.as_i64().expect("an id"),
                    )
                })
                .collect()
        })
        .unwrap_or_default();

    (status, ids)
}

fn brick(board: &TempBoard, id: i64) -> Option<BrickFields> {
    read_brick(&board.connect(), id).expect("a read")
}

async fn update(app: &Arc<App>, id: i64, fields: Value) {
    ok(app, json!([{ "op": "update", "id": id, "fields": fields }])).await;
}

async fn part(app: &Arc<App>, id: i64) -> Value {
    get(app, &format!("/v1/bricks/{id}/prefab"), &[])
        .await
        .json()
}

#[test]
fn a_kit_made_and_placed_six_times() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let (f, t, b) = card(&app).await;
        let (prefab, original) = make(&app, &[f]).await;
        assert_eq!(original, f, "a frame is its own original");

        let mut copies = Vec::new();

        for k in 0..6 {
            let (status, ids) = place(&app, prefab, 1000.0 + 400.0 * f64::from(k), 0.0).await;
            assert_eq!(status, StatusCode::OK);
            assert_eq!(ids.len(), 3);
            copies.push(ids);
        }

        let listed = get(&app, "/v1/prefabs", &[]).await.json();
        assert_eq!(listed["prefabs"][0]["name"], json!("Card"));
        assert_eq!(listed["prefabs"][0]["copies"], json!(6));

        // Each copy's bricks lie where its frame is, in their frame, unchanged
        let copy = &copies[2];
        let root = brick(&board, copy[&f]).expect("the copy's frame");
        let title = brick(&board, copy[&t]).expect("the copy's title");
        assert_eq!(root.x, 1800.0);
        assert_eq!(title.x, 1820.0);
        assert_eq!(title.parent_id(), Some(copy[&f] as u64));
        assert_eq!(part(&app, copy[&b]).await["changes"], json!(0));
        assert_eq!(part(&app, copy[&b]).await["role"], json!("copy"));
        assert_eq!(part(&app, f).await["role"], json!("original"));

        // The page's links and the card's picture
        let page = get(&app, "/v1/pages/1/prefabs", &[]).await.json();
        assert_eq!(page["parts"].as_array().map(Vec::len), Some(18));
        assert_eq!(page["originals"], json!([[f, prefab]]));
        let picture = get(&app, &format!("/v1/prefabs/{prefab}/picture/1"), &[]).await;
        assert_eq!(picture.status, StatusCode::OK);
        assert_eq!(picture.header("content-type"), Some("image/png"));
    });
}

#[test]
fn a_prefab_is_placed_on_a_board_whose_orders_are_used_up() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let (f, _, _) = card(&app).await;
        let (prefab, _) = make(&app, &[f]).await;
        // A brick at the last order there is: nothing goes over it but by its id
        let mut last = plain(900, 900);
        last["order"] = json!(MAX_ORDER);
        ok(&app, json!([{ "op": "create", "ref": "z", "brick": last }])).await;
        let template = get(&app, &format!("/v1/prefabs/{prefab}/template"), &[])
            .await
            .json();

        // Placed twice: each brick without an order, then at the last one, as a page sends it
        for order in [None, Some(MAX_ORDER)] {
            let mut changes = Vec::new();
            let mut parts = serde_json::Map::new();

            for brick in template["bricks"].as_array().expect("bricks") {
                let source = &brick["source"];
                let mut fields = brick["fields"].clone();
                fields.as_object_mut().expect("fields").remove("order");

                if let Some(order) = order {
                    fields["order"] = json!(order);
                }

                if !fields["parent"].is_null() {
                    fields["parent"] = json!(format!("c{}", fields["parent"]));
                }

                changes
                    .push(json!({ "op": "create", "ref": format!("c{source}"), "brick": fields }));
                parts.insert(format!("c{source}"), source.clone());
            }

            let (status, answer) = post(&app, Value::Array(changes), Value::Object(parts)).await;
            assert_eq!(status, StatusCode::OK, "{answer}");

            for id in answer["ids"].as_object().expect("ids").values() {
                let made = brick(&board, id.as_i64().expect("an id")).expect("a brick");
                assert_eq!(made.order, Some(MAX_ORDER));
            }
        }
    });
}

#[test]
fn a_selection_is_put_in_a_frame_to_be_made_a_prefab() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let ids = ok(
            &app,
            json!([
                { "op": "create", "ref": "a", "brick": plain(0, 0) },
                { "op": "create", "ref": "b", "brick": plain(200, 100) },
            ]),
        )
        .await["ids"]
            .clone();
        let (a, b) = (ids["a"].as_i64().expect("a"), ids["b"].as_i64().expect("b"));
        let (_, original) = make(&app, &[a, b]).await;
        let frame = brick(&board, original).expect("the frame");
        assert_eq!(frame.shape, FRAME);
        assert_eq!(
            (frame.x, frame.y, frame.width, frame.height),
            (0.0, 0.0, 320.0, 160.0)
        );
        assert_eq!(
            brick(&board, a).expect("a").parent_id(),
            Some(original as u64)
        );
    });
}

#[test]
fn each_copy_keeps_its_own_changes_when_its_original_changes() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let (f, t, b) = card(&app).await;
        let (prefab, _) = make(&app, &[f]).await;
        let (_, first) = place(&app, prefab, 1000.0, 0.0).await;
        let (_, second) = place(&app, prefab, 1400.0, 0.0).await;

        // The first copy says its own thing: its title, its box's fill; it is moved and resized
        update(&app, first[&t], json!({ "text": "Pears" })).await;
        update(&app, first[&b], json!({ "fill": 5 })).await;
        update(
            &app,
            first[&f],
            json!({ "x": 1000, "y": 500, "width": 320 }),
        )
        .await;
        let marks = part(&app, first[&t]).await;
        assert_eq!(marks["changes"], json!(3), "{marks}");

        // The original changes every one of those, and more
        update(&app, t, json!({ "text": "Apples", "color": 3 })).await;
        update(&app, b, json!({ "fill": 6, "border": 2 })).await;
        update(&app, f, json!({ "fill": 4, "width": 360 })).await;

        let title = brick(&board, first[&t]).expect("title");
        let box_ = brick(&board, first[&b]).expect("box");
        let root = brick(&board, first[&f]).expect("root");
        assert_eq!(title.text, "Pears", "its text is its own");
        assert_eq!(title.color, 3, "the original's colour comes through");
        assert_eq!(box_.fill, 5, "its fill is its own");
        assert_eq!(box_.border, 2);
        assert_eq!(root.fill, 4);
        assert_eq!(
            (root.x, root.y, root.width),
            (1000.0, 500.0, 320.0),
            "place and size its own"
        );
        assert_eq!(
            (title.x, title.y),
            (1020.0, 520.0),
            "a child follows its copy"
        );

        // The second copy, changed nowhere, is the original again
        let other = brick(&board, second[&t]).expect("title");
        assert_eq!(other.text, "Apples");
        assert_eq!(brick(&board, second[&f]).expect("root").width, 360.0);
    });
}

#[test]
fn an_original_changed_then_undone_and_redone_carries_each_step() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let (f, _, b) = card(&app).await;
        let (prefab, _) = make(&app, &[f]).await;
        let (_, copy) = place(&app, prefab, 1000.0, 0.0).await;

        update(&app, b, json!({ "fill": 6 })).await;
        assert_eq!(brick(&board, copy[&b]).expect("box").fill, 6);
        // The page's undo is a change of the original back
        update(&app, b, json!({ "fill": 2 })).await;
        assert_eq!(brick(&board, copy[&b]).expect("box").fill, 2);
        update(&app, b, json!({ "fill": 6 })).await;
        assert_eq!(brick(&board, copy[&b]).expect("box").fill, 6);
        // Undone, the copy has no change of its own
        assert_eq!(part(&app, copy[&b]).await["changes"], json!(0));
    });
}

#[test]
fn objects_added_taken_away_and_reordered_in_an_original_are_in_its_copies() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let (f, t, b) = card(&app).await;
        let (prefab, _) = make(&app, &[f]).await;
        let (_, copy) = place(&app, prefab, 1000.0, 0.0).await;

        let mut badge = child(200, 20, "New", "");
        badge["parent"] = json!(f);
        let added = ok(
            &app,
            json!([{ "op": "create", "ref": "n", "brick": badge }]),
        )
        .await["ids"]["n"]
            .as_i64()
            .expect("an id");
        let parts = |page: Value| -> Vec<(i64, i64)> {
            page["parts"]
                .as_array()
                .expect("parts")
                .iter()
                .map(|row| {
                    (
                        row[0].as_i64().expect("brick"),
                        row[1].as_i64().expect("source"),
                    )
                })
                .collect()
        };
        let page = get(&app, "/v1/pages/1/prefabs", &[]).await.json();
        let made = parts(page)
            .into_iter()
            .find(|(_, source)| *source == added)
            .expect("the new brick's copy")
            .0;
        let made_brick = brick(&board, made).expect("made");
        assert_eq!((made_brick.x, made_brick.text.as_str()), (1200.0, "New"));
        assert_eq!(made_brick.parent_id(), Some(copy[&f] as u64));

        // Reordered: the title over the box, in the copy too
        let order = |id: i64| brick(&board, id).expect("a brick").order.expect("an order");
        let (title_order, box_order) = (order(t), order(b));
        update(&app, t, json!({ "order": box_order })).await;
        update(&app, b, json!({ "order": title_order })).await;
        assert!(order(copy[&t]) > order(copy[&b]));

        // Taken away
        ok(&app, json!([{ "op": "delete", "id": added }])).await;
        assert!(brick(&board, made).is_none());
    });
}

#[test]
fn a_copy_gives_back_its_values_or_gives_them_to_its_original() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let (f, _, b) = card(&app).await;
        let (prefab, _) = make(&app, &[f]).await;
        let (_, first) = place(&app, prefab, 1000.0, 0.0).await;
        let (_, second) = place(&app, prefab, 1400.0, 0.0).await;

        // A red border: one change, and what gives it back
        update(&app, first[&b], json!({ "strokeColor": 4, "border": 2 })).await;
        let marks = part(&app, first[&b]).await;
        assert_eq!(marks["changes"], json!(2), "{marks}");
        let back = marks["changed"][0]["back"]["border"].clone();
        update(&app, first[&b], back).await;
        assert_eq!(part(&app, first[&b]).await["changes"], json!(1));

        // Given to the original: it and the other copy take it, the copy follows it again
        let pushed = send_json(
            &app,
            "POST",
            &format!("/v1/bricks/{}/prefab/push", first[&f]),
            &json!({}),
        )
        .await;
        assert_eq!(pushed.status, StatusCode::OK, "{}", pushed.json());
        assert_eq!(brick(&board, b).expect("box").stroke_color, Some(4));
        assert_eq!(
            brick(&board, second[&b]).expect("box").stroke_color,
            Some(4)
        );
        assert_eq!(part(&app, first[&b]).await["changes"], json!(0));

        // Undone: the original as it was, the copy keeping its change
        let undo = pushed.json();
        let restored = send_json(&app, "POST", "/v1/prefabs/restore", &undo).await;
        assert_eq!(restored.status, StatusCode::OK, "{}", restored.json());
        assert_eq!(brick(&board, b).expect("box").stroke_color, None);
        assert_eq!(brick(&board, second[&b]).expect("box").stroke_color, None);
        assert_eq!(brick(&board, first[&b]).expect("box").stroke_color, Some(4));

        // Detached: ordinary objects, and back
        let detached = send_json(
            &app,
            "POST",
            &format!("/v1/bricks/{}/prefab/detach", second[&b]),
            &json!({}),
        )
        .await
        .json();
        assert_eq!(part(&app, second[&b]).await["role"], json!("none"));
        update(&app, b, json!({ "fill": 7 })).await;
        assert_eq!(brick(&board, second[&b]).expect("box").fill, 2);
        send_json(&app, "POST", "/v1/prefabs/restore", &detached).await;
        assert_eq!(part(&app, second[&b]).await["role"], json!("copy"));
    });
}

#[test]
fn an_original_deleted_leaves_its_copies_as_ordinary_objects() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let (f, t, b) = card(&app).await;
        let (prefab, _) = make(&app, &[f]).await;
        let (_, copy) = place(&app, prefab, 1000.0, 0.0).await;

        ok(
            &app,
            json!([
                { "op": "delete", "id": t },
                { "op": "delete", "id": b },
                { "op": "delete", "id": f },
            ]),
        )
        .await;
        assert!(brick(&board, copy[&t]).is_some(), "the copy stays");
        assert_eq!(part(&app, copy[&t]).await["role"], json!("none"));
        let listed = get(&app, "/v1/prefabs", &[]).await.json();
        assert_eq!(listed["prefabs"], json!([]));
    });
}

#[test]
fn a_prefab_that_would_hold_itself_is_refused() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let (f, _, _) = card(&app).await;
        let (prefab, _) = make(&app, &[f]).await;
        let (_, copy) = place(&app, prefab, 1000.0, 0.0).await;

        // A copy moved into its own original
        let version = version(&app).await;
        let answer = send_json(
            &app,
            "POST",
            &format!("/v1/board/{version}/changes"),
            &json!({ "changes": [{ "op": "update", "id": copy[&f], "fields": { "parent": f } }] }),
        )
        .await;
        assert_eq!(answer.status, StatusCode::BAD_REQUEST);
        assert!(
            answer.json()["message"]
                .as_str()
                .is_some_and(|message| message.contains("itself"))
        );

        // A prefab in another is fine: the copy of a card in a new frame made a prefab
        let (outer, _) = make(&app, &[copy[&f]]).await;
        assert!(outer > prefab);
    });
}

#[test]
fn a_prefab_within_a_prefab_carries_on_to_the_outer_copies() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let (f, t, _) = card(&app).await;
        let (card_prefab, _) = make(&app, &[f]).await;
        // A list: a frame holding a copy of the card
        let list = ok(
            &app,
            json!([{ "op": "create", "ref": "l", "brick": frame(2000, 0, "List") }]),
        )
        .await["ids"]["l"]
            .as_i64()
            .expect("the list");
        update(&app, list, json!({ "width": 500, "height": 400 })).await;
        let (_, inner) = place(&app, card_prefab, 2050.0, 50.0).await;
        update(&app, inner[&f], json!({ "parent": list })).await;
        let (list_prefab, _) = make(&app, &[list]).await;
        let (_, outer) = place(&app, list_prefab, 4000.0, 0.0).await;
        assert_eq!(outer.len(), 4, "the list and its card's three");

        // The card's original changed: the card in the list, then the list's copy
        update(&app, t, json!({ "color": 5 })).await;
        assert_eq!(brick(&board, inner[&t]).expect("inner").color, 5);
        assert_eq!(brick(&board, outer[&inner[&t]]).expect("outer").color, 5);
    });
}

#[test]
fn a_copy_chooses_its_variant_and_keeps_its_named_changes() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let (f, t, b) = card(&app).await;
        update(&app, t, json!({ "name": "Label" })).await;
        let (prefab, _) = make(&app, &[f]).await;
        let added = send_json(
            &app,
            "POST",
            &format!("/v1/prefabs/{prefab}/variants"),
            &json!({ "from": f }),
        )
        .await;
        assert_eq!(added.status, StatusCode::OK, "{}", added.json());
        let quiet = added.json()["original"].as_i64().expect("a variant");
        let set = send_json(
            &app,
            "PATCH",
            &format!("/v1/prefabs/{prefab}"),
            &json!({ "properties": ["Kind"], "values": { f.to_string(): ["Primary"], quiet.to_string(): ["Quiet"] } }),
        )
        .await;
        assert_eq!(set.status, StatusCode::OK, "{}", set.json());
        assert_eq!(set.json()["variants"][1]["values"], json!(["Quiet"]));

        // The quiet variant drawn otherwise
        let quiet_tree = get(
            &app,
            &format!("/v1/prefabs/{prefab}/template?variant={quiet}"),
            &[],
        )
        .await
        .json();
        let quiet_box = quiet_tree["bricks"][2]["source"].as_i64().expect("its box");
        update(&app, quiet_box, json!({ "fill": 7 })).await;
        assert_ne!(quiet_box, b);

        let (_, copy) = place(&app, prefab, 1000.0, 1000.0).await;
        update(&app, copy[&t], json!({ "text": "Buy" })).await;
        let switched = send_json(
            &app,
            "POST",
            &format!("/v1/bricks/{}/prefab/variant", copy[&f]),
            &json!({ "original": quiet }),
        )
        .await;
        assert_eq!(switched.status, StatusCode::OK, "{}", switched.json());
        assert_eq!(brick(&board, copy[&t]).expect("label").text, "Buy");
        assert_eq!(brick(&board, copy[&b]).expect("box").fill, 7);
        assert_eq!(part(&app, copy[&f]).await["variant"], json!(["Quiet"]));
    });
}

// A copy placed of a card's first variant, and a second one with a block the copy has not: the copy's frame, the second
// variant and its block
async fn copy_without_a_block(app: &Arc<App>, board: &TempBoard) -> (i64, i64, i64) {
    let (f, _, _) = card(app).await;
    let (prefab, _) = make(app, &[f]).await;
    let added = send_json(
        app,
        "POST",
        &format!("/v1/prefabs/{prefab}/variants"),
        &json!({ "from": f }),
    )
    .await;
    let quiet = added.json()["original"].as_i64().expect("a variant");
    let (_, copy) = place(app, prefab, 1000.0, 1000.0).await;
    let at = brick(board, quiet).expect("the variant");
    let mut sum = plain(at.x as i64 + 20, at.y as i64 + 60);
    sum["parent"] = json!(quiet);
    let made = ok(app, json!([{ "op": "create", "ref": "s", "brick": sum }])).await;
    let sum = made["ids"]["s"].as_i64().expect("an id");
    let set = send_json(
        app,
        "POST",
        "/v1/blocks",
        &json!({ "blocks": [{ "brick": sum, "input": "= 2 + 3" }] }),
    )
    .await;
    assert_eq!(set.status, StatusCode::OK, "{}", set.json());

    (copy[&f], quiet, sum)
}

fn blocks(board: &TempBoard) -> i64 {
    board
        .connect()
        .query_row("SELECT count(*) FROM brick_formula", [], |row| row.get(0))
        .expect("a count")
}

// It waited for the next batch written on the same thread
#[test]
fn a_block_gained_with_a_variant_calculates_at_once() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let (copy, quiet, sum) = copy_without_a_block(&app, &board).await;
        let switched = send_json(
            &app,
            "POST",
            &format!("/v1/bricks/{copy}/prefab/variant"),
            &json!({ "original": quiet }),
        )
        .await;
        assert_eq!(switched.status, StatusCode::OK, "{}", switched.json());
        let gained: i64 = board
            .connect()
            .query_row(
                "SELECT count(*) FROM brick_formula JOIN prefab_part ON prefab_part.brick = brick_formula.brick
                 WHERE prefab_part.source = ?1",
                [sum],
                |row| row.get(0),
            )
            .expect("a count");
        assert_eq!(gained, 1);
    });
}

// Play shows a variant without writing it: the brick drawn next took the id the copy had there, and its formula
#[test]
fn a_brick_drawn_after_play_showed_a_variant_has_no_formula() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let (copy, quiet, _) = copy_without_a_block(&app, &board).await;
        let uri = format!("/v1/play/variants?switches={copy}:{quiet}");

        // Several times: the batch is not always written on the thread that looked
        for k in 0..20 {
            assert_eq!(get(&app, &uri, &[]).await.status, StatusCode::OK);
            ok(
                &app,
                json!([{ "op": "create", "ref": "n", "brick": plain(5000 + 300 * k, 5000) }]),
            )
            .await;
            assert_eq!(blocks(&board), 1, "{k}");
        }
    });
}
