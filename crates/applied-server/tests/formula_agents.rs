// The agents' share of formulas (docs/specs/formulas.md, items 43 to 45), driven through /mcp as a client
// would: a factory drawn from a calculation and its copies, an arrow with an input of its own, the errors
// answered and corrected, a value found, all of it undone as the steps it was.

use crate::common;

use std::sync::Arc;

use applied_server::http::App;
use axum::http::StatusCode;
use common::{TempBoard, request, send_json, serve};
use serde_json::{Value, json};

// A tool called with the agents' token: whether it answered an error, and its value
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

#[test]
fn an_agent_draws_a_factory_that_calculates_and_the_person_undoes_it() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let mode = send_json(&app, "PUT", "/v1/agents", &json!({ "mode": "write" })).await;
        assert!(mode.status.is_success(), "{:?}", mode.json());

        let page = ok(
            &app,
            "create_page",
            json!({ "title": "Sums", "kind": "variables" }),
        )
        .await["page"]
            .clone();
        let page = page.get("id").cloned().unwrap_or(page);
        let made = ok(
            &app,
            "set_variables",
            json!({ "page": page, "calculations": ["Machine"], "variables": [
                { "name": "Machine/time", "value": "0.5 s" },
                { "name": "Machine/makes", "value": 1 },
                { "name": "Machine/takes", "value": 1, "perArrow": true },
                { "name": "Machine/crafts", "formula": "leaving / makes" },
                { "name": "Machine/machines", "formula": "ceil(crafts * time)", "kind": "number" },
                { "name": "Machine/needs", "formula": "crafts * takes", "given": "arriving" },
                { "name": "Broken", "formula": "nowhere + 1" },
            ] }),
        )
        .await;
        assert_eq!(made["errors"][0]["name"], "Broken");
        assert_eq!(made["errors"].as_array().expect("a list").len(), 1);

        let drawn = ok(
            &app,
            "draw_diagram",
            json!({ "page": 1, "layout": "layers", "nodes": [
                { "key": "copper", "text": "Copper plates" },
                { "key": "cables", "name": "Cables", "calculation": "Machine" },
                { "key": "circuits", "name": "Circuits", "formula": "180 per min" },
                { "key": "asked", "name": "Asked", "value": "540 /min" },
            ], "edges": [
                { "from": "copper", "to": "cables", "inputs": { "takes": 2 } },
                { "from": "cables", "to": "circuits", "formula": "Circuits * 3" },
            ] }),
        )
        .await;
        assert!(drawn["errors"].is_null(), "{drawn}");
        assert_eq!(drawn["results"]["edges[1]"], "540 /min");
        assert_eq!(drawn["results"]["edges[0]"], "1080 /min");
        assert_eq!(drawn["results"]["Cables.machines"], "5");
        assert_eq!(drawn["results"]["Circuits"], "180 /min");

        let read = ok(&app, "read_whiteboard", json!({ "page": 1 })).await;
        let cables = read["bricks"]
            .as_array()
            .expect("bricks")
            .iter()
            .find(|brick| brick["id"] == drawn["nodes"]["cables"])
            .expect("the copy");
        assert_eq!(cables["calculates"]["calculation"], "Machine");
        assert_eq!(cables["calculates"]["name"], "Cables");

        // A formula changed alone, and an error said
        let changed = ok(
            &app,
            "edit_whiteboard",
            json!({ "page": 1, "changes": [
                { "op": "update", "id": drawn["nodes"]["circuits"], "formula": "Asked / 3 + 1 s" },
            ] }),
        )
        .await;
        assert_eq!(changed["errors"][0]["name"], "Circuits");
        let (refused, why) = tool(
            &app,
            "edit_whiteboard",
            json!({ "page": 1, "changes": [{ "op": "add", "calculation": "Press" }] }),
        )
        .await;
        assert!(refused && why.as_str().expect("words").contains("Machine"));

        // Undone: the formula first, then the diagram with its lines
        let undo = async || {
            let answer = send_json(&app, "POST", "/v1/agents/undo", &json!({})).await;
            assert!(answer.status.is_success(), "{:?}", answer.json());
            request(&app, "GET", "/v1/variables", &[], Vec::new())
                .await
                .json()
        };
        let lines = undo().await;
        let circuits = lines["variables"]
            .as_array()
            .expect("variables")
            .iter()
            .find(|line| line["line"] == "Circuits")
            .expect("the line");
        assert_eq!(circuits["result"]["text"], "180 /min");
        let lines = undo().await;
        assert!(
            lines["variables"]
                .as_array()
                .expect("variables")
                .iter()
                .all(|line| line["home"] == page)
        );
    });
}

