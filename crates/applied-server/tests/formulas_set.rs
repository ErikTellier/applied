// Formulas set as on paper on a board (docs/specs/formulas-for-people.md, step 4): those only written, the
// letters that become values to fill, the lines typed in a formula, and what a trial answers to draw one.

use crate::common;

use std::sync::Arc;

use applied_contracts::rich_text::{parse_lines, untoned};
use applied_server::http::App;
use axum::http::StatusCode;
use common::{TempBoard, describe, plain, send_json, serve};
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

// What a block of one line shows, its letters not looked at, and the fill it has
async fn filled(app: &Arc<App>, lines: Value) -> Value {
    send_json(
        app,
        "POST",
        "/v1/blocks",
        &json!({ "blocks": lines, "fill": true }),
    )
    .await
    .json()
}

#[test]
fn the_letters_of_a_formula_become_values_to_fill() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let ids = bricks(&app, 5).await;
        let answer = filled(
            &app,
            json!([{ "brick": ids[0], "input": "Q = 1/n A R_h^(2/3) S^(1/2)" }]),
        )
        .await;
        assert_eq!(
            answer["missing"],
            json!([{ "brick": ids[0], "letters": ["n", "A", "R_h", "S"] }])
        );

        // The page makes a box of each, and the formula waits for them all
        let blocks: Vec<Value> = ["n", "A", "R_h", "S"]
            .iter()
            .zip(&ids[1..])
            .map(|(name, id)| json!({ "brick": id, "name": name, "empty": true }))
            .collect();
        let made = filled(&app, json!(blocks)).await;
        assert_eq!(made["missing"], json!([]), "{made}");
        assert_eq!(line(&made, "n")["empty"], json!(true));
        assert_eq!(line(&made, "n")["input"], json!(""));
        let result = &line(&made, "Q")["result"];
        assert_eq!(result["error"], json!("Waits for n, A, R_h and S"));
        assert_eq!(result["fill"].as_array().map(Vec::len), Some(4));
        assert_eq!(
            shown(&board, ids[0]),
            (
                vec![
                    "Q = 1 / n * A * R_h^(2 / 3) * S^(1 / 2)".to_owned(),
                    "Waits for n, A, R_h and S".to_owned()
                ],
                0
            )
        );
        assert_eq!(
            shown(&board, ids[1]),
            (vec!["n".to_owned(), "To fill".to_owned()], 4)
        );

        // Two filled, two left; then the flow of the spec
        let some = set(
            &app,
            json!([{ "brick": ids[1], "input": "0.013" }, { "brick": ids[2], "input": "8" }]),
        )
        .await;
        assert_eq!(
            line(&some, "Q")["result"]["error"],
            json!("Waits for R_h and S")
        );
        let all = set(
            &app,
            json!([{ "brick": ids[3], "input": "1" }, { "brick": ids[4], "input": "0.001325" }]),
        )
        .await;
        assert_eq!(line(&all, "Q")["result"]["text"], json!("22.4"));

        // Undone, they are empty again, and the first undo takes the boxes' lines away
        let states = |answer: &Value| answer["before"].clone();
        set(&app, states(&all)).await;
        let back = set(&app, states(&some)).await;
        assert_eq!(line(&back, "A")["empty"], json!(true));
        let gone = set(&app, states(&made)).await;
        assert_eq!(gone["variables"].as_array().map(Vec::len), Some(1));
    });
}

#[test]
fn a_formula_only_written_has_no_result_nor_error() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let ids = bricks(&app, 3).await;
        let answer = filled(
            &app,
            json!([
                { "brick": ids[0], "input": "P + H + V^2/2g = constant" },
                { "brick": ids[1], "input": "q = -K grad(h)" },
                { "brick": ids[2], "input": "B = 2 + 3" },
            ]),
        )
        .await;
        assert_eq!(answer["missing"], json!([]));
        assert_eq!(
            shown(&board, ids[0]).0,
            ["= P + H + V^2/2g = constant"],
            "kept as typed"
        );
        assert_eq!(shown(&board, ids[1]).0, ["q = -K grad(h)"]);
        let q = line(&answer, "q");
        assert_eq!(
            (&q["written"], &q["result"]["written"]),
            (&json!(true), &json!(true))
        );

        // The switch, both ways, and one changed stays as a person set it
        let written = set(&app, json!([{ "brick": ids[2], "written": true }])).await;
        assert_eq!(line(&written, "B")["result"]["written"], json!(true));
        assert_eq!(shown(&board, ids[2]).0, ["B = 2 + 3"]);
        let changed = set(&app, json!([{ "brick": ids[2], "input": "2 + 4" }])).await;
        assert_eq!(line(&changed, "B")["written"], json!(true));
        let back = set(&app, json!([{ "brick": ids[2], "written": false }])).await;
        assert_eq!(line(&back, "B")["result"]["text"], json!("6"));
        let undone = set(&app, back["before"].clone()).await;
        assert_eq!(line(&undone, "B")["written"], json!(true));
    });
}

