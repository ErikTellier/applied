// The agents' MCP server (docs/specs/mcp.md), driven through /mcp with JSON-RPC as a client would:
// refused while agents are off, without the token, or for a write in read-only mode; the protocol's
// start and the tools' list; the notebook's outline, search, sections and pages; diagrams drawn
// and laid out by applied's own modes, whiteboards edited and their layout frames arranged again;
// and the agent journal, whose last step the person undoes unless what it touched changed since.

use crate::common;

use std::sync::Arc;

use applied_server::http::App;
use axum::http::StatusCode;
use common::{TempBoard, request, send_json, serve};
use serde_json::{Value, json};

// A message posted to /mcp with the agents' token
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

// A tool called: whether it answered an error, and its value (or its message)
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

// A tool that must succeed: its value
async fn ok(app: &Arc<App>, name: &str, arguments: Value) -> Value {
    let (error, value) = tool(app, name, arguments).await;
    assert!(!error, "{name} refused: {value}");
    value
}

async fn set_mode(app: &Arc<App>, mode: &str) {
    let answer = send_json(app, "PUT", "/v1/agents", &json!({ "mode": mode })).await;
    assert_eq!(answer.status, StatusCode::OK);
    assert_eq!(answer.json()["mode"], json!(mode));
}

// A brick's box from read_whiteboard, by id
fn brick<'a>(read: &'a Value, id: &Value) -> &'a Value {
    read["bricks"]
        .as_array()
        .expect("bricks")
        .iter()
        .find(|brick| brick["id"] == *id)
        .expect("the brick")
}

fn number(value: &Value) -> f64 {
    value.as_f64().expect("a number")
}

#[test]
fn refuses_agents_until_let_in_and_keeps_read_only_to_reading() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let initialize = json!({ "jsonrpc": "2.0", "id": 1, "method": "initialize",
            "params": { "protocolVersion": "2025-06-18", "capabilities": {},
                        "clientInfo": { "name": "test", "version": "1" } } });

        // Off by default: 403, whatever the token
        assert_eq!(
            post_mcp(&app, &initialize).await.status,
            StatusCode::FORBIDDEN
        );
        assert_eq!(
            send_json(&app, "GET", "/v1/agents", &json!({}))
                .await
                .json()["mode"],
            json!("off")
        );

        set_mode(&app, "read").await;

        // Without the token, or with the window's way of giving one: 401
        let without = request(
            &app,
            "POST",
            "/mcp",
            &[("content-type", "application/json")],
            serde_json::to_vec(&initialize).expect("JSON"),
        )
        .await;
        assert_eq!(without.status, StatusCode::UNAUTHORIZED);

        // No event stream: GET answers 405
        assert_eq!(
            request(&app, "GET", "/mcp", &[], Vec::new()).await.status,
            StatusCode::METHOD_NOT_ALLOWED
        );

        // The protocol's start: the revision asked, the tools, the guidance
        let started = post_mcp(&app, &initialize).await.json();
        assert_eq!(started["result"]["protocolVersion"], json!("2025-06-18"));
        assert_eq!(started["result"]["serverInfo"]["name"], json!("applied"));
        assert!(
            started["result"]["instructions"]
                .as_str()
                .is_some_and(|text| text.contains("outline"))
        );

        // A notification has no answer
        let notified = post_mcp(
            &app,
            &json!({ "jsonrpc": "2.0", "method": "notifications/initialized" }),
        )
        .await;
        assert_eq!(notified.status, StatusCode::ACCEPTED);

        let listed = post_mcp(
            &app,
            &json!({ "jsonrpc": "2.0", "id": 2, "method": "tools/list" }),
        )
        .await
        .json();
        let names: Vec<&str> = listed["result"]["tools"]
            .as_array()
            .expect("tools")
            .iter()
            .filter_map(|tool| tool["name"].as_str())
            .collect();
        assert_eq!(names.len(), applied_server::agents::mcp::TOOLS.len());
        assert!(names.contains(&"make_prefab") && names.contains(&"list_prefabs"));
        assert!(names.contains(&"set_variables"));
        assert!(names.contains(&"read_variables"));
        assert!(names.contains(&"save_version"));
        assert!(names.contains(&"edit_whiteboard"));
        assert!(names.contains(&"draw_diagram"));

        // Read only: reading works, writing is refused with how to allow it
        let outline = ok(&app, "outline", json!({})).await;
        assert_eq!(outline["sections"][0]["pages"][0]["id"], json!(1));
        let (refused, message) = tool(&app, "create_page", json!({ "title": "Plan" })).await;
        assert!(refused);
        assert!(
            message
                .as_str()
                .is_some_and(|text| text.contains("Read and write"))
        );

        // An unknown tool is the protocol's error
        let unknown = post_mcp(
            &app,
            &json!({ "jsonrpc": "2.0", "id": 3, "method": "tools/call",
                     "params": { "name": "delete_everything", "arguments": {} } }),
        )
        .await
        .json();
        assert_eq!(unknown["error"]["code"], json!(-32602));
    });
}

