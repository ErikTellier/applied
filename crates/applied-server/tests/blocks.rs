// The blocks that calculate through the HTTP API (docs/specs/formulas.md, step 3): a block made to
// calculate, what its text shows, its line deleted, given back and copied with it, a value shown from
// elsewhere, an object watched by a test, and a width drawn at its page's scale.

use crate::common;

use std::sync::Arc;

use applied_contracts::rich_text::{
    LINE_NAME, LINE_PLOT, LINE_RESULT, LINE_SET, parse_lines, untoned,
};
use applied_contracts::surface::read_surface;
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

#[test]
fn a_block_shows_its_name_its_formula_and_its_result() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let ids = bricks(&app, 3).await;
        set(
            &app,
            json!([{ "brick": ids[0], "name": "Circuits", "input": "= 180 per min" }]),
        )
        .await;
        let answer = set(
            &app,
            json!([{ "brick": ids[1], "input": "= Circuits * 3" }]),
        )
        .await;

        // A value given shows its name and its value, in the colour of what can be changed
        assert_eq!(
            shown(&board, ids[0]),
            (vec!["Circuits".into(), "180 /min".into()], 4)
        );
        // A formula has no title until one is typed
        assert_eq!(shown(&board, ids[1]).0, ["= Circuits * 3", "540 /min"]);
        let made = line(&answer, "Block 1");
        assert_eq!(made["home"], json!(1));
        assert_eq!(made["section"], Value::Null);
        assert_eq!(
            made["blocks"],
            json!([{ "brick": ids[1], "shown": 7, "own": true, "plain": false }])
        );

        // Renamed, and the value it reads changed: both blocks follow
        set(&app, json!([{ "brick": ids[1], "name": "Cables" }])).await;
        set(&app, json!([{ "brick": ids[0], "input": "200 /min" }])).await;
        assert_eq!(
            shown(&board, ids[1]).0,
            ["Cables", "= Circuits * 3", "600 /min"]
        );

        // Its parts hidden, an error still said
        set(&app, json!([{ "brick": ids[1], "shown": 4 }])).await;
        assert_eq!(shown(&board, ids[1]).0, ["600 /min"]);
        set(
            &app,
            json!([{ "brick": ids[1], "input": "= Circuits * Nothing" }]),
        )
        .await;
        assert!(
            shown(&board, ids[1]).0[0].contains("Nothing"),
            "{:?}",
            shown(&board, ids[1])
        );

        // A test, green then red with its word
        set(
            &app,
            json!([{ "brick": ids[2], "name": "Enough", "input": "= Circuits > 100 per min" }]),
        )
        .await;
        let (lines, fill) = shown(&board, ids[2]);
        assert_eq!((lines.last().map(String::as_str), fill), (Some("True"), 3));
        set(&app, json!([{ "brick": ids[0], "input": "90 /min" }])).await;
        let (lines, fill) = shown(&board, ids[2]);
        assert_eq!((lines.last().map(String::as_str), fill), (Some("False"), 6));
    });
}

#[test]
fn a_block_set_is_undone_and_done_again_by_its_states() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let ids = bricks(&app, 1).await;
        let made = set(
            &app,
            json!([{ "brick": ids[0], "name": "A", "input": "= 2 * 3" }]),
        )
        .await;
        let line_id = made["created"][0]["line"].clone();
        set(&app, made["before"].clone()).await;
        assert_eq!(shown(&board, ids[0]), (vec![String::new()], 0));
        assert_eq!(variables(&app).await["variables"], json!([]));

        let again = set(&app, made["after"].clone()).await;
        assert_eq!(shown(&board, ids[0]).0, ["A = 2 * 3", "6"]);
        assert_eq!(line(&again, "A")["id"], line_id);

        let changed = set(&app, json!([{ "brick": ids[0], "input": "7 mm" }])).await;
        assert_eq!(shown(&board, ids[0]).0, ["A", "7 mm"]);
        set(&app, changed["before"].clone()).await;
        assert_eq!(shown(&board, ids[0]).0, ["A = 2 * 3", "6"]);
    });
}

