// A Database page's design checks (docs/specs/database-design-checks.md) through the API and the
// agents: the problems' answer with its rules, fixes, ignored problems and counts; the page's checks
// in its settings, refused when unknown; an agent applying a fix with the operation it was given,
// ignoring a problem on its object and stopping, turning a check off, and reading the counts.

mod common;

use std::sync::Arc;

use applied_server::http::App;
use axum::http::StatusCode;
use common::{TempBoard, get, request, send_json, serve};
use serde_json::{Value, json};

// A tool called through /mcp with the agents' token: whether it answered an error, and its value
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
    let text = result["content"][0]["text"]
        .as_str()
        .expect("a text")
        .to_owned();
    let error = result["isError"] == json!(true);

    (
        error,
        if error {
            json!(text)
        } else {
            serde_json::from_str(&text).expect("JSON text")
        },
    )
}

async fn ok(app: &Arc<App>, name: &str, arguments: Value) -> Value {
    let (error, value) = tool(app, name, arguments).await;
    assert!(!error, "{name} refused: {value}");
    value
}

// The problems of a rule in an answer
fn of_rule(answer: &Value, list: &str, rule: &str) -> Vec<Value> {
    answer[list]
        .as_array()
        .expect("a list")
        .iter()
        .filter(|problem| problem["rule"] == rule)
        .cloned()
        .collect()
}

#[test]
fn an_agent_fixes_ignores_and_turns_checks_off() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let answer = send_json(&app, "PUT", "/v1/agents", &json!({ "mode": "write" })).await;
        assert_eq!(answer.status, StatusCode::OK);
        let _held = app.baker.hold();
        let page = ok(
            &app,
            "create_page",
            json!({ "title": "Shop", "kind": "diagram", "type": "database" }),
        )
        .await["page"]
            .clone();

        // A reserved word, a name to be quoted, and a foreign key no index serves
        let edited = ok(
            &app,
            "edit_database",
            json!({ "page": page, "operations": [
                { "op": "add_table", "name": "users", "columns": [
                    { "name": "id", "type": "uuid", "pk": true },
                    { "name": "user", "type": "text" },
                ] },
                { "op": "add_table", "name": "orders", "columns": [
                    { "name": "id", "type": "uuid", "pk": true },
                    { "name": "user_id", "type": "uuid", "not_null": true },
                    { "name": "Unit-Price", "type": "numeric" },
                ] },
                { "op": "relate", "from": "orders.user_id", "to": "users.id" },
            ] }),
        )
        .await;
        let users = edited["ids"]["users"].clone();
        let reserved = of_rule(&edited, "problems", "reserved-word");
        assert_eq!(
            reserved[0]["message"],
            "user in users is a reserved word in SQL: it must be quoted in every query"
        );
        assert_eq!(reserved[0]["severity"], "warning");
        assert_eq!(reserved[0]["owner"], json!({ "brick": users, "column": 2 }));
        let hint = &of_rule(&edited, "problems", "fk-index")[0];
        assert_eq!(hint["severity"], "hint");
        assert_eq!(edited["counts"]["ignored"], 0);

        // The fix of the name to be quoted, applied with the operation it gives
        let quoted = &of_rule(&edited, "problems", "quoted-name")[0];
        assert_eq!(quoted["fixes"][0]["label"], "Rename to unit_price");
        assert_eq!(quoted["fixes"][0]["kind"], "rename");
        let fixed = ok(
            &app,
            "edit_database",
            json!({ "page": page, "operations": [quoted["fixes"][0]["op"].clone()] }),
        )
        .await;
        assert!(of_rule(&fixed, "problems", "quoted-name").is_empty());
        assert_eq!(fixed["columns"]["orders.unit_price"], json!(3));

        // The reserved word ignored on its column: set apart, kept in its definition
        let ignored = ok(
            &app,
            "edit_database",
            json!({ "page": page, "operations": [
                { "op": "ignore", "on": "users.user", "rule": "reserved-word" },
            ] }),
        )
        .await;
        assert!(of_rule(&ignored, "problems", "reserved-word").is_empty());
        assert_eq!(of_rule(&ignored, "ignored", "reserved-word").len(), 1);
        assert_eq!(ignored["counts"]["ignored"], 1);
        let text: String = board
            .connect()
            .query_row(
                "SELECT text FROM brick WHERE id = ?1",
                [users.as_i64().expect("an id")],
                |row| row.get(0),
            )
            .expect("users");
        assert!(
            text.contains(r#""note":null,"ignore":["reserved-word"]}"#),
            "{text}"
        );

        // An ignore names its object
        let (refused, _) = tool(
            &app,
            "edit_database",
            json!({ "page": page, "operations": [{ "op": "ignore", "rule": "x" }] }),
        )
        .await;
        assert!(refused);

        // Stop ignoring the reserved word; turn the index check off for the page
        let checked = ok(
            &app,
            "edit_database",
            json!({ "page": page, "operations": [
                { "op": "ignore", "on": "users.user", "rule": "reserved-word", "ignored": false },
                { "op": "checks", "checks": { "off": ["fk-index"] } },
            ] }),
        )
        .await;
        assert_eq!(of_rule(&checked, "problems", "reserved-word").len(), 1);
        assert!(of_rule(&checked, "problems", "fk-index").is_empty());

        // A relation's action changed by its columns; the fix of what it breaks applied
        let set = ok(
            &app,
            "edit_database",
            json!({ "page": page, "operations": [
                { "op": "set_relation", "from": "orders.user_id", "to": "users.id",
                  "on_delete": "set null" },
            ] }),
        )
        .await;
        let set_null = &of_rule(&set, "problems", "set-null")[0];
        assert_eq!(
            set_null["message"],
            "orders.user_id is not null: On delete set null cannot apply"
        );
        assert_eq!(
            set_null["fixes"][1]["op"],
            json!({ "op": "set_relation", "from": "orders.user_id", "to": "users.id",
                    "on_delete": "no action" })
        );
        let undone = ok(
            &app,
            "edit_database",
            json!({ "page": page, "operations": [set_null["fixes"][1]["op"].clone()] }),
        )
        .await;
        assert!(of_rule(&undone, "problems", "set-null").is_empty());

        // read_whiteboard gives the checks and the counts
        let read = ok(&app, "read_whiteboard", json!({ "page": page })).await;
        let database = &read["database"];
        assert_eq!(database["checks"]["off"], json!(["fk-index"]));
        assert_eq!(database["checks"]["naming"]["tables"], "consistent");
        assert_eq!(database["problems"]["warning"], 1, "{database}");
        assert_eq!(database["tables"][0]["columns"][1]["ignore"], json!([]));
    });
}