#[test]
fn draws_a_tree_laid_out_by_applied_and_arranges_it_again_when_edited() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        set_mode(&app, "write").await;
        let made = ok(&app, "create_page", json!({ "title": "Team" })).await;
        let page = made["page"].as_i64().expect("an id");

        let drawn = ok(
            &app,
            "draw_diagram",
            json!({
                "page": page,
                "title": "Team",
                "layout": "tree",
                "nodes": [
                    { "key": "lead", "text": "Lead", "shape": "cross" },
                    { "key": "a", "text": "Front end", "shape": "star" },
                    { "key": "b", "text": "Back end", "shape": "triangle" },
                    { "key": "c", "text": "Design", "shape": "pill", "fill": "blue" },
                ],
                "edges": [
                    { "from": "lead", "to": "a", "label": "leads" },
                    { "from": "lead", "to": "b" },
                    { "from": "lead", "to": "c" },
                ],
            }),
        )
        .await;
        let frame = drawn["frame"].clone();
        let lead = drawn["nodes"]["lead"].clone();
        let design = drawn["nodes"]["c"].clone();
        assert_eq!(drawn["edges"].as_array().map(Vec::len), Some(3));

        let read = ok(&app, "read_whiteboard", json!({ "page": page })).await;
        assert_eq!(read["total"], json!(5));
        let frame_box = brick(&read, &frame);
        assert_eq!(frame_box["kind"], json!("frame"));
        assert_eq!(frame_box["layout"]["mode"], json!("tree"));
        let lead_box = brick(&read, &lead);
        assert_eq!(lead_box["frame"], frame);

        // A tree going down: the lead above the others, centred over them; each child in the frame
        for key in ["a", "b", "c"] {
            let child = brick(&read, &drawn["nodes"][key]);
            assert!(number(&child["y"]) > number(&lead_box["y"]) + number(&lead_box["height"]));
            assert_eq!(child["frame"], frame);
        }

        assert_eq!(brick(&read, &design)["shape"], json!("pill"));
        // A figure (docs/specs/more-shapes.md), named as it was given
        assert_eq!(
            brick(&read, &drawn["nodes"]["b"])["shape"],
            json!("triangle")
        );
        assert_eq!(brick(&read, &drawn["nodes"]["a"])["shape"], json!("star"));
        assert_eq!(brick(&read, &lead)["shape"], json!("cross"));
        assert_eq!(brick(&read, &design)["fill"], json!("blue"));

        // A label, named "label" as agents often do, is the arrow's text
        assert!(
            read["arrows"]
                .as_array()
                .expect("arrows")
                .iter()
                .any(|arrow| arrow["text"] == json!("leads"))
        );

        // The links leave the lead's bottom for the children's tops, as elbows
        for arrow in read["arrows"].as_array().expect("arrows") {
            assert_eq!(arrow["from"]["side"], json!("bottom"));
            assert_eq!(arrow["to"]["side"], json!("top"));
            assert_eq!(arrow["route"], json!("elbow"));
        }

        // A child added under the lead by naming the frame: the tree makes room for it
        let width_before = number(&frame_box["width"]);
        let edited = ok(
            &app,
            "edit_whiteboard",
            json!({
                "page": page,
                "changes": [
                    { "op": "add", "key": "qa", "text": "Quality", "frame": frame },
                    { "op": "add_arrow", "from": lead, "to": "qa" },
                ],
            }),
        )
        .await;
        let quality = edited["ids"]["qa"].clone();
        let read = ok(&app, "read_whiteboard", json!({ "page": page })).await;
        assert_eq!(read["total"], json!(6));
        let quality_box = brick(&read, &quality);
        assert_eq!(quality_box["frame"], frame);
        assert!(number(&brick(&read, &frame)["width"]) > width_before);
        assert!(number(&quality_box["y"]) > number(&brick(&read, &lead)["y"]));

        // Read within the frame: the same bricks, the frame left out
        let inside = ok(
            &app,
            "read_whiteboard",
            json!({ "page": page, "frame": frame }),
        )
        .await;
        assert_eq!(inside["bricks"].as_array().map(Vec::len), Some(5));

        // The journal: the edit undone, then the diagram
        let steps = send_json(&app, "GET", "/v1/agents", &json!({}))
            .await
            .json();
        assert_eq!(steps["steps"][0]["tool"], json!("edit_whiteboard"));
        assert_eq!(steps["steps"][1]["tool"], json!("draw_diagram"));
        assert_eq!(
            send_json(&app, "POST", "/v1/agents/undo", &json!({}))
                .await
                .status,
            StatusCode::OK
        );
        let read = ok(&app, "read_whiteboard", json!({ "page": page })).await;
        assert_eq!(read["total"], json!(5));
        assert!(
            (number(&brick(&read, &frame)["width"]) - width_before).abs() < 0.01,
            "the frame back to its width"
        );
        assert_eq!(
            send_json(&app, "POST", "/v1/agents/undo", &json!({}))
                .await
                .status,
            StatusCode::OK
        );
        let read = ok(&app, "read_whiteboard", json!({ "page": page })).await;
        assert_eq!(read["total"], json!(0));
        assert_eq!(read["arrows"].as_array().map(Vec::len), Some(0));
    });
}

