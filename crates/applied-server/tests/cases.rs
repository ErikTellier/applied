// Finding a value, the tolerances and the cases side by side through the HTTP API (docs/specs/formulas.md,
// step 5; docs/specs/variables-pages.md, items 20 and 21): a filter's capacitor, then three tubes.

use crate::common;

use std::sync::Arc;

use applied_server::http::App;
use axum::http::StatusCode;
use common::{TempBoard, request, send_json, serve};
use serde_json::{Value, json};

async fn post(app: &Arc<App>, uri: &str, body: Value) -> Value {
    let answer = send_json(app, "POST", uri, &body).await;
    assert!(answer.status.is_success(), "{:?}", answer.json());
    answer.json()
}

// A variables page with those lines: its id, and the answer
async fn page(app: &Arc<App>, lines: &[&str]) -> (i64, Value) {
    let page = post(
        app,
        "/v1/pages",
        json!({ "section": 1, "title": "Sums", "kind": "variables" }),
    )
    .await["id"]
        .as_i64()
        .expect("a page");
    let lines: Vec<Value> = lines
        .iter()
        .map(|text| json!({ "home": page, "text": text }))
        .collect();

    (
        page,
        post(app, "/v1/variables", json!({ "variables": lines })).await,
    )
}

fn line<'a>(answer: &'a Value, name: &str) -> &'a Value {
    answer["variables"]
        .as_array()
        .expect("variables")
        .iter()
        .find(|variable| variable["line"] == json!(name))
        .unwrap_or_else(|| panic!("no line {name}"))
}

#[test]
fn a_value_is_found_with_its_nearest_part_and_nothing_is_changed() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let (_, lines) = page(
            &app,
            &[
                "R = 10 kΩ",
                "C = 10 nF",
                "f = 1 kHz",
                "gain = 1 / sqrt(1 + (2 * pi * f * R * C)^2)",
                "x = 3",
                "y = x^2",
            ],
        )
        .await;
        let found = post(
            &app,
            "/v1/variables/find",
            json!({ "line": line(&lines, "gain")["id"], "goal": "0.7", "by": line(&lines, "C")["id"] }),
        )
        .await;

        assert_eq!(found["solutions"][0]["text"], "16.24 nF");
        assert_eq!(found["solutions"][0]["gives"]["text"], "0.7");
        assert_eq!(found["solutions"][0]["nearest"]["text"], "15 nF");
        assert_eq!(found["solutions"][0]["nearest"]["gives"]["text"], "0.7277");
        assert_eq!(found["from"], "0.01 nF");

        // Several values, or none, in the range given
        let ask = async |goal: &str, from: f64| {
            post(
                &app,
                "/v1/variables/find",
                json!({ "line": line(&lines, "y")["id"], "goal": goal, "by": line(&lines, "x")["id"], "from": from, "to": 10 }),
            )
            .await["solutions"]
                .as_array()
                .expect("a list")
                .iter()
                .map(|one| one["text"].as_str().expect("a text").to_owned())
                .collect::<Vec<_>>()
        };
        assert_eq!(ask("4", -10.0).await, vec!["-2", "2"]);
        assert!(ask("-4", -10.0).await.is_empty());

        // A value it does not depend on
        let refused = send_json(
            &app,
            "POST",
            "/v1/variables/find",
            &json!({ "line": line(&lines, "y")["id"], "goal": "4", "by": line(&lines, "C")["id"] }),
        )
        .await;
        assert_eq!(refused.status, StatusCode::BAD_REQUEST);

        let after = request(&app, "GET", "/v1/variables", &[], Vec::new()).await;
        assert_eq!(line(&after.json(), "C")["input"], "10 nF");
    });
}