#[test]
fn a_block_deleted_takes_its_line_and_an_undo_gives_it_back() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let ids = bricks(&app, 2).await;
        set(
            &app,
            json!([
                { "brick": ids[0], "name": "Cables", "input": "= 5 * 2" },
            ]),
        )
        .await;
        set(
            &app,
            json!([{ "brick": ids[1], "name": "Plates", "input": "= Cables + 1" }]),
        )
        .await;
        let cables = line(&variables(&app).await, "Cables")["id"].clone();
        change(&app, json!([{ "op": "delete", "id": ids[0] }]), json!({})).await;
        assert!(
            shown(&board, ids[1])
                .0
                .iter()
                .any(|line| line.contains("Cables was deleted")),
            "{:?}",
            shown(&board, ids[1])
        );

        // The undo makes the brick again, from the one deleted
        let ids_again = change(
            &app,
            json!([{ "op": "create", "ref": "again", "brick": plain(0, 0) }]),
            json!({ "again": ids[0] }),
        )
        .await;
        let again = ids_again["again"].as_i64().expect("an id");
        assert_eq!(line(&variables(&app).await, "Cables")["id"], cables);
        assert_eq!(shown(&board, again).0, ["Cables", "= 5 * 2", "10"]);
        assert_eq!(shown(&board, ids[1]).0, ["Plates", "= Cables + 1", "11"]);
    });
}

#[test]
fn blocks_copied_together_read_one_another() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let ids = bricks(&app, 2).await;
        set(
            &app,
            json!([
                { "brick": ids[0], "name": "Circuits", "input": "180 /min" },
                { "brick": ids[1], "name": "Cables", "input": "= Circuits * 3" },
            ]),
        )
        .await;
        let made = change(
            &app,
            json!([
                { "op": "create", "ref": "a", "brick": plain(400, 0) },
                { "op": "create", "ref": "b", "brick": plain(400, 200) },
            ]),
            json!({ "a": ids[0], "b": ids[1] }),
        )
        .await;
        let copy = made["b"].as_i64().expect("an id");
        assert_eq!(
            shown(&board, copy).0,
            ["Cables 2", "= Circuits 2 * 3", "540 /min"]
        );

        // Each its own: the copy's value changed changes the copy alone
        set(&app, json!([{ "brick": made["a"], "input": "10 /min" }])).await;
        assert_eq!(shown(&board, copy).0[2], "30 /min");
        assert_eq!(shown(&board, ids[1]).0[2], "540 /min");

        // One copied alone reads what its original reads
        let alone = change(
            &app,
            json!([{ "op": "create", "ref": "c", "brick": plain(800, 0) }]),
            json!({ "c": ids[1] }),
        )
        .await;
        assert_eq!(
            shown(&board, alone["c"].as_i64().expect("an id")).0,
            ["Cables 3", "= Circuits * 3", "540 /min"]
        );
    });
}

#[test]
fn a_value_is_shown_from_elsewhere_and_moved_there() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let page = send_json(
            &app,
            "POST",
            "/v1/pages",
            &json!({ "section": 1, "title": "Frame", "kind": "variables" }),
        )
        .await
        .json()["id"]
            .clone();
        let made = send_json(
            &app,
            "POST",
            "/v1/variables",
            &json!({ "variables": [{ "home": page, "name": "Arm/L", "input": "220 mm" }] }),
        )
        .await
        .json();
        let length = line(&made, "L")["id"].clone();
        let ids = bricks(&app, 2).await;
        set(&app, json!([{ "brick": ids[0], "show": length }])).await;
        assert_eq!(shown(&board, ids[0]).0, ["L", "220 mm"]);

        // Changed in the block, it changes at its place; the block deleted leaves it there
        let answer = set(&app, json!([{ "brick": ids[0], "input": "= 230 mm" }])).await;
        assert_eq!(line(&answer, "L")["input"], json!("230 mm"));
        change(&app, json!([{ "op": "delete", "id": ids[0] }]), json!({})).await;
        line(&variables(&app).await, "L");

        // A block's line moved to a variables page is no longer its own
        set(
            &app,
            json!([{ "brick": ids[1], "name": "Half", "input": "= Frame.Arm.L / 2" }]),
        )
        .await;
        let half = line(&variables(&app).await, "Half")["id"].clone();
        let moved = send_json(
            &app,
            "POST",
            "/v1/variables",
            &json!({ "variables": [{ "id": half, "home": page }] }),
        )
        .await;
        assert_eq!(moved.status, StatusCode::OK, "{:?}", moved.json());
        let moved = moved.json();
        assert_eq!(line(&moved, "Half")["home"], page);
        assert_eq!(line(&moved, "Half")["blocks"][0]["own"], json!(false));
        assert_eq!(shown(&board, ids[1]).0, ["Half", "= L / 2", "115 mm"]);
    });
}

