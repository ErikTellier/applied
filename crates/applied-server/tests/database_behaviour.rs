// What a database does and who may touch it, through the server (docs/specs/database-behaviour.md, step BE1): a
// database of the size of a real one given to the agents' tool and read back with nothing lost, then given again
// from what was read; what is renamed followed by who names it; the page's own definition in the same undo as its
// blocks, and never written over another's; the marks; and what the search finds.

use std::sync::Arc;

use applied_server::http::App;
use axum::http::StatusCode;
use serde_json::{Map, Value, json};

use crate::common::{TempBoard, get, send_json, serve};
use crate::database::{assert_apart, call, database_page, ok, undo};

// packages/contracts/scripts/database-behaviour-fixture.mjs
const LIBRARIES: &str =
    include_str!("../../../packages/contracts/fixtures/database-behaviour.json");

fn libraries() -> Vec<Value> {
    serde_json::from_str(LIBRARIES).expect("the fixture")
}

async fn edit(app: &Arc<App>, page: i64, changes: Value) -> Result<Value, String> {
    let arguments = json!({ "page": page, "changes": changes });
    call(app, "edit_database", arguments).await
}

async fn read(app: &Arc<App>, page: i64) -> Value {
    ok(app, "read_database", json!({ "page": page })).await
}

// What a call gave of something, each field found again in what is read of it; the references are relations, read apart
fn assert_kept(given: &Value, read: &Value) {
    for (field, value) in given.as_object().expect("an object") {
        if field == "op"
            || field.starts_with("references")
            || field == "onDelete"
            || field == "enforced"
        {
            continue;
        }

        if field == "columns" && given["op"] == "add_table" {
            for (one, now) in value
                .as_array()
                .expect("columns")
                .iter()
                .zip(read["columns"].as_array().expect("columns"))
            {
                assert_kept(one, now);
            }
        } else {
            assert_eq!(&read[field], value, "{field} of {}", given["name"]);
        }
    }
}

fn named<'a>(list: &'a Value, given: &Value) -> &'a Value {
    list.as_array()
        .expect("a list")
        .iter()
        .find(|one| {
            ["schema", "name", "takes"]
                .iter()
                .all(|field| one[*field] == given[*field])
        })
        .unwrap_or_else(|| panic!("{} is not there", given["name"]))
}

fn count(list: &Value, field: &str) -> usize {
    let lists = list.as_array().expect("a list").iter();
    lists
        .filter_map(|one| one[field].as_array())
        .map(Vec::len)
        .sum()
}

