// A database page through the server (docs/specs/database-diagram.md, step DB1): a project of before
// opens unchanged; a page of the kind, its level and its deletion; a table's and a relation's
// definitions stored, logged, sent live and baked; the page's whole reading with its marks; and the
// agents' two tools, whose edits are one step of the journal each and never overlap what they place.

use crate::common;

use std::sync::Arc;

use applied_contracts::arrow::decode_arrows;
use applied_contracts::chunk::decode_chunk;
use applied_server::db::{MIGRATIONS, migrate, migrate_with};
use applied_server::http::App;
use axum::http::StatusCode;
use common::{
    Alone, TempBoard, describe, get, gunzip, plain, post_changes, request, send_json, serve,
    stored_chunk,
};
use rusqlite::Connection;
use serde_json::{Value, json};

const CUSTOMERS: &str = r#"{"kind":"table","name":"customers","next":3,"columns":[{"id":1,"name":"id","type":"bigint","key":true},{"id":2,"name":"email","type":"text"}]}"#;
const ORDERS: &str = r#"{"kind":"table","name":"orders","next":3,"columns":[{"id":1,"name":"id","type":"bigint","key":true},{"id":2,"name":"customer_id","type":"uuid"}]}"#;
const RELATION: &str = r#"{"kind":"relation","pairs":[[2,1]],"fromEnd":"many","toEnd":"one"}"#;

// A table's brick
fn block(x: i64, y: i64, definition: &str) -> Value {
    json!({
        "x": x, "y": y, "width": 236, "height": 116, "fill": 0, "border": 0, "dashed": false,
        "text": "", "textSize": 0, "shape": 10, "handSized": true, "color": 2,
        "definition": definition,
    })
}

// An agent's call: its answer, or what it was refused for
pub async fn call(app: &Arc<App>, name: &str, arguments: Value) -> Result<Value, String> {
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
    .await
    .json();
    let result = &answer["result"];
    let text = result["content"][0]["text"]
        .as_str()
        .unwrap_or_else(|| panic!("no answer: {answer}"));

    if result["isError"] == json!(true) {
        Err(text.to_owned())
    } else {
        Ok(serde_json::from_str(text).expect("JSON"))
    }
}

pub async fn ok(app: &Arc<App>, name: &str, arguments: Value) -> Value {
    call(app, name, arguments)
        .await
        .unwrap_or_else(|refused| panic!("{name} refused: {refused}"))
}

// A database page, agents let in
pub async fn database_page(app: &Arc<App>) -> i64 {
    send_json(app, "PUT", "/v1/agents", &json!({ "mode": "write" })).await;
    ok(
        app,
        "create_page",
        json!({ "title": "Shop", "kind": "database" }),
    )
    .await["page"]
        .as_i64()
        .expect("a page")
}

pub async fn undo(app: &Arc<App>) {
    let answer = send_json(app, "POST", "/v1/agents/undo", &json!({})).await;
    assert_eq!(answer.status, StatusCode::OK, "{}", answer.json());
}

#[test]
fn opens_a_project_of_before_unchanged() {
    let board = TempBoard::new();
    let mut connection = board.connect();
    let at = MIGRATIONS
        .iter()
        .position(|migration| migration.0 == "20270227000000_database_pages.sql")
        .expect("the migration");
    migrate_with(&mut connection, &MIGRATIONS[..at]).expect("migrated before it");
    connection
        .execute_batch(
            "INSERT INTO section (id, name, ord) SELECT 9, 'Avant', 9 WHERE NOT EXISTS (SELECT 1 FROM section WHERE id = 9);
             INSERT INTO page (section, ord, title, region, kind) VALUES (9, 0, 'Values', 77, 1);
             INSERT INTO brick (x, y, width, height, fill, border, dashed, text, text_size, shape, color, cell_x, cell_y)
             VALUES (0, 0, 200, 120, 4, 1, 1, 'Avant', 3, 9, 6, 0, 0);
             INSERT INTO brick_change (seq, brick_id, op, x) VALUES (1, 1, 0, 0);",
        )
        .expect("a board of before");

    migrate(&mut connection).expect("migrated");

    let read = |sql: &str| -> Vec<String> {
        connection
            .prepare(sql)
            .expect("prepared")
            .query_map([], |row| row.get(0))
            .expect("rows")
            .collect::<Result<_, _>>()
            .expect("texts")
    };
    assert_eq!(
        read("SELECT text || shape || definition FROM brick"),
        ["Avant9"]
    );
    assert_eq!(read("SELECT definition FROM brick_change"), [""]);
    assert_eq!(
        read("SELECT title || kind || level FROM page WHERE region = 77"),
        ["Values10"]
    );
    assert_eq!(read("PRAGMA integrity_check"), ["ok"]);

    // The checks widened hold in this connection and in the next ones
    for connection in [connection, board.connect()] {
        connection
            .execute("UPDATE page SET kind = 2 WHERE region = 77", [])
            .expect("a database page");
        assert!(connection.execute("UPDATE page SET kind = 3", []).is_err());
        assert!(
            connection
                .execute("UPDATE brick SET shape = 12", [])
                .is_err()
        );
    }
}