#[test]
fn leaves_a_change_the_person_made_since_and_locked_bricks_alone() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        set_mode(&app, "write").await;
        let drawn = ok(
            &app,
            "draw_diagram",
            json!({
                "page": 1,
                "layout": "column",
                "nodes": [{ "key": "one", "text": "One" }, { "key": "two", "text": "Two" }],
                "edges": [{ "from": "one", "to": "two" }],
            }),
        )
        .await;
        let one = drawn["nodes"]["one"].as_i64().expect("an id");
        let two = drawn["nodes"]["two"].as_i64().expect("an id");

        // A column: the second below the first, each as tall as made and as wide as the
        // column, and the arrow from the first's bottom
        let read = ok(&app, "read_whiteboard", json!({ "page": 1 })).await;
        for id in [one, two] {
            assert!(number(&brick(&read, &json!(id))["height"]) >= 56.0);
            assert!(number(&brick(&read, &json!(id))["width"]) >= 120.0);
        }
        assert!(number(&brick(&read, &json!(two))["y"]) > number(&brick(&read, &json!(one))["y"]));
        assert_eq!(read["arrows"][0]["from"]["side"], json!("bottom"));

        // The person locks the first and recolours the second, as the page would
        let version: i64 = board
            .connect()
            .query_row("SELECT version FROM board", [], |row| row.get(0))
            .expect("a version");
        let changed = common::post_changes(
            &app,
            &version.to_string(),
            json!([
                { "op": "update", "id": one, "fields": { "locked": true } },
                { "op": "update", "id": two, "fields": { "fill": 2 } },
            ]),
        )
        .await;
        assert_eq!(changed.status, StatusCode::OK);

        // The agent's delete of the locked brick is left undone and said so
        let edited = ok(
            &app,
            "edit_whiteboard",
            json!({ "page": 1, "changes": [{ "op": "delete", "id": one }] }),
        )
        .await;
        assert_eq!(edited["locked"], json!([one]));
        assert_eq!(edited["deleted"], json!(0));

        // The diagram cannot be undone: the person changed it since
        let refused = send_json(&app, "POST", "/v1/agents/undo", &json!({})).await;
        assert_eq!(refused.status, StatusCode::CONFLICT);
        assert!(
            refused.json()["message"]
                .as_str()
                .is_some_and(|text| text.contains("changed since"))
        );
    });
}