#[test]
fn a_width_follows_a_length_at_its_pages_scale() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let ids = bricks(&app, 2).await;
        set(
            &app,
            json!([{ "brick": ids[0], "name": "L", "input": "22 cm" }]),
        )
        .await;
        let length = line(&variables(&app).await, "L")["id"].clone();
        let linked = send_json(
            &app,
            "POST",
            "/v1/links",
            &json!({ "set": [{ "brick": ids[1], "field": "width", "variable": length }] }),
        )
        .await;
        assert_eq!(linked.status, StatusCode::OK);
        let width = || -> f64 {
            board
                .connect()
                .query_row("SELECT width FROM brick WHERE id = ?1", [ids[1]], |row| {
                    row.get(0)
                })
                .expect("a width")
        };
        assert_eq!(width(), 220.0);

        let scaled = send_json(&app, "PATCH", "/v1/pages/1", &json!({ "mm": 2 })).await;
        assert_eq!(scaled.status, StatusCode::OK, "{:?}", scaled.json());
        assert_eq!(scaled.json()["mm"], json!(2));
        assert_eq!(width(), 440.0);
        set(&app, json!([{ "brick": ids[0], "input": "100 mm" }])).await;
        assert_eq!(width(), 200.0);

        // The drawing changed by hand: the length is what it draws, still linked, and back again
        let drawn = async |pixels: f64| {
            let version = request(&app, "GET", "/v1/board", &[], Vec::new())
                .await
                .json()["version"]
                .to_string();
            let saved = send_json(
                &app,
                "POST",
                &format!("/v1/board/{version}/changes"),
                &json!({ "changes": [{ "op": "update", "id": ids[1], "fields": { "width": pixels } }] }),
            )
            .await;
            assert!(saved.status.is_success(), "{:?}", saved.json());
            line(&variables(&app).await, "L")["result"]["text"].clone()
        };
        assert_eq!(drawn(301.0).await, "150.5 mm");
        assert_eq!(drawn(200.0).await, "100 mm");
        set(&app, json!([{ "brick": ids[0], "input": "50 mm" }])).await;
        assert_eq!(width(), 100.0);
    });
}

#[test]
fn a_test_watches_an_object() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let ids = bricks(&app, 2).await;
        let made = set(
            &app,
            json!([{ "brick": ids[0], "name": "Fits", "input": "= 3 < 2" }]),
        )
        .await;
        let test = line(&made, "Fits")["id"].clone();
        let answer = set(&app, json!([{ "brick": ids[1], "watch": test }])).await;
        assert_eq!(line(&answer, "Fits")["watches"], json!([ids[1]]));
        // Its own look is left
        assert_eq!(shown(&board, ids[1]), (vec![String::new()], 0));
        let undone = set(&app, answer["before"].clone()).await;
        assert_eq!(line(&undone, "Fits").get("watches"), None);
    });
}

#[test]
fn a_whiteboard_deleted_takes_its_lines_and_gives_them_back() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let ids = bricks(&app, 1).await;
        send_json(
            &app,
            "POST",
            "/v1/pages",
            &json!({ "section": 1, "title": "Other" }),
        )
        .await;
        set(
            &app,
            json!([{ "brick": ids[0], "name": "A", "input": "= 2 * 3" }]),
        )
        .await;
        let deleted = send_json(&app, "DELETE", "/v1/pages/1", &json!({})).await;
        assert_eq!(deleted.status, StatusCode::OK, "{:?}", deleted.json());
        assert_eq!(variables(&app).await["variables"], json!([]));
        let given = send_json(&app, "POST", "/v1/pages", &deleted.json()).await;
        assert_eq!(given.status, StatusCode::OK, "{:?}", given.json());
        assert_eq!(line(&variables(&app).await, "A")["home"], json!(1));
        assert_eq!(shown(&board, ids[0]).0, ["A = 2 * 3", "6"]);
    });
}

#[test]
fn a_batch_never_writes_a_blocks_text() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let ids = bricks(&app, 1).await;
        set(
            &app,
            json!([{ "brick": ids[0], "name": "A", "input": "= 2 * 3" }]),
        )
        .await;
        change(
            &app,
            json!([{ "op": "update", "id": ids[0], "fields": { "x": 40, "text": "old", "rich": false } }]),
            json!({}),
        )
        .await;
        assert_eq!(shown(&board, ids[0]).0, ["A = 2 * 3", "6"]);
    });
}