#[test]
fn gives_the_pages_saved_before_their_new_sizes_once() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let page = database_page(&app).await;
        ok(
            &app,
            "edit_database",
            json!({ "page": page, "summary": "Two tables, their tie, an enum", "changes": [
                { "op": "add_table", "name": "customers", "columns": [{ "name": "id", "type": "bigint", "key": true }] },
                { "op": "add_table", "name": "orders", "columns": [
                    { "name": "id", "type": "bigint", "key": true },
                    { "name": "customer_id", "type": "bigint", "references": "customers" },
                ] },
                { "op": "add_enum", "name": "state", "values": ["open", "closed"] },
            ] }),
        )
        .await;
    });

    // As a file of before kept them: larger tables, a narrow enum with a table close at its right
    let mut connection = board.connect();
    // The page's own corner of the board, far from the first page's
    let (left, top): (f64, f64) = connection
        .query_row(
            "SELECT x, y FROM brick WHERE definition LIKE '%\"customers\"%'",
            [],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .expect("a corner");

    for (name, x, y, width, height) in [
        ("customers", 0.0, 0.0, 236.0, 88.0),
        ("orders", 200.0, 400.0, 300.0, 116.0),
        ("state", 40.0, 400.0, 150.0, 90.0),
    ] {
        connection
            .execute(
                "UPDATE brick SET x = ?1, y = ?2, width = ?3, height = ?4 WHERE definition LIKE ?5",
                (
                    left + x,
                    top + y,
                    width,
                    height,
                    format!("%\"name\":\"{name}\"%"),
                ),
            )
            .expect("a block of before");
    }

    connection
        .execute_batch(
            "UPDATE arrow SET start_y = 1, end_y = 1;
             INSERT INTO meta (key, value) VALUES ('database_sizes_to_fit', 1);",
        )
        .expect("a file of before");
    migrate(&mut connection).expect("opened again");

    let boxes = |connection: &Connection| -> Vec<(f64, f64, f64, f64)> {
        connection
            .prepare("SELECT x, y, width, height FROM brick WHERE definition <> '' ORDER BY id")
            .expect("prepared")
            .query_map([], |row| {
                let (x, y): (f64, f64) = (row.get(0)?, row.get(1)?);
                Ok((x - left, y - top, row.get(2)?, row.get(3)?))
            })
            .expect("rows")
            .collect::<Result<_, _>>()
            .expect("boxes")
    };
    let now = boxes(&connection);
    assert_eq!(now[0], (0.0, 0.0, 232.0, 22.0 + 10.0 + 26.0));
    assert_eq!(now[1].3, 22.0 + 10.0 + 2.0 * 26.0);
    // The enum is wider than it was: it leaves the table beside it, which stays
    assert_eq!((now[1].0, now[1].1), (200.0, 400.0));
    assert!(now[2].2 > 150.0);

    for (i, a) in now.iter().enumerate() {
        for b in &now[i + 1..] {
            assert!(
                a.0 + a.2 <= b.0 || b.0 + b.2 <= a.0 || a.1 + a.3 <= b.1 || b.1 + b.3 <= a.1,
                "{a:?} covers {b:?}"
            );
        }
    }

    // The relation is on its rows again: the second of orders, the first of customers
    let ends: (f64, f64) = connection
        .query_row("SELECT start_y, end_y FROM arrow", [], |row| {
            Ok((row.get(0)?, row.get(1)?))
        })
        .expect("the relation");
    assert_eq!(
        (ends.0 - top, ends.1 - top),
        (400.0 + 22.0 + 5.0 + 39.0, 22.0 + 5.0 + 13.0)
    );

    // Once: a size given since is left alone
    connection
        .execute(
            "UPDATE brick SET width = 500 WHERE id = (SELECT min(id) FROM brick)",
            [],
        )
        .expect("another size");
    migrate(&mut connection).expect("opened a third time");
    assert_eq!(boxes(&connection)[0].2, 500.0);
}

#[test]
fn makes_a_database_page_with_its_level_and_gives_it_back() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let made = send_json(
            &app,
            "POST",
            "/v1/pages",
            &json!({ "section": 1, "title": "Shop", "kind": "database" }),
        )
        .await
        .json();
        assert_eq!(
            (&made["kind"], &made["level"]),
            (&json!("database"), &json!("all"))
        );
        let url = format!("/v1/pages/{}", made["id"]);

        for (level, status) in [("keys", StatusCode::OK), ("some", StatusCode::BAD_REQUEST)] {
            let answer = send_json(&app, "PATCH", &url, &json!({ "level": level })).await;
            assert_eq!(answer.status, status);
        }

        let read = get(&app, &format!("{url}/database"), &[]).await.json();
        assert_eq!(read["level"], json!("keys"));
        assert_eq!(read["tables"], json!([]));

        let deleted = send_json(&app, "DELETE", &url, &json!({})).await.json();
        let page = deleted.get("page").unwrap_or(&deleted).clone();
        assert_eq!(
            get(&app, &format!("{url}/database"), &[]).await.status,
            StatusCode::NOT_FOUND
        );
        let back = send_json(&app, "POST", "/v1/pages", &page).await.json();
        assert_eq!(
            (&back["kind"], &back["level"]),
            (&json!("database"), &json!("keys"))
        );

        let refused = json!({ "section": 1, "kind": "diagram" });
        let answer = send_json(&app, "POST", "/v1/pages", &refused).await;
        assert_eq!(answer.status, StatusCode::BAD_REQUEST);
    });
}

#[test]
fn stores_sends_and_bakes_a_table_and_a_relation() {
    let board = TempBoard::seeded(&Default::default(), &[]);

    serve(&board, async |app| {
        let connection = board.connect();
        let version: i64 = connection
            .query_row("SELECT version FROM board", [], |row| row.get(0))
            .expect("a version");
        let mut alone = Alone::new(&app, &board);
        let end = |brick: &str, side: u8, x: i64| json!({ "brick": brick, "side": side, "at": 0.5, "x": x, "y": 58 });
        let saved = alone.save(
            version,
            json!([
                { "op": "create", "ref": "a", "brick": block(0, 0, CUSTOMERS) },
                { "op": "create", "ref": "b", "brick": block(400, 0, ORDERS) },
                { "op": "create", "ref": "c", "brick": plain(800, 0) },
                { "kind": "arrow", "op": "create", "ref": "r", "arrow": {
                    "start": end("b", 3, 400), "end": end("a", 1, 236), "width": 1, "dashed": false,
                    "startHead": 9, "endHead": 10, "route": 0, "bends": [], "text": "", "color": 1,
                    "definition": RELATION,
                } },
            ]),
        );
        let id_of = |name: &str| {
            saved
                .ids
                .iter()
                .find(|(reference, _)| reference == name)
                .map(|(_, id)| *id)
                .expect("an id")
        };
        let (a, b, c, r) = (id_of("a"), id_of("b"), id_of("c"), id_of("r"));

        let described = describe(&app).await;
        let live = |id: i64| {
            described["live"]
                .as_array()
                .expect("live")
                .iter()
                .find(|entry| entry["id"] == json!(id))
                .expect("live")["brick"]
                .clone()
        };
        assert_eq!(live(a)["definition"], json!(CUSTOMERS));
        assert!(live(c).get("definition").is_none());

        let logged: String = connection
            .query_row(
                "SELECT definition FROM arrow_change WHERE arrow_id = ?1",
                [r],
                |row| row.get(0),
            )
            .expect("logged");
        assert_eq!(logged, RELATION);

        // Baked the same, the page read whole and its slip told
        alone.bake();
        let chunk = decode_chunk(&gunzip(
            &stored_chunk(&connection, 0, 0).expect("the chunk"),
        ))
        .expect("decoded");
        let at = |id: i64| {
            chunk
                .ids
                .iter()
                .position(|&each| each == id as u64)
                .expect("in the chunk")
        };
        assert_eq!(chunk.bricks.definition(at(b)), ORDERS);
        assert_eq!(chunk.bricks.definition(at(c)), "");
        let rev = describe(&app).await["arrows"]["rev"].clone();
        let arrows = get(&app, &format!("/v1/board/{version}/arrows/{rev}"), &[]).await;
        let (_, arrows) = decode_arrows(&arrows.body).expect("decoded");
        assert_eq!(arrows[0].definition, RELATION);

        let read = get(&app, "/v1/pages/1/database", &[]).await.json();
        assert_eq!(read["tables"][0]["definition"], json!(CUSTOMERS));
        assert_eq!(
            read["relations"],
            json!([{ "id": r, "from": b, "to": a, "definition": RELATION }])
        );
        let rules: Vec<&Value> = read["marks"]
            .as_array()
            .expect("marks")
            .iter()
            .map(|mark| &mark["rule"])
            .collect();
        assert_eq!(
            rules,
            [
                &json!("noPurpose"),
                &json!("noPurpose"),
                &json!("typesDiffer")
            ]
        );
        assert_eq!(read["marks"][0]["underlined"], json!(false));
        assert_eq!(read["marks"][2]["arrow"], json!(r));

        // Refused through the route: a table without its definition, or with one badly written
        drop(alone);

        for definition in ["", RELATION, r#"{"kind":"table","name":"a"}"#] {
            let change =
                json!([{ "op": "update", "id": a, "fields": { "definition": definition } }]);
            let answer = post_changes(&app, &version.to_string(), change).await;
            assert_eq!(answer.status, StatusCode::BAD_REQUEST, "{definition}");
        }
    });
}

