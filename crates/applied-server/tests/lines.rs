// The variables pages' lines through the HTTP API (docs/specs/variables-pages.md, step 1, and
// docs/specs/formulas.md, step 2): a page of variables made, its lines typed as a person types them,
// their formulas calculated and written on the bricks that follow them, the trials and the curve
// that write nothing, and a page deleted then given back with its links.

use crate::common;

use std::sync::Arc;

use applied_server::http::App;
use axum::http::StatusCode;
use common::{TempBoard, describe, plain, post_changes, request, send_json, serve};
use serde_json::{Value, json};

// A variables page made: its id
async fn variables_page(app: &Arc<App>, title: &str) -> i64 {
    let made = send_json(
        app,
        "POST",
        "/v1/pages",
        &json!({ "section": 1, "title": title, "kind": "variables" }),
    )
    .await;
    assert_eq!(made.status, StatusCode::OK, "{:?}", made.json());
    assert_eq!(made.json()["kind"], json!("variables"));
    made.json()["id"].as_i64().expect("an id")
}

// Lines set; the answer, checked to be accepted
async fn set(app: &Arc<App>, body: Value) -> Value {
    let answer = send_json(app, "POST", "/v1/variables", &body).await;
    assert_eq!(answer.status, StatusCode::OK, "{:?}", answer.json());
    answer.json()
}

// A line of the answer, by its short name
fn line<'a>(answer: &'a Value, name: &str) -> &'a Value {
    answer["variables"]
        .as_array()
        .expect("variables")
        .iter()
        .find(|variable| variable["line"] == json!(name))
        .unwrap_or_else(|| panic!("no line {name}"))
}

// The LED of "LED and filter": the resistor it asks for, and the test that it holds
async fn led(app: &Arc<App>, page: i64) -> Value {
    set(
        app,
        json!({ "variables": [
            { "home": page, "name": "Supply/Vs", "input": "5 V" },
            { "home": page, "name": "LED/Vf", "input": "2 V" },
            { "home": page, "name": "LED/If", "input": "20 mA" },
            { "home": page, "name": "LED/R", "input": "(Vs - Vf) / If" },
        ] }),
    )
    .await;
    // Then a test typed alone in the field at the end of the section LED
    let sections = request(app, "GET", "/v1/variables", &[], Vec::new())
        .await
        .json()["sections"]
        .clone();
    let section = sections
        .as_array()
        .expect("sections")
        .iter()
        .find(|section| section["page"] == json!(page) && section["title"] == json!("LED"))
        .expect("LED")["id"]
        .clone();
    set(
        app,
        json!({ "variables": [{ "section": section, "text": "Vf < Vs" }] }),
    )
    .await
}

#[test]
fn a_page_of_lines_calculates_its_formulas_and_tests() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let page = variables_page(&app, "LED and filter").await;
        let answer = led(&app, page).await;

        // A value given keeps its unit; a formula reads lines of other sections of its page
        assert_eq!(line(&answer, "Vs")["input"], json!("5 V"));
        assert_eq!(line(&answer, "R")["result"]["text"], json!("150 Ω"));
        assert_eq!(line(&answer, "R")["formula"], json!("(Vs - Vf) / If"));
        assert_eq!(line(&answer, "R")["kind"], json!("number"));
        // The lines it reads, by id
        let reads: Vec<&Value> = ["Vs", "Vf", "If"]
            .iter()
            .map(|name| &line(&answer, name)["id"])
            .collect();
        assert_eq!(
            line(&answer, "R")["reads"]
                .as_array()
                .map(|ids| ids.iter().collect::<Vec<_>>()),
            Some(reads)
        );
        assert_eq!(line(&answer, "R")["value"], json!(150.0));
        // A test typed alone is named for it, and holds
        assert_eq!(line(&answer, "Check")["kind"], json!("test"));
        assert_eq!(line(&answer, "Check")["result"]["test"], json!(true));
        // Two sections made, by the groups' names
        let titles: Vec<&str> = answer["sections"]
            .as_array()
            .expect("sections")
            .iter()
            .filter(|section| section["page"] == json!(page))
            .map(|section| section["title"].as_str().unwrap_or(""))
            .collect();
        assert_eq!(titles, ["Supply", "LED"]);

        // A value changed: the formula follows, the test fails and says so
        let vs = line(&answer, "Vs")["id"].clone();
        let answer = set(
            &app,
            json!({ "variables": [{ "id": vs, "input": "1.5 V" }] }),
        )
        .await;
        assert_eq!(line(&answer, "R")["result"]["text"], json!("-25 Ω"));
        assert_eq!(line(&answer, "Check")["result"]["test"], json!(false));

        // A formula that reads a line not made yet says so, and is calculated once it is made
        let answer = set(
            &app,
            json!({ "variables": [{ "home": page, "name": "LED/P", "input": "If * Vf * k" }] }),
        )
        .await;
        assert!(
            line(&answer, "P")["result"]["error"]
                .as_str()
                .is_some_and(|words| words.contains('k')),
            "{}",
            line(&answer, "P")["result"]
        );
        let answer = set(
            &app,
            json!({ "variables": [{ "home": page, "name": "LED/k", "input": "2" }] }),
        )
        .await;
        assert_eq!(line(&answer, "P")["result"]["text"], json!("80 mW"));
    });
}