#[test]
fn the_page_settings_hold_its_checks() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let page = send_json(
            &app,
            "POST",
            "/v1/pages",
            &json!({ "section": 1, "kind": "diagram", "diagram": "database" }),
        )
        .await
        .json();
        let id = page["id"].as_i64().expect("an id");

        let set = send_json(
            &app,
            "PATCH",
            &format!("/v1/pages/{id}"),
            &json!({ "settings": { "checks": { "off": ["lone-table"], "naming": { "tables": "PascalCase" } } } }),
        )
        .await;
        assert_eq!(set.status, StatusCode::OK);
        assert_eq!(
            set.json()["settings"],
            json!({ "checks": { "off": ["lone-table"], "naming": {
                "tables": "PascalCase", "columns": "consistent", "number": "any", "fkSuffix": false
            } } })
        );

        for checks in [
            json!({ "off": ["nonsense"] }),
            json!({ "naming": { "tables": "kebab" } }),
            json!({ "size": 2 }),
        ] {
            let refused = send_json(
                &app,
                "PATCH",
                &format!("/v1/pages/{id}"),
                &json!({ "settings": { "checks": checks } }),
            )
            .await;
            assert_eq!(refused.status, StatusCode::BAD_REQUEST, "{checks}");
        }

        let found = get(&app, &format!("/v1/pages/{id}/problems"), &[]).await;
        assert_eq!(
            found.json()["counts"],
            json!({ "error": 0, "warning": 0, "hint": 0, "ignored": 0 })
        );
    });
}