// How many bricks and arrows the board holds
fn drawn(connection: &Connection) -> [i64; 2] {
    ["brick", "arrow"].map(|table| {
        connection
            .query_row(&format!("SELECT count(*) FROM {table}"), [], |row| {
                row.get(0)
            })
            .expect("counted")
    })
}

// The boxes of what a page's reading gives, by name
fn boxes(read: &Value) -> Vec<(String, [f64; 4])> {
    ["tables", "enums", "types"]
        .iter()
        .flat_map(|what| read[*what].as_array().expect("a list"))
        .map(|item| {
            let side = |name: &str| item[name].as_f64().expect("a number");
            (
                item["name"].as_str().expect("a name").to_owned(),
                [side("x"), side("y"), side("width"), side("height")],
            )
        })
        .collect()
}

pub fn assert_apart(read: &Value) {
    let all = boxes(read);

    for (i, (name, a)) in all.iter().enumerate() {
        for (other, b) in &all[i + 1..] {
            assert!(
                a[0] + a[2] <= b[0]
                    || b[0] + b[2] <= a[0]
                    || a[1] + a[3] <= b[1]
                    || b[1] + b[3] <= a[1],
                "{name} {a:?} over {other} {b:?}"
            );
        }
    }
}

#[test]
fn draws_forty_tables_in_one_call_undone_in_one_step() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let page = database_page(&app).await;
        let mut changes: Vec<Value> = (0..40)
            .map(|i| {
                let mut columns = vec![json!({ "name": "id", "type": "bigserial", "key": true })];
                columns.extend((0..i % 9).map(|k| json!({ "name": format!("c{k}"), "type": "varchar(80)", "empty": true })));

                // One of three stands alone; the others point at a table given later or before
                if i % 3 != 0 {
                    columns.push(json!({ "name": "parent_id", "references": format!("t{}", (i * 7 + 5) % 40), "onDelete": "cascade" }));
                }

                json!({ "op": "add_table", "name": format!("t{i}"), "purpose": format!("Table {i}"), "columns": columns })
            })
            .collect();
        changes.push(json!({ "op": "add_enum", "name": "status", "values": ["new", { "name": "paid", "purpose": "Money received" }] }));
        changes.push(json!({ "op": "add_group", "name": "Sales", "tables": ["t1", "t2", "t30"], "color": "green" }));
        let made = ok(
            &app,
            "edit_database",
            json!({ "page": page, "changes": changes }),
        )
        .await;
        assert_eq!(
            made["added"],
            json!({ "enums": 1, "groups": 1, "relations": 26, "tables": 40 })
        );
        assert_eq!(made["marks"], json!([]));

        let read = ok(&app, "read_database", json!({ "page": page })).await;
        assert_apart(&read);
        let table = &read["tables"][1];
        // Its row in the layers is called by its name
        let layers = get(&app, &format!("/v1/pages/{page}/layers"), &[]).await;
        assert!(
            layers.json().to_string().contains(r#""text":"t39""#),
            "{}",
            layers.json()
        );
        assert_eq!(table["group"], json!("Sales"));
        // A linking column takes the number its key counts
        assert_eq!(table["columns"][2]["type"], json!("bigint"));
        assert_eq!(read["relations"][0]["onDelete"], json!("cascade"));
        assert_eq!(read["groups"][0]["tables"], json!(["t1", "t2", "t30"]));

        // What is in the group's frame is the group's
        let connection = board.connect();
        let inside: i64 = connection
            .query_row(
                "SELECT count(*) FROM brick JOIN brick AS frame ON frame.shape = 5
                 WHERE brick.shape IN (10, 11) AND brick.x < frame.x + frame.width AND frame.x < brick.x + brick.width
                   AND brick.y < frame.y + frame.height AND frame.y < brick.y + brick.height",
                [],
                |row| row.get(0),
            )
            .expect("counted");
        assert_eq!(inside, 3);

        undo(&app).await;
        assert_eq!(drawn(&connection), [0, 0]);
    });
}