#[test]
fn leaves_what_a_locked_frame_holds_alone_and_puts_nothing_in_it() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        set_mode(&app, "write").await;
        let drawn = ok(
            &app,
            "edit_whiteboard",
            json!({ "page": 1, "changes": [
                { "op": "add", "key": "outer", "kind": "frame", "x": 0, "y": 0, "width": 900, "height": 700 },
                { "op": "add", "key": "held", "kind": "frame", "frame": "outer", "x": 100, "y": 100, "width": 500, "height": 400 },
                { "op": "add", "key": "in", "frame": "held", "x": 150, "y": 150, "width": 160, "height": 80 },
                { "op": "add", "key": "free", "frame": "outer", "x": 700, "y": 150, "width": 160, "height": 80 },
            ] }),
        )
        .await;
        let id = |key: &str| drawn["ids"][key].as_i64().expect("an id");
        let version: i64 = board
            .connect()
            .query_row("SELECT version FROM board", [], |row| row.get(0))
            .expect("a version");
        let locked = common::post_changes(
            &app,
            &version.to_string(),
            json!([{ "op": "update", "id": id("held"), "fields": { "locked": true } }]),
        )
        .await;
        assert_eq!(locked.status, StatusCode::OK);

        // A change and a delete of what it holds, left undone and said so
        let edited = ok(
            &app,
            "edit_whiteboard",
            json!({ "page": 1, "changes": [
                { "op": "update", "id": id("in"), "text": "Changed" },
                { "op": "delete", "id": id("in") },
            ] }),
        )
        .await;
        assert_eq!(edited["locked"], json!([id("in"), id("in")]));

        let (failed, refused) = tool(
            &app,
            "edit_whiteboard",
            json!({ "page": 1, "changes": [{ "op": "update", "id": id("free"), "frame": id("held") }] }),
        )
        .await;
        assert!(
            failed && refused.to_string().contains("locked"),
            "{refused}"
        );

        // The frame around moved: the locked one stays, and what it holds with it
        ok(
            &app,
            "edit_whiteboard",
            json!({ "page": 1, "changes": [{ "op": "update", "id": id("outer"), "x": 50 }] }),
        )
        .await;
        let read = ok(&app, "read_whiteboard", json!({ "page": 1 })).await;
        let x = |key: &str| number(&brick(&read, &json!(id(key)))["x"]);
        assert_eq!((x("held"), x("in"), x("free")), (100.0, 150.0, 750.0));
    });
}

