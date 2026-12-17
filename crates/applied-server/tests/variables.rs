// The project's variables (docs/specs/variables-and-prefabs.md, step 2), driven through the HTTP
// API and /mcp as the page and an agent do: a colour variable changed is its colour's row alone, no
// brick written; a number linked is written on its bricks, follows the variable, and is cut by a
// value typed; a page's colours are listed with their counts and changed on the whole page; a page
// is Dark; the pages' colours and text styles of before become variables, the bricks drawn in them
// linked and drawn the same; and the agents' `set_variables`, `read_variables` and "$Name" values.

mod common;

use std::sync::Arc;

use applied_server::http::App;
use axum::http::StatusCode;
use common::{TempBoard, describe, plain, post_changes, request, send_json, serve};
use serde_json::{Value, json};

// The board's version, as a batch's path names it
async fn version(app: &Arc<App>) -> String {
    describe(app).await["version"].to_string()
}

// Bricks created by a batch: their ids, in the order given
async fn create(app: &Arc<App>, bricks: Vec<Value>) -> Vec<i64> {
    let changes: Vec<Value> = bricks
        .into_iter()
        .enumerate()
        .map(|(at, brick)| json!({ "op": "create", "ref": format!("r{at}"), "brick": brick }))
        .collect();
    let count = changes.len();
    let saved = post_changes(app, &version(app).await, json!(changes)).await;
    assert_eq!(saved.status, StatusCode::OK, "{:?}", saved.json());
    let ids = saved.json()["ids"].clone();

    (0..count)
        .map(|at| ids[format!("r{at}")].as_i64().expect("an id"))
        .collect()
}

// A brick's column read back
fn column(board: &TempBoard, id: i64, name: &str) -> i64 {
    board
        .connect()
        .query_row(
            &format!("SELECT CAST({name} AS INTEGER) FROM brick WHERE id = ?1"),
            [id],
            |row| row.get(0),
        )
        .expect("the brick")
}

// The variables set, as the page sends them
async fn set(app: &Arc<App>, body: Value) -> Value {
    let answer = send_json(app, "POST", "/v1/variables", &body).await;
    assert_eq!(answer.status, StatusCode::OK, "{:?}", answer.json());
    answer.json()
}

// The variable of a name in a list
fn named<'a>(variables: &'a Value, name: &str) -> &'a Value {
    variables
        .as_array()
        .expect("variables")
        .iter()
        .find(|variable| variable["name"] == json!(name))
        .expect("the variable")
}

#[test]
fn a_colour_variable_changed_is_its_row_alone() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let made = set(
            &app,
            json!({ "variables": [
            { "name": "Brand/Main", "kind": "colour", "value": "#7C3AED" },
        ] }),
        )
        .await;
        let brand = named(&made["variables"], "Brand/Main").clone();
        let paint = brand["colour"].as_i64().expect("its colour");

        // Three bricks drawn in it: their fill is its colour's id
        let mut brick = plain(0, 0);
        brick["fill"] = json!(paint);
        let ids = create(&app, vec![brick.clone(), brick.clone(), brick]).await;
        let changes_before: i64 = board
            .connect()
            .query_row("SELECT count(*) FROM brick_change", [], |row| row.get(0))
            .expect("changes");

        // Use case 1: Brand goes green; no brick is written, the colour's row is
        set(
            &app,
            json!({ "variables": [{ "id": brand["id"], "value": "#16A34A" }] }),
        )
        .await;
        let changes_after: i64 = board
            .connect()
            .query_row("SELECT count(*) FROM brick_change", [], |row| row.get(0))
            .expect("changes");
        assert_eq!(changes_after, changes_before);

        for id in ids {
            assert_eq!(column(&board, id, "fill"), paint);
        }

        let body = describe(&app).await;
        assert_eq!(
            named(&body["variables"], "Brand/Main")["value"],
            json!("#16A34A")
        );
        assert!(
            body["colours"]
                .as_array()
                .expect("colours")
                .iter()
                .any(|colour| colour["id"] == json!(paint) && colour["rgba"] == json!("#16A34A"))
        );

        // A plain colour of the same value is another row: the brick drawn in it does not follow
        let plain_colour = send_json(
            &app,
            "POST",
            "/v1/board/colours",
            &json!({ "rgba": "#16A34A" }),
        )
        .await
        .json();
        assert_ne!(plain_colour["id"], json!(paint));
    });
}