#[test]
fn relates_by_several_columns_whatever_the_names() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let page = database_page(&app).await;
        let edit = |changes: Value| {
            let arguments = json!({ "page": page, "changes": changes });
            let app = &app;
            async move { call(app, "edit_database", arguments).await }
        };
        let read = async || ok(&app, "read_database", json!({ "page": page })).await;
        let id = json!({ "name": "id", "type": "uuid", "key": true });
        let tenant = json!({ "name": "tenant_id", "type": "uuid", "key": true });

        // Rights over areas that hold others, each customer's apart; "grant" is a word SQL keeps
        let answer = edit(json!([
            { "op": "add_table", "name": "area", "columns": [tenant, id, { "name": "parent_id", "empty": true }] },
            { "op": "add_table", "name": "badge", "columns": [tenant, id] },
            { "op": "add_table", "name": "grant", "columns": [
                tenant, { "name": "badge_id", "key": true }, { "name": "area_id", "key": true }, { "name": "code", "unique": true },
            ] },
            { "op": "relate", "from": "grant", "to": "badge", "pairs": [["tenant_id", "tenant_id"], ["badge_id", "id"]], "onDelete": "cascade" },
            { "op": "relate", "from": "grant", "to": "area", "pairs": [["tenant_id", "tenant_id"], ["area_id", "id"]] },
            { "op": "relate", "from": "area", "to": "area", "pairs": [["tenant_id", "tenant_id"], ["parent_id", "id"]] },
        ]))
        .await
        .expect("made");
        assert_eq!(answer["added"], json!({ "relations": 3, "tables": 3 }));
        let made = read().await;
        assert_eq!(
            made["relations"],
            json!([
                { "from": "grant", "to": "badge", "pairs": [["tenant_id", "tenant_id"], ["badge_id", "id"]], "ends": "many to one", "onDelete": "cascade" },
                { "from": "grant", "to": "area", "pairs": [["tenant_id", "tenant_id"], ["area_id", "id"]], "ends": "many to one" },
                { "from": "area", "to": "area", "pairs": [["tenant_id", "tenant_id"], ["parent_id", "id"]], "ends": "many to one" },
            ])
        );
        // The columns that pointed took the type of what they point at
        assert_eq!(made["tables"][2]["columns"][1]["type"], json!("uuid"));

        // One line each, on the row of its last pair
        let connection = board.connect();
        let rows = connection
            .prepare("SELECT start_y - brick.y FROM arrow JOIN brick ON brick.id = start_brick ORDER BY arrow.id")
            .expect("prepared")
            .query_map([], |row| row.get::<_, f64>(0))
            .expect("rows")
            .collect::<Result<Vec<_>, _>>()
            .expect("places");
        let row = |at: f64| 22.0 + 5.0 + 26.0 * at + 13.0;
        assert_eq!(rows, [row(1.0), row(2.0), row(2.0)]);

        for (refused, why) in [
            (
                json!({ "op": "relate", "from": "grant", "to": "badge" }),
                "several columns (tenant_id, id)",
            ),
            (
                json!({ "op": "add_column", "table": "grant", "name": "b", "references": "badge" }),
                "several columns",
            ),
            (
                json!({ "op": "relate", "from": "grant", "to": "badge", "pairs": [["badge_id", "id"], ["tenant_id", "tenant_id"]] }),
                "already",
            ),
            (
                json!({ "op": "relate", "from": "grant", "to": "badge", "pairs": [["badge_id", "id"], ["badge_id", "tenant_id"]] }),
                "once on each side",
            ),
            (
                json!({ "op": "relate", "from": "grant.badge_id", "to": "badge", "pairs": [["badge_id", "id"]] }),
                "the tables alone",
            ),
            (
                json!({ "op": "relate", "from": "area", "to": "area", "pairs": [["id", "id"]] }),
                "itself",
            ),
            (
                json!({ "op": "relate", "from": "grant", "to": "badge", "pairs": [] }),
                "1 to 32",
            ),
            (
                json!({ "op": "relate", "from": "grant", "to": "badge", "pairs": [["nothing", "id"]] }),
                "nothing",
            ),
        ] {
            let error = edit(json!([refused])).await.expect_err("refused");
            assert!(error.contains(why), "{error}");
        }

        // Changed by one of its columns' names, then deleted with one of them, whole, and given back
        edit(json!([{ "op": "update_relation", "from": "grant.badge_id", "to": "badge", "pairs": [["code", "id"]], "ends": "one to one" }]))
            .await
            .expect("changed");
        assert_eq!(
            read().await["relations"][0],
            json!({ "from": "grant.code", "to": "badge.id", "ends": "one to one", "onDelete": "cascade" })
        );
        undo(&app).await;
        assert_eq!(read().await, made);
        edit(json!([{ "op": "delete_column", "table": "grant", "column": "area_id" }]))
            .await
            .expect("deleted");
        assert_eq!(read().await["relations"].as_array().map(Vec::len), Some(2));
        undo(&app).await;
        // An arrow given back has a new id, so it is read last
        let back = read().await["relations"].clone();
        for relation in made["relations"].as_array().expect("relations") {
            assert!(
                back.as_array().expect("relations").contains(relation),
                "{relation}"
            );
        }
    });
}

#[test]
fn keeps_schemas_rules_conditions_types_and_ties_nothing_guarantees() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let page = database_page(&app).await;
        let edit = |changes: Value| {
            let arguments = json!({ "page": page, "changes": changes });
            let app = &app;
            async move { call(app, "edit_database", arguments).await }
        };
        let read = async || ok(&app, "read_database", json!({ "page": page })).await;
        let id = json!({ "name": "id", "type": "uuid", "key": true });
        let answer = edit(json!([
            { "op": "add_type", "schema": "web", "name": "mail", "base": "varchar(120)", "check": "value like '%@%'", "purpose": "An address one can write to" },
            { "op": "add_enum", "schema": "web", "name": "state", "values": ["on"] },
            { "op": "add_enum", "schema": "back", "name": "state", "values": ["off"] },
            { "op": "add_table", "schema": "web", "name": "visit", "purpose": "One stay", "columns": [
                id, { "name": "mail", "type": "mail" }, { "name": "state", "type": "web.state" }, { "name": "left_at", "type": "date", "empty": true },
              ],
              "indexes": [{ "name": "open", "unique": true, "columns": ["mail"], "condition": "left_at is null" }],
              "rules": [{ "name": "in_order", "check": "left_at > came_at", "purpose": "Nobody leaves first" }, { "check": "mail <> ''" }] },
            { "op": "add_table", "schema": "back", "name": "visit", "purpose": "One stay, told", "columns": [
                id, { "name": "visit_id", "references": "web.visit", "enforced": false }, { "name": "mail", "type": "varchar" },
              ] },
            { "op": "relate", "from": "back.visit.mail", "to": "web.visit.mail", "enforced": false },
        ]))
        .await
        .expect("made");
        assert_eq!(
            answer["added"],
            json!({ "enums": 2, "relations": 2, "tables": 2, "types": 1 })
        );
        // Two of one name in two schemas are no slip, nor a named type pointing at what it is made of
        assert_eq!(answer["marks"], json!([]));

        let made = read().await;
        let kept = |value: &Value, names: &[&str]| -> Value {
            names.iter().map(|name| value[*name].clone()).collect()
        };
        assert_eq!(
            kept(
                &made["types"][0],
                &["schema", "name", "base", "size", "check"]
            ),
            json!(["web", "mail", "varchar", "120", "value like '%@%'"])
        );
        let visit = &made["tables"][0];
        assert_eq!(kept(visit, &["schema", "name"]), json!(["web", "visit"]));
        assert_eq!(visit["indexes"][0]["condition"], json!("left_at is null"));
        assert_eq!(
            visit["rules"],
            json!([
                { "name": "in_order", "check": "left_at > came_at", "purpose": "Nobody leaves first" },
                { "check": "mail <> ''" },
            ])
        );
        assert_eq!(
            made["relations"][1],
            json!({ "from": "back.visit.visit_id", "to": "web.visit.id", "ends": "many to one", "enforced": false })
        );
        assert_apart(&made);
        let connection = board.connect();
        let dotted: i64 = connection
            .query_row("SELECT count(*) FROM arrow WHERE dashed = 2", [], |row| {
                row.get(0)
            })
            .expect("counted");
        assert_eq!(dotted, 2);

        for (refused, why) in [
            (
                json!({ "op": "update_table", "table": "visit", "purpose": "?" }),
                "say its schema",
            ),
            (
                json!({ "op": "add_table", "schema": "WEB", "name": "Visit" }),
                "already",
            ),
            (
                json!({ "op": "update_table", "table": "back.visit", "schema": "web" }),
                "already",
            ),
            (
                json!({ "op": "add_enum", "schema": "web", "name": "mail" }),
                "named type web.mail already",
            ),
            (
                json!({ "op": "update_type", "type": "web.state", "base": "text" }),
                "no named type",
            ),
            (
                json!({ "op": "update_table", "table": "back.visit", "rules": [{ "name": "a" }] }),
                "its check",
            ),
            (
                json!({ "op": "update_relation", "from": "back.visit.mail", "to": "web.visit.mail", "onDelete": "cascade" }),
                "not enforced",
            ),
            (
                json!({ "op": "add_column", "table": "back.visit", "name": "b", "references": "web.visit", "enforced": false, "onDelete": "cascade" }),
                "not enforced",
            ),
        ] {
            let error = edit(json!([refused])).await.expect_err("refused");
            assert!(error.contains(why), "{error}");
        }

        // The columns follow a type called otherwise, each as it said it
        edit(json!([
            { "op": "update_type", "type": "mail", "name": "address" },
            { "op": "update_enum", "enum": "web.state", "schema": "site" },
            { "op": "update_relation", "from": "back.visit.mail", "to": "web.visit", "enforced": true, "onDelete": "cascade" },
        ]))
        .await
        .expect("renamed");
        let now = read().await;
        let types: Vec<&Value> = now["tables"][0]["columns"]
            .as_array()
            .expect("columns")
            .iter()
            .map(|column| &column["type"])
            .collect();
        assert_eq!(
            types,
            [
                &json!("uuid"),
                &json!("address"),
                &json!("site.state"),
                &json!("date")
            ]
        );
        assert_eq!(
            kept(&now["relations"][0], &["enforced", "onDelete"]),
            json!([null, "cascade"])
        );
        undo(&app).await;
        assert_eq!(read().await, made);
        edit(json!([{ "op": "delete_type", "type": "mail" }]))
            .await
            .expect("deleted");
        assert_eq!(read().await["types"], json!([]));
        undo(&app).await;
        assert_eq!(read().await["types"], made["types"]);
    });
}