#[test]
fn a_formula_drives_the_bricks_that_follow_it() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let page = variables_page(&app, "Sizes").await;
        let answer = set(
            &app,
            json!({ "variables": [
                { "home": page, "text": "unit = 8" },
                { "home": page, "text": "gap = unit * 25" },
            ] }),
        )
        .await;
        let gap = line(&answer, "gap")["id"].clone();
        let unit = line(&answer, "unit")["id"].clone();
        assert_eq!(line(&answer, "gap")["value"], json!(200.0));

        let version = describe(&app).await["version"].to_string();
        let saved = post_changes(
            &app,
            &version,
            json!([{ "op": "create", "ref": "a", "brick": plain(0, 0) }]),
        )
        .await;
        assert_eq!(saved.status, StatusCode::OK);
        let brick = saved.json()["ids"]["a"].as_i64().expect("an id");
        let linked = send_json(
            &app,
            "POST",
            "/v1/links",
            &json!({ "set": [{ "brick": brick, "field": "width", "variable": gap }] }),
        )
        .await;
        assert_eq!(linked.status, StatusCode::OK, "{:?}", linked.json());

        // The value the formula reads changed: the brick follows the formula's result
        set(
            &app,
            json!({ "variables": [{ "id": unit, "input": "12" }] }),
        )
        .await;
        let width: f64 = board
            .connect()
            .query_row("SELECT width FROM brick WHERE id = ?1", [brick], |row| {
                row.get(0)
            })
            .expect("the brick");
        assert_eq!(width, 300.0);

        // Used by: the objects that follow it, by page
        let uses = request(
            &app,
            "GET",
            &format!("/v1/variables/{gap}/bricks"),
            &[],
            Vec::new(),
        )
        .await
        .json();
        assert_eq!(uses["bricks"], json!([brick]));
        // Each page with its bricks and the box that holds them, for a press to open it there
        let pages = uses["pages"].as_array().expect("pages");
        assert_eq!(pages.len(), 1);
        assert_eq!(pages[0]["page"], json!(1));
        assert_eq!(pages[0]["count"], json!(1));
        assert_eq!(pages[0]["bricks"], json!([brick]));
        assert_eq!(pages[0]["box"]["width"], json!(300.0));
    });
}

