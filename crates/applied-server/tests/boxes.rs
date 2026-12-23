// Boxes as a person uses them (docs/specs/formulas-for-people.md, step 2): one whose text is a number read by a
// formula, boxes without a title and two with the same, a frame and a section taken whole, what an arrow
// brings, units that never stop a formula, and numbers written with the PC's comma.

use crate::common;

use std::sync::Arc;

use applied_contracts::rich_text::{parse_lines, untoned};
use applied_formulas::lex::{BRICK_PIECE, piece};
use applied_server::http::App;
use axum::http::StatusCode;
use common::{TempBoard, describe, plain, request, send_json, serve};
use serde_json::{Value, json};

// A batch of changes, with the bricks copied or made again in `links`; its ids by reference
async fn change(app: &Arc<App>, changes: Value, links: Value) -> Value {
    let version = describe(app).await["version"].to_string();
    let saved = send_json(
        app,
        "POST",
        &format!("/v1/board/{version}/changes"),
        &json!({ "changes": changes, "links": links }),
    )
    .await;
    assert_eq!(saved.status, StatusCode::OK, "{:?}", saved.json());
    saved.json()["ids"].clone()
}

// Empty blocks made, one under the other: their ids
async fn bricks(app: &Arc<App>, count: i64) -> Vec<i64> {
    let changes: Vec<Value> = (0..count)
        .map(|at| {
            let mut brick = plain(0, at * 200);
            brick["fill"] = json!(0);
            brick["text"] = json!("");
            json!({ "op": "create", "ref": format!("b{at}"), "brick": brick })
        })
        .collect();
    let ids = change(app, json!(changes), json!({})).await;

    (0..count)
        .map(|at| ids[format!("b{at}")].as_i64().expect("an id"))
        .collect()
}

async fn set(app: &Arc<App>, blocks: Value) -> Value {
    let answer = send_json(app, "POST", "/v1/blocks", &json!({ "blocks": blocks })).await;
    assert_eq!(answer.status, StatusCode::OK, "{:?}", answer.json());
    answer.json()
}

async fn variables(app: &Arc<App>) -> Value {
    request(app, "GET", "/v1/variables", &[], Vec::new())
        .await
        .json()
}

fn line<'a>(answer: &'a Value, name: &str) -> &'a Value {
    answer["variables"]
        .as_array()
        .expect("variables")
        .iter()
        .find(|variable| variable["line"] == json!(name))
        .unwrap_or_else(|| panic!("no line {name}"))
}

// A brick's text as it reads, and its fill
fn shown(board: &TempBoard, brick: i64) -> (Vec<String>, i64) {
    board
        .connect()
        .query_row(
            "SELECT text, fill FROM brick WHERE id = ?1",
            [brick],
            |row| {
                let text: String = row.get(0)?;
                let lines = parse_lines(&text)
                    .iter()
                    .map(|line| untoned(&line.text).to_string())
                    .collect();
                Ok((lines, row.get(1)?))
            },
        )
        .expect("the brick")
}

// Boxes made with their texts: their ids
async fn boxes(app: &Arc<App>, texts: &[&str]) -> Vec<i64> {
    let ids = bricks(app, texts.len() as i64).await;
    let changes: Vec<Value> = ids
        .iter()
        .zip(texts)
        .map(|(id, text)| json!({ "op": "update", "id": id, "fields": { "text": text } }))
        .collect();
    change(app, json!(changes), json!({})).await;
    ids
}

// A box's text changed as a person does
async fn write(app: &Arc<App>, brick: i64, text: &str) {
    change(
        app,
        json!([{ "op": "update", "id": brick, "fields": { "text": text } }]),
        json!({}),
    )
    .await;
}

// The piece of a box nothing read yet, as the front writes it
fn box_piece(brick: i64, text: &str) -> String {
    let piece = piece(brick, text);
    let first = piece.chars().next().expect("a sign").len_utf8();
    format!("{BRICK_PIECE}{}", &piece[first..])
}

async fn trial(app: &Arc<App>, lines: Value) -> Value {
    let answer = send_json(
        app,
        "POST",
        "/v1/variables/trial",
        &json!({ "lines": lines }),
    )
    .await;
    assert_eq!(answer.status, StatusCode::OK, "{:?}", answer.json());
    answer.json()
}