#[test]
fn makes_renames_and_moves_pages_and_places_a_card() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        set_mode(&app, "write").await;
        let docs = ok(&app, "create_section", json!({ "name": "Docs" })).await["section"].clone();
        let guide = ok(
            &app,
            "create_page",
            json!({ "title": "Guide", "section": docs }),
        )
        .await["page"]
            .clone();
        let child = ok(
            &app,
            "create_page",
            json!({ "title": "Setup", "parent": guide }),
        )
        .await["page"]
            .clone();

        let outline = ok(&app, "outline", json!({})).await;
        assert_eq!(outline["sections"][1]["name"], json!("Docs"));
        assert_eq!(outline["sections"][1]["pages"][0]["pages"][0]["id"], child);

        ok(
            &app,
            "rename_page",
            json!({ "page": child, "title": "Install" }),
        )
        .await;
        // The guide and its subpage moved to the first section, at its end
        ok(&app, "move_page", json!({ "page": guide, "section": 1 })).await;
        let outline = ok(&app, "outline", json!({})).await;
        let first = outline["sections"][0]["pages"].as_array().expect("pages");
        assert_eq!(
            first.last().map(|page| page["id"].clone()),
            Some(guide.clone())
        );
        assert_eq!(
            first.last().map(|page| page["pages"][0]["title"].clone()),
            Some(json!("Install"))
        );

        // A card of the guide on the first page; the guide refuses a card of the first page
        let placed = ok(&app, "place_page_card", json!({ "page": 1, "card": guide })).await;
        let card = placed["ids"]["card"].clone();
        let read = ok(&app, "read_whiteboard", json!({ "page": 1 })).await;
        assert_eq!(brick(&read, &card)["kind"], json!("card"));
        assert_eq!(brick(&read, &card)["page"], guide);
        let (refused, _) = tool(&app, "place_page_card", json!({ "page": guide, "card": 1 })).await;
        assert!(refused);

        // Undone in turn: the card, the move, the rename
        for _ in 0..3 {
            assert_eq!(
                send_json(&app, "POST", "/v1/agents/undo", &json!({}))
                    .await
                    .status,
                StatusCode::OK
            );
        }

        let outline = ok(&app, "outline", json!({})).await;
        assert_eq!(outline["sections"][1]["pages"][0]["id"], guide);
        assert_eq!(
            outline["sections"][1]["pages"][0]["pages"][0]["title"],
            json!("Setup")
        );
    });
}

#[test]
fn lays_a_row_of_shapes_out_whole_and_fits_their_ends() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        set_mode(&app, "write").await;
        let drawn = ok(
            &app,
            "draw_diagram",
            json!({
                "page": 1,
                "layout": "row",
                "nodes": [
                    { "key": "a", "text": "Payment provider", "shape": "pill" },
                    { "key": "b", "text": "Payment provider" },
                ],
            }),
        )
        .await;
        let read = ok(&app, "read_whiteboard", json!({ "page": 1 })).await;
        let pill = brick(&read, &drawn["nodes"]["a"]);
        let plain = brick(&read, &drawn["nodes"]["b"]);

        // As tall as a box is made, not squashed to the new frame's height
        assert!(number(&pill["height"]) >= 56.0, "{pill}");
        assert!(number(&plain["height"]) >= 56.0, "{plain}");
        // The pill wider than the rectangle by its round ends
        assert!(number(&pill["width"]) >= number(&plain["width"]) + 40.0);
    });
}