#[test]
fn holds_a_real_database_whole_and_gives_it_back() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let page = database_page(&app).await;
        let changes = libraries();
        let answer = edit(&app, page, json!(changes)).await.expect("made");
        assert_eq!(
            answer["added"],
            json!({ "tables": 25, "views": 18, "relations": 35, "roles": 4, "functions": 41, "extensions": 3 })
        );
        let made = read(&app, page).await;
        assert_eq!(made["views"].as_array().map(Vec::len), Some(18));
        assert_eq!(made["functions"].as_array().map(Vec::len), Some(41));
        assert_eq!(count(&made["tables"], "triggers"), 45);
        assert_eq!(count(&made["tables"], "policies"), 27);

        for change in &changes {
            match change["op"].as_str().expect("op") {
                "set_extensions" => assert_eq!(made["extensions"], change["extensions"]),
                "add_role" => assert_kept(change, named(&made["roles"], change)),
                "add_function" => assert_kept(change, named(&made["functions"], change)),
                "add_table" => assert_kept(change, named(&made["tables"], change)),
                "add_view" => assert_kept(change, named(&made["views"], change)),
                "set_schema" => {
                    let schemas = made["schemas"].as_array().expect("schemas").iter();
                    let mut read = schemas.filter(|one| one["schema"] == change["schema"]);
                    assert_kept(change, read.next_back().expect("the schema"));
                }
                op => panic!("{op}"),
            }
        }

        // The foreign keys keep their names
        let relation = made["relations"].as_array().expect("relations").iter();
        let called: Vec<&Value> = relation.filter_map(|one| one.get("name")).collect();
        assert_eq!(called.len(), 5, "{called:?}");

        // No name leads nowhere but the function said of nowhere: conditions are not read
        assert_apart(&boxed(&made));
        assert!(
            answer["marks"]
                .as_array()
                .expect("marks")
                .iter()
                .all(|mark| !mark.as_str().expect("a sentence").contains("is not on")),
            "{}",
            answer["marks"]
        );

        // What was read, given to another page, is read the same there
        let other = ok(
            &app,
            "create_page",
            json!({ "title": "Again", "kind": "database" }),
        )
        .await["page"]
            .as_i64()
            .expect("a page");
        edit(&app, other, given_back(&made))
            .await
            .expect("made again");
        let again = read(&app, other).await;

        for list in ["roles", "functions", "schemas", "extensions"] {
            assert_eq!(again[list], made[list], "{list}");
        }

        for list in ["tables", "views"] {
            let (again, made) = (placeless(&again[list]), placeless(&made[list]));
            assert_eq!(
                again.as_array().map(Vec::len),
                made.as_array().map(Vec::len)
            );

            for one in made.as_array().expect("a list") {
                let now = named(&again, one);

                for (field, value) in one.as_object().expect("an object") {
                    assert_eq!(&now[field], value, "{field} of {}", one["name"]);
                }
            }
        }

        undo(&app).await;
        let empty = read(&app, other).await;
        assert_eq!(empty["tables"], json!([]));
        assert_eq!(empty.get("roles"), None);
        assert_eq!(empty.get("extensions"), None);
    });
}

// The views beside the tables, for none of them to be over another
fn boxed(read: &Value) -> Value {
    let mut all = read.clone();
    let views = read["views"].as_array().expect("views").clone();
    all["tables"].as_array_mut().expect("tables").extend(views);
    all
}

fn placeless(list: &Value) -> Value {
    let mut list = list.clone();

    for one in list.as_array_mut().expect("a list") {
        let one: &mut Map<String, Value> = one.as_object_mut().expect("an object");

        for field in ["id", "x", "y", "width", "height", "group"] {
            one.remove(field);
        }
    }

    list
}

// The changes that make again what was read, the relations left out
fn given_back(read: &Value) -> Value {
    let mut changes = vec![json!({ "op": "set_extensions", "extensions": read["extensions"] })];

    for (list, op) in [
        ("roles", "add_role"),
        ("functions", "add_function"),
        ("tables", "add_table"),
        ("views", "add_view"),
        ("schemas", "set_schema"),
    ] {
        for one in placeless(&read[list]).as_array().expect("a list") {
            let mut change = one.clone();
            change["op"] = json!(op);
            changes.push(change);
        }
    }

    json!(changes)
}

// A page of two tables, a view, a role and a function
fn small() -> Value {
    json!([
        { "op": "add_role", "name": "desk", "purpose": "Serves" },
        { "op": "add_function", "name": "touch", "purpose": "Keeps the time right" },
        { "op": "add_table", "name": "member", "purpose": "Who borrows",
          "columns": [{ "name": "id", "type": "uuid", "key": true }, { "name": "branch", "type": "uuid", "key": true }, { "name": "mail", "type": "text" }],
          "keyOrder": ["branch", "id"],
          "triggers": [
            { "name": "touch", "when": "before", "on": ["update(mail)"], "function": "touch", "purpose": "The time is right" },
            { "name": "log", "when": "after", "on": ["insert", "update(mail, branch)"], "function": "touch", "purpose": "All is told" },
          ],
          "filtered": true,
          "policies": [{ "name": "own", "roles": ["desk"], "using": "true", "purpose": "All of them" }],
          "rights": [{ "role": "desk", "can": ["select", "update(mail)"] }] },
        { "op": "add_view", "name": "active", "purpose": "Who may borrow", "reads": ["member"], "rights": [{ "role": "desk", "can": ["select"] }] },
        { "op": "add_view", "name": "busy", "purpose": "Who does", "reads": ["active"], "condition": "loans > 0" },
    ])
}