#[test]
fn an_agent_finds_a_value_by_names() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let mode = send_json(&app, "PUT", "/v1/agents", &json!({ "mode": "write" })).await;
        assert!(mode.status.is_success(), "{:?}", mode.json());
        let page = ok(
            &app,
            "create_page",
            json!({ "title": "Sums", "kind": "variables" }),
        )
        .await["page"]
            .clone();
        let page = page.get("id").cloned().unwrap_or(page);
        ok(
            &app,
            "set_variables",
            json!({ "page": page, "variables": [
                { "name": "Filter/R", "value": "10 kΩ" },
                { "name": "Filter/C", "value": "10 nF" },
                { "name": "Filter/f", "value": "1 kHz" },
                { "name": "Filter/gain", "formula": "1 / sqrt(1 + (2 * pi * f * R * C)^2)" },
            ] }),
        )
        .await;
        let found = ok(
            &app,
            "find_value",
            json!({ "line": "Filter.gain", "goal": 0.7, "by": "Filter.C" }),
        )
        .await;
        assert_eq!(found["solutions"][0]["nearest"]["input"], "15 nF");
    });
}

#[test]
fn an_agent_writes_a_formula_only_written_and_sees_each_as_it_was_read() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let mode = send_json(&app, "PUT", "/v1/agents", &json!({ "mode": "write" })).await;
        assert!(mode.status.is_success(), "{:?}", mode.json());
        // A PC that writes its numbers with a comma: the agents keep the point
        let comma = send_json(&app, "POST", "/v1/numbers", &json!({ "comma": true })).await;
        assert!(comma.status.is_success(), "{:?}", comma.json());

        let made = ok(
            &app,
            "edit_whiteboard",
            json!({ "page": 1, "changes": [
                { "op": "add", "key": "n", "x": 0, "y": 0, "name": "n", "value": "0.013" },
                { "op": "add", "key": "a", "x": 0, "y": 100, "name": "A", "value": 8 },
                { "op": "add", "key": "q", "x": 300, "y": 0, "name": "Q", "formula": "1/n A" },
                { "op": "add", "key": "r", "x": 300, "y": 100, "name": "R", "formula": "n B" },
                { "op": "add", "key": "d", "x": 300, "y": 200,
                  "formula": "vec(q) = -K grad(h)", "written": true },
            ] }),
        )
        .await;
        assert_eq!(made["formulas"]["Q"], "1 / n * A");
        assert_eq!(made["results"]["Q"], "615.4");
        // A name nobody has is an error for an agent, and nothing is made for it
        let errors = made["errors"].as_array().expect("a list");
        assert_eq!(errors.len(), 1, "{made}");
        assert_eq!(errors[0]["name"], "R");

        let read = ok(&app, "read_whiteboard", json!({ "page": 1 })).await;
        let darcy = read["bricks"]
            .as_array()
            .expect("bricks")
            .iter()
            .find(|brick| brick["id"] == made["ids"]["d"])
            .expect("the formula")["calculates"]
            .clone();
        assert_eq!(darcy["written"], true);
        assert_eq!(darcy["formula"], "vec(q) = -K grad(h)");
        assert!(darcy.get("result").is_none() && darcy.get("error").is_none());
    });
}