#[test]
fn a_formula_typed_is_drawn_as_it_is_typed() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let ids = bricks(&app, 1).await;
        let home: i64 = board
            .connect()
            .query_row("SELECT id FROM page WHERE kind = 0 LIMIT 1", [], |row| {
                row.get(0)
            })
            .expect("a page");
        let trial = async |input: &str| {
            send_json(
                &app,
                "POST",
                "/v1/variables/trial",
                &json!({ "lines": [{ "id": -1, "input": input, "home": home,
                                     "block": true, "fill": true }] }),
            )
            .await
            .json()["results"]["-1"]
                .clone()
        };
        let one = trial("= 1/(2 +").await;
        assert_eq!(one["unfinished"], json!(true));
        assert!(
            one["set"]
                .as_str()
                .is_some_and(|set| set.contains('\u{e022}'))
        );
        let two = trial("Q = A R_h").await;
        assert_eq!(two["letters"], json!(["A", "R_h"]), "{two}");
        assert_eq!(two["error"], json!("Waits for A and R_h"));
        assert!(
            two["spots"]
                .as_array()
                .is_some_and(|spots| spots.iter().any(|spot| spot[4] == 4 && spot[5] == 5)),
            "{two}"
        );
        assert_eq!(trial("= vec(u)").await["written"], json!(true));
        assert!(trial("12").await.get("set").is_none());

        // Tests joined are calculated, with brackets or without; one thing said twice is only written
        for (input, holds) in [
            ("= 2 < 3 and 3 < 4", true),
            ("= (2 < 3) and (3 < 4)", true),
            ("Q = 2 < 3 and 3 < 2 or 1 = 2", false),
            ("= not 2 < 3 and 3 < 4", false),
        ] {
            let one = trial(input).await;
            assert_eq!(one["test"], json!(holds), "{input}: {one}");
            assert!(one.get("written").is_none(), "{input}: {one}");
        }

        assert_eq!(trial("= 2 < 3 < 4").await["written"], json!(true));

        // A line typed stays one
        set(
            &app,
            json!([{ "brick": ids[0], "input": "T = 1 + 2\n+ 3" }]),
        )
        .await;
        let kept: String = board
            .connect()
            .query_row("SELECT formula FROM variable", [], |row| row.get(0))
            .expect("its formula");
        assert_eq!(kept, "1 + 2\n+ 3");
        assert_eq!(shown(&board, ids[0]).0, ["T = 1 + 2 + 3", "6"]);
    });
}

#[test]
fn a_page_of_variables_makes_the_letters_above_the_formula() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let post = async |body: Value| send_json(&app, "POST", "/v1/variables", &body).await.json();
        post(json!({ "variables": [{ "text": "Before = 1" }, { "text": "E = 70" }] })).await;
        let answer = post(json!({ "variables": [{ "text": "F = k x + E" }], "fill": true })).await;
        let names: Vec<&str> = answer["variables"]
            .as_array()
            .expect("variables")
            .iter()
            .filter_map(|line| line["line"].as_str())
            .collect();
        assert_eq!(names, ["Before", "E", "k", "x", "F"]);
        assert_eq!(answer["filled"].as_array().map(Vec::len), Some(2));
        assert_eq!(
            line(&answer, "F")["result"]["error"],
            json!("Waits for k and x")
        );

        // Its formulas as on paper, the values given left out
        let page = line(&answer, "F")["home"].as_i64().expect("its page");
        let sets = send_json(
            &app,
            "GET",
            &format!("/v1/variables/sets?page={page}"),
            &Value::Null,
        )
        .await
        .json()["sets"]
            .clone();
        let of = line(&answer, "F")["id"].to_string();
        assert_eq!(sets.as_object().map(serde_json::Map::len), Some(1));
        assert!(
            sets[of].as_str().is_some_and(|set| set.contains('+')),
            "{sets}"
        );
    });
}
