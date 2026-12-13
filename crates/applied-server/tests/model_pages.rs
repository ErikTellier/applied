// One database model on several pages (docs/specs/database-model-pages.md), driven as an agent and
// the page drive it: a view made under its main page gives the main page's objects their keys; a
// table placed on it is the same table, an edit on either page shows on both; relations are drawn
// on every page holding both their tables, and deleted from the model when deleted on one; a table
// made on a view gets its copy on the main page; the Problems are the model's; a table deleted
// from the model goes from every page and comes back with its restore; a main page is deleted
// only with its views.

mod common;

use std::sync::Arc;

use applied_server::http::App;
use applied_server::models::key_of;
use axum::http::StatusCode;
use common::{TempBoard, request, send_json, serve};
use rusqlite::Connection;
use serde_json::{Value, json};

async fn post_mcp(app: &Arc<App>, message: &Value) -> common::Answer {
    let token = format!("Bearer {}", app.agents.token());
    request(
        app,
        "POST",
        "/mcp",
        &[
            ("content-type", "application/json"),
            ("authorization", token.as_str()),
        ],
        serde_json::to_vec(message).expect("JSON"),
    )
    .await
}

async fn tool(app: &Arc<App>, name: &str, arguments: Value) -> (bool, Value) {
    let answer = post_mcp(
        app,
        &json!({ "jsonrpc": "2.0", "id": 1, "method": "tools/call",
                 "params": { "name": name, "arguments": arguments } }),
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

// The tables of a page's region: (id, name, key, text, height), by id
fn tables(connection: &Connection, page: i64) -> Vec<(i64, String, Option<u64>, String, f64)> {
    let region: i64 = connection
        .query_row("SELECT region FROM page WHERE id = ?1", [page], |row| {
            row.get(0)
        })
        .expect("page");
    let area = applied_server::agents::Region::of(region as u32);
    let mut statement = connection
        .prepare(
            "SELECT id, text, height FROM brick WHERE role = 1 AND x >= ?1 AND x < ?2 AND y >= ?3 AND y < ?4 ORDER BY id",
        )
        .expect("query");
    statement
        .query_map([area.min.0, area.max.0, area.min.1, area.max.1], |row| {
            let text: String = row.get(1)?;
            let name = serde_json::from_str::<Value>(&text)
                .ok()
                .and_then(|value| value["name"].as_str().map(str::to_owned))
                .unwrap_or_default();
            Ok((row.get(0)?, name, key_of(&text), text, row.get(2)?))
        })
        .expect("rows")
        .collect::<Result<_, _>>()
        .expect("tables")
}

// The relations' arrows of a page: (id, key, start brick, end brick)
fn relations(connection: &Connection, page: i64) -> Vec<(i64, Option<u64>, i64, i64)> {
    let region: i64 = connection
        .query_row("SELECT region FROM page WHERE id = ?1", [page], |row| {
            row.get(0)
        })
        .expect("page");
    let area = applied_server::agents::Region::of(region as u32);
    let mut statement = connection
        .prepare(
            "SELECT id, text, start_brick, end_brick FROM arrow WHERE role = 4 AND start_x >= ?1 AND start_x < ?2 AND start_y >= ?3 AND start_y < ?4 ORDER BY id",
        )
        .expect("query");
    statement
        .query_map([area.min.0, area.max.0, area.min.1, area.max.1], |row| {
            let text: String = row.get(1)?;
            Ok((row.get(0)?, key_of(&text), row.get(2)?, row.get(3)?))
        })
        .expect("rows")
        .collect::<Result<_, _>>()
        .expect("relations")
}

fn named<'a>(
    list: &'a [(i64, String, Option<u64>, String, f64)],
    name: &str,
) -> &'a (i64, String, Option<u64>, String, f64) {
    list.iter()
        .find(|table| table.1 == name)
        .unwrap_or_else(|| panic!("no {name} in {list:?}"))
}