#[test]
fn edits_what_is_there_by_name_and_undoes_it() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let page = database_page(&app).await;
        let edit = |changes: Value| {
            let app = &app;
            async move {
                call(
                    app,
                    "edit_database",
                    json!({ "page": page, "changes": changes }),
                )
                .await
            }
        };
        edit(json!([
            { "op": "add_enum", "name": "status", "values": ["new"] },
            { "op": "add_table", "name": "customers", "columns": [{ "name": "id", "type": "int", "key": true }] },
            { "op": "add_table", "name": "orders", "columns": [
                { "name": "id", "type": "int", "key": true }, { "name": "state", "type": "status" }, { "name": "note" },
            ], "indexes": [{ "name": "by_state", "columns": ["state", "note"] }] },
        ]))
        .await
        .expect("made");
        let before = ok(&app, "read_database", json!({ "page": page })).await;

        // A relation from a whole table makes its column; a rename keeps every tie
        let answer = edit(json!([
            { "op": "relate", "from": "orders", "to": "customers", "purpose": "Who ordered" },
            { "op": "update_enum", "enum": "status", "name": "order_status" },
            { "op": "update_table", "table": "customers", "name": "clients", "state": "planned" },
            { "op": "update_column", "table": "clients", "column": "id", "name": "number" },
            { "op": "update_column", "table": "orders", "column": "customer_id", "after": "id" },
            { "op": "delete_column", "table": "orders", "column": "note" },
        ]))
        .await
        .expect("edited");
        assert_eq!(answer["added"], json!({ "relations": 1 }));
        let read = ok(&app, "read_database", json!({ "page": page })).await;
        assert_eq!(
            read["relations"],
            json!([{ "from": "orders.customer_id", "to": "clients.number", "ends": "many to one", "purpose": "Who ordered" }])
        );
        let orders = &read["tables"][1];
        let names: Vec<&Value> = orders["columns"]
            .as_array()
            .expect("columns")
            .iter()
            .map(|c| &c["name"])
            .collect();
        assert_eq!(
            names,
            [&json!("id"), &json!("customer_id"), &json!("state")]
        );
        assert_eq!(orders["columns"][2]["type"], json!("order_status"));
        assert_eq!(orders["indexes"][0]["columns"], json!(["state"]));

        // Its end is in the middle of its column's row: the name 22, the card's edge 5, the second row of 26
        let connection = board.connect();
        let (y, table, side): (f64, f64, i64) = connection
            .query_row(
                "SELECT start_y, brick.y, start_side FROM arrow JOIN brick ON brick.id = start_brick",
                [],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            )
            .expect("the relation");
        assert_eq!(y - table, 22.0 + 5.0 + 26.0 + 13.0);
        assert!(side == 1 || side == 3);

        undo(&app).await;
        assert_eq!(
            ok(&app, "read_database", json!({ "page": page })).await,
            before
        );

        // At another level the blocks take their new size, the relation still on its row, and the first
        // level gives everything back
        edit(json!([{ "op": "relate", "from": "orders", "to": "customers" }]))
            .await
            .expect("related");
        let url = format!("/v1/pages/{page}");
        let drawn_now =
            async || get(&app, &format!("{url}/database"), &[]).await.json()["tables"].clone();
        let whole = drawn_now().await;
        let start = || -> (f64, f64) {
            connection
                .query_row(
                    "SELECT start_y - brick.y, brick.height FROM arrow JOIN brick ON brick.id = start_brick",
                    [],
                    |row| Ok((row.get(0)?, row.get(1)?)),
                )
                .expect("the relation")
        };
        let (first, _) = start();
        connection
            .execute("UPDATE brick SET locked = 1 WHERE definition <> ''", [])
            .expect("locked");

        for (level, y) in [
            ("names", 15.0),
            ("keys", 22.0 + 5.0 + 26.0 + 13.0),
            ("all", first),
        ] {
            let answer = send_json(&app, "PATCH", &url, &json!({ "level": level })).await;
            assert_eq!(answer.status, StatusCode::OK, "{level}");
            let (row, height) = start();
            assert_eq!(row, y, "{level}");
            assert_eq!(height == 30.0, level == "names");
        }

        connection
            .execute("UPDATE brick SET locked = 0", [])
            .expect("unlocked");
        assert_eq!(drawn_now().await, whole);
        edit(json!([{ "op": "unrelate", "from": "orders", "to": "customers" }]))
            .await
            .expect("unrelated");

        // A table deleted takes its relations; refused, nothing of the call is kept
        edit(json!([{ "op": "relate", "from": "orders", "to": "customers" }]))
            .await
            .expect("related");
        edit(json!([{ "op": "delete_table", "table": "customers" }]))
            .await
            .expect("deleted");
        assert_eq!(drawn(&connection), [2, 0]);

        for (change, words) in [
            (json!({ "op": "add_table", "name": "Orders" }), "already"),
            (
                json!({ "op": "add_column", "table": "order", "name": "a" }),
                "no table",
            ),
            (
                json!({ "op": "relate", "from": "orders.what", "to": "orders" }),
                "no column",
            ),
            (json!({ "op": "drop" }), "none of the changes"),
        ] {
            let refused = edit(json!([{ "op": "add_table", "name": "kept" }, change]))
                .await
                .expect_err("refused");
            assert!(
                refused.contains("changes[1]") && refused.contains(words),
                "{refused}"
            );
        }

        assert_eq!(drawn(&connection), [2, 0]);

        // A whiteboard is none, and names its tables no box
        let refused = call(&app, "read_database", json!({ "page": 1 }))
            .await
            .expect_err("refused");
        assert!(refused.contains("create_page"), "{refused}");
        let told = ok(&app, "read_whiteboard", json!({ "page": page })).await;
        assert!(
            told["bricks"]
                .as_array()
                .expect("bricks")
                .iter()
                .any(|b| b["kind"] == json!("table")),
            "{told}"
        );
    });
}