#[test]
fn trials_and_the_curve_write_nothing() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let page = variables_page(&app, "LED and filter").await;
        let answer = led(&app, page).await;
        let (vs, r, check) = (
            line(&answer, "Vs")["id"].as_i64().expect("Vs"),
            line(&answer, "R")["id"].as_i64().expect("R"),
            line(&answer, "Check")["id"].as_i64().expect("Check"),
        );

        // The slider being dragged: what follows, calculated
        let tried = send_json(
            &app,
            "POST",
            "/v1/variables/trial",
            &json!({ "lines": [{ "id": vs, "input": "1 V" }] }),
        )
        .await;
        assert_eq!(tried.status, StatusCode::OK, "{:?}", tried.json());
        let results = &tried.json()["results"];
        assert_eq!(results[r.to_string()]["text"], json!("-50 Ω"));
        assert_eq!(results[check.to_string()]["test"], json!(false));

        // A formula being typed, with a mistake: its words, and nothing changed
        let tried = send_json(
            &app,
            "POST",
            "/v1/variables/trial",
            &json!({ "lines": [{ "id": r, "input": "(Vs - Vff) / If" }] }),
        )
        .await;
        let words = tried.json()["results"][r.to_string()]["error"].clone();
        assert!(
            words.as_str().is_some_and(|words| words.contains("Vff")),
            "{words}"
        );
        let answer = request(&app, "GET", "/v1/variables", &[], Vec::new())
            .await
            .json();
        assert_eq!(line(&answer, "R")["result"]["text"], json!("150 Ω"));

        // "Try a range": R against Vs from 3 V to 12 V, and the limit of the test that reads it
        let curve = send_json(
            &app,
            "POST",
            "/v1/variables/curve",
            &json!({ "line": r, "of": vs, "from": 3, "to": 12, "count": 10 }),
        )
        .await;
        assert_eq!(curve.status, StatusCode::OK, "{:?}", curve.json());
        let curve = curve.json();
        let points = curve["points"].as_array().expect("points");
        assert_eq!(points.len(), 10);
        assert_eq!(points[0][0], json!(3.0));
        assert_eq!(points[0][1], json!(50.0));
        assert_eq!(points[9][1], json!(500.0));
        assert_eq!(curve["unit"], json!("Ω"));
        assert_eq!(curve["xUnit"], json!("V"));
        assert_eq!(curve["at"], json!(5.0));

        // A test over a range of one of its values: whether it holds at each, Vf < Vs from 0 V
        // to 4 V false until Vs passes 2 V
        let cases = send_json(
            &app,
            "POST",
            "/v1/variables/curve",
            &json!({ "line": check, "of": vs, "from": 0, "to": 4, "count": 5 }),
        )
        .await;
        assert_eq!(cases.status, StatusCode::OK, "{:?}", cases.json());
        let holds: Vec<Value> = cases.json()["points"]
            .as_array()
            .expect("points")
            .iter()
            .map(|point| point[1].clone())
            .collect();
        assert_eq!(
            holds,
            vec![
                json!(false),
                json!(false),
                json!(false),
                json!(true),
                json!(true)
            ]
        );
    });
}

#[test]
fn names_are_per_page_and_a_deleted_page_comes_back_with_its_links() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let first = variables_page(&app, "Arm").await;
        let second = variables_page(&app, "Frame").await;
        let answer = set(
            &app,
            json!({ "variables": [
                { "home": first, "text": "L = 300 mm" },
                { "home": second, "text": "L = 2 m" },
                { "home": second, "text": "total = Arm.L + L" },
            ] }),
        )
        .await;
        let total = answer["variables"]
            .as_array()
            .expect("variables")
            .iter()
            .find(|variable| variable["line"] == json!("total"))
            .expect("total");
        // Shown in the unit of its first term
        assert_eq!(total["result"]["text"], json!("2300 mm"));

        // The same name twice on one page is refused
        let refused = send_json(
            &app,
            "POST",
            "/v1/variables",
            &json!({ "variables": [{ "home": first, "text": "L = 4 mm" }] }),
        )
        .await;
        assert_eq!(refused.status, StatusCode::BAD_REQUEST);

        // What uses the first page: a formula of the other
        let uses = request(
            &app,
            "GET",
            &format!("/v1/pages/{first}/uses"),
            &[],
            Vec::new(),
        )
        .await
        .json();
        assert_eq!(uses, json!({ "lines": 1, "objects": 0, "formulas": 1 }));

        // Deleted: the formula says what was deleted; given back, it reads it again
        let deleted = send_json(&app, "DELETE", &format!("/v1/pages/{first}"), &json!({})).await;
        assert_eq!(deleted.status, StatusCode::OK, "{:?}", deleted.json());
        let page = deleted.json()["page"].clone();
        let page = if page.is_null() { deleted.json() } else { page };
        let after = request(&app, "GET", "/v1/variables", &[], Vec::new())
            .await
            .json();
        assert!(
            line(&after, "total")["result"]["error"]
                .as_str()
                .is_some_and(|words| words.contains("L was deleted")),
            "{}",
            line(&after, "total")["result"]
        );
        let given = send_json(&app, "POST", "/v1/pages", &page).await;
        assert_eq!(given.status, StatusCode::OK, "{:?}", given.json());
        let after = request(&app, "GET", "/v1/variables", &[], Vec::new())
            .await
            .json();
        assert_eq!(line(&after, "total")["result"]["text"], json!("2300 mm"));
    });
}