// The MCP trial's graph (docs/specs/layers-long-edges.md): in layers going down, the apps reach
// the database past the cache, the job queue and the workers, through two lanes between them, and
// no arrow crosses a box
#[test]
fn draws_layers_whose_links_that_skip_layers_run_through_lanes() {
    use applied_contracts::arrow::{SIDE_E, SIDE_N, SIDE_S, SIDE_W};
    use applied_contracts::brick::{SHAPE_CARD, SHAPE_FRAME};
    use applied_server::arrows::{ARROW_COLUMNS, fields_of};

    let board = TempBoard::new();

    serve(&board, async |app| {
        set_mode(&app, "write").await;
        let made = ok(&app, "create_page", json!({ "title": "System" })).await;
        let page = made["page"].as_i64().expect("an id");
        let node = |key: &str, text: &str| json!({ "key": key, "text": text });
        let edge = |from: &str, to: &str| json!({ "from": from, "to": to });
        ok(
            &app,
            "draw_diagram",
            json!({
                "page": page,
                "layout": "layers",
                "nodes": [
                    node("browser", "Browser"), node("dns", "DNS"), node("cdn", "CDN"),
                    node("lb", "Load balancer"), node("app1", "App 1"), node("app2", "App 2"),
                    node("cache", "Cache"), node("db", "Database"), node("queue", "Job queue"),
                    node("workers", "Workers"),
                ],
                "edges": [
                    edge("browser", "dns"), edge("browser", "cdn"), edge("cdn", "lb"),
                    edge("lb", "app1"), edge("lb", "app2"), edge("app1", "cache"),
                    edge("app2", "cache"), edge("app1", "db"), edge("app2", "db"),
                    edge("app1", "queue"), edge("app2", "queue"), edge("queue", "workers"),
                    edge("workers", "db"),
                ],
            }),
        )
        .await;
    });

    let connection = board.connect();
    let mut statement = connection
        .prepare("SELECT id, x, y, width, height, shape FROM brick")
        .expect("bricks");
    let boxes: Vec<(i64, f64, f64, f64, f64)> = statement
        .query_map([], |row| {
            Ok((
                row.get::<_, i64>(0)?,
                row.get::<_, f64>(1)?,
                row.get::<_, f64>(2)?,
                row.get::<_, f64>(3)?,
                row.get::<_, f64>(4)?,
                row.get::<_, i64>(5)?,
            ))
        })
        .expect("bricks")
        .map(|row| row.expect("a brick"))
        .filter(|row| row.5 != i64::from(SHAPE_FRAME) && row.5 != i64::from(SHAPE_CARD))
        .map(|(id, x, y, width, height, _)| (id, x, y, width, height))
        .collect();
    let mut statement = connection
        .prepare(&format!("SELECT {ARROW_COLUMNS} FROM arrow"))
        .expect("arrows");
    let arrows: Vec<_> = statement
        .query_map([], |row| fields_of(row, 0))
        .expect("arrows")
        .map(|row| row.expect("an arrow"))
        .collect();
    assert_eq!(boxes.len(), 10);
    assert_eq!(arrows.len(), 13);

    let box_of = |id: u64| {
        *boxes
            .iter()
            .find(|b| b.0 as u64 == id)
            .expect("an end's brick")
    };
    let anchor = |(_, x, y, w, h): (i64, f64, f64, f64, f64), side: u8| match side {
        SIDE_N => (x + w / 2.0, y),
        SIDE_S => (x + w / 2.0, y + h),
        SIDE_E => (x + w, y + h / 2.0),
        SIDE_W => (x, y + h / 2.0),
        _ => unreachable!(),
    };
    let mut through_lanes = 0;

    for arrow in &arrows {
        if arrow.bends.is_empty() {
            continue;
        }

        through_lanes += 1;
        let from = box_of(arrow.start.brick.expect("a start"));
        let to = box_of(arrow.end.brick.expect("an end"));
        let mut route = vec![anchor(from, arrow.start.side)];
        route.extend(arrow.bends.chunks(2).map(|pair| (pair[0], pair[1])));
        route.push(anchor(to, arrow.end.side));

        for piece in route.windows(2) {
            let ((x0, y0), (x1, y1)) = (piece[0], piece[1]);
            assert!(x0 == x1 || y0 == y1, "a piece along an axis");

            for &(id, x, y, w, h) in &boxes {
                if id != from.0 && id != to.0 {
                    let dx = (x - x0.max(x1)).max(x0.min(x1) - (x + w)).max(0.0);
                    let dy = (y - y0.max(y1)).max(y0.min(y1) - (y + h)).max(0.0);
                    assert!(dx.max(dy) >= 12.0, "the lane clear of brick {id}");
                }
            }
        }
    }

    // The two links from the apps to the database
    assert_eq!(through_lanes, 2);
}