#[test]
fn follows_what_is_renamed_and_forgets_what_goes() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let page = database_page(&app).await;
        edit(&app, page, small()).await.expect("made");
        let made = read(&app, page).await;
        edit(
            &app,
            page,
            json!([
                { "op": "update_role", "role": "desk", "name": "counter" },
                { "op": "update_function", "function": "touch", "name": "stamp", "schema": "shared" },
                { "op": "update_table", "table": "member", "name": "reader" },
                { "op": "update_view", "view": "active", "name": "reader_active" },
            ]),
        )
        .await
        .expect("renamed");
        let now = read(&app, page).await;
        let table = &now["tables"][0];
        assert_eq!(table["triggers"][0]["function"], json!("stamp"));
        assert_eq!(table["policies"][0]["roles"], json!(["counter"]));
        assert_eq!(table["rights"][0]["role"], json!("counter"));
        assert_eq!(now["views"][0]["reads"], json!(["reader"]));
        assert_eq!(now["views"][0]["rights"][0]["role"], json!("counter"));
        assert_eq!(now["views"][1]["reads"], json!(["reader_active"]));

        // A column gone takes the trigger it alone set off, and leaves the others and the rights
        edit(
            &app,
            page,
            json!([{ "op": "delete_column", "table": "reader", "column": "mail" }]),
        )
        .await
        .expect("deleted");
        let table = read(&app, page).await["tables"][0].clone();
        assert_eq!(table["triggers"].as_array().map(Vec::len), Some(1));
        assert_eq!(
            table["triggers"][0]["on"],
            json!(["insert", "update(branch)"])
        );
        assert_eq!(table["rights"][0]["can"], json!(["select"]));
        assert_eq!(table["keyOrder"], json!(["branch", "id"]));

        // Of one column, a key has no order
        edit(
            &app,
            page,
            json!([{ "op": "update_column", "table": "reader", "column": "id", "key": false }]),
        )
        .await
        .expect("one key");
        assert_eq!(read(&app, page).await["tables"][0].get("keyOrder"), None);

        for _ in 0..3 {
            undo(&app).await;
        }

        assert_eq!(read(&app, page).await, made);
    });
}

#[test]
fn keeps_the_pages_own_definition_in_one_undo_and_never_writes_over_anothers() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let page = database_page(&app).await;
        let path = format!("/v1/pages/{page}/database");
        edit(&app, page, small()).await.expect("made");
        let first = get(&app, &path, &[]).await.json();
        assert_eq!(first["pageRev"], json!(1));
        assert!(
            first["page"]
                .as_str()
                .expect("a text")
                .contains("Keeps the time right")
        );
        assert_eq!(first["views"].as_array().map(Vec::len), Some(2));

        // The page's alone: a step of its own, undone as any other
        edit(&app, page, json!([{ "op": "add_role", "name": "report" }]))
            .await
            .expect("added");
        let second = get(&app, &path, &[]).await.json();
        assert_eq!(second["pageRev"], json!(2));
        undo(&app).await;
        let back = get(&app, &path, &[]).await.json();
        assert_eq!(back["page"], first["page"]);
        assert_eq!(back["pageRev"], json!(3));

        // The window's own edit, from what it read; one from what is no longer there is refused, and changes nothing
        let write = |rev: i64, text: Value| {
            let body = json!({ "database": text, "databaseRev": rev });
            let app = &app;
            async move { send_json(app, "PATCH", &format!("/v1/pages/{page}"), &body).await }
        };
        let answer = write(3, json!("")).await;
        assert_eq!(answer.status, StatusCode::OK, "{}", answer.json());
        assert_eq!(answer.json()["databaseRev"], json!(4));
        assert_eq!(
            write(3, first["page"].clone()).await.status,
            StatusCode::CONFLICT
        );
        assert_eq!(
            write(4, json!("{\"roles\":")).await.status,
            StatusCode::BAD_REQUEST
        );
        assert_eq!(get(&app, &path, &[]).await.json()["page"], json!(""));

        // The agent's step is not undone over the window's
        edit(&app, page, json!([{ "op": "add_role", "name": "a" }]))
            .await
            .expect("added");
        assert_eq!(write(5, json!("")).await.status, StatusCode::OK);
        let refused = send_json(&app, "POST", "/v1/agents/undo", &json!({})).await;
        assert_eq!(refused.status, StatusCode::CONFLICT, "{}", refused.json());
    });
}

