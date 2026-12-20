// The calculations written once and the arrows through the HTTP API (docs/specs/formulas.md, step 4): the
// factory of the spec's use case, "Machine" written once and placed as blocks whose arrows carry the flows;
// what a change of the calculation does to its copies, and what a deletion, a copy and their undo do.

use crate::common;

use std::sync::Arc;

use applied_contracts::rich_text::{parse_lines, untoned};
use applied_server::http::App;
use axum::http::StatusCode;
use common::{TempBoard, describe, plain, request, send_json, serve};
use serde_json::{Value, json};

async fn change(app: &Arc<App>, body: Value) -> Value {
    let version = describe(app).await["version"].to_string();
    let saved = send_json(app, "POST", &format!("/v1/board/{version}/changes"), &body).await;
    assert_eq!(saved.status, StatusCode::OK, "{:?}", saved.json());
    saved.json()["ids"].clone()
}

async fn bricks(app: &Arc<App>, count: i64) -> Vec<i64> {
    let changes: Vec<Value> = (0..count)
        .map(|at| {
            let mut brick = plain(0, at * 200);
            brick["fill"] = json!(0);
            brick["text"] = json!("");
            json!({ "op": "create", "ref": format!("b{at}"), "brick": brick })
        })
        .collect();
    let ids = change(app, json!({ "changes": changes })).await;

    (0..count)
        .map(|at| ids[format!("b{at}")].as_i64().expect("an id"))
        .collect()
}

fn arrow(from: i64, to: i64) -> Value {
    json!({
        "start": { "brick": from, "side": 1, "at": 0.5, "x": 120, "y": 30 },
        "end": { "brick": to, "side": 3, "at": 0.5, "x": 400, "y": 30 },
        "width": 1, "dashed": false, "startHead": 0, "endHead": 1, "bends": [],
    })
}

async fn arrows(app: &Arc<App>, ends: &[(i64, i64)]) -> Vec<i64> {
    let changes: Vec<Value> = ends
        .iter()
        .enumerate()
        .map(|(at, (from, to))| {
            json!({ "op": "create", "kind": "arrow", "ref": format!("a{at}"), "arrow": arrow(*from, *to) })
        })
        .collect();
    let ids = change(app, json!({ "changes": changes })).await;

    (0..ends.len())
        .map(|at| ids[format!("a{at}")].as_i64().expect("an id"))
        .collect()
}

async fn post(app: &Arc<App>, uri: &str, body: Value) -> Value {
    let answer = send_json(app, "POST", uri, &body).await;
    assert!(answer.status.is_success(), "{:?}", answer.json());
    answer.json()
}

async fn set(app: &Arc<App>, blocks: Value) -> Value {
    post(app, "/v1/blocks", json!({ "blocks": blocks })).await
}

async fn all(app: &Arc<App>) -> Value {
    request(app, "GET", "/v1/variables", &[], Vec::new())
        .await
        .json()
}

// A line by its whole name
fn line<'a>(answer: &'a Value, name: &str) -> &'a Value {
    answer["variables"]
        .as_array()
        .expect("variables")
        .iter()
        .find(|variable| variable["name"] == json!(name))
        .unwrap_or_else(|| panic!("no line {name}"))
}

fn shown(board: &TempBoard, brick: i64) -> Vec<String> {
    let text: String = board
        .connect()
        .query_row("SELECT text FROM brick WHERE id = ?1", [brick], |row| {
            row.get(0)
        })
        .expect("the brick");

    parse_lines(&text)
        .iter()
        .map(|line| untoned(&line.text).to_string())
        .collect()
}

fn label(board: &TempBoard, arrow: i64) -> String {
    board
        .connect()
        .query_row("SELECT text FROM arrow WHERE id = ?1", [arrow], |row| {
            row.get(0)
        })
        .expect("the arrow")
}

// The calculation "Machine" on a variables page of its own: its section, and its page
async fn machine(app: &Arc<App>) -> (i64, i64) {
    let page = post(
        app,
        "/v1/pages",
        json!({ "section": 1, "title": "Recipes", "kind": "variables" }),
    )
    .await["id"]
        .as_i64()
        .expect("a page");
    let made = post(
        app,
        "/v1/variables",
        json!({ "sections": [{ "page": page, "title": "Machine", "calculation": true }] }),
    )
    .await;
    let section = made["createdSections"][0].as_i64().expect("a section");
    post(
        app,
        "/v1/variables",
        json!({ "variables": [
            { "section": section, "text": "time = 0.5 s" },
            { "section": section, "text": "makes = 1" },
            { "section": section, "text": "takes = 1", "perArrow": true },
            { "section": section, "text": "out = leaving", "part": "input" },
            { "section": section, "text": "machines = ceil(out * time / makes)" },
            { "section": section, "text": "in = out * takes / makes", "given": "arriving" },
        ] }),
    )
    .await;

    (section, page)
}