#[test]
fn a_box_whose_text_is_a_number_is_read_and_looks_the_same() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let ids = boxes(&app, &["12 mm", "Height = 3", "", "not one"]).await;
        let read = set(
            &app,
            json!([{ "brick": ids[0], "read": true }, { "brick": ids[1], "read": true }]),
        )
        .await;
        assert_eq!(shown(&board, ids[0]), (vec!["12 mm".into()], 0));
        assert_eq!(line(&read, "Height")["input"], "3");

        let formula = format!("= {} * Height", box_piece(ids[0], "12 mm"));
        let tried = trial(
            &app,
            json!([{ "id": -5, "home": 1, "brick": ids[2], "input": formula }]),
        )
        .await;
        assert_eq!(tried["results"]["-5"]["text"], "36 mm");
        // In another unit as it is typed beside it, then in the natural one again
        for (unit, text) in [(json!("cm"), "3.6 cm"), (json!(null), "36 mm")] {
            let tried = trial(
                &app,
                json!([{ "id": -5, "home": 1, "input": formula, "unit": unit }]),
            )
            .await;
            assert_eq!(tried["results"]["-5"]["text"], text);
        }
        let answer = set(&app, json!([{ "brick": ids[2], "input": formula }])).await;
        assert_eq!(shown(&board, ids[2]).0, ["= 12 mm * Height", "36 mm"]);

        // What its field shows keeps which box it is, and is read back the same
        let block = answer["variables"]
            .as_array()
            .expect("variables")
            .iter()
            .find(|variable| variable["blocks"][0]["brick"] == json!(ids[2]))
            .expect("the block")
            .clone();
        let typed = block["typed"].as_str().expect("its field").to_owned();
        let same = set(&app, json!([{ "brick": ids[2], "input": typed }])).await;
        assert_eq!(
            same["after"][0]["state"]["variable"]["stored"],
            read_of(&same)
        );

        // Its text changed, then no number any more, then one again: the block follows
        write(&app, ids[0], "20 mm").await;
        assert_eq!(shown(&board, ids[2]).0, ["= 20 mm * Height", "60 mm"]);
        write(&app, ids[0], "wide").await;
        assert!(
            shown(&board, ids[2]).0[1].starts_with("Waits for"),
            "{:?}",
            shown(&board, ids[2])
        );
        write(&app, ids[0], "Width = 2 cm").await;
        assert_eq!(shown(&board, ids[2]).0, ["= Width * Height", "6 cm"]);

        // A slider writes its own text, and an undo gives it back
        let slid = set(&app, json!([{ "brick": ids[0], "input": "2,5 cm" }])).await;
        assert_eq!(shown(&board, ids[0]).0, ["Width = 2,5 cm"]);
        assert_eq!(shown(&board, ids[2]).0[1], "7.5 cm");
        set(&app, slid["before"].clone()).await;
        assert_eq!(shown(&board, ids[0]).0, ["Width = 2 cm"]);
        assert_eq!(shown(&board, ids[2]).0[1], "6 cm");

        // Deleted and given back, it is the same box
        change(&app, json!([{ "op": "delete", "id": ids[0] }]), json!({})).await;
        assert!(shown(&board, ids[2]).0[1].contains("Width was deleted"));

        let refused = send_json(
            &app,
            "POST",
            "/v1/blocks",
            &json!({ "blocks": [{ "brick": ids[3], "read": true }] }),
        )
        .await;
        assert_eq!(refused.status, StatusCode::BAD_REQUEST);
    });
}

// The formula the states say, whose own ids are what is compared
fn read_of(answer: &Value) -> Value {
    answer["before"][0]["state"]["variable"]["stored"].clone()
}

#[test]
fn a_title_is_optional_and_two_boxes_may_have_the_same() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let ids = bricks(&app, 4).await;
        set(
            &app,
            json!([
                { "brick": ids[0], "name": "Width", "input": "2" },
                { "brick": ids[1], "name": "Width", "input": "30" },
                { "brick": ids[2], "input": "4" },
            ]),
        )
        .await;
        assert_eq!(shown(&board, ids[1]).0, ["Width", "30"]);
        assert_eq!(shown(&board, ids[2]).0, ["4"]);

        let answer = variables(&app).await;
        let second = line(&answer, "Width 2")["id"].as_i64().expect("an id");
        assert_eq!(line(&answer, "Width 2")["title"], "Width");
        let formula = format!("= Width + {}", piece(second, "Width"));
        set(&app, json!([{ "brick": ids[3], "input": formula }])).await;
        assert_eq!(shown(&board, ids[3]).0, ["= Width + Width", "32"]);

        // Given a title, then left without one
        set(&app, json!([{ "brick": ids[3], "name": "Total" }])).await;
        assert_eq!(shown(&board, ids[3]).0[0], "Total");
        set(&app, json!([{ "brick": ids[3], "name": "" }])).await;
        assert_eq!(shown(&board, ids[3]).0, ["= Width + Width", "32"]);
    });
}