#[test]
fn marks_what_leads_nowhere_and_the_table_left_without_the_filter() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let page = database_page(&app).await;
        let table = |name: &str, more: Value| {
            let mut change = json!({ "op": "add_table", "name": name, "purpose": "?", "columns": [
                { "name": "id", "type": "uuid", "key": true }, { "name": "tenant_id", "type": "uuid" }] });

            for (field, value) in more.as_object().expect("an object") {
                change[field] = value.clone();
            }

            change
        };
        let kept = json!({ "filtered": true, "policies": [{ "name": "own", "using": "tenant_id = me()", "purpose": "?" }] });
        let answer = edit(
            &app,
            page,
            json!([
                table("a", kept.clone()),
                table("b", kept),
                table("c", json!({})),
                table("d", json!({ "policies": [{ "name": "own", "roles": ["ghost"], "using": "true", "purpose": "?" }] })),
                table("e", json!({ "filtered": true, "triggers": [{ "name": "t", "when": "after", "on": ["delete"], "function": "gone", "purpose": "?" }] })),
                { "op": "add_view", "name": "v", "purpose": "?", "reads": ["nowhere"] },
            ]),
        )
        .await
        .expect("made");
        let read = get(&app, &format!("/v1/pages/{page}/database"), &[])
            .await
            .json();
        let marks: Vec<(&str, bool)> = read["marks"]
            .as_array()
            .expect("marks")
            .iter()
            .map(|mark| {
                (
                    mark["rule"].as_str().expect("a rule"),
                    mark["underlined"].as_bool().expect("a flag"),
                )
            })
            .collect();
        let of = |rule: &str| marks.iter().filter(|(one, _)| *one == rule).count();
        assert_eq!(of("notThere"), 3, "{}", answer["marks"]);
        assert_eq!(of("filterOff"), 1);
        assert_eq!(of("noRule"), 1);
        assert_eq!(of("notFiltered"), 1);
        assert!(
            marks
                .iter()
                .all(|(rule, line)| *line == (*rule != "notFiltered"))
        );
    });
}

#[test]
fn finds_views_triggers_functions_and_roles() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let page = database_page(&app).await;
        edit(&app, page, json!(libraries())).await.expect("made");

        for (words, kind) in [
            ("loan_late", None),
            ("never emptied", None),
            ("Nobody is on two shifts", None),
            ("Counts, for the network", Some("role")),
            ("btree_gist", Some("extension")),
            ("best first", Some("function")),
        ] {
            let found = ok(&app, "search", json!({ "query": words })).await;
            let hits = found["bricks"].as_array().expect("hits");
            assert!(
                hits.iter().any(|hit| hit["page"] == json!(page)
                    && kind.is_none_or(|kind| hit["kind"] == json!(kind))),
                "{words}: {found}"
            );
        }

        // A relation by its name, in the tree's search as what it is for; what has no place, without a box
        let search = async |words: &str| {
            get(&app, &format!("/v1/search?q={words}&page={page}"), &[])
                .await
                .json()["here"]["found"][0]
                .clone()
        };
        assert_eq!(search("work_author_work_fk").await["kind"], json!("arrow"));
        let role = search("auditor").await;
        assert_eq!((&role["kind"], role.get("x")), (&json!("role"), None));
    });
}