#[test]
fn a_test_over_a_range_lists_the_cases_that_fail() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let page = variables_page(&app, "Theorems").await;
        let answer = set(
            &app,
            json!({ "variables": [
                { "home": page, "name": "N", "input": "45" },
                { "home": page, "name": "euler", "input": "isprime(n^2 + n + 41), n = 0..N" },
            ] }),
        )
        .await;
        let result = &line(&answer, "euler")["result"];
        assert_eq!(result["test"], json!(false));
        assert_eq!(result["text"], json!("False from n = 40"));
        assert_eq!(result["cases"], json!(46));
        assert_eq!(result["from"], json!(0));
        assert_eq!(result["letter"], json!("n"));
        assert_eq!(result["first"], json!(40));
        // 40² + 40 + 41 = 41², 41² + 41 + 41 = 41 × 43, 44² + 44 + 41 = 43 × 47
        assert_eq!(result["fails"], json!([40, 41, 44]));
    });
}

#[test]
fn a_colour_line_is_typed_with_its_light_and_dark_values() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let page = variables_page(&app, "Design system").await;
        // Typed in the field at the end of a section: light, then dark
        let answer = set(
            &app,
            json!({ "variables": [{ "home": page, "text": "Primary = #2563EB / #60A5FA" }] }),
        )
        .await;
        let primary = line(&answer, "Primary");
        assert_eq!(primary["kind"], json!("colour"));
        assert_eq!(primary["value"], json!("#2563EB"));
        assert_eq!(primary["dark"], json!("#60A5FA"));
        assert_eq!(primary["input"], json!("#2563EB / #60A5FA"));
        let id = primary["id"].clone();

        // Its cell changed: a light value alone keeps the dark one, both change both
        let answer = set(
            &app,
            json!({ "variables": [{ "id": id, "input": "#1D4ED8" }] }),
        )
        .await;
        assert_eq!(line(&answer, "Primary")["value"], json!("#1D4ED8"));
        assert_eq!(line(&answer, "Primary")["dark"], json!("#60A5FA"));
        let answer = set(
            &app,
            json!({ "variables": [{ "id": id, "input": "#1E40AF / #93C5FD" }] }),
        )
        .await;
        assert_eq!(line(&answer, "Primary")["value"], json!("#1E40AF"));
        assert_eq!(line(&answer, "Primary")["dark"], json!("#93C5FD"));
    });
}

#[test]
fn a_project_without_variables_gets_no_page() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let body = describe(&app).await;
        let pages = body["notebook"]["pages"].as_array().expect("pages");
        assert_eq!(pages.len(), 1);
        assert_eq!(pages[0]["kind"], json!("whiteboard"));
    });
}

#[test]
fn a_variable_made_with_no_page_names_the_page_made_for_it() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        // No variables page: the server makes "Variables", and its answer names it, so that the
        // page's undo takes it away with the variable (docs/specs/variables-pages.md, item 16)
        let first = set(
            &app,
            json!({ "variables": [{ "name": "Main", "kind": "colour", "value": "#F97316" }] }),
        )
        .await;
        let made = first["createdPages"]
            .as_array()
            .expect("createdPages")
            .clone();
        assert_eq!(made.len(), 1, "{first}");
        assert_eq!(line(&first, "Main")["home"], made[0]);
        let body = describe(&app).await;
        let page = body["notebook"]["pages"]
            .as_array()
            .expect("pages")
            .iter()
            .find(|page| page["id"] == made[0])
            .cloned()
            .expect("the page made");
        assert_eq!(page["kind"], json!("variables"));
        assert_eq!(page["title"], json!("Variables"));

        // One more: it goes to that page, and no page is made
        let second = set(
            &app,
            json!({ "variables": [{ "name": "Other", "kind": "colour", "value": "#16A34A" }] }),
        )
        .await;
        assert_eq!(second["createdPages"], json!([]));
        assert_eq!(line(&second, "Other")["home"], made[0]);
    });
}

#[test]
fn the_variables_of_before_go_to_one_page_their_groups_sections() {
    let board = TempBoard::new();

    // A project of before: variables with groups and without, no variables page yet
    serve(&board, async |app| {
        describe(&app).await;
    });
    {
        let connection = board.connect();
        connection
            .execute_batch(
                "INSERT INTO variable (name, kind, number, ord) VALUES ('Radius', 1, 12, 0);
                 INSERT INTO variable (name, kind, number, ord) VALUES ('Space/Gap', 1, 8, 1);
                 INSERT INTO variable (name, kind, number, ord) VALUES ('Space/Pad', 1, 16, 2);",
            )
            .expect("variables of before");
    }

    serve(&board, async |app| {
        let body = describe(&app).await;
        let pages = body["notebook"]["pages"].as_array().expect("pages");
        assert_eq!(pages[0]["title"], json!("Variables"));
        assert_eq!(pages[0]["kind"], json!("variables"));
        let home = pages[0]["id"].clone();
        let titles: Vec<&str> = body["variableSections"]
            .as_array()
            .expect("sections")
            .iter()
            .map(|section| section["title"].as_str().unwrap_or("?"))
            .collect();
        assert_eq!(titles, ["", "Space"]);
        for variable in body["variables"].as_array().expect("variables") {
            assert_eq!(variable["home"], home, "{variable}");
        }
    });

    // Opened again: nothing more made
    serve(&board, async |app| {
        let body = describe(&app).await;
        let made = body["notebook"]["pages"]
            .as_array()
            .expect("pages")
            .iter()
            .filter(|page| page["kind"] == json!("variables"))
            .count();
        assert_eq!(made, 1);
    });
}