#[test]
fn a_number_linked_follows_its_variable_until_a_value_is_typed() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let made = set(
            &app,
            json!({ "variables": [
            { "name": "Card/Width", "kind": "number", "value": 200 },
        ] }),
        )
        .await;
        let width = named(&made["variables"], "Card/Width")["id"].clone();
        let ids = create(&app, vec![plain(0, 0), plain(0, 200)]).await;

        // Linked: the variable's value is written on the bricks
        let linked = send_json(
            &app,
            "POST",
            "/v1/links",
            &json!({ "set": [
            { "brick": ids[0], "field": "width", "variable": width },
            { "brick": ids[1], "field": "width", "variable": width },
        ] }),
        )
        .await;
        assert_eq!(linked.status, StatusCode::OK, "{:?}", linked.json());
        assert_eq!(column(&board, ids[0], "width"), 200);

        // The variable changed: both follow
        set(
            &app,
            json!({ "variables": [{ "id": width, "value": 320 }] }),
        )
        .await;
        assert_eq!(column(&board, ids[0], "width"), 320);
        assert_eq!(column(&board, ids[1], "width"), 320);

        // A value typed on one cuts its link alone
        let saved = post_changes(
            &app,
            &version(&app).await,
            json!([{ "op": "update", "id": ids[0], "fields": { "width": 150 } }]),
        )
        .await;
        assert_eq!(saved.status, StatusCode::OK, "{:?}", saved.json());
        let links = request(
            &app,
            "GET",
            &format!("/v1/links?bricks={},{}", ids[0], ids[1]),
            &[],
            Vec::new(),
        )
        .await
        .json();
        let fields: Vec<i64> = links["links"]
            .as_array()
            .expect("links")
            .iter()
            .map(|link| link["brick"].as_i64().expect("a brick"))
            .collect();
        assert_eq!(fields, [ids[1]]);
        set(
            &app,
            json!({ "variables": [{ "id": width, "value": 400 }] }),
        )
        .await;
        assert_eq!(column(&board, ids[0], "width"), 150);
        assert_eq!(column(&board, ids[1], "width"), 400);

        // Deleted: what used it keeps its last value
        set(&app, json!({ "delete": [width] })).await;
        assert_eq!(column(&board, ids[1], "width"), 400);
    });
}

#[test]
fn a_pages_colours_are_counted_and_changed_on_the_whole_page() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let orange = send_json(
            &app,
            "POST",
            "/v1/board/colours",
            &json!({ "rgba": "#F97316" }),
        )
        .await
        .json()["id"]
            .as_i64()
            .expect("an id");
        let mut brick = plain(0, 0);
        brick["fill"] = json!(orange);
        let ids = create(&app, vec![brick.clone(), brick, plain(0, 300)]).await;

        // Use case 2, the page's part: its colours, the most used first, with their counts
        let listed = request(&app, "GET", "/v1/pages/1/colours", &[], Vec::new())
            .await
            .json();
        let colours = listed["colours"].as_array().expect("colours");
        let first = colours
            .iter()
            .find(|colour| colour["paint"] == json!(orange))
            .expect("the orange listed");
        assert_eq!([&first["row"], &first["count"]], [&json!("own"), &json!(2)]);
        // The text's colour 0 of the three bricks comes first: the most used
        assert_eq!(colours[0]["count"], json!(3));

        // The orange changed on the page: no other page uses it, so its row changes alone
        let done = send_json(
            &app,
            "POST",
            "/v1/pages/1/recolour",
            &json!({ "paint": orange, "row": "own", "to": "#DC2626" }),
        )
        .await;
        assert_eq!(done.status, StatusCode::OK, "{:?}", done.json());
        assert_eq!(column(&board, ids[0], "fill"), orange);
        let rgba: i64 = board
            .connect()
            .query_row("SELECT rgba FROM colour WHERE id = ?1", [orange], |row| {
                row.get(0)
            })
            .expect("the colour");
        assert_eq!(rgba, 0xDC26_26FF);

        // The theme's fill of the third brick: its bricks are written in a colour of their own
        let theme = send_json(
            &app,
            "POST",
            "/v1/pages/1/recolour",
            &json!({ "paint": 3, "row": "fill", "to": "#0EA5E9" }),
        )
        .await
        .json();
        assert_eq!(theme["bricks"], json!([ids[2]]));
        let fill = column(&board, ids[2], "fill");
        assert!(fill >= 8, "a colour of the board's own");
    });
}

#[test]
fn a_page_is_light_or_dark() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let answer = send_json(&app, "PATCH", "/v1/pages/1", &json!({ "dark": true })).await;
        assert_eq!(answer.status, StatusCode::OK, "{:?}", answer.json());

        // Use case 7: read again, as after a reload
        let page = describe(&app).await["notebook"]["pages"][0].clone();
        assert_eq!(page["dark"], json!(true));

        // A colour's dark value is kept with it
        let made = set(
            &app,
            json!({ "variables": [
            { "name": "Surface", "kind": "colour", "value": "#FFFFFF", "dark": "#111827" },
        ] }),
        )
        .await;
        assert_eq!(
            named(&made["variables"], "Surface")["dark"],
            json!("#111827")
        );
    });
}