#[test]
fn a_trial_says_what_the_blocks_would_show_and_writes_nothing() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let ids = bricks(&app, 2).await;
        set(
            &app,
            json!([
                { "brick": ids[0], "name": "Circuits", "input": "180 /min" },
                { "brick": ids[1], "name": "Cables", "input": "= Circuits * 3" },
            ]),
        )
        .await;
        let circuits = line(&variables(&app).await, "Circuits")["id"].clone();
        let tried = send_json(
            &app,
            "POST",
            "/v1/variables/trial",
            &json!({ "lines": [
                { "id": circuits, "input": "200 /min" },
                { "id": -1, "home": 1, "input": "= Cables * 2" },
            ] }),
        )
        .await
        .json();
        assert_eq!(tried["results"]["-1"]["text"], json!("1200 /min"));
        let blocks = tried["blocks"].as_array().expect("blocks");
        assert_eq!(blocks.len(), 2);
        let cables = blocks
            .iter()
            .find(|block| block["brick"] == json!(ids[1]))
            .expect("the block");
        assert!(untoned(cables["text"].as_str().expect("a text")).contains("600"));
        assert_eq!(shown(&board, ids[1]).0[2], "540 /min");
    });
}

#[test]
fn a_name_typed_before_the_formula_names_the_block() {
    let board = TempBoard::new();
    serve(&board, async |app| {
        let made = bricks(&app, 3).await;
        set(
            &app,
            json!([{ "brick": made[0], "name": "Block 1", "input": "= Area = 12*3" }]),
        )
        .await;
        let answer = variables(&app).await;
        assert_eq!(line(&answer, "Area")["formula"], json!("12 * 3"));
        assert_eq!(line(&answer, "Area")["result"]["text"], json!("36"));

        // Changed by the same name, it keeps it; before another block's name, it is a test
        set(
            &app,
            json!([
                { "brick": made[0], "input": "= Area = 12*4" },
                { "brick": made[1], "input": "= Area = 48" },
                { "brick": made[2], "input": "= 3 * (" },
            ]),
        )
        .await;
        let answer = variables(&app).await;
        assert_eq!(line(&answer, "Area")["result"]["text"], json!("48"));
        assert_eq!(line(&answer, "Block 1")["kind"], json!("test"));
        assert_eq!(line(&answer, "Block 1")["result"]["test"], json!(true));
        // Half typed, it is kept and its block says so without red
        assert_eq!(
            line(&answer, "Block 2")["result"]["unfinished"],
            json!(true)
        );
        let (texts, _) = shown(&board, made[2]);
        assert!(
            texts.iter().any(|text| text.contains("To finish")),
            "{texts:?}"
        );

        // Tried: the same name, and where the fault is in what was typed
        let tried = send_json(
            &app,
            "POST",
            "/v1/variables/trial",
            &json!({ "lines": [{ "id": -1, "home": 1, "block": true, "input": "= w = 2 * * 3" }] }),
        )
        .await
        .json();
        assert_eq!(tried["results"]["-1"]["at"], json!([10, 11]));
    });
}

// A block's lines' kinds, and its sides
fn plot_of(board: &TempBoard, brick: i64) -> (Vec<u8>, f64, f64) {
    board
        .connect()
        .query_row(
            "SELECT text, width, height FROM brick WHERE id = ?1",
            [brick],
            |row| {
                let text: String = row.get(0)?;
                let kinds = parse_lines(&text).iter().map(|line| line.kind).collect();
                Ok((kinds, row.get(1)?, row.get(2)?))
            },
        )
        .expect("the brick")
}

#[test]
fn a_block_that_plots_is_its_curve_large_enough_to_be_read() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let ids = bricks(&app, 1).await;
        let answer = set(
            &app,
            json!([{ "brick": ids[0], "input": "= plot(sin(x))" }]),
        )
        .await;
        let result = &line(&answer, "Block 1")["result"];
        assert!(
            result["plot"].as_str().is_some_and(|plot| plot.len() > 100),
            "{result}"
        );
        // The curve alone: its formula is not written over it
        assert_eq!(plot_of(&board, ids[0]), (vec![LINE_PLOT], 320.0, 220.0));

        set(&app, json!([{ "brick": ids[0], "name": "Wave" }])).await;
        assert_eq!(plot_of(&board, ids[0]).0, [LINE_NAME, LINE_PLOT]);

        // Made smaller by hand, it stays so when its formula changes
        let id = ids[0];
        change(
            &app,
            json!([{ "op": "update", "id": id, "fields": { "width": 200, "height": 120 } }]),
            json!({}),
        )
        .await;
        set(
            &app,
            json!([{ "brick": id, "input": "= plot(cos(x), x = 0..5)" }]),
        )
        .await;
        assert_eq!(
            plot_of(&board, id),
            (vec![LINE_NAME, LINE_PLOT], 200.0, 120.0)
        );
    });
}