#[test]
fn tells_what_cannot_be_made_of_them() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let page = database_page(&app).await;
        edit(&app, page, small()).await.expect("made");
        let made = read(&app, page).await;
        let table = |more: Value| {
            let mut change = more;
            change["op"] = json!("update_table");
            change["table"] = json!("member");
            change
        };

        for (refused, why) in [
            (table(json!({ "keyOrder": ["id"] })), "each once"),
            (table(json!({ "keyOrder": ["id", "mail"] })), "each once"),
            (
                table(json!({ "triggers": [{ "name": "t", "when": "after", "on": ["select"] }] })),
                "none of insert",
            ),
            (
                table(json!({ "triggers": [{ "name": "t", "when": "during", "on": ["insert"] }] })),
                "before, after or instead of",
            ),
            (
                table(
                    json!({ "triggers": [{ "name": "t", "when": "after", "on": ["update(nope)"] }] }),
                ),
                "no column \"nope\"",
            ),
            (
                table(json!({ "rights": [{ "role": "a" }] })),
                "say what it can",
            ),
            (
                table(
                    json!({ "rights": [{ "role": "a", "can": ["select"], "revoked": ["select"] }] }),
                ),
                "both given and revoked",
            ),
            (
                table(json!({ "rights": [{ "role": "a", "can": ["delete(mail)"] }] })),
                "never on some columns",
            ),
            (
                table(
                    json!({ "indexes": [{ "columns": ["mail"], "constraint": true, "condition": "true" }] }),
                ),
                "a constraint",
            ),
            (
                json!({ "op": "add_table", "name": "Active" }),
                "a view Active already",
            ),
            (
                json!({ "op": "add_view", "name": "member" }),
                "a table member already",
            ),
            (
                json!({ "op": "add_role", "name": "Desk" }),
                "a role Desk already",
            ),
            (json!({ "op": "add_function", "name": "touch" }), "already"),
            (json!({ "op": "update_view", "view": "member" }), "no view"),
            (
                json!({ "op": "set_schema", "schema": "web", "rights": [{ "role": "a", "can": ["select"] }] }),
                "none of usage",
            ),
        ] {
            let error = edit(&app, page, json!([refused]))
                .await
                .expect_err("refused");
            assert!(error.contains(why), "{error}");
        }

        assert_eq!(read(&app, page).await, made);
    });
}

// Two tables and a view written through its triggers, with rights a real database has: some taken back on the whole
// and given on some columns, some that are none of the four usual ones, some said by "all"
fn parcels() -> Value {
    json!([
        { "op": "add_role", "name": "clerk", "purpose": "Sorts" },
        { "op": "add_role", "name": "driver", "purpose": "Delivers" },
        { "op": "add_function", "name": "stamp", "gives": "trigger", "purpose": "The time is right" },
        { "op": "add_table", "name": "parcel", "purpose": "What is sent",
          "columns": [{ "name": "id", "type": "uuid", "key": true }, { "name": "weight", "type": "integer" }, { "name": "note", "type": "text", "empty": true }],
          "triggers": [{ "name": "seen", "when": "Instead of", "on": ["delete"], "function": "stamp", "purpose": "It is hidden, not deleted" }],
          "rights": [
            { "role": "clerk", "can": ["select", "update(note, weight)", "references(id)"], "revoked": ["update", "delete"] },
            { "role": "driver", "can": ["select", "trigger"], "revoked": "all" },
            { "role": "public", "can": ["all"], "revoked": ["truncate", "references"] },
          ] },
        { "op": "add_view", "name": "parcel_seen", "purpose": "What is on its way", "reads": ["parcel"],
          "columns": [{ "name": "id", "type": "uuid" }, { "name": "lost_at", "type": "date", "empty": true }],
          "triggers": [
            { "name": "write", "when": "instead of", "on": ["insert", "update"], "function": "stamp", "purpose": "A parcel is written through it" },
            { "name": "told", "when": "after", "on": ["update(lost_at)"], "statement": true },
          ],
          "rights": [{ "role": "clerk", "can": ["all(lost_at)"], "revoked": ["ALL PRIVILEGES"] }] },
        { "op": "set_schema", "schema": "post", "rights": [{ "role": "clerk", "can": "all" }] },
    ])
}