#[test]
fn a_thousand_lines_are_set_and_changed_quickly() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let page = variables_page(&app, "Long").await;
        let mut lines = vec![json!({ "home": page, "text": "x0 = 1 mm" })];
        for n in 1..1000 {
            lines.push(json!({ "home": page, "text": format!("x{n} = x{} * 1.001", n - 1) }));
        }
        let started = std::time::Instant::now();
        let answer = set(&app, json!({ "variables": lines })).await;
        let made = started.elapsed();
        let first = line(&answer, "x0")["id"].clone();
        let started = std::time::Instant::now();
        let answer = set(
            &app,
            json!({ "variables": [{ "id": first, "input": "2 mm" }] }),
        )
        .await;
        let changed = started.elapsed();
        eprintln!("1000 lines: made in {made:?}, a change in {changed:?}");

        // A key typed in a formula of that page: read, tried and laid out (docs/specs/formulas-for-people.md)
        let key = json!({ "lines": [{ "id": line(&answer, "x500")["id"], "fill": true,
                                      "input": "= 1/x499 A R_h^(2/3) S^(1/2)" }] });
        let mut keys: Vec<f64> = Vec::new();
        for _ in 0..21 {
            let started = std::time::Instant::now();
            let tried = send_json(&app, "POST", "/v1/variables/trial", &key).await;
            keys.push(started.elapsed().as_secs_f64() * 1000.0);
            assert_eq!(tried.status, StatusCode::OK, "{:?}", tried.json());
        }
        keys.sort_by(f64::total_cmp);
        eprintln!("1000 lines: a key in {:.1} ms, the middle of 21", keys[10]);
        assert!(keys[10] < 200.0, "{keys:?}");
        assert!(line(&answer, "x999")["result"]["text"].is_string());
        // Generous, for a debug build: the figures are printed for the record
        assert!(changed.as_millis() < 3000, "{changed:?}");
    });
}

#[test]
fn a_colour_line_moved_then_its_page_deleted_comes_back() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let brand = variables_page(&app, "Brand").await;
        let tokens = variables_page(&app, "Tokens").await;
        let answer = set(
            &app,
            json!({ "variables": [{ "name": "Main", "kind": "colour", "value": "#7C3AED", "home": brand }] }),
        )
        .await;
        let main = line(&answer, "Main")["id"].clone();
        set(
            &app,
            json!({ "variables": [{ "id": main, "home": tokens }] }),
        )
        .await;
        let colour = line(&answer, "Main")["colour"]
            .as_i64()
            .expect("its colour");
        let mut brick = plain(0, 0);
        brick["fill"] = json!(colour);
        let version = describe(&app).await["version"].to_string();
        let saved = post_changes(
            &app,
            &version,
            json!([{ "op": "create", "ref": "a", "brick": brick }]),
        )
        .await;
        assert_eq!(saved.status, StatusCode::OK, "{:?}", saved.json());
        let deleted = send_json(&app, "DELETE", &format!("/v1/pages/{tokens}"), &json!({})).await;
        assert_eq!(deleted.status, StatusCode::OK, "{:?}", deleted.json());
        let body = deleted.json();
        eprintln!("deleted: {}", body["lines"]);
        let given = send_json(&app, "POST", "/v1/pages", &body).await;
        assert_eq!(given.status, StatusCode::OK, "{:?}", given.json());
        let after = request(&app, "GET", "/v1/variables", &[], Vec::new())
            .await
            .json();
        assert_eq!(line(&after, "Main")["home"], json!(tokens));
    });
}