// Five subjects of a shop, eight tables each: a hub, those that point at it, and ties between the hubs
fn shop() -> Vec<Value> {
    let mut changes = Vec::new();

    for subject in 0..5 {
        for i in 0..8 {
            let mut columns = vec![json!({ "name": "id", "type": "bigint", "key": true })];
            columns.extend((0..i % 6).map(|k| json!({ "name": format!("c{k}"), "type": "text" })));

            if i > 0 {
                let to = if i % 3 == 0 { i - 1 } else { 0 };
                columns.push(json!({ "name": "of_id", "references": format!("s{subject}_t{to}") }));
            }

            if i == 1 && subject > 0 {
                columns.push(json!({ "name": "other_id", "references": "s0_t0" }));
            }

            changes.push(json!({ "op": "add_table", "name": format!("s{subject}_t{i}"), "columns": columns }));
        }

        let tables: Vec<String> = (0..8).map(|i| format!("s{subject}_t{i}")).collect();
        changes.push(json!({ "op": "add_group", "name": format!("S{subject}"), "tables": tables }));
    }

    changes
}

// The whole's width beside its height, from the boxes read
fn proportions(read: &Value) -> f64 {
    let all = boxes(read);
    let side = |from: usize, size: usize| {
        let least = all.iter().map(|(_, at)| at[from]).fold(f64::MAX, f64::min);
        let most = all
            .iter()
            .map(|(_, at)| at[from] + at[size])
            .fold(f64::MIN, f64::max);
        most - least
    };
    side(0, 2) / side(1, 3)
}

#[test]
fn places_a_whole_database_as_a_screen_each_group_together() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let page = database_page(&app).await;
        ok(
            &app,
            "edit_database",
            json!({ "page": page, "changes": shop() }),
        )
        .await;
        let read = ok(&app, "read_database", json!({ "page": page })).await;
        assert_apart(&read);
        let wide = proportions(&read);
        assert!((1.0..2.4).contains(&wide), "{wide} times as wide as high");

        // Without groups, one block still, and no column of all that points at the same table
        let flat = database_page(&app).await;
        let changes: Vec<Value> = shop()
            .into_iter()
            .filter(|change| change["op"] == "add_table")
            .collect();
        ok(
            &app,
            "edit_database",
            json!({ "page": flat, "changes": changes }),
        )
        .await;
        let read = ok(&app, "read_database", json!({ "page": flat })).await;
        assert_apart(&read);
        let wide = proportions(&read);
        assert!((1.0..2.4).contains(&wide), "{wide} times as wide as high");
    });
}

#[test]
fn arranges_a_page_around_what_is_free_or_locked() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let page = database_page(&app).await;
        // Drawn in several calls: each below the one before
        for part in shop().chunks(9) {
            ok(
                &app,
                "edit_database",
                json!({ "page": page, "changes": part }),
            )
            .await;
        }
        let was = ok(&app, "read_database", json!({ "page": page })).await;
        assert!(proportions(&was) < 1.0);

        // A note in the middle of them, one in a group, and a table the person locked
        let connection = board.connect();
        let version: String = connection
            .query_row("SELECT CAST(version AS TEXT) FROM board", [], |row| {
                row.get(0)
            })
            .expect("a version");
        let (x, y, parent): (f64, f64, i64) = connection
            .query_row(
                "SELECT x, y, id FROM brick WHERE shape = 5 ORDER BY id LIMIT 1",
                [],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            )
            .expect("a group");
        let note = |name: &str, x: f64, y: f64, parent: Option<i64>| {
            let mut brick = block(x as i64, y as i64, "");
            brick["shape"] = json!(2);
            brick["parent"] = json!(parent);
            json!({ "op": "create", "ref": name, "brick": brick })
        };
        let made = post_changes(
            &app,
            &version,
            json!([
                note("free", x + 300.0, y + 1500.0, None),
                note("held", x + 40.0, y + 40.0, Some(parent)),
            ]),
        )
        .await
        .json();
        let ids = ["free", "held"].map(|name| {
            let id = made["ids"][name].as_i64();
            id.unwrap_or_else(|| panic!("no id: {made}"))
        });
        let locked = was["tables"][39]["id"].as_i64().expect("an id");
        post_changes(
            &app,
            &version,
            json!([{ "op": "update", "id": locked, "fields": { "locked": true } }]),
        )
        .await;

        let place = |id: i64| -> [f64; 4] {
            connection
                .query_row(
                    "SELECT x, y, width, height FROM brick WHERE id = ?1",
                    [id],
                    |row| Ok([row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?]),
                )
                .expect("a brick")
        };
        let (free, held, kept) = (place(ids[0]), place(ids[1]), place(locked));

        // Asked by the window: nothing is written
        let asked = get(&app, &format!("/v1/pages/{page}/arrangement"), &[]).await;
        assert_eq!(asked.status, StatusCode::OK);
        let asked = asked.json();
        assert_eq!(place(ids[1]), held);

        ok(
            &app,
            "edit_database",
            json!({ "page": page, "changes": [{ "op": "arrange" }] }),
        )
        .await;
        let now = ok(&app, "read_database", json!({ "page": page })).await;
        assert_apart(&now);
        assert_eq!(place(ids[0]), free, "a free object stays");
        assert_eq!(place(locked), kept, "a locked table stays");
        assert_ne!(place(ids[1]), held, "what a group holds goes with it");

        // The same places both ways
        for one in asked["blocks"].as_array().expect("blocks") {
            let at = place(one["id"].as_i64().expect("an id"));
            assert_eq!(
                [json!(at[0]), json!(at[1])],
                [one["x"].clone(), one["y"].clone()]
            );
        }

        for note in [ids[0], ids[1]] {
            let at = place(note);
            let over: i64 = connection
                .query_row(
                    "SELECT count(*) FROM brick WHERE shape = 10
                     AND x < ?1 + ?3 AND ?1 < x + width AND y < ?2 + ?4 AND ?2 < y + height",
                    at,
                    |row| row.get(0),
                )
                .expect("counted");
            assert_eq!(over, 0, "no table over a note");
        }

        undo(&app).await;
        let back = ok(&app, "read_database", json!({ "page": page })).await;
        assert_eq!(boxes(&back), boxes(&was));
        assert_eq!(place(ids[1]), held);
    });
}