// read_whiteboard gives the line applied draws for an arrow where the server knows it, and the
// bricks it crosses: the lanes of a Layers frame cross none, a straight arrow over a box crosses
// it, and a computed elbow is "auto" (the page routes it around the bricks in its way)
#[test]
fn reads_the_paths_of_arrows_and_the_bricks_they_cross() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        set_mode(&app, "write").await;
        let made = ok(&app, "create_page", json!({ "title": "System" })).await;
        let page = made["page"].as_i64().expect("an id");
        let node = |key: &str, text: &str| json!({ "key": key, "text": text });
        let edge = |from: &str, to: &str| json!({ "from": from, "to": to });
        ok(
            &app,
            "draw_diagram",
            json!({
                "page": page,
                "layout": "layers",
                "nodes": [
                    node("lb", "Load balancer"), node("app1", "App 1"), node("app2", "App 2"),
                    node("cache", "Cache"), node("db", "Database"), node("queue", "Job queue"),
                    node("workers", "Workers"),
                ],
                "edges": [
                    edge("lb", "app1"), edge("lb", "app2"), edge("app1", "cache"),
                    edge("app2", "cache"), edge("app1", "db"), edge("app2", "db"),
                    edge("app1", "queue"), edge("app2", "queue"), edge("queue", "workers"),
                    edge("workers", "db"),
                ],
            }),
        )
        .await;
        let read = ok(&app, "read_whiteboard", json!({ "page": page })).await;
        let arrows = read["arrows"].as_array().expect("arrows");
        let lanes: Vec<&Value> = arrows.iter().filter(|a| a["path"].is_array()).collect();

        // The two links from the apps to the database run through lanes, past every box
        assert_eq!(lanes.len(), 2, "{read}");
        for lane in &lanes {
            assert_eq!(lane["crosses"], json!([]), "{lane}");
            let path = lane["path"].as_array().expect("points");
            assert!(path.len() >= 4, "{lane}");
            for pair in path.windows(2) {
                let (a, b) = (&pair[0], &pair[1]);
                assert!(
                    number(&a[0]) == number(&b[0]) || number(&a[1]) == number(&b[1]),
                    "a piece along an axis: {lane}"
                );
            }
        }
        // The others are computed elbows
        assert!(
            arrows
                .iter()
                .filter(|a| !a["path"].is_array())
                .all(|a| a["path"] == json!("auto"))
        );

        // Three boxes in a row: a straight arrow from the first to the third crosses the second
        let edited = ok(
            &app,
            "edit_whiteboard",
            json!({
                "page": page,
                "changes": [
                    { "op": "add", "key": "a", "text": "A", "x": 0, "y": 2000, "width": 120, "height": 56 },
                    { "op": "add", "key": "b", "text": "B", "x": 200, "y": 2000, "width": 120, "height": 56 },
                    { "op": "add", "key": "c", "text": "C", "x": 400, "y": 2000, "width": 120, "height": 56 },
                    { "op": "add_arrow", "key": "over", "from": "a", "to": "c", "route": "straight" },
                    { "op": "add_arrow", "key": "next", "from": "a", "to": "b", "route": "straight" },
                ],
            }),
        )
        .await;
        let read = ok(&app, "read_whiteboard", json!({ "page": page })).await;
        let arrow = |id: &Value| {
            read["arrows"]
                .as_array()
                .expect("arrows")
                .iter()
                .find(|a| &a["id"] == id)
                .expect("the arrow")
                .clone()
        };
        let over = arrow(&edited["ids"]["over"]);
        assert_eq!(over["crosses"], json!([edited["ids"]["b"]]), "{over}");
        assert_eq!(over["path"], json!([[120, 2028], [400, 2028]]), "{over}");
        assert_eq!(arrow(&edited["ids"]["next"])["crosses"], json!([]));
    });
}

