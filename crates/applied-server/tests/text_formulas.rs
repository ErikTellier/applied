// The formulas among the words of a text (docs/specs/formulas-for-people.md, step 5): made apart from any text, calculated
// once a text holds them, followed through a deletion, an undo and a copy, and drawn as their lines change.

use crate::common;

use std::sync::Arc;

use applied_contracts::rich_text::{RunPart, split_runs, untoned, without_runs};
use applied_server::http::App;
use axum::http::StatusCode;
use common::{TempBoard, describe, get, plain, send_json, serve};
use serde_json::{Value, json};

// A batch of changes; its ids by reference
async fn change(app: &Arc<App>, changes: Value) -> Value {
    let version = describe(app).await["version"].to_string();
    let saved = send_json(
        app,
        "POST",
        &format!("/v1/board/{version}/changes"),
        &json!({ "changes": changes }),
    )
    .await;
    assert_eq!(saved.status, StatusCode::OK, "{:?}", saved.json());
    saved.json()["ids"].clone()
}

async fn text(app: &Arc<App>, reference: &str, at: i64, text: &str) -> i64 {
    let mut brick = plain(0, at * 200);
    brick["text"] = json!(text);
    brick["rich"] = json!(true);
    let ids = change(
        app,
        json!([{ "op": "create", "ref": reference, "brick": brick }]),
    )
    .await;
    ids[reference].as_i64().expect("an id")
}

async fn write(app: &Arc<App>, brick: i64, text: &str) {
    change(
        app,
        json!([{ "op": "update", "id": brick, "fields": { "text": text, "rich": true } }]),
    )
    .await;
}

async fn make(app: &Arc<App>, body: Value) -> (i64, String) {
    let mut body = body;
    // A new board's only page
    body["page"] = json!(1);
    let made = send_json(app, "POST", "/v1/text-formulas", &body).await;
    assert_eq!(made.status, StatusCode::OK, "{:?}", made.json());
    let made = made.json();
    (
        made["run"].as_i64().expect("a number"),
        made["text"].as_str().expect("a text").to_owned(),
    )
}

fn stored(board: &TempBoard, brick: i64) -> String {
    board
        .connect()
        .query_row("SELECT text FROM brick WHERE id = ?1", [brick], |row| {
            row.get(0)
        })
        .expect("the brick")
}

// A text as it reads, its formulas typed
fn read(board: &TempBoard, brick: i64) -> String {
    without_runs(&stored(board, brick)).into_owned()
}

async fn lines(app: &Arc<App>) -> Vec<Value> {
    get(app, "/v1/variables", &[]).await.json()["variables"]
        .as_array()
        .expect("variables")
        .clone()
}

async fn line(app: &Arc<App>, name: &str) -> Option<Value> {
    lines(app)
        .await
        .into_iter()
        .find(|one| one["line"] == json!(name))
}

async fn set(app: &Arc<App>, blocks: Value) {
    let answer = send_json(app, "POST", "/v1/blocks", &json!({ "blocks": blocks })).await;
    assert_eq!(answer.status, StatusCode::OK, "{:?}", answer.json());
}