#[test]
fn keeps_what_a_real_database_says_of_its_views_and_its_rights() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let page = database_page(&app).await;
        let answer = edit(&app, page, parcels()).await.expect("made");
        assert_eq!(
            answer["marks"],
            json!(["Nothing says what the trigger told of parcel_seen guarantees"])
        );
        let made = read(&app, page).await;
        let (table, view) = (&made["tables"][0], &made["views"][0]);
        assert_eq!(table["triggers"][0]["when"], json!("instead of"));
        assert_eq!(
            table["rights"],
            json!([
                { "role": "clerk", "can": ["select", "update(note, weight)", "references(id)"], "revoked": ["update", "delete"] },
                { "role": "driver", "can": ["select", "trigger"], "revoked": ["insert", "update", "delete", "truncate", "references"] },
                { "role": "public", "can": ["select", "insert", "update", "delete", "trigger"], "revoked": ["truncate", "references"] },
            ])
        );
        assert_eq!(
            view["columns"],
            json!([{ "name": "id", "type": "uuid" }, { "name": "lost_at", "type": "date", "empty": true }])
        );
        assert_eq!(view["triggers"][0]["when"], json!("instead of"));
        assert_eq!(view["triggers"][1]["on"], json!(["update(lost_at)"]));
        assert_eq!(
            view["rights"][0]["can"],
            json!([
                "select(lost_at)",
                "insert(lost_at)",
                "update(lost_at)",
                "references(lost_at)"
            ])
        );
        assert_eq!(
            view["rights"][0]["revoked"].as_array().map(Vec::len),
            Some(7)
        );
        assert_eq!(
            made["schemas"][0]["rights"][0]["can"],
            json!(["usage", "create"])
        );

        // Given again as it was read, places and all: nothing changes
        let mut again = view.clone();
        again["op"] = json!("update_view");
        again["view"] = json!("parcel_seen");
        let mut whole = table.clone();
        whole["op"] = json!("update_table");
        whole["table"] = json!("parcel");
        whole.as_object_mut().expect("an object").remove("columns");
        let answer = edit(&app, page, json!([again, whole]))
            .await
            .expect("again");
        assert_eq!(answer["changed"], json!({}));

        // Of one table, the function of the view that reads it; found by what its trigger guarantees; and a
        // function called otherwise is, in a view's triggers too
        edit(
            &app,
            page,
            json!([{ "op": "update_table", "table": "parcel", "triggers": [] }]),
        )
        .await
        .expect("without");
        let one = ok(
            &app,
            "read_database",
            json!({ "page": page, "tables": ["parcel"] }),
        )
        .await;
        assert_eq!(one["functions"][0]["name"], json!("stamp"));
        let found = ok(&app, "search", json!({ "query": "written through" })).await;
        assert_eq!(found["bricks"].as_array().map(Vec::len), Some(1), "{found}");
        edit(
            &app,
            page,
            json!([
                { "op": "update_function", "function": "stamp", "name": "mark" },
                { "op": "update_view", "view": "parcel_seen", "columns": [{ "name": "id" }] },
            ]),
        )
        .await
        .expect("renamed");
        let view = read(&app, page).await["views"][0].clone();
        assert_eq!(view["triggers"].as_array().map(Vec::len), Some(1));
        assert_eq!(view["triggers"][0]["function"], json!("mark"));
        assert_eq!(view["rights"][0].get("can"), None);
    });
}