#[test]
fn the_pages_colours_and_styles_of_before_become_variables_drawn_the_same() {
    let board = TempBoard::new();

    // A board of before: a page's colour and style, and a brick drawn in each
    serve(&board, async |app| {
        create(&app, vec![plain(0, 0)]).await;
    });
    let brick = {
        let connection = board.connect();
        connection
            .execute(
                "INSERT INTO colour (id, rgba, named) VALUES (40, ?1, 0)",
                [0x2563_EBFF_i64],
            )
            .expect("a colour");
        connection
            .execute("UPDATE brick SET fill = 40", [])
            .expect("the brick painted");
        connection
            .execute(
                "INSERT INTO page_colour (page, ord, name, rgba) VALUES (1, 0, 'Brand', ?1)",
                [0x2563_EBFF_i64],
            )
            .expect("a page's colour");
        connection
            .query_row("SELECT id FROM brick", [], |row| row.get::<_, i64>(0))
            .expect("the brick")
    };

    // Opened again: the colour is a variable of the page's group, the brick linked to it
    serve(&board, async |app| {
        let body = describe(&app).await;
        let variables = body["variables"].as_array().expect("variables");
        let brand = variables
            .iter()
            .find(|variable| {
                variable["name"]
                    .as_str()
                    .is_some_and(|name| name.ends_with("/Brand"))
            })
            .expect("Brand a variable");
        assert_eq!(brand["value"], json!("#2563EB"));
        // Drawn the same: the brick paints with the variable's colour, of the same value, and
        // follows it
        assert_eq!(json!(column(&board, brick, "fill")), brand["colour"]);
        let rgba: i64 = board
            .connect()
            .query_row(
                "SELECT colour.rgba FROM brick JOIN colour ON colour.id = brick.fill WHERE brick.id = ?1",
                [brick],
                |row| row.get(0),
            )
            .expect("its colour");
        assert_eq!(rgba, 0x2563_EBFF);
        assert_eq!(
            body["notebook"]["pages"][0]["colours"],
            json!([{ "name": "Brand", "rgba": 0x2563_EBFF_u32 }])
        );
        let left: i64 = board
            .connect()
            .query_row("SELECT count(*) FROM page_colour", [], |row| row.get(0))
            .expect("rows");
        assert_eq!(left, 0);
    });
}

// A tool called through /mcp: whether it refused, and its value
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

    if result["isError"] == json!(true) {
        (true, json!(text))
    } else {
        (false, serde_json::from_str(text).expect("JSON text"))
    }
}

async fn ok(app: &Arc<App>, name: &str, arguments: Value) -> Value {
    let (error, value) = tool(app, name, arguments).await;
    assert!(!error, "{name} refused: {value}");
    value
}

#[test]
fn agents_set_and_read_variables_and_draw_with_them_by_name() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let mode = send_json(&app, "PUT", "/v1/agents", &json!({ "mode": "write" })).await;
        assert_eq!(mode.status, StatusCode::OK);

        ok(
            &app,
            "set_variables",
            json!({ "variables": [
            { "name": "Brand/Main", "value": "#7C3AED" },
            { "name": "Radius", "value": 12 },
        ] }),
        )
        .await;
        let read = ok(&app, "read_variables", json!({})).await;
        assert_eq!(
            named(&read["variables"], "Brand/Main")["value"],
            json!("#7C3AED")
        );

        // A box drawn with "$Name" values: its fill is the variable's colour, its corners linked
        let ids = ok(
            &app,
            "edit_whiteboard",
            json!({ "page": 1, "changes": [
            { "op": "add", "key": "it", "fill": "$Brand/Main", "corners": "$Radius" },
        ] }),
        )
        .await["ids"]
            .clone();
        let id = ids["it"].as_i64().expect("an id");
        let colour = named(&describe(&app).await["variables"], "Brand/Main")["colour"].clone();
        assert_eq!(json!(column(&board, id, "fill")), colour);

        // The radius changed: the box follows
        ok(
            &app,
            "set_variables",
            json!({ "variables": [{ "name": "Radius", "value": 20 }] }),
        )
        .await;
        let links = request(
            &app,
            "GET",
            &format!("/v1/links?bricks={id}"),
            &[],
            Vec::new(),
        )
        .await
        .json();
        assert_eq!(links["links"][0]["field"], json!("corners"));

        // A name that is no variable is refused
        let (refused, _) = tool(
            &app,
            "edit_whiteboard",
            json!({ "page": 1, "changes": [
            { "op": "add", "fill": "$Nothing" },
        ] }),
        )
        .await;
        assert!(refused);
    });
}

#[test]
fn agents_give_a_text_style_its_font_and_size_as_they_give_a_texts() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let mode = send_json(&app, "PUT", "/v1/agents", &json!({ "mode": "write" })).await;
        assert_eq!(mode.status, StatusCode::OK);

        let style = json!({ "font": { "family": "Source Serif 4", "weight": 700 }, "textSize": 28,
                            "lineHeight": 120 });
        let given =
            json!({ "variables": [{ "name": "Type/Title", "kind": "textStyle", "value": style }] });
        ok(&app, "set_variables", given).await;
        let read = ok(&app, "read_variables", json!({})).await;
        assert_eq!(
            named(&read["variables"], "Type/Title")["value"],
            json!({ "font": { "family": "Source Serif 4", "weight": 700 }, "textSize": 28.0,
                    "lineHeight": 120 })
        );

        // A weight there is none of is refused, not left out
        let (refused, message) = tool(
            &app,
            "set_variables",
            json!({ "variables": [{ "name": "Type/Title", "kind": "textStyle",
                                    "value": { "font": { "weight": 650 }, "textSize": 28 } }] }),
        )
        .await;
        assert!(refused);
        assert!(message.to_string().contains("font.weight"), "{message}");
    });
}