#[test]
fn finds_what_the_databases_say_and_tells_two_schemas_apart() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let page = database_page(&app).await;
        ok(
            &app,
            "edit_database",
            json!({ "page": page, "changes": [
                { "op": "add_table", "name": "session", "schema": "auth",
                  "purpose": "A person signed in", "columns": [
                    { "name": "id", "type": "uuid", "key": true },
                    { "name": "seen_at", "type": "timestamp", "purpose": "The last Zéphyr of it" }] },
                { "op": "add_table", "name": "session", "schema": "admin", "columns": [
                    { "name": "id", "type": "uuid", "key": true }] },
                { "op": "add_enum", "name": "status", "values": ["open", "shut"] },
                { "op": "add_group", "name": "Access", "purpose": "Who may come in",
                  "tables": ["auth.session"] },
            ] }),
        )
        .await;
        let search = async |words: &str| {
            get(&app, &format!("/v1/search?q={words}&page={page}"), &[])
                .await
                .json()["here"]["found"]
                .as_array()
                .expect("found")
                .iter()
                .map(|one| {
                    let of = one["of"].as_str().unwrap_or("");
                    let group = one["frame"].as_str().unwrap_or("");
                    let text = one["text"].as_str().expect("a text");
                    format!("{text}|{of}|{group}|{}", one["column"])
                })
                .collect::<Vec<_>>()
        };

        assert_eq!(
            search("session").await,
            ["auth.session||Access|null", "admin.session|||null"]
        );
        assert_eq!(search("auth.session").await, ["auth.session||Access|null"]);
        assert_eq!(search("seen").await, ["seen_at|auth.session|Access|2"]);
        assert_eq!(
            search("zephyr").await,
            ["The last Zéphyr of it|auth.session.seen_at|Access|2"]
        );
        assert_eq!(search("shut").await, ["shut|status||null"]);
        assert_eq!(search("come%20in").await, ["Who may come in|Access||null"]);
        // The words of the definitions' own form find nothing
        assert_eq!(search("inPlace").await, [""; 0]);

        // Ctrl+K's too
        let found = get(&app, "/v1/search?q=seen_at", &[]).await.json();
        assert_eq!(found["bricks"][0]["of"], json!("auth.session"));
        assert_eq!(found["bricks"][0]["page"], json!(page));
    });
}

/// Step DB5: what a real database would have been falsified by. An index over a part of the rows makes
/// nothing hold its values once; what applied sets otherwise than many to one, it says.
#[test]
fn sets_one_to_one_only_when_every_row_is_alone_and_says_it() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let page = database_page(&app).await;
        let table = |name: &str, unique: Value| {
            json!({ "op": "add_table", "name": name, "columns": [
                { "name": "id", "type": "uuid", "key": true },
                { "name": "boat_id", "references": "boats", "referencesPurpose": format!("The boat of {name}") },
                { "name": "season", "type": "int" }], "indexes": [unique] })
        };
        let answer = ok(
            &app,
            "edit_database",
            json!({ "page": page, "changes": [
                { "op": "add_table", "name": "boats", "columns": [{ "name": "id", "type": "uuid", "key": true }] },
                table("rentals", json!({ "columns": ["boat_id"], "unique": true, "condition": "returned_at is null" })),
                table("reviews", json!({ "columns": ["boat_id", "season"], "unique": true })),
                table("papers", json!({ "columns": ["boat_id"], "unique": true })),
            ] }),
        )
        .await;
        let told = answer["ends"].as_array().expect("the ends set");
        assert_eq!(told.len(), 1, "{answer}");
        assert!(
            told[0].as_str().expect("a text").contains("papers"),
            "{answer}"
        );

        let read = ok(&app, "read_database", json!({ "page": page })).await;
        let ends: Vec<_> = read["relations"]
            .as_array()
            .expect("relations")
            .iter()
            .map(|one| {
                (
                    one["from"].as_str().expect("from"),
                    one["ends"].as_str().expect("ends"),
                    one["purpose"].as_str().expect("what it is for"),
                )
            })
            .collect();
        assert_eq!(
            ends,
            [
                ("rentals.boat_id", "many to one", "The boat of rentals"),
                ("reviews.boat_id", "many to one", "The boat of reviews"),
                ("papers.boat_id", "one to one", "The boat of papers"),
            ]
        );
    });
}

/// An index says the order of its columns and what it is for, as it was given, and is found by it.
#[test]
fn keeps_the_order_and_the_purpose_of_an_index() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let page = database_page(&app).await;
        let edit = async |changes: Value| {
            ok(
                &app,
                "edit_database",
                json!({ "page": page, "changes": changes }),
            )
            .await
        };
        edit(json!([{ "op": "add_table", "name": "tides", "columns": [
            { "name": "id", "type": "int", "key": true }, { "name": "port", "type": "text" },
            { "name": "high_at", "type": "timestamp" }],
            "indexes": [{ "name": "tides_latest", "purpose": "The next high water of a port",
                "columns": ["port", { "name": "high_at", "descending": true }] }] }]))
        .await;
        let indexes = async || {
            ok(&app, "read_database", json!({ "page": page })).await["tables"][0]["indexes"].clone()
        };
        assert_eq!(
            indexes().await,
            json!([{ "name": "tides_latest", "unique": false,
                "columns": ["port", { "name": "high_at", "descending": true }],
                "purpose": "The next high water of a port" }])
        );

        for words in ["tides_latest", "high%20water"] {
            let found = get(&app, &format!("/v1/search?q={words}&page={page}"), &[])
                .await
                .json();
            assert_eq!(
                found["here"]["found"].as_array().expect("found").len(),
                1,
                "{found}"
            );
        }

        // What is read can be written back, and a column gone takes its order with it
        let same = indexes().await;
        edit(json!([{ "op": "update_table", "table": "tides", "indexes": same }])).await;
        assert_eq!(indexes().await, same);
        edit(json!([{ "op": "delete_column", "table": "tides", "column": "high_at" }])).await;
        assert_eq!(indexes().await[0]["columns"], json!(["port"]));
    });
}

/// All that cannot be done is told at once, and not what only follows from it.
#[test]
fn tells_every_change_that_cannot_be_made() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let page = database_page(&app).await;
        let edit = async |changes: Value| {
            call(
                &app,
                "edit_database",
                json!({ "page": page, "changes": changes }),
            )
            .await
        };
        let key = json!([{ "name": "id", "type": "int", "key": true }]);
        let told = edit(json!([
            { "op": "add_table", "name": "boats", "columns": key },
            { "op": "add_table", "name": "crews", "columns": [
                { "name": "id", "type": "int", "key": true }, { "name": "id", "type": "int" }] },
            { "op": "add_column", "table": "crews", "name": "boat_id", "references": "boats" },
            { "op": "delete_table", "table": "sails" },
            { "op": "relate", "from": "boats", "to": "ports" },
        ]))
        .await
        .expect_err("refused");

        for (said, there) in [
            ("changes[1]", true),
            ("changes[3]", true),
            ("changes[4]", true),
            // Of crews, which was refused: it follows from it
            ("changes[2]", false),
            ("changes[0]", false),
        ] {
            assert_eq!(told.contains(said), there, "{said} in: {told}");
        }

        let read = ok(&app, "read_database", json!({ "page": page })).await;
        assert_eq!(read["tables"], json!([]), "nothing is made");

        // A long list is cut, and says how much is left
        let many: Vec<Value> = (0..30)
            .map(|i| json!({ "op": "delete_table", "table": format!("t{i}") }))
            .collect();
        let told = edit(json!(many)).await.expect_err("refused");
        assert_eq!(told.matches("changes[").count(), 20, "{told}");
        assert!(told.contains("10 more"), "{told}");
    });
}