#[test]
fn a_block_shows_its_result_exact_and_in_decimals_as_it_is_chosen() {
    let board = TempBoard::new();
    let texts = |brick: i64| -> Vec<(u8, String)> {
        let text: String = board
            .connect()
            .query_row("SELECT text FROM brick WHERE id = ?1", [brick], |row| {
                row.get(0)
            })
            .expect("the brick");
        parse_lines(&text)
            .into_iter()
            .map(|line| (line.kind, line.text))
            .collect()
    };

    serve(&board, async |app| {
        let ids = bricks(&app, 5).await;
        set(
            &app,
            json!([
                { "brick": ids[0], "input": "= sqrt(8)" },
                { "brick": ids[1], "input": "= solve(x^2 = 4; x)" },
                { "brick": ids[2], "input": "= d/dx (x^3)" },
                { "brick": ids[3], "input": "= integrate(exp(-x^2); x = 0..1)" },
                { "brick": ids[4], "input": "= sqrt(-8)" },
            ]),
        )
        .await;
        assert_eq!(
            texts(ids[0]).last(),
            Some(&(LINE_RESULT, "2√2 ≈ 2.828".into()))
        );
        assert_eq!(
            texts(ids[4]).last(),
            Some(&(LINE_RESULT, "2i·√2 ≈ 2.828i".into()))
        );
        // An answer is set as a formula is, and no letter of it became a value to fill
        assert_eq!(
            texts(ids[1]).last(),
            Some(&(LINE_SET, "x = -2 or x = 2".into()))
        );
        assert_eq!(texts(ids[2]).last(), Some(&(LINE_SET, "3x²".into())));
        assert!(texts(ids[3]).iter().any(|(_, text)| text == "≈ 0.7468"));

        for (form, shown) in [
            ("exact", "2√2"),
            ("decimal", "2.828"),
            ("both", "2√2 ≈ 2.828"),
        ] {
            let answer = set(&app, json!([{ "brick": ids[0], "form": form }])).await;
            assert_eq!(texts(ids[0]).last(), Some(&(LINE_RESULT, shown.into())));
            assert_eq!(
                line(&answer, "Block 1")["form"],
                if form == "both" {
                    json!(null)
                } else {
                    json!(form)
                }
            );
        }

        let refused = send_json(
            &app,
            "POST",
            "/v1/blocks",
            &json!({ "blocks": [{ "brick": ids[0], "form": "roman" }] }),
        )
        .await;
        assert_eq!(refused.status, StatusCode::BAD_REQUEST);
    });
}

#[test]
fn a_plot_names_its_curves_and_titles_its_axes() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let ids = bricks(&app, 3).await;
        let answer = set(
            &app,
            json!([
                { "brick": ids[0], "input": "= t -> 3 m * t / (1 s)", "name": "Way" },
                { "brick": ids[1], "input": "= plot(Way, t = 0 s..5 s)" },
                { "brick": ids[2], "input": "= plot(Way(1 s * x) / (1 m), 3 * x^2 - 1)" },
            ]),
        )
        .await;
        let plot = |name: &str| {
            line(&answer, name)["result"]["plot"]
                .as_str()
                .unwrap_or_else(|| panic!("{answer}"))
                .to_owned()
        };
        // A function alone is its axis's title, and has no name beside it
        let alone = plot("Block 1");
        assert!(alone.contains("t (s)\u{E032}Way (m)\u{E030}"), "{alone}");
        assert!(!alone.contains('\u{E033}'));
        // Several have each their own, and "x" is not said
        let two = plot("Block 2");
        assert!(two.contains("\u{E033}Way(1 s·x) / 1 m\u{E030}"), "{two}");
        assert!(two.ends_with("\u{E033}3x² - 1"), "{two}");

        // A long name is whole: the page lays it in the room its block has
        let answer = set(
            &app,
            json!([
                { "brick": ids[1], "input": "= plot(sin(x) * cos(2 * x) + 3 * sin(x / 2) - cos(x)^2, x)" },
                { "brick": ids[2], "input": "= plot(pdf(binomial(20, 0.3)), pdf(poisson(6)))" },
            ]),
        )
        .await;
        let shown = answer.to_string();
        assert!(
            shown.contains("sin(x)·cos(2x) + 3sin(x / 2) - cos(x)²"),
            "{shown}"
        );
        // Bars of whole numbers bear theirs beside others
        assert!(shown.contains("\u{E033}pdf(poisson(6))"), "{shown}");
    });
}