#[test]
fn a_formula_calculates_once_a_text_holds_it() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let given = text(&app, "v", 0, "").await;
        set(
            &app,
            json!([{ "brick": given, "name": "V", "input": "3 m/s" }]),
        )
        .await;
        let (_, value) = make(&app, json!({ "input": "= S = 2 m^2" })).await;
        assert_eq!(without_runs(&value), "S = 2 m²");
        assert!(line(&app, "S").await.is_none(), "no text holds it yet");

        let brick = text(&app, "t", 1, &format!("A section {value}.")).await;
        assert!(line(&app, "S").await.is_some());

        let (run, flow) = make(&app, json!({ "input": "= Q = V*S" })).await;
        assert_eq!(without_runs(&flow), "Q = V * S = 6 m³/s");
        write(&app, brick, &format!("A section {value}, so {flow}.")).await;
        let q = line(&app, "Q").await.expect("Q is a line");
        assert_eq!(q["result"]["text"], json!("6 m³/s"));
        assert_eq!(
            q["texts"],
            json!([{ "brick": brick, "run": run, "shown": 6 }])
        );

        // What it reads changes: the text says so, and nothing else of it moves
        set(&app, json!([{ "brick": given, "input": "5 m/s" }])).await;
        assert_eq!(
            read(&board, brick),
            "A section S = 2 m², so Q = V * S = 10 m³/s."
        );

        // A page that saves the text it had does not bring the old result back
        write(&app, brick, &format!("The section {value}, so {flow}.")).await;
        assert_eq!(
            read(&board, brick),
            "The section S = 2 m², so Q = V * S = 10 m³/s."
        );

        // A trial says what the text would show
        let v = line(&app, "V").await.expect("V")["id"].clone();
        let tried = send_json(
            &app,
            "POST",
            "/v1/variables/trial",
            &json!({ "lines": [{ "id": v, "input": "1 m/s" }] }),
        )
        .await
        .json();
        let shown = tried["blocks"]
            .as_array()
            .and_then(|blocks| blocks.iter().find(|one| one["brick"] == json!(brick)))
            .and_then(|one| one["text"].as_str())
            .map(|text| without_runs(text).into_owned());
        assert_eq!(
            shown.as_deref(),
            Some("The section S = 2 m², so Q = V * S = 2 m³/s.")
        );
    });
}

#[test]
fn it_goes_and_comes_back_with_its_text() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let (_, value) = make(&app, json!({ "input": "= S = 2 m" })).await;
        let first = text(&app, "a", 0, &format!("Here {value}")).await;
        let reader = text(&app, "b", 1, "").await;
        set(&app, json!([{ "brick": reader, "input": "= 2 * S" }])).await;
        let id = line(&app, "S").await.expect("S")["id"].clone();
        let whole = stored(&board, first);

        write(&app, first, "Here").await;
        assert!(line(&app, "S").await.is_none());
        let lost = untoned(&stored(&board, reader));
        assert!(lost.contains("was deleted"), "{lost:?}");

        // The undo gives the text back, the line with it, and what reads it
        write(&app, first, &whole).await;
        assert_eq!(line(&app, "S").await.expect("S")["id"], id);
        assert!(
            read(&board, reader).contains("4"),
            "{}",
            read(&board, reader)
        );

        change(&app, json!([{ "op": "delete", "id": first }])).await;
        assert!(line(&app, "S").await.is_none());
        text(&app, "again", 0, &whole).await;
        assert_eq!(line(&app, "S").await.expect("S")["id"], id);
    });
}

#[test]
fn written_again_it_is_the_same_line_and_an_undo_takes_it_back() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let (run, value) = make(&app, json!({ "input": "= S = 2 m" })).await;
        let brick = text(&app, "a", 0, &value).await;
        let id = line(&app, "S").await.expect("S")["id"].clone();
        let said = get(&app, &format!("/v1/text-formulas/{run}"), &[])
            .await
            .json();
        assert_eq!(said["input"], json!("= S = 2 m"));

        let (_, other) = make(&app, json!({ "of": run, "input": "= S = 7 m" })).await;
        assert_eq!(read(&board, brick), "S = 2 m", "until the text has it");
        write(&app, brick, &other).await;
        let s = line(&app, "S").await.expect("S");
        assert_eq!((&s["id"], &s["input"]), (&id, &json!("7 m")));

        write(&app, brick, &value).await;
        let s = line(&app, "S").await.expect("S");
        assert_eq!((&s["id"], &s["input"]), (&id, &json!("2 m")));
    });
}

#[test]
fn a_copy_shows_the_same_line_until_it_is_written_again() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let (run, value) = make(&app, json!({ "input": "= S = 2 m" })).await;
        let first = text(&app, "a", 0, &value).await;
        let copy = text(&app, "b", 1, &format!("Again {value}")).await;
        let of_s = |all: Vec<Value>| all.iter().filter(|one| one["kind"] == "number").count();
        assert_eq!(of_s(lines(&app).await), 1);

        // The first gone, the copy still has it
        change(&app, json!([{ "op": "delete", "id": first }])).await;
        assert!(line(&app, "S").await.is_some());
        let back = text(&app, "c", 0, &value).await;

        let (_, other) = make(&app, json!({ "of": run, "input": "= S = 7 m" })).await;
        write(&app, copy, &other).await;
        assert_eq!(read(&board, back), "S = 2 m");
        assert_eq!(read(&board, copy), "S = 7 m");
        assert_eq!(of_s(lines(&app).await), 2);
    });
}