#[test]
fn a_tolerance_gives_a_range_and_a_test_its_worst_case() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let (_, lines) = page(
            &app,
            &[
                "L = 100 mm",
                "twice = 2 * L",
                "fits = L < 103 mm",
                "tight = L < 101 mm",
            ],
        )
        .await;
        let id = line(&lines, "L")["id"].clone();
        let doubted = post(
            &app,
            "/v1/variables",
            json!({ "variables": [{ "id": id, "tolerance": "2 %" }] }),
        )
        .await;

        assert_eq!(
            line(&doubted, "twice")["result"]["range"],
            json!(["196", "204"])
        );
        assert_eq!(line(&doubted, "fits")["result"]["verdict"], "holds");
        let tight = &line(&doubted, "tight")["result"];
        assert_eq!(tight["text"], "False at worst");
        assert_eq!(tight["test"], false);
        assert_eq!(tight["worst"], json!(["L = 102 mm"]));
        assert!(line(&doubted, "L")["result"]["range"].is_null());

        let sure = post(
            &app,
            "/v1/variables",
            json!({ "variables": [{ "id": id, "tolerance": null }] }),
        )
        .await;
        assert!(line(&sure, "twice")["result"]["range"].is_null());
    });
}

#[test]
fn three_tubes_are_compared_side_by_side_and_one_is_used() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let (page, lines) = page(
            &app,
            &[
                "L = 220 mm",
                "D = 8 mm",
                "d = 6 mm",
                "section = pi / 4 * (D^2 - d^2)",
                "strong = section > 30 mm²",
            ],
        )
        .await;
        let id = |name: &str| line(&lines, name)["id"].to_string();
        let case = |name: &str, outer: &str, inner: &str, used: bool| {
            json!({
                "name": name,
                "inUse": used,
                "values": { id("D"): outer, id("d"): inner },
            })
        };
        let cases = json!([{ "page": page, "cases": [
            case("Light", "8 mm", "6 mm", true),
            case("Middle", "10 mm", "8 mm", false),
            case("Strong", "12 mm", "10 mm", false),
        ] }]);
        let set = post(&app, "/v1/variables", json!({ "cases": cases })).await;
        let strong = set["cases"][2]["id"].to_string();

        assert_eq!(line(&set, "section")["result"]["text"], "21.99 mm²");
        let section = &line(&set, "section")["cases"];
        assert_eq!(section[&strong]["result"]["text"], "34.56 mm²");
        assert_eq!(
            line(&set, "strong")["cases"][&strong]["result"]["test"],
            true
        );
        assert_eq!(line(&set, "D")["cases"][&strong]["input"], "12 mm");
        assert!(line(&set, "L")["cases"].is_null());

        // The case used is the one the rest reads; a value changed elsewhere is its own
        let mut used = set["cases"].clone();
        used[0]["inUse"] = json!(false);
        used[2]["inUse"] = json!(true);
        let now = post(
            &app,
            "/v1/variables",
            json!({ "cases": [{ "page": page, "cases": used }] }),
        )
        .await;
        assert_eq!(line(&now, "section")["result"]["text"], "34.56 mm²");
        assert_eq!(line(&now, "D")["input"], "12 mm");
        let changed = post(
            &app,
            "/v1/variables",
            json!({ "variables": [{ "id": line(&now, "D")["id"], "input": "14 mm" }] }),
        )
        .await;
        assert_eq!(changed["cases"][2]["values"][id("D")], "14 mm");
        assert_eq!(changed["cases"][0]["values"][id("D")], "8 mm");

        // Tried in a case that is not in use
        let tried = post(
            &app,
            "/v1/variables/trial",
            json!({
                "case": changed["cases"][0]["id"],
                "lines": [{ "id": line(&now, "d")["id"], "input": "0 mm" }],
            }),
        )
        .await;
        assert_eq!(tried["results"][id("section")]["text"], "50.27 mm²");

        // Deleted with its page, and given back
        let deleted = send_json(&app, "DELETE", &format!("/v1/pages/{page}"), &json!({})).await;
        assert!(deleted.status.is_success());
        post(&app, "/v1/pages", deleted.json()).await;
        let back = request(&app, "GET", "/v1/variables", &[], Vec::new())
            .await
            .json();
        assert_eq!(back["cases"].as_array().expect("a list").len(), 3);
        assert_eq!(back["cases"][0]["values"][id("D")], "8 mm");

        // One case is none
        let refused = send_json(
            &app,
            "POST",
            "/v1/variables",
            &json!({ "cases": [{ "page": page, "cases": [{ "name": "Alone" }] }] }),
        )
        .await;
        assert_eq!(refused.status, StatusCode::BAD_REQUEST);
    });
}