#[test]
fn a_frame_and_a_section_stand_for_their_values() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let mut ids = boxes(&app, &["", "10 kg", "text", "2,5", ""]).await;
        let mut frame = plain(0, 2000);
        frame["shape"] = json!(5);
        frame["text"] = json!("Costs");
        let made = change(
            &app,
            json!([{ "op": "create", "ref": "frame", "brick": frame }]),
            json!({}),
        )
        .await;
        ids[0] = made["frame"].as_i64().expect("an id");
        change(
            &app,
            json!([
                { "op": "update", "id": ids[1], "fields": { "parent": ids[0] } },
                { "op": "update", "id": ids[2], "fields": { "parent": ids[0] } },
            ]),
            json!({}),
        )
        .await;
        set(&app, json!([{ "brick": ids[4], "input": "= sum(costs)" }])).await;
        assert_eq!(shown(&board, ids[4]).0, ["= sum(Costs)", "10 kg"]);

        // Added later, changed there, taken out
        let parent = async |parent: Value| {
            change(
                &app,
                json!([{ "op": "update", "id": ids[3], "fields": { "parent": parent } }]),
                json!({}),
            )
            .await
        };
        parent(json!(ids[0])).await;
        assert_eq!(shown(&board, ids[4]).0[1], "12.5 kg");
        write(&app, ids[3], "5").await;
        assert_eq!(shown(&board, ids[4]).0[1], "15 kg");
        parent(Value::Null).await;
        assert_eq!(shown(&board, ids[4]).0[1], "10 kg");

        let tried = trial(
            &app,
            json!([{ "id": -1, "home": 1, "input": "= max(Costs; 3)" }]),
        )
        .await;
        assert_eq!(tried["results"]["-1"]["text"], "10 kg");
    });
}

#[test]
fn an_arrow_brings_the_value_of_its_box() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let ids = boxes(&app, &["12", "3", ""]).await;
        let arrow = |from: i64, to: i64| {
            json!({ "op": "create", "kind": "arrow", "ref": format!("a{from}"), "arrow": {
                "start": { "brick": from, "side": 1, "at": 0.5, "x": 120, "y": 30 },
                "end": { "brick": to, "side": 3, "at": 0.5, "x": 400, "y": 30 },
                "width": 1, "dashed": false, "startHead": 0, "endHead": 1, "bends": [] } })
        };
        change(
            &app,
            json!([arrow(ids[0], ids[2]), arrow(ids[1], ids[2])]),
            json!({}),
        )
        .await;
        let tried = trial(
            &app,
            json!([{ "id": -1, "home": 1, "brick": ids[2], "input": "= arriving * 2" }]),
        )
        .await;
        assert_eq!(tried["results"]["-1"]["text"], "30");
        set(&app, json!([{ "brick": ids[2], "input": "= arriving" }])).await;
        assert_eq!(shown(&board, ids[2]).0[1], "15");
        let told = async || {
            // The board's description first: it reads the lines kept, their results with them
            let described = describe(&app).await["variables"][0]["result"]["text"].clone();
            let listed = variables(&app).await["variables"][0]["result"]["text"].clone();
            assert_eq!(described, listed);
            listed
        };
        assert_eq!(told().await, "15");
        write(&app, ids[1], "8").await;
        assert_eq!(shown(&board, ids[2]).0[1], "20");
        // The page is told the same as the block shows
        assert_eq!(told().await, "20");
    });
}

#[test]
fn a_unit_that_does_not_go_is_let_go_on_purpose_and_numbers_take_a_comma() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let ids = bricks(&app, 2).await;
        let answer = set(
            &app,
            json!([
                { "brick": ids[0], "name": "A", "input": "= 12 V - 2.5 Ω" },
                { "brick": ids[1], "name": "Q", "input": "= (8 m)^(2/3)" },
            ]),
        )
        .await;
        assert_eq!(line(&answer, "A")["result"]["units"], json!(true));
        assert_eq!(line(&answer, "Q")["result"]["loose"], json!(true));

        let answer = set(
            &app,
            json!([{ "brick": ids[0], "loose": true }, { "brick": ids[1], "unit": "m³/s" }]),
        )
        .await;
        assert_eq!(line(&answer, "A")["result"]["text"], "9.5");
        assert_eq!(shown(&board, ids[1]).0[1], "4 m³/s");

        let comma = send_json(&app, "POST", "/v1/numbers", &json!({ "comma": true })).await;
        assert_eq!(comma.status, StatusCode::OK);
        assert_eq!(shown(&board, ids[0]).0, ["A = 12 V - 2,5 Ω", "9,5"]);
        assert_eq!(line(&variables(&app).await, "A")["result"]["text"], "9.5");
    });
}