#[test]
fn a_plot_waits_for_its_letters_at_its_size_then_keeps_its_height_while_one_is_dragged() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let ids = bricks(&app, 2).await;
        let answer = send_json(
            &app,
            "POST",
            "/v1/blocks",
            &json!({ "blocks": [{ "brick": ids[0], "input": "= plot(a sin(x))" }], "fill": true }),
        )
        .await
        .json();
        assert_eq!(
            answer["missing"],
            json!([{ "brick": ids[0], "letters": ["a"], "start": "1" }])
        );
        let (_, width, height) = plot_of(&board, ids[0]);
        assert_eq!((width, height), (320.0, 220.0));

        let answer = set(
            &app,
            json!([{ "brick": ids[1], "input": "1", "name": "a" }]),
        )
        .await;
        assert_eq!(plot_of(&board, ids[0]).0, [LINE_PLOT]);
        let plot = |answer: &Value, id: &Value| {
            answer["results"][id.to_string()]["plot"]
                .as_str()
                .unwrap_or_else(|| panic!("{answer}"))
                .to_owned()
        };
        let (line_a, line_plot) = (&line(&answer, "a")["id"], &line(&answer, "Block 1")["id"]);
        // The axes are the first 24 characters: x's ends, then y's
        let axes = |plot: &str| plot.chars().take(24).collect::<String>();
        let trial = async |lines: Value| {
            send_json(
                &app,
                "POST",
                "/v1/variables/trial",
                &json!({ "lines": lines }),
            )
            .await
            .json()
        };
        let half = plot(
            &trial(json!([{ "id": line_a, "input": "0.5" }])).await,
            line_plot,
        );
        let twice = plot(
            &trial(json!([{ "id": line_a, "input": "2" }])).await,
            line_plot,
        );
        assert_ne!(half, twice);
        assert_eq!(axes(&half), axes(&twice));

        // Let go, it is fitted to its curve again
        let kept = set(&app, json!([{ "brick": ids[1], "input": "2" }])).await;
        let kept = line(&kept, "Block 1")["result"]["plot"]
            .as_str()
            .expect("a plot")
            .to_owned();
        assert_ne!(axes(&kept), axes(&twice));
    });
}

#[test]
fn a_plot_keeps_what_it_was_zoomed_to_until_its_formula_changes() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let id = bricks(&app, 1).await[0];
        let answer = set(
            &app,
            json!([{ "brick": id, "input": "= plot(sin(x), x = 0..10)" }]),
        )
        .await;
        let own = line(&answer, "Block 1").clone();
        assert_eq!(own["result"]["view"][1], 10.0);
        assert!(own["view"].is_null());

        // Tried, nothing is kept
        let view = json!([2.0, 4.0, -0.5, 0.5]);
        let trial = async |view: &Value| {
            let lines = json!({ "lines": [{ "id": own["id"], "input": "= plot(sin(x), x = 0..10)", "view": view }] });
            send_json(&app, "POST", "/v1/variables/trial", &lines).await
        };
        let tried = trial(&view).await.json();
        assert_eq!(tried["results"][own["id"].to_string()]["view"], view);
        // Far from any value it is empty, and no fault
        let away = trial(&json!([2.0, 4.0, 5.0, 6.0])).await.json();
        assert!(away["results"][own["id"].to_string()]["plot"].is_string());
        assert_eq!(trial(&json!([4.0, 2.0, 0.0, 1.0])).await.status, 400);
        assert_eq!(trial(&json!([1.0, 2.0])).await.status, 400);

        let zoomed = set(&app, json!([{ "brick": id, "view": view }])).await;
        assert_eq!(line(&zoomed, "Block 1")["view"], view);
        assert_eq!(line(&zoomed, "Block 1")["result"]["view"], view);

        // One undo gives its own range back, a redo the zoom
        let undone = set(&app, zoomed["before"].clone()).await;
        assert_eq!(line(&undone, "Block 1")["result"]["view"][1], 10.0);
        let again = set(&app, zoomed["after"].clone()).await;
        assert_eq!(line(&again, "Block 1")["result"]["view"], view);

        // Another formula shows its own range
        let other = set(
            &app,
            json!([{ "brick": id, "input": "= plot(cos(x), x = 0..5)" }]),
        )
        .await;
        assert_eq!(line(&other, "Block 1")["result"]["view"][1], 5.0);
        assert!(line(&other, "Block 1")["view"].is_null());
        assert_eq!(
            send_json(
                &app,
                "POST",
                "/v1/blocks",
                &json!({ "blocks": [{ "brick": id, "view": "all" }] })
            )
            .await
            .status,
            400
        );
    });
}