// Formulas as a person types them, kept and read again (docs/specs/formulas-for-people.md, items 18 to 25)
#[test]
fn what_is_typed_is_read_and_kept() {
    let board = TempBoard::new();
    serve(&board, async |app| {
        let page = variables_page(&app, "Manning").await;
        let made = set(
            &app,
            json!({ "variables": [
                { "home": page, "text": "n = 0.03" },
                { "home": page, "text": "A = 12" },
                { "home": page, "text": "R_h = 1.4" },
                { "home": page, "text": "S = 0.002" },
                { "home": page, "text": "Q = 1/n A R_h^(2/3) S^(1/2)" },
                { "home": page, "text": "load = 25 000 kg" },
                { "home": page, "text": "total = SOMME(A; 2,5; 1 000)" },
                { "home": page, "text": "ok = ET(Q > 20; Q < 25)" },
                { "home": page, "text": "half = 2 *" },
            ] }),
        )
        .await;

        let flow = line(&made, "Q");
        assert_eq!(
            flow["formula"],
            json!("1 / n * A * R_h^(2 / 3) * S^(1 / 2)")
        );
        assert_eq!(flow["result"]["text"], json!("22.39"));
        assert_eq!(line(&made, "load")["value"], json!(25_000.0));
        assert_eq!(line(&made, "load")["unit"], json!("kg"));
        assert_eq!(line(&made, "total")["kind"], json!("number"));
        assert_eq!(line(&made, "ok")["kind"], json!("test"));
        assert_eq!(line(&made, "ok")["result"]["test"], json!(true));
        // Left half typed: kept as it is, and said unfinished
        assert_eq!(line(&made, "half")["formula"], json!("2 *"));
        assert_eq!(line(&made, "half")["result"]["unfinished"], json!(true));

        let id = flow["id"].as_i64().expect("an id");
        let tried = send_json(
            &app,
            "POST",
            "/v1/variables/trial",
            &json!({ "lines": [{ "id": id, "input": "= sin(90)" }] }),
        )
        .await
        .json();
        assert_eq!(
            tried["results"][id.to_string()]["note"],
            json!("sin reads radians. For degrees: sin(90°)")
        );
        let tried = send_json(
            &app,
            "POST",
            "/v1/variables/trial",
            &json!({ "lines": [{ "id": id, "input": "= totl * 2" }] }),
        )
        .await
        .json();
        assert_eq!(
            tried["results"][id.to_string()]["near"],
            json!(["totl", "total"])
        );
    });
}

#[test]
fn a_page_without_any_section_has_those_it_is_offered_made_with_its_first_line() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let page = variables_page(&app, "Tokens").await;
        set(
            &app,
            json!({ "variables": [
                { "home": page, "offered": "Sizes", "text": "unit = 4 mm" },
                { "home": page, "offered": "Sizes", "text": "large = unit * 4" },
            ] }),
        )
        .await;
        let listed = request(&app, "GET", "/v1/variables", &[], Vec::new())
            .await
            .json();
        let of_page: Vec<&Value> = listed["sections"]
            .as_array()
            .expect("sections")
            .iter()
            .filter(|section| section["page"] == json!(page))
            .collect();
        let titles: Vec<&Value> = of_page.iter().map(|section| &section["title"]).collect();
        // All three, so that the two others stay offered
        assert_eq!(
            titles,
            [&json!("Constants"), &json!("Sizes"), &json!("Colours")]
        );
        assert_eq!(line(&listed, "large")["section"], of_page[1]["id"]);
        assert_eq!(line(&listed, "large")["result"]["text"], json!("16 mm"));

        // Another title is no section offered
        let refused = send_json(
            &app,
            "POST",
            "/v1/variables",
            &json!({ "variables": [{ "home": page, "offered": "Others", "text": "a = 1" }] }),
        )
        .await;
        assert_eq!(refused.status, StatusCode::BAD_REQUEST);
    });
}