#[test]
fn tells_all_that_is_wrong_in_a_change_and_every_field_it_has_no_use_for() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let page = database_page(&app).await;
        edit(&app, page, parcels()).await.expect("made");
        let made = read(&app, page).await;
        let told = async |change: Value| -> String {
            edit(&app, page, json!([change]))
                .await
                .expect_err("refused")
        };
        let holds = |error: &str, lines: &[&str]| {
            for line in lines {
                assert!(error.contains(line), "{line}: {error}");
            }
        };

        let error = told(json!({ "op": "update_table", "table": "parcel",
            "triggers": [{ "name": "a", "when": "during", "on": ["select"] }, { "when": "after", "on": [] }],
            "policies": [{ "name": "b", "actions": ["truncate"], "state": "gone" }],
            "rights": [
                { "role": "clerk", "can": ["maintain", "vacuum", "update(nope, nor)", "truncate(id)"] },
                { "role": "driver", "can": ["select"], "revoked": ["select"] },
                { "role": "Clerk", "can": ["all"], "revoked": ["all"] },
            ] }))
        .await;
        holds(
            &error,
            &[
                "trigger a: when: before, after or instead of",
                "trigger a: on: \"select\" is none of",
                "triggers[1]: name",
                "triggers[1]: on: what sets it off",
                "policy b: actions: \"truncate\" is none of",
                "policy b: state:",
                "rights of clerk: can: \"maintain\" is none of",
                "rights of clerk: can: \"vacuum\" is none of",
                "no column \"nope\"",
                "no column \"nor\"",
                "truncate is never on some columns only",
                "rights of driver: select is both given and revoked",
                "rights: Clerk is there twice",
                "rights of Clerk: trigger is both given and revoked",
            ],
        );

        // A table refused for one of its columns has them all: what names it is not wrong too
        let error = told(json!({ "op": "add_table", "name": "van",
            "columns": [{ "name": "plate", "type": "text", "state": "gone", "key": 1 }],
            "rights": [{ "role": "clerk", "can": ["select(plate)", "drive"] }], "x": 4 }))
        .await;
        holds(
            &error,
            &[
                "columns[0]: state:",
                "columns[0]: key",
                "\"drive\" is none of",
                "x and y",
            ],
        );
        assert!(!error.contains("no column"), "{error}");

        let error = told(
            json!({ "op": "update_view", "view": "parcel_seen", "owner": "clerk",
            "columns": [{ "name": "id", "key": true, "unique": false, "references": "parcel" }],
            "triggers": [{ "name": "t", "when": "after", "on": ["insert"], "enabled": false }],
            "rights": [{ "role": "clerk", "can": ["select"], "grantable": true }] }),
        )
        .await;
        holds(
            &error,
            &[
                "update_view: takes no \"owner\", only view, name",
                "columns[0] of a view: takes no \"key\", \"references\", only name, type, size, empty",
                "triggers[0]: takes no \"enabled\"",
                "rights[0]: takes no \"grantable\"",
            ],
        );
        assert!(!error.contains("unique"), "{error}");

        for (change, why) in [
            (
                json!({ "op": "add_function", "name": "f", "volatility": "stable" }),
                "takes no \"volatility\"",
            ),
            (
                json!({ "op": "update_role", "role": "clerk", "members": ["driver"] }),
                "takes no \"members\"",
            ),
            (
                json!({ "op": "update_table", "table": "parcel", "columns": [{ "name": "id" }] }),
                "add_column",
            ),
            (
                json!({ "op": "update_table", "table": "parcel", "forced": true, "filtered": false }),
                "forced",
            ),
            (
                json!({ "op": "add_column", "table": "parcel", "name": "van_id", "onDelete": "cascade" }),
                "without \"references\"",
            ),
            (
                json!({ "op": "add_view", "name": "v", "reads": ["parcel"], "rights": [{ "role": "clerk", "can": ["select(id)"] }] }),
                "say its columns first",
            ),
            (
                json!({ "op": "add_table", "name": "v", "rights": [{ "role": "clerk", "can": ["all", "update(id)"] }], "columns": [{ "name": "id" }] }),
                "on the whole, by all, and on some columns",
            ),
        ] {
            holds(&told(change).await, &[why]);
        }

        // Told, a change is not one the others wait for
        let error = edit(
            &app,
            page,
            json!([
                { "op": "add_table", "name": "van", "owner": "clerk", "columns": [{ "name": "id" }] },
                { "op": "update_column", "table": "van", "column": "nope", "type": "text" },
            ]),
        )
        .await
        .expect_err("refused");
        holds(
            &error,
            &[
                "changes[0]: add_table: takes no \"owner\"",
                "changes[1]",
                "nope",
            ],
        );
        assert_eq!(read(&app, page).await, made);
    });
}