#[test]
fn a_surface_keeps_how_it_was_turned_and_one_undo_gives_it_back() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let id = bricks(&app, 1).await[0];
        let input = "= plot3d(x y, x = 0..2, y = 0..4)";
        let answer = set(&app, json!([{ "brick": id, "input": input }])).await;
        let own = line(&answer, "Block 1").clone();
        assert_eq!(own["result"]["view"], json!([0.0, 2.0, 0.0, 4.0]), "{own}");
        let shown = |line: &Value| {
            read_surface(line["result"]["plot"].as_str().expect("a surface")).expect("read")
        };
        assert!((shown(&own).turn.0 - 0.52).abs() < 1e-3);

        // Turned alone, it keeps its own range
        let turned = json!([null, null, null, null, 1.5, 0.75]);
        let kept = set(&app, json!([{ "brick": id, "view": turned }])).await;
        let kept_line = line(&kept, "Block 1");
        assert_eq!(kept_line["view"], turned);
        assert_eq!(kept_line["result"]["view"], own["result"]["view"]);
        let turn = shown(kept_line).turn;
        assert!((turn.0 - 1.5).abs() < 1e-3 && (turn.1 - 0.75).abs() < 1e-3);
        assert_eq!(shown(kept_line).parts, shown(&own).parts);

        // Tried further off, it is worked out again and nothing is kept
        let far = json!([-2.0, 4.0, -4.0, 8.0, 1.5, 0.75]);
        let trial = json!({ "lines": [{ "id": own["id"], "input": input, "view": far }] });
        let tried = send_json(&app, "POST", "/v1/variables/trial", &trial)
            .await
            .json();
        let tried = json!({ "result": tried["results"][own["id"].to_string()] });
        assert_eq!(shown(&tried).ends[0], (-2.0, 4.0));

        // One undo stands it as it was, a redo turns it again
        let undone = set(&app, kept["before"].clone()).await;
        assert!(line(&undone, "Block 1")["view"].is_null());
        assert_eq!(shown(line(&undone, "Block 1")).turn, shown(&own).turn);
        let again = set(&app, kept["after"].clone()).await;
        assert_eq!(line(&again, "Block 1")["view"], turned);

        for wrong in [
            json!([null, null, null, null, 1.5]),
            json!([null, null, null, null, null, 1.0]),
            json!([null, 2.0, null, null, 1.5, 0.7]),
        ] {
            let body = json!({ "blocks": [{ "brick": id, "view": wrong }] });
            let status = send_json(&app, "POST", "/v1/blocks", &body).await.status;
            assert_eq!(status, 400, "{wrong}");
        }
    });
}

// The error of a line as the agents are told it
async fn told_to_agents(app: &Arc<App>, name: &str) -> Value {
    let token = format!("Bearer {}", app.agents.token());
    let call = json!({ "jsonrpc": "2.0", "id": 1, "method": "tools/call",
                       "params": { "name": "read_variables", "arguments": {} } });
    let answer = request(
        app,
        "POST",
        "/mcp",
        &[
            ("content-type", "application/json"),
            ("authorization", token.as_str()),
        ],
        serde_json::to_vec(&call).expect("JSON"),
    )
    .await;
    let text = answer.json()["result"]["content"][0]["text"].clone();
    let all: Value = serde_json::from_str(text.as_str().expect("a text")).expect("JSON text");

    all["variables"]
        .as_array()
        .expect("variables")
        .iter()
        .find(|variable| {
            variable["name"]
                .as_str()
                .is_some_and(|own| own.ends_with(name))
        })
        .unwrap_or_else(|| panic!("no {name} in {all}"))["error"]
        .clone()
}