// Circuits, fed by Cables and by Iron: the bricks, the arrows, the calculation
async fn factory(app: &Arc<App>) -> (Vec<i64>, Vec<i64>, i64) {
    let (section, _) = machine(app).await;
    let ids = bricks(app, 3).await;
    let links = arrows(app, &[(ids[1], ids[0]), (ids[2], ids[0])]).await;
    let placed = set(
        app,
        json!([
            { "brick": ids[0], "calculation": section, "name": "Circuits", "inputs": { "out": "= 180 per min" } },
            { "brick": ids[1], "calculation": section, "name": "Cables", "inputs": { "makes": "2" } },
            { "brick": ids[2], "calculation": section, "name": "Iron" },
        ]),
    )
    .await;
    let takes = line(&placed, "Machine/takes")["id"].to_string();
    set(
        app,
        json!([{ "arrow": links[0], "inputs": { takes: "3" } }]),
    )
    .await;

    (ids, links, section)
}

#[test]
fn a_calculation_is_written_once_and_its_arrows_carry_the_flows() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let (ids, links, _) = factory(&app).await;

        assert_eq!(
            shown(&board, ids[0]),
            vec![
                "◆ Circuits",
                "2 machines",
                "time 0.5 s, makes 1, out 180 /min"
            ]
        );
        assert_eq!(label(&board, links[0]), "540 /min");
        assert_eq!(label(&board, links[1]), "180 /min");
        // 540 a minute, two at a time, half a second each
        assert_eq!(shown(&board, ids[1])[1], "3 machines");

        let answer = all(&app).await;
        assert_eq!(line(&answer, "Cables/machines")["result"]["text"], "3");
        assert_eq!(line(&answer, "Cables/machines")["part"], "result");
        assert_eq!(line(&answer, "Cables/in")["part"], "step");
        assert_eq!(answer["arrows"][0]["result"]["text"], "540 /min");
        assert_eq!(answer["arrows"][0]["inputs"][0]["input"], "3");

        // Read from outside by its name
        let extra = bricks(&app, 1).await[0];
        set(
            &app,
            json!([{ "brick": extra, "input": "= Cables.machines + Iron.machines" }]),
        )
        .await;
        assert_eq!(shown(&board, extra)[1], "5");
    });
}

#[test]
fn a_formula_changed_changes_in_every_copy_which_keep_their_inputs() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let (ids, links, section) = factory(&app).await;
        let answer = all(&app).await;
        let machines = line(&answer, "Machine/machines")["id"].clone();
        let changed = post(
            &app,
            "/v1/variables",
            json!({ "variables": [
                { "id": machines, "input": "= ceil(out * time / (makes * speed))" },
                { "section": section, "text": "speed = 0.5" },
            ] }),
        )
        .await;

        assert_eq!(line(&changed, "Cables/makes")["input"], "2");
        assert_eq!(line(&changed, "Cables/speed")["input"], "0.5");
        assert_eq!(shown(&board, ids[1])[1], "5 machines");
        assert_eq!(label(&board, links[0]), "540 /min");

        // Tried before it is kept: the copies follow
        let tried = post(
            &app,
            "/v1/variables/trial",
            json!({ "lines": [{ "id": machines, "input": "= out * time" }] }),
        )
        .await;
        let cables = line(&changed, "Cables/machines")["id"].to_string();
        assert_eq!(tried["results"][cables]["text"], "4.5");

        // A copy's formula is the calculation's to change
        let refused = send_json(
            &app,
            "POST",
            "/v1/variables",
            &json!({ "variables": [{ "id": line(&changed, "Cables/machines")["id"], "input": "= 1" }] }),
        )
        .await;
        assert_eq!(refused.status, StatusCode::BAD_REQUEST);

        // A line taken away goes everywhere
        let speed = line(&changed, "Machine/speed")["id"].clone();
        let without = post(
            &app,
            "/v1/variables",
            json!({ "delete": [speed], "variables": [{ "id": machines, "input": "= ceil(out * time / makes)" }] }),
        )
        .await;
        assert!(
            !without["variables"]
                .as_array()
                .expect("a list")
                .iter()
                .any(|variable| variable["line"] == "speed")
        );
        assert_eq!(shown(&board, ids[1])[1], "3 machines");
    });
}