// docs/specs/plots-and-algebra.md, items 43 to 45: an agent writes a list and a function, reads them back,
// and calculates on them without making a line
#[test]
fn an_agent_writes_lists_and_functions_and_calculates_on_them() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let mode = send_json(&app, "PUT", "/v1/agents", &json!({ "mode": "write" })).await;
        assert!(mode.status.is_success(), "{:?}", mode.json());
        let page = ok(
            &app,
            "create_page",
            json!({ "title": "Laps", "kind": "variables" }),
        )
        .await["page"]
            .clone();
        let page = page.get("id").cloned().unwrap_or(page);
        ok(
            &app,
            "set_variables",
            json!({ "page": page, "variables": [
                { "name": "Times", "formula": "[12.1; 11.8; 12.6; 13.0; 12.2] s" },
                { "name": "f", "formula": "x -> x^3 - 2x" },
            ] }),
        )
        .await;

        let read = ok(&app, "read_variables", json!({})).await;
        let times = read["variables"]
            .as_array()
            .expect("variables")
            .iter()
            .find(|one| one["name"] == "Times")
            .expect("Times")
            .clone();
        assert_eq!(times["list"]["count"], 5, "{times}");
        assert_eq!(times["list"]["values"][0], 12.1, "{times}");

        let mean = ok(
            &app,
            "calculate",
            json!({ "formula": "mean(Times)", "page": "Laps" }),
        )
        .await;
        assert_eq!(mean["result"], "12.34 s", "{mean}");
        let slope = ok(
            &app,
            "calculate",
            json!({ "formula": "f'(2)", "page": "Laps" }),
        )
        .await;
        assert_eq!(slope["result"], "10", "{slope}");
        let squares = ok(&app, "calculate", json!({ "formula": "[k^2, k = 1..10]" })).await;
        assert_eq!(squares["list"]["count"], 10, "{squares}");
        // A surface tells the ends of its axes, for its picture says nothing to an agent
        let bowl = json!({ "formula": "plot3d(x^2 + y^2, x = 0..2, y = 0..1)" });
        let bowl = ok(&app, "calculate", bowl).await;
        assert_eq!(bowl["surface"]["surfaces"], 1, "{bowl}");
        assert_eq!(bowl["surface"]["axes"][0]["to"], 2.0, "{bowl}");
        assert_eq!(bowl["surface"]["axes"][2]["name"], "z", "{bowl}");
        let wrong = ok(
            &app,
            "calculate",
            json!({ "formula": "Times + [1; 2]", "page": "Laps" }),
        )
        .await;
        assert!(
            wrong["error"]
                .as_str()
                .is_some_and(|words| words.contains("5 values")),
            "{wrong}"
        );
    });
}

#[test]
fn a_line_an_agent_renames_keeps_its_section() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let mode = send_json(&app, "PUT", "/v1/agents", &json!({ "mode": "write" })).await;
        assert!(mode.status.is_success(), "{:?}", mode.json());
        let page = ok(
            &app,
            "create_page",
            json!({ "title": "Colours", "kind": "variables" }),
        )
        .await["page"]
            .clone();
        let page = page.get("id").cloned().unwrap_or(page);

        for variable in [
            json!({ "name": "Brand/Main", "value": "#FF6B3D" }),
            json!({ "name": "Brand/Main", "rename": "Primary" }),
        ] {
            ok(
                &app,
                "set_variables",
                json!({ "page": page, "variables": [variable] }),
            )
            .await;
        }

        // Then the person renames the section on the page
        let connection = board.connect();
        let named = || -> String {
            connection
                .query_row(
                    "SELECT name FROM variable WHERE home = ?1",
                    [page.as_i64()],
                    |row| row.get(0),
                )
                .expect("a name")
        };
        assert_eq!(named(), "Brand/Primary");
        let section: i64 = connection
            .query_row(
                "SELECT id FROM variable_section WHERE title = 'Brand'",
                [],
                |row| row.get(0),
            )
            .expect("a section");
        let renamed = send_json(
            &app,
            "POST",
            "/v1/variables",
            &json!({ "sections": [{ "id": section, "title": "House" }] }),
        )
        .await;
        assert_eq!(renamed.status, StatusCode::OK, "{:?}", renamed.json());
        assert_eq!(named(), "House/Primary");
    });
}