#[test]
fn a_formula_that_could_not_be_read_says_why_as_it_did_while_typed() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let _held = app.baker.hold();
        let mode = send_json(&app, "PUT", "/v1/agents", &json!({ "mode": "write" })).await;
        assert!(mode.status.is_success(), "{:?}", mode.json());
        let made = bricks(&app, 3).await;

        for (at, (text, why)) in [
            ("nosuch([10; 20]; [26; 4])", "nosuch"),
            (
                "corr([1; 2]; [3; 4]) + )",
                "A bracket is closed but was never opened",
            ),
            ("max(1; 2; 3) 4 5", ""),
        ]
        .into_iter()
        .enumerate()
        {
            let input = format!("= {text}");
            let tried = send_json(
                &app,
                "POST",
                "/v1/variables/trial",
                &json!({ "lines": [{ "id": -1, "input": input, "block": true }] }),
            )
            .await
            .json()["results"]["-1"]
                .clone();
            let said = tried["error"].as_str().expect("an error").to_owned();
            assert!(said.contains(why), "{text}: {said}");

            let name = format!("Kept {at}");
            set(
                &app,
                json!([{ "brick": made[at], "name": name, "input": input }]),
            )
            .await;
            let after = variables(&app).await;
            let kept = line(&after, &name);

            // The text is the person's own, its error the one of the trial, at the same place
            assert_eq!(kept["formula"], json!(text));
            assert_eq!(kept["result"]["error"], json!(said), "{text}");
            // The trial counts from the field's start, its "= " with it
            let place =
                |end: usize, before: i64| kept["result"]["at"][end].as_i64().map(|at| at + before);
            assert_eq!(place(0, 2), tried["at"][0].as_i64(), "{text}");
            assert_eq!(place(1, 2), tried["at"][1].as_i64(), "{text}");
            assert!(
                shown(&board, made[at])
                    .0
                    .iter()
                    .any(|line| line.contains(&said)),
                "{text}: {:?}",
                shown(&board, made[at])
            );
            assert_eq!(told_to_agents(&app, &name).await, json!(said), "{text}");
        }
    });
}

#[test]
fn a_formula_kept_as_typed_is_read_again_once_its_function_is_made() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let _held = app.baker.hold();
        let made = bricks(&app, 4).await;
        set(
            &app,
            json!([
                { "brick": made[0], "name": "Total", "input": "= area(2; 3) + 1" },
                { "brick": made[1], "name": "Enough", "input": "= area(2; 3) > 5" },
                { "brick": made[2], "name": "Other", "input": "= volume(2; 3)" },
            ]),
        )
        .await;
        let before = variables(&app).await;
        assert_eq!(line(&before, "Total")["formula"], json!("area(2; 3) + 1"));
        assert!(line(&before, "Total")["result"]["error"].is_string());

        set(
            &app,
            json!([{ "brick": made[3], "input": "= area(a; b) = a * b" }]),
        )
        .await;
        let after = variables(&app).await;
        assert_eq!(line(&after, "Total")["result"]["text"], json!("7"));
        assert_eq!(line(&after, "Total")["formula"], json!("area(2, 3) + 1"));
        // It is a test, which could not be told before
        assert_eq!(line(&after, "Enough")["result"]["test"], json!(true));
        assert_eq!(line(&after, "Enough")["kind"], json!("test"));
        assert!(
            shown(&board, made[0])
                .0
                .iter()
                .any(|line| line.contains('7'))
        );

        // One whose function is still unknown is left as it was typed
        assert_eq!(line(&after, "Other")["formula"], json!("volume(2; 3)"));
        assert!(line(&after, "Other")["result"]["error"].is_string());

        // It reads the function as any other formula does: by its line, whatever it is named then
        let stored: String = board
            .connect()
            .query_row(
                "SELECT formula FROM variable WHERE name LIKE '%Total'",
                [],
                |row| row.get(0),
            )
            .expect("the formula");
        assert!(
            !stored.contains("area") && !stored.contains(';'),
            "{stored}"
        );
    });
}

#[test]
fn a_formula_kept_as_typed_that_has_i_is_read_again_with_it() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let _held = app.baker.hold();
        let made = bricks(&app, 5).await;
        set(
            &app,
            json!([
                { "brick": made[0], "name": "Turned", "input": "= twice(2) * i" },
                { "brick": made[1], "name": "Fed", "input": "= current(2) * i" },
            ]),
        )
        .await;
        let before = variables(&app).await;
        assert_eq!(line(&before, "Turned")["formula"], json!("twice(2) * i"));
        assert!(line(&before, "Turned")["result"]["error"].is_string());

        // No line is named i: it is the imaginary unit
        set(
            &app,
            json!([{ "brick": made[2], "input": "= twice(x) = 2x" }]),
        )
        .await;
        let after = variables(&app).await;
        assert_eq!(line(&after, "Turned")["result"]["text"], json!("4i"));

        // A line i made in the meantime is the one read by what is read only now
        set(
            &app,
            json!([
                { "brick": made[3], "name": "i", "input": "5" },
                { "brick": made[4], "input": "= current(x) = 2x" },
            ]),
        )
        .await;
        let last = variables(&app).await;
        assert_eq!(line(&last, "Fed")["result"]["text"], json!("20"));
        // What was read before it keeps its meaning
        assert_eq!(line(&last, "Turned")["result"]["text"], json!("4i"));
    });
}