#[test]
fn an_arrow_given_a_value_by_both_ends_says_so_and_a_label_may_be_a_formula() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let (ids, links, _) = factory(&app).await;
        let answer = all(&app).await;
        let output = line(&answer, "Machine/out")["id"].clone();
        let both = post(
            &app,
            "/v1/variables",
            json!({ "variables": [{ "id": output, "given": "leaving" }] }),
        )
        .await;
        assert_eq!(label(&board, links[0]), "Given a value by both its ends");
        assert!(line(&both, "Cables/machines")["result"]["error"].is_string());
        post(
            &app,
            "/v1/variables",
            json!({ "variables": [{ "id": output, "given": null }] }),
        )
        .await;
        assert_eq!(label(&board, links[0]), "540 /min");

        // A label of its own between two plain blocks, and the totals read by a plain block
        let plain = bricks(&app, 2).await;
        let free = arrows(&app, &[(plain[0], plain[1])]).await[0];
        let before = set(&app, json!([{ "arrow": free, "input": "= Circuits.out" }])).await;
        assert_eq!(label(&board, free), "180 /min");
        set(
            &app,
            json!([{ "brick": plain[1], "input": "= arriving * 2" }]),
        )
        .await;
        assert_eq!(shown(&board, plain[1])[1], "360 /min");

        // A label written by hand is left alone, and undone
        let by_hand = set(&app, json!([{ "arrow": links[0], "text": "cables" }])).await;
        let makes = line(&by_hand, "Circuits/out")["id"].clone();
        set(
            &app,
            json!([{ "brick": ids[0], "inputs": { "out": "90 per min" } }]),
        )
        .await;
        assert_eq!(label(&board, links[0]), "cables");
        assert_eq!(label(&board, links[1]), "90 /min");
        assert!(makes.is_number());
        set(&app, by_hand["before"].clone()).await;
        assert_eq!(label(&board, links[0]), "270 /min");

        set(&app, before["before"].clone()).await;
        assert_eq!(label(&board, free), "");
        assert_eq!(shown(&board, plain[1])[1], "0");
    });
}

#[test]
fn a_copy_deleted_comes_back_and_a_copy_copied_keeps_its_inputs() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let (ids, links, _) = factory(&app).await;

        change(
            &app,
            json!({ "changes": [
                { "op": "delete", "kind": "arrow", "id": links[0] },
                { "op": "delete", "id": ids[1] },
            ] }),
        )
        .await;
        let without = all(&app).await;
        assert!(
            !without["sections"]
                .as_array()
                .expect("a list")
                .iter()
                .any(|section| section["title"] == "Cables")
        );

        // Both made again by an undo, under ids of their own
        let mut cables = plain(0, 200);
        cables["text"] = json!("");
        let made = change(
            &app,
            json!({
                "changes": [{ "op": "create", "ref": "again", "brick": cables }],
                "links": { "again": ids[1] },
            }),
        )
        .await["again"]
            .as_i64()
            .expect("an id");
        let carried = change(
            &app,
            json!({
                "changes": [{ "op": "create", "kind": "arrow", "ref": "a", "arrow": arrow(made, ids[0]) }],
                "arrows": { "a": links[0] },
            }),
        )
        .await["a"]
            .as_i64()
            .expect("an id");
        assert_eq!(label(&board, carried), "540 /min");
        assert_eq!(shown(&board, made)[0..2], ["◆ Cables", "3 machines"]);

        // Copied with its arrow
        let copies = change(
            &app,
            json!({
                "changes": [
                    { "op": "create", "ref": "one", "brick": plain(600, 0) },
                    { "op": "create", "ref": "two", "brick": plain(600, 200) },
                ],
                "links": { "one": ids[0], "two": made },
            }),
        )
        .await;
        let (one, two) = (
            copies["one"].as_i64().expect("an id"),
            copies["two"].as_i64().expect("an id"),
        );
        let copied = change(
            &app,
            json!({
                "changes": [{ "op": "create", "kind": "arrow", "ref": "a", "arrow": arrow(two, one) }],
                "arrows": { "a": carried },
            }),
        )
        .await["a"]
            .as_i64()
            .expect("an id");
        assert_eq!(shown(&board, two)[0..2], ["◆ Cables 2", "3 machines"]);
        assert_eq!(label(&board, copied), "540 /min");

        // An arrow drawn to another block carries what that one gives
        let mut moved = arrow(two, one);
        moved["end"]["brick"] = Value::Null;
        change(
            &app,
            json!({ "changes": [{ "op": "update", "kind": "arrow", "id": copied, "fields": { "end": moved["end"] } }] }),
        )
        .await;
        assert_eq!(label(&board, copied), "");
        assert_eq!(shown(&board, two)[1], "0 machines");
    });
}