#[test]
fn a_page_that_names_its_lines_is_sent_those_that_differ() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let page = variables_page(&app, "LED and filter").await;
        led(&app, page).await;
        let first = describe(&app).await;
        let stamp = first["variablesStamp"].clone();
        let (supply, count) = (
            line(&first, "Vs")["id"].clone(),
            first["variables"].as_array().expect("variables").len(),
        );

        // The supply changed: it, the resistor that reads it and the test, if its result moved, alone
        let saved = set(
            &app,
            json!({ "known": stamp, "variables": [{ "id": supply, "input": "8 V" }] }),
        )
        .await;
        assert!(saved["variables"].is_null());
        let changed = saved["variablesChanged"].as_array().expect("changed");
        assert!(changed.len() < count);
        let named = |name: &str| changed.iter().find(|one| one["line"] == json!(name));
        assert_eq!(named("Vs").expect("Vs")["input"], json!("8 V"));
        assert_eq!(named("R").expect("R")["result"]["text"], json!("300 Ω"));
        assert!(named("Vf").is_none());

        // The description that follows has the same list: nothing of it is sent again
        let known = saved["variablesStamp"].as_str().expect("a stamp");
        let next = request(
            &app,
            "GET",
            "/v1/board",
            &[("x-variables-known", known)],
            Vec::new(),
        )
        .await;
        // Never kept by the browser, where a page loaded later would find it under the same ETag
        assert_eq!(next.header("cache-control"), Some("no-store"));
        let next = next.json();
        assert_eq!(next["variablesStamp"], json!(known));
        assert_eq!(next["variablesChanged"], json!([]));
        assert!(next["variables"].is_null());

        // Whole for a page that names none, or one not remembered, and once a line is added
        assert_eq!(
            describe(&app).await["variables"].as_array().map(Vec::len),
            Some(count)
        );
        let added = set(
            &app,
            json!({ "known": known, "variables": [{ "home": page, "name": "LED/n", "input": "3" }] }),
        )
        .await;
        assert_eq!(added["variables"].as_array().map(Vec::len), Some(count + 1));
        let unknown = set(&app, json!({ "known": "0", "variables": [] })).await;
        assert_eq!(
            unknown["variables"].as_array().map(Vec::len),
            Some(count + 1)
        );
    });
}

// The whole names of a page's lines, as they are saved, with the title of the section that holds each
fn saved(board: &TempBoard, page: i64) -> Vec<(String, String)> {
    board
        .connect()
        .prepare(
            "SELECT variable.name, variable_section.title FROM variable
             JOIN variable_section ON variable_section.id = variable.section
             WHERE home = ?1 ORDER BY variable.id",
        )
        .and_then(|mut found| {
            found
                .query_map([page], |row| Ok((row.get(0)?, row.get(1)?)))?
                .collect()
        })
        .expect("the lines")
}

fn pairs(expected: &[(&str, &str)]) -> Vec<(String, String)> {
    expected
        .iter()
        .map(|(name, title)| ((*name).to_owned(), (*title).to_owned()))
        .collect()
}

#[test]
fn a_line_renamed_by_its_name_alone_keeps_its_section() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let page = variables_page(&app, "Brand").await;
        let made = set(
            &app,
            json!({ "variables": [
                { "home": page, "name": "Print/Main", "input": "1 mm" },
                { "home": page, "name": "Screen/Main", "input": "2 mm" },
                { "home": page, "name": "Loose", "input": "3 mm" },
            ] }),
        )
        .await;
        let ids = made["created"].clone();

        // The same name in two sections, as it may be; a name with its section's goes there
        for (id, name) in [(0, "Edge"), (1, "Edge"), (2, "Screen/Thin")] {
            set(
                &app,
                json!({ "variables": [{ "id": ids[id], "name": name }] }),
            )
            .await;
        }

        assert_eq!(
            saved(&board, page),
            pairs(&[
                ("Print/Edge", "Print"),
                ("Screen/Edge", "Screen"),
                ("Screen/Thin", "Screen"),
            ])
        );

        // The section is renamed, and a formula finds the line by it
        let print = board
            .connect()
            .query_row(
                "SELECT id FROM variable_section WHERE title = 'Print'",
                [],
                |row| row.get::<_, i64>(0),
            )
            .expect("the section");
        let answer = set(
            &app,
            json!({
                "sections": [{ "id": print, "title": "Paper" }],
                "variables": [{ "home": page, "name": "Sum", "input": "= Paper.Edge + Screen.Edge" }],
            }),
        )
        .await;
        assert_eq!(line(&answer, "Sum")["result"]["text"], json!("3 mm"));
    });
}

#[test]
fn a_line_takes_no_name_with_a_slash() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let page = variables_page(&app, "Pump").await;
        let made = set(
            &app,
            json!({ "variables": [{ "home": page, "name": "Flow/Rate", "input": "1 mm" }] }),
        )
        .await;
        let id = made["created"][0].clone();

        // As the cell of its name sends it: what is before the "/" would be lost with the section's next name
        let answer = send_json(
            &app,
            "POST",
            "/v1/variables",
            &json!({ "variables": [{ "id": id, "line": "in/out" }] }),
        )
        .await;
        assert_eq!(
            answer.status,
            StatusCode::BAD_REQUEST,
            "{:?}",
            answer.json()
        );
        assert!(
            answer.json()["message"]
                .as_str()
                .is_some_and(|message| message.contains("without \"/\"")),
            "{:?}",
            answer.json()
        );
        assert_eq!(saved(&board, page), pairs(&[("Flow/Rate", "Flow")]));
    });
}