/// A group takes a tint of its own and gives it to what is made in it; a type lies in one as a table does.
#[test]
fn colours_a_group_and_what_is_made_in_it_its_types_with_it() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let page = database_page(&app).await;
        let table = |name: &str| {
            json!({ "op": "add_table", "name": name, "columns": [
                { "name": "id", "type": "int", "key": true }, { "name": "state", "type": "states" }] })
        };
        let mut red = table("sails");
        red["color"] = json!("red");
        ok(
            &app,
            "edit_database",
            json!({ "page": page, "changes": [
                { "op": "add_enum", "name": "states", "values": ["new", "worn"] },
                { "op": "add_type", "name": "metres", "base": "decimal(6,2)" },
                { "op": "add_type", "name": "loose", "base": "text" },
                table("boats"), red, table("ports"),
                { "op": "add_group", "name": "The fleet", "tables": ["boats", "sails"], "types": ["states"] },
                { "op": "add_group", "name": "The coast", "tables": ["ports"] },
                { "op": "update_type", "type": "metres", "group": "The coast" },
            ] }),
        )
        .await;
        let named = |read: &Value, what: &str, name: &str| {
            read[what]
                .as_array()
                .expect("a list")
                .iter()
                .find(|one| one["name"] == name)
                .unwrap_or_else(|| panic!("no {name}: {read}"))
                .clone()
        };
        // Each in the group it is said to be in, and in its frame
        let inside = async || {
            let read = ok(&app, "read_database", json!({ "page": page })).await;
            assert_apart(&read);

            for (what, name, group) in [
                ("tables", "boats", json!("The fleet")),
                ("tables", "sails", json!("The fleet")),
                ("tables", "ports", json!("The coast")),
                ("enums", "states", json!("The fleet")),
                ("types", "metres", json!("The coast")),
                ("types", "loose", Value::Null),
            ] {
                assert_eq!(named(&read, what, name)["group"], group, "{name}");
            }

            let page = get(&app, &format!("/v1/pages/{page}/database"), &[])
                .await
                .json();
            let list = |what: &str| page[what].as_array().expect("a list").clone();
            let held: Vec<Value> = [list("tables"), list("types")]
                .concat()
                .into_iter()
                .filter(|one| !one["parent"].is_null())
                .collect();
            assert_eq!(held.len(), 5);

            for one in held {
                let groups = list("groups");
                let frame = groups.iter().find(|group| group["id"] == one["parent"]);
                let sides = |of: &Value| {
                    let side = |at: &str| of[at].as_f64().expect("a number");
                    let (x, y) = (side("x"), side("y"));
                    [x, y, x + side("width"), y + side("height")]
                };
                let (frame, own) = (sides(frame.expect("its group")), sides(&one));
                assert!(
                    frame[0] <= own[0]
                        && frame[1] <= own[1]
                        && frame[2] >= own[2]
                        && frame[3] >= own[3],
                    "{one} out of {frame:?}"
                );
            }

            read
        };
        let read = inside().await;
        let color = |what: &str, name: &str| named(&read, what, name)["color"].clone();
        let fleet = color("groups", "The fleet");
        assert_ne!(fleet, color("groups", "The coast"));
        assert_eq!(color("tables", "boats"), fleet);
        assert_eq!(color("enums", "states"), fleet);
        assert_ne!(color("tables", "sails"), fleet, "a colour given is kept");

        ok(
            &app,
            "edit_database",
            json!({ "page": page, "changes": [{ "op": "arrange" }] }),
        )
        .await;
        inside().await;
    });
}

/// A group an agent plans is outlined in dashes, as the window outlines it; plain again once in place.
#[test]
fn outlines_a_planned_group_in_dashes() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let page = database_page(&app).await;
        let mut seen = Vec::new();

        for change in [
            json!({ "op": "add_group", "name": "Later", "state": "planned" }),
            json!({ "op": "update_group", "group": "Later", "purpose": "For next year" }),
            json!({ "op": "update_group", "group": "Later", "state": "inPlace" }),
        ] {
            ok(
                &app,
                "edit_database",
                json!({ "page": page, "changes": [change] }),
            )
            .await;
            seen.push(
                board
                    .connect()
                    .query_row(
                        "SELECT dashed FROM brick WHERE definition LIKE '%\"group\"%'",
                        [],
                        |row| row.get::<_, bool>(0),
                    )
                    .expect("the group"),
            );
        }

        assert_eq!(seen, [true, true, false]);
    });
}

#[test]
fn grows_a_group_where_it_covers_nothing_before_moving_it() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let page = database_page(&app).await;
        let table = |name: &str, group: &str, x: i64, y: i64| {
            json!({ "op": "add_table", "name": name, "group": group, "x": x, "y": y,
                "columns": [{ "name": "id", "type": "uuid", "key": true }] })
        };
        let changes = json!([
            { "op": "add_group", "name": "Post" },
            table("parcel", "Post", 0, 0),
            { "op": "add_group", "name": "Road" },
            table("van", "Road", 0, 260),
        ]);
        ok(
            &app,
            "edit_database",
            json!({ "page": page, "changes": changes }),
        )
        .await;
        let before = read_page(&app, page).await;
        let changes = json!([
            { "op": "add_view", "name": "parcel_late", "reads": ["parcel"], "group": "Post" },
            { "op": "add_view", "name": "parcel_lost", "reads": ["parcel"], "group": "Post" },
        ]);
        let answer = ok(
            &app,
            "edit_database",
            json!({ "page": page, "changes": changes }),
        )
        .await;
        assert_eq!(answer.get("note"), None, "{answer}");
        let after = read_page(&app, page).await;

        // Nothing that was there has moved, and the views are beside the table, over nothing
        for (was, now) in before["tables"]
            .as_array()
            .expect("tables")
            .iter()
            .zip(after["tables"].as_array().expect("tables"))
        {
            assert_eq!((&was["x"], &was["y"]), (&now["x"], &now["y"]));
        }

        let views = after["views"].as_array().expect("views");
        assert!(
            views.iter().all(|view| view["y"].as_f64() < Some(200.0)),
            "{views:?}"
        );
        let mut all = after.clone();
        all["tables"]
            .as_array_mut()
            .expect("tables")
            .extend(views.clone());
        assert_apart(&all);
    });
}

async fn read_page(app: &Arc<App>, page: i64) -> Value {
    ok(app, "read_database", json!({ "page": page })).await
}