#[test]
fn a_copy_on_a_variables_page_is_a_section_and_the_calculation_comes_back() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let (_, _, section) = factory(&app).await;
        let page = post(
            &app,
            "/v1/pages",
            json!({ "section": 1, "title": "Sums", "kind": "variables" }),
        )
        .await["id"]
            .clone();
        let placed = post(
            &app,
            "/v1/variables",
            json!({ "sections": [{ "page": page, "title": "Press", "copyOf": section }] }),
        )
        .await;
        let copy = placed["createdSections"][0].clone();
        let output = line(&placed, "Press/out")["id"].clone();
        let given = post(
            &app,
            "/v1/variables",
            json!({ "variables": [{ "id": output, "input": "600 /min" }] }),
        )
        .await;
        assert_eq!(line(&given, "Press/machines")["result"]["text"], "5");
        assert!(
            given["sections"]
                .as_array()
                .expect("a list")
                .iter()
                .any(|one| one["id"] == copy && one["copyOf"] == json!(section))
        );

        // The calculation's page deleted, then given back: its copies follow it still
        let home = line(&given, "Machine/out")["home"].to_string();
        let deleted = send_json(&app, "DELETE", &format!("/v1/pages/{home}"), &json!({})).await;
        assert!(deleted.status.is_success());
        assert_eq!(
            line(&all(&app).await, "Press/machines")["result"]["text"],
            "5"
        );
        post(&app, "/v1/pages", deleted.json()).await;
        let back = all(&app).await;
        let machines = line(&back, "Machine/machines")["id"].clone();
        let changed = post(
            &app,
            "/v1/variables",
            json!({ "variables": [{ "id": machines, "input": "= out * time / makes" }] }),
        )
        .await;
        assert_eq!(line(&changed, "Press/machines")["result"]["text"], "5");
        assert_eq!(line(&changed, "Cables/machines")["result"]["text"], "2.25");
        assert_eq!(line(&changed, "Press/out")["input"], "600 /min");
    });
}

// The lines calculated are kept between two trials (crate::lines::digest): after every sort of write, by
// the app or by another program, a trial says what a server just started says
#[test]
fn a_trial_is_never_answered_from_lines_gone_stale() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let (ids, links, _) = factory(&app).await;
        let recipes: i64 = board
            .connect()
            .query_row("SELECT id FROM page WHERE title = 'Recipes'", [], |row| {
                row.get(0)
            })
            .expect("the page");
        let machines = line(&all(&app).await, "Machine/machines")["id"].clone();
        let given = line(&all(&app).await, "Machine/time")["id"].clone();
        let same = async |after: &str| {
            let body = json!({ "lines": [{ "id": given, "input": "0.25 s" }] });
            let fresh = App::open(&board.path).expect("a server just started");
            let kept = post(&app, "/v1/variables/trial", body.clone()).await;
            assert_eq!(
                kept,
                post(&fresh, "/v1/variables/trial", body).await,
                "{after}"
            );
            assert_eq!(
                all(&app).await["variables"],
                all(&fresh).await["variables"],
                "{after}"
            );
        };
        same("nothing").await;

        post(
            &app,
            "/v1/variables",
            json!({ "variables": [{ "id": given, "input": "0.75 s" }] }),
        )
        .await;
        same("a value saved").await;

        change(
            &app,
            json!({ "changes": [{ "op": "update", "id": ids[2], "fields": { "x": 900 } }] }),
        )
        .await;
        same("a brick moved").await;

        change(
            &app,
            json!({ "changes": [{ "op": "delete", "kind": "arrow", "id": links[0] }] }),
        )
        .await;
        same("an arrow deleted").await;

        let renamed = send_json(
            &app,
            "PATCH",
            &format!("/v1/pages/{recipes}"),
            &json!({ "title": "Other recipes" }),
        )
        .await;
        assert!(renamed.status.is_success(), "{:?}", renamed.json());
        same("a page renamed").await;

        // Another program's write, which the app is not told of
        board
            .connect()
            .execute(
                "UPDATE variable SET name = 'Machine/rate' WHERE id = ?1",
                [given.as_i64()],
            )
            .expect("a write from outside");
        same("a line renamed from outside").await;

        post(&app, "/v1/variables", json!({ "delete": [machines] })).await;
        same("a line deleted").await;
    });
}