#[test]
fn it_shows_its_formula_its_result_or_both() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        // A value's unit is its own, whatever the field beside a result says
        let (_, value) = make(&app, json!({ "input": "= S = 2 m", "unit": null })).await;
        let (run, twice) = make(&app, json!({ "input": "= 2 * 3 m" })).await;
        assert_eq!(without_runs(&twice), "2 * 3 m = 6 m");
        let (_, never) = make(&app, json!({ "of": run, "written": true })).await;
        assert_eq!(without_runs(&never), "2 * 3 m", "before any text has it");
        text(&app, "a", 0, &format!("{value} {twice}")).await;
        let (_, result) = make(&app, json!({ "of": run, "shown": 4 })).await;
        assert_eq!(without_runs(&result), "6 m");
        let (_, formula) = make(&app, json!({ "of": run, "shown": 2 })).await;
        assert_eq!(without_runs(&formula), "2 * 3 m");
        let (_, written) = make(&app, json!({ "of": run, "written": true })).await;
        assert_eq!(without_runs(&written), "2 * 3 m");

        // A letter nobody has made is no value to fill in a sentence; one shown alone is what it is worth
        let (_, law) = make(&app, json!({ "input": "= E = m c^2" })).await;
        assert_eq!(without_runs(&law), "E = m c^2");
        let (_, shown) = make(&app, json!({ "input": "= S" })).await;
        assert_eq!(without_runs(&shown), "S = 2 m");
        let (_, wrong) = make(&app, json!({ "input": "= S + 1 s" })).await;
        assert!(without_runs(&wrong).ends_with("= ?"), "{wrong}");
        assert!(matches!(
            split_runs(&wrong).as_slice(),
            [RunPart::Run(run)] if !run.set.is_empty()
        ));
    });
}

#[test]
fn a_name_another_page_has_is_given_again_and_one_of_this_page_is_compared() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let made = send_json(
            &app,
            "POST",
            "/v1/pages",
            &json!({ "section": 1, "title": "Sums", "kind": "variables" }),
        )
        .await
        .json();
        let added = send_json(
            &app,
            "POST",
            "/v1/variables",
            &json!({ "variables": [{ "home": made["id"], "name": "Q", "input": "5 m" }] }),
        )
        .await;
        assert_eq!(added.status, StatusCode::OK, "{:?}", added.json());
        let (_, own) = make(&app, json!({ "input": "= Q = 2 * 3 m" })).await;
        assert_eq!(without_runs(&own), "Q = 2 * 3 m = 6 m");
        text(&app, "a", 0, &own).await;
        let (_, test) = make(&app, json!({ "input": "= Q = 6 m" })).await;
        assert_eq!(without_runs(&test), "Q = 6 m");
        text(&app, "b", 1, &test).await;
        let tests = lines(&app)
            .await
            .iter()
            .filter(|one| one["kind"] == "test")
            .count();
        assert_eq!(tests, 1);
    });
}

#[test]
fn a_run_of_another_project_is_left_as_it_is() {
    let (one, other) = (TempBoard::new(), TempBoard::new());
    let mut run = String::new();

    serve(&one, async |app| {
        run = make(&app, json!({ "input": "= S = 2 m" })).await.1;
    });
    serve(&other, async |app| {
        let (_, own) = make(&app, json!({ "input": "= R = 2 m" })).await;
        let brick = text(&app, "a", 0, &format!("{run} and {own}")).await;
        assert_eq!(read(&other, brick), "S = 2 m and R = 2 m");
        assert!(line(&app, "S").await.is_none());
        assert!(line(&app, "R").await.is_some());
    });
}