// docs/specs/plots-and-algebra.md, item 23: the values of a section are in the order of its lines
#[test]
fn lines_put_in_another_order_by_another_program_are_read_again() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let page = variables_page(&app, "Race").await;
        let made = set(
            &app,
            json!({ "variables": [
                { "home": page, "name": "Laps/First", "input": "1" },
                { "home": page, "name": "Laps/Second", "input": "2" },
                { "home": page, "name": "All", "input": "= values(Laps)" },
            ] }),
        )
        .await;
        let all = async || {
            let listed = request(&app, "GET", "/v1/variables", &[], Vec::new())
                .await
                .json();
            line(&listed, "All")["result"]["list"]["values"].clone()
        };
        assert_eq!(all().await, json!([1.0, 2.0]));

        let outside = board.connect();
        applied_server::variables::set_variables(
            &outside,
            &json!({ "variables": [{ "id": made["created"][0], "ord": 90 }] }),
        )
        .expect("the order");
        assert_eq!(all().await, json!([2.0, 1.0]));
    });
}

// A name of before, "Tokens/Brand/Main", made a section titled "Tokens/Brand", which no title typed can be: it was
// refused when an undo gave it back, and the page's deletion could not be undone
#[test]
fn a_section_titled_with_a_slash_is_given_back_as_it_was() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let page = variables_page(&app, "Tokens").await;
        let outside = board.connect();
        let section =
            applied_server::lines::section_for(&outside, page, "Tokens/Brand").expect("a section");
        set(
            &app,
            json!({ "variables": [{ "section": section, "line": "Main", "input": "1 mm" }] }),
        )
        .await;

        let whole = saved(&board, page);
        assert_eq!(whole, pairs(&[("Tokens/Brand/Main", "Tokens/Brand")]));

        // The page deleted, then given back
        let taken = send_json(&app, "DELETE", &format!("/v1/pages/{page}"), &json!({})).await;
        assert_eq!(taken.status, StatusCode::OK);
        let back = send_json(&app, "POST", "/v1/pages", &taken.json()).await;
        assert_eq!(back.status, StatusCode::OK, "{:?}", back.json());
        assert_eq!(saved(&board, page), whole);

        // The section renamed, then the undo, which says the whole of what it was
        let listed = set(&app, json!({})).await;
        let before = listed["sections"]
            .as_array()
            .expect("the sections")
            .iter()
            .find(|section| section["title"] == "Tokens/Brand")
            .expect("the section")
            .clone();
        set(
            &app,
            json!({ "sections": [{ "id": before["id"], "title": "Colours" }] }),
        )
        .await;
        set(&app, json!({ "sections": [before] })).await;
        assert_eq!(saved(&board, page), whole);
    });
}

#[test]
fn a_name_says_one_section_at_most() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let page = variables_page(&app, "Tokens").await;
        let made = set(
            &app,
            json!({ "variables": [{ "home": page, "name": "Brand/Main", "input": "1 mm" }] }),
        )
        .await;

        for change in [
            json!({ "home": page, "name": "Brand/Button/Main", "input": "1 mm" }),
            json!({ "id": made["created"][0], "name": "Brand/Button/Main" }),
        ] {
            let answer = send_json(
                &app,
                "POST",
                "/v1/variables",
                &json!({ "variables": [change] }),
            )
            .await;
            assert_eq!(answer.status, StatusCode::BAD_REQUEST);
            assert!(
                answer.json()["message"]
                    .as_str()
                    .is_some_and(|message| message.contains("one section")),
                "{:?}",
                answer.json()
            );
        }

        // A title typed keeps its rule
        let section = made["variables"][0]["section"].clone();
        let answer = send_json(
            &app,
            "POST",
            "/v1/variables",
            &json!({ "sections": [{ "id": section, "title": "Brand/Button" }] }),
        )
        .await;
        assert_eq!(answer.status, StatusCode::BAD_REQUEST);
        assert_eq!(saved(&board, page), pairs(&[("Brand/Main", "Brand")]));
    });
}