#[test]
fn one_model_is_shown_and_edited_on_several_pages() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let answer = send_json(&app, "PUT", "/v1/agents", &json!({ "mode": "write" })).await;
        assert_eq!(answer.status, StatusCode::OK);
        let _held = app.baker.hold();

        let main = ok(
            &app,
            "create_page",
            json!({ "title": "Shop", "kind": "diagram", "type": "database" }),
        )
        .await["page"]
            .as_i64()
            .expect("page");
        ok(
            &app,
            "edit_database",
            json!({ "page": main, "operations": [
                { "op": "add_table", "name": "customers", "columns": [{ "name": "id", "type": "uuid", "pk": true }] },
                { "op": "add_table", "name": "orders", "columns": [
                    { "name": "id", "type": "uuid", "pk": true },
                    { "name": "customer_id", "type": "uuid", "not_null": true },
                ] },
                { "op": "add_table", "name": "invoices", "columns": [
                    { "name": "id", "type": "uuid", "pk": true },
                    { "name": "order_id", "type": "uuid", "not_null": true },
                ] },
                { "op": "relate", "from": "orders.customer_id", "to": "customers.id" },
                { "op": "relate", "from": "invoices.order_id", "to": "orders.id" },
            ] }),
        )
        .await;
        let connection = board.connect();
        // A page with no view: nothing keyed
        assert!(
            tables(&connection, main)
                .iter()
                .all(|table| table.2.is_none())
        );

        // A view, under its main page: the main page's objects and relations get their keys
        let made = ok(
            &app,
            "create_page",
            json!({ "view_of": main, "title": "Billing" }),
        )
        .await;
        let view = made["page"].as_i64().expect("view");
        assert_eq!(made["parent"], json!(main));
        let notebook = send_json(&app, "GET", "/v1/board", &Value::Null)
            .await
            .json();
        let listed = notebook["notebook"]["pages"]
            .as_array()
            .expect("pages")
            .iter()
            .find(|page| page["id"] == json!(view))
            .cloned()
            .expect("the view listed");
        assert_eq!(listed["settings"]["model"], json!(main));
        assert!(
            tables(&connection, main)
                .iter()
                .all(|table| table.2.is_some())
        );
        assert!(relations(&connection, main).iter().all(|r| r.1.is_some()));

        // Two tables placed: the same definitions, their relation drawn on the view
        ok(
            &app,
            "edit_database",
            json!({ "page": view, "operations": [{ "op": "place", "tables": ["invoices", "orders"] }] }),
        )
        .await;
        let on_view = tables(&connection, view);
        let on_main = tables(&connection, main);
        assert_eq!(on_view.len(), 2);
        assert_eq!(named(&on_view, "orders").3, named(&on_main, "orders").3);
        let drawn = relations(&connection, view);
        assert_eq!(drawn.len(), 1, "{drawn:?}");
        assert_eq!(drawn[0].2, named(&on_view, "invoices").0);
        assert_eq!(drawn[0].3, named(&on_view, "orders").0);

        // An edit on the view is on the main page: the column, the size
        ok(
            &app,
            "edit_database",
            json!({ "page": view, "operations": [{ "op": "add_column", "table": "orders", "name": "placed_at", "type": "timestamptz" }] }),
        )
        .await;
        let (on_view, on_main) = (tables(&connection, view), tables(&connection, main));
        assert!(named(&on_main, "orders").3.contains("placed_at"));
        assert_eq!(named(&on_main, "orders").3, named(&on_view, "orders").3);
        assert_eq!(named(&on_main, "orders").4, named(&on_view, "orders").4);

        // A relation's other end elsewhere is named by read_whiteboard
        let read = ok(&app, "read_whiteboard", json!({ "page": view })).await;
        assert_eq!(read["model"]["main"], json!(main), "{read}");
        assert_eq!(
            read["model"]["elsewhere"],
            json!([{ "from": "orders.customer_id", "to": "customers.id" }])
        );

        // A table made on the view is in the model: its copy on the main page
        ok(
            &app,
            "edit_database",
            json!({ "page": view, "operations": [{ "op": "add_table", "name": "refunds" }] }),
        )
        .await;
        let refunds_key = named(&tables(&connection, view), "refunds").2;
        assert!(refunds_key.is_some());
        assert_eq!(named(&tables(&connection, main), "refunds").2, refunds_key);
        // ...and a name of the model is placed, not made again
        let (refused, _) = tool(
            &app,
            "edit_database",
            json!({ "page": view, "operations": [{ "op": "add_table", "name": "customers" }] }),
        )
        .await;
        assert!(refused);

        // Customers put on the view: its relation drawn
        ok(
            &app,
            "edit_database",
            json!({ "page": view, "operations": [{ "op": "place", "tables": ["customers"] }] }),
        )
        .await;
        assert_eq!(relations(&connection, view).len(), 2);

        // The Problems are the model's: a table without a key made on the main page shows on the
        // view, named by the main page's id
        ok(
            &app,
            "edit_database",
            json!({ "page": main, "operations": [{ "op": "add_table", "name": "notes", "columns": [{ "name": "body", "type": "text" }] }] }),
        )
        .await;
        let problems = send_json(
            &app,
            "GET",
            &format!("/v1/pages/{view}/problems"),
            &Value::Null,
        )
        .await
        .json();
        let notes = named(&tables(&connection, main), "notes").0;
        // Design hints aside (docs/specs/database-design-checks.md)
        let not_hints: Vec<&Value> = problems["problems"]
            .as_array()
            .expect("problems")
            .iter()
            .filter(|problem| problem["severity"] != "hint")
            .collect();
        assert_eq!(
            json!(not_hints),
            json!([{ "rule": "no-primary-key", "severity": "error",
                     "message": "notes has no primary key", "bricks": [notes],
                     "arrows": [], "columns": [], "owner": { "brick": notes }, "fixes": [],
                     "page": main }])
        );

        // A view made through the API as the front makes it: no section, its main page's taken
        let second = send_json(&app, "POST", "/v1/pages", &json!({ "view_of": main }))
            .await
            .json();
        assert_eq!(second["parent"], json!(main));
        assert_eq!(second["settings"], json!({ "model": main }));
        let second = second["id"].as_i64().expect("view");
        assert_eq!(
            send_json(&app, "DELETE", &format!("/v1/pages/{second}"), &Value::Null)
                .await
                .status,
            StatusCode::OK
        );

        // The model as the front reads it
        let model = send_json(&app, "GET", &format!("/v1/models/{view}"), &Value::Null)
            .await
            .json();
        assert_eq!(model["id"], json!(main));
        assert_eq!(model["pages"].as_array().map(Vec::len), Some(2));
        let orders = model["objects"]
            .as_array()
            .expect("objects")
            .iter()
            .find(|object| object["name"] == "orders")
            .cloned()
            .expect("orders");
        assert_eq!(orders["copies"].as_array().map(Vec::len), Some(2));

        // A relation deleted on the view, where both its tables are, leaves the model
        let (arrow, key, _, _) = relations(&connection, view)
            .into_iter()
            .find(|r| r.2 == named(&tables(&connection, view), "orders").0)
            .expect("orders → customers");
        let version: i64 = connection
            .query_row("SELECT version FROM board", [], |row| row.get(0))
            .expect("version");
        let answer = send_json(
            &app,
            "POST",
            &format!("/v1/board/{version}/changes"),
            &json!({ "changes": [{ "op": "delete", "kind": "arrow", "id": arrow }] }),
        )
        .await;
        assert_eq!(answer.status, StatusCode::OK, "{}", answer.json());
        assert!(relations(&connection, main).iter().all(|r| r.1 != key));

        // orders deleted from the model but on the view (the view deletes its own copy): every
        // other copy goes, and its restore gives them back
        let orders_key = named(&tables(&connection, main), "orders").2.expect("key");
        let removed = send_json(
            &app,
            "POST",
            &format!("/v1/models/{main}/remove"),
            &json!({ "keys": [orders_key], "except": view }),
        )
        .await
        .json();
        assert!(
            tables(&connection, main)
                .iter()
                .all(|table| table.1 != "orders")
        );
        assert_eq!(
            named(&tables(&connection, view), "orders").2,
            Some(orders_key)
        );
        let answer = send_json(
            &app,
            "POST",
            &format!("/v1/models/{main}/restore"),
            &json!({ "changes": removed["restore"] }),
        )
        .await;
        assert_eq!(answer.status, StatusCode::OK, "{}", answer.json());
        assert_eq!(
            named(&tables(&connection, main), "orders").2,
            Some(orders_key)
        );
        // ...with its relation to invoices on the main page (no copy made twice)
        let orders_main = named(&tables(&connection, main), "orders").0;
        assert_eq!(
            relations(&connection, main)
                .iter()
                .filter(|r| r.3 == orders_main || r.2 == orders_main)
                .count(),
            1
        );

        // A main page with views is deleted only with them; both come back
        let answer = request(
            &app,
            "DELETE",
            &format!("/v1/pages/{main}"),
            &[],
            Vec::new(),
        )
        .await;
        assert_eq!(answer.status, StatusCode::CONFLICT);
        let answer = request(
            &app,
            "DELETE",
            &format!("/v1/pages/{main}?with_views=true"),
            &[],
            Vec::new(),
        )
        .await;
        assert_eq!(answer.status, StatusCode::OK);
        let deleted = answer.json();
        assert_eq!(deleted["views"].as_array().map(Vec::len), Some(1));
        assert_eq!(
            send_json(&app, "GET", &format!("/v1/models/{view}"), &Value::Null)
                .await
                .status,
            StatusCode::NOT_FOUND
        );
    });
}