#[test]
fn paints_a_box_and_an_arrow_in_any_colour_named_by_its_hex() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        set_mode(&app, "write").await;
        let made = ok(&app, "create_page", json!({ "title": "Colours" })).await;
        let page = made["page"].as_i64().expect("an id");

        // A hex the theme holds keeps its name; any other is the board's own, given back as its hex
        let edited = ok(
            &app,
            "edit_whiteboard",
            json!({
                "page": page,
                "changes": [
                    { "op": "add", "key": "a", "text": "A", "fill": "#0B5FFF80", "color": "#1F2937" },
                    { "op": "add", "key": "b", "text": "B", "fill": "green" },
                    { "op": "add_arrow", "key": "l", "from": "a", "to": "b", "color": "#FF6600" },
                ],
            }),
        )
        .await;
        let read = ok(&app, "read_whiteboard", json!({ "page": page })).await;
        let a = brick(&read, &edited["ids"]["a"]);
        assert_eq!(a["fill"], json!("#0B5FFF80"));
        assert_eq!(brick(&read, &edited["ids"]["b"])["fill"], json!("green"));
        let line = read["arrows"]
            .as_array()
            .expect("arrows")
            .iter()
            .find(|arrow| arrow["id"] == edited["ids"]["l"])
            .expect("the arrow");
        assert_eq!(line["color"], json!("#FF6600"));

        // Not a colour
        let (error, message) = tool(
            &app,
            "edit_whiteboard",
            json!({ "page": page, "changes": [{ "op": "add", "text": "C", "fill": "#12" }] }),
        )
        .await;
        assert!(error);
        assert!(
            message
                .as_str()
                .is_some_and(|text| text.contains("#RRGGBB")),
            "{message}"
        );
    });
}

#[test]
fn draws_every_figure_by_its_name_and_reads_it_back() {
    // The figures (docs/specs/more-shapes.md) given by name and read back by the same
    let board = TempBoard::new();

    serve(&board, async |app| {
        set_mode(&app, "write").await;
        let figures = ok(&app, "create_page", json!({ "title": "Figures" })).await;
        let figures = figures["page"].as_i64().expect("an id");

        for name in ["arrow", "callout", "document", "cylinder", "cloud"] {
            let made = ok(
                &app,
                "draw_diagram",
                json!({ "page": figures, "nodes": [{ "key": "n", "text": name, "shape": name }] }),
            )
            .await;
            let read = ok(&app, "read_whiteboard", json!({ "page": figures })).await;
            assert_eq!(brick(&read, &made["nodes"]["n"])["shape"], json!(name));
        }
    });
}

#[test]
fn keeps_the_sizes_a_person_set_when_it_lays_a_frame_out_again() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        set_mode(&app, "write").await;
        let drawn = ok(
            &app,
            "draw_diagram",
            json!({
                "page": 1,
                "layout": "row",
                "nodes": [{ "key": "cancel", "text": "No" }, { "key": "pay", "text": "Pay" }],
            }),
        )
        .await;
        let cancel = drawn["nodes"]["cancel"].as_i64().expect("an id");
        let pay = drawn["nodes"]["pay"].as_i64().expect("an id");
        let connection = board.connect();
        let sides = |id: i64| -> (f64, f64) {
            connection
                .query_row("SELECT x, width FROM brick WHERE id = ?1", [id], |row| {
                    Ok((row.get(0)?, row.get(1)?))
                })
                .expect("a brick")
        };
        let frame: i64 = connection
            .query_row("SELECT id FROM brick WHERE shape = 5", [], |row| row.get(0))
            .expect("the frame");
        let version: i64 = connection
            .query_row("SELECT version FROM board", [], |row| row.get(0))
            .expect("a version");

        // The person: the row 700 wide whatever it holds, Pay filling it
        // (docs/specs/frame-sizing.md): Fixed both ways, then Fill and Fixed, as they are stored
        let changed = common::post_changes(
            &app,
            &version.to_string(),
            json!([
                { "op": "update", "id": frame,
                  "fields": { "width": 700, "sizing": 5, "handSized": true } },
                { "op": "update", "id": pay, "fields": { "sizing": 2, "handSized": true } },
            ]),
        )
        .await;
        assert_eq!(changed.status, StatusCode::OK);
        let padding = sides(cancel).0 - sides(frame).0;

        // The agent makes Cancel wider: Pay gives it the room, the row stays 700 wide
        ok(
            &app,
            "edit_whiteboard",
            json!({ "page": 1, "changes": [{ "op": "update", "id": cancel, "width": 300 }] }),
        )
        .await;
        assert_eq!(sides(cancel).1, 300.0);
        assert_eq!(sides(frame).1, 700.0);
        let (x, width) = sides(pay);
        assert_eq!(x + width, sides(frame).0 + 700.0 - padding);
    });
}