#[test]
fn a_value_goes_to_a_variables_page_and_back_with_what_reads_it() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let ids = boxes(&app, &["E = 70 GPa", "3", "", "", ""]).await;
        set(&app, json!([{ "brick": ids[0], "read": true }])).await;
        set(&app, json!([{ "brick": ids[2], "input": "Twice = E * 2" }])).await;
        assert_eq!(shown(&board, ids[2]).0[2], "140 GPa");

        // Its page is made with it when the project has none, and the box goes on showing it
        let moved = set(&app, json!([{ "brick": ids[0], "constant": null }])).await;
        let kept = line(&moved, "E").clone();
        assert_eq!(kept["name"], "Constants/E");
        assert_ne!(kept["home"], json!(1));
        assert_eq!(shown(&board, ids[0]).0, ["E", "70 GPa"]);
        assert_eq!(shown(&board, ids[2]).0[2], "140 GPa");
        // Deleted, the box takes nothing with it
        change(&app, json!([{ "op": "delete", "id": ids[0] }]), json!({})).await;
        assert_eq!(shown(&board, ids[2]).0[2], "140 GPa");

        // On the whiteboard again, the box's own, and back to its page by an undo
        let taken = set(&app, json!([{ "brick": ids[3], "take": kept["id"] }])).await;
        assert_eq!(line(&taken, "E")["home"], json!(1));
        assert_eq!(shown(&board, ids[3]).0, ["E", "70 GPa"]);
        let back = set(&app, taken["before"].clone()).await;
        assert_eq!(line(&back, "E")["name"], "Constants/E");
        assert_eq!(line(&back, "E")["home"], kept["home"]);
        assert_eq!(shown(&board, ids[3]).0, [""]);
        let again = set(&app, taken["after"].clone()).await;
        assert_eq!(line(&again, "E")["home"], json!(1));
        assert_eq!(shown(&board, ids[2]).0[2], "140 GPa");

        // One without a title has no name to be read by
        let refused = send_json(
            &app,
            "POST",
            "/v1/blocks",
            &json!({ "blocks": [{ "brick": ids[1], "constant": null }] }),
        )
        .await;
        assert_eq!(refused.status, StatusCode::BAD_REQUEST);
        assert!(refused.json().to_string().contains("title first"));
    });
}

#[test]
fn a_constant_made_is_undone_whole() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let ids = boxes(&app, &["g = 9.81 m/s²"]).await;
        let moved = set(&app, json!([{ "brick": ids[0], "constant": null }])).await;
        let back = set(&app, moved["before"].clone()).await;
        assert_eq!(line(&back, "g")["home"], json!(1));
        assert_eq!(shown(&board, ids[0]).0, ["g = 9.81 m/s²"]);
        // Its own text is its value again
        write(&app, ids[0], "g = 10 m/s²").await;
        assert_eq!(line(&variables(&app).await, "g")["input"], "10 m/s²");
    });
}

// docs/specs/plots-and-algebra.md, item 23: values(Frame) is the list of the numbers of the blocks it holds,
// in their order on the board, top to bottom, and it follows them
#[test]
fn values_of_a_frame_are_its_blocks_in_their_order_on_the_board() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let mut ids = boxes(&app, &["", "3 s", "1 s", "2 s", ""]).await;
        let mut frame = plain(0, 2000);
        frame["shape"] = json!(5);
        frame["text"] = json!("Laps");
        let made = change(
            &app,
            json!([{ "op": "create", "ref": "frame", "brick": frame }]),
            json!({}),
        )
        .await;
        ids[0] = made["frame"].as_i64().expect("an id");
        change(
            &app,
            json!([
                { "op": "update", "id": ids[1], "fields": { "parent": ids[0], "y": 1000 } },
                { "op": "update", "id": ids[2], "fields": { "parent": ids[0] } },
                { "op": "update", "id": ids[3], "fields": { "parent": ids[0] } },
            ]),
            json!({}),
        )
        .await;

        let tried = trial(
            &app,
            json!([
                { "id": -1, "home": 1, "input": "= values(Laps)" },
                { "id": -2, "home": 1, "input": "= mean([values(Laps)])" },
            ]),
        )
        .await;
        let list = &tried["results"]["-1"]["list"];
        assert_eq!(list["count"], 3, "{tried}");
        assert_eq!(list["values"], json!([1.0, 2.0, 3.0]), "{tried}");
        assert_eq!(tried["results"]["-2"]["text"], "2 s", "{tried}");

        // It follows the blocks: one more
        set(
            &app,
            json!([{ "brick": ids[4], "input": "= sum(values(Laps))" }]),
        )
        .await;
        assert_eq!(shown(&board, ids[4]).0[1], "6 s");
    });
}
