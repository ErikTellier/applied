// The agents' MCP server (docs/specs/mcp.md), driven through /mcp with JSON-RPC as a client would:
// refused while agents are off, without the token, or for a write in read-only mode; the protocol's
// start and the tools' list; the notebook's outline, search, sections and pages; notes written by
// revision and edited by passage, their ink following its lines; diagrams drawn and laid out by
// applied's own modes, whiteboards edited and their layout frames arranged again; and the agent
// journal, whose last step the person undoes unless what it touched changed since.

mod common;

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

// A page's problems without its hints (docs/specs/database-design-checks.md): advice the tests of
// the rules leave to their own tests
fn not_hints(problems: &Value) -> Value {
    json!(
        problems
            .as_array()
            .expect("problems")
            .iter()
            .filter(|problem| problem["severity"] != "hint")
            .collect::<Vec<_>>()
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
        assert_eq!(names.len(), 15);
        assert!(names.contains(&"edit_database"));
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
fn writes_notes_by_revision_and_carries_their_ink() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        set_mode(&app, "write").await;
        let section = ok(&app, "create_section", json!({ "name": "Billing" })).await;
        let section = section["section"].clone();
        let made = ok(
            &app,
            "create_page",
            json!({ "title": "Overview", "kind": "note", "section": section }),
        )
        .await;
        let page = made["page"].as_i64().expect("an id");

        let written = ok(
            &app,
            "write_note",
            json!({ "page": page, "text": "# Billing\nIt sends invoices.\nIt keeps payments.", "revision": 0 }),
        )
        .await;
        assert_eq!(written["revision"], json!(1));

        // A stroke drawn by the person on the third line ("It keeps payments.")
        let anchor = "# Billing\nIt sends invoices.\n".encode_utf16().count();
        // A pen's two points (format 1, Medium, a pen), as tests/notes.rs draws one
        let stroke = json!({ "anchor": anchor, "x": 10, "y": 2, "width": 40, "height": 12,
                             "color": 0, "points": "AQEAAAAAAAD///////8=" });
        let body = format!("/v1/pages/{page}/body");
        let drawn = send_json(
            &app,
            "PUT",
            &body,
            &json!({ "text": "# Billing\nIt sends invoices.\nIt keeps payments.",
                     "revision": 1, "ink": [stroke] }),
        )
        .await;
        assert_eq!(
            drawn.status,
            StatusCode::OK,
            "{:?}",
            String::from_utf8_lossy(&drawn.body)
        );

        // A line inserted above it: the stroke moves down with its line
        let edited = ok(
            &app,
            "edit_note",
            json!({ "page": page, "old_text": "It sends invoices.\n",
                    "new_text": "It sends invoices.\nIt reminds late payers.\n" }),
        )
        .await;
        assert_eq!(edited["revision"], json!(3));
        let note = send_json(&app, "GET", &body, &json!({})).await.json();
        let moved = "# Billing\nIt sends invoices.\nIt reminds late payers.\n"
            .encode_utf16()
            .count();
        assert_eq!(note["ink"][0]["anchor"], json!(moved));

        // A passage found twice, or not at all, is refused; so is a stale revision
        let (refused, message) = tool(
            &app,
            "edit_note",
            json!({ "page": page, "old_text": "It", "new_text": "He" }),
        )
        .await;
        assert!(
            refused
                && message
                    .as_str()
                    .is_some_and(|text| text.contains("3 times"))
        );
        let (refused, _) = tool(
            &app,
            "write_note",
            json!({ "page": page, "text": "mine", "revision": 1 }),
        )
        .await;
        assert!(refused);

        // Read back, with its revision; found by the search
        let read = ok(&app, "read_note", json!({ "page": page })).await;
        assert_eq!(read["revision"], json!(3));
        assert_eq!(read["inkStrokes"], json!(1));
        let found = ok(&app, "search", json!({ "query": "late payers" })).await;
        assert_eq!(found["notes"][0]["page"], json!(page));

        // The last step undone: the note as it was before the edit, its stroke back on its line
        let undone = send_json(&app, "POST", "/v1/agents/undo", &json!({})).await;
        assert_eq!(undone.status, StatusCode::OK);
        let note = send_json(&app, "GET", &body, &json!({})).await.json();
        assert_eq!(
            note["text"],
            json!("# Billing\nIt sends invoices.\nIt keeps payments.")
        );
        assert_eq!(note["ink"][0]["anchor"], json!(anchor));

        // A note the person wrote since cannot be undone by the agent's journal
        let mine = send_json(
            &app,
            "PUT",
            &body,
            &json!({ "text": "Mine now.", "revision": note["revision"] }),
        )
        .await;
        assert_eq!(mine.status, StatusCode::OK);
        let refused = send_json(&app, "POST", "/v1/agents/undo", &json!({})).await;
        assert_eq!(refused.status, StatusCode::CONFLICT);
    });
}

#[test]
fn draws_a_tree_laid_out_by_applied_and_arranges_it_again_when_edited() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        set_mode(&app, "write").await;
        let made = ok(
            &app,
            "create_page",
            json!({ "title": "Team", "kind": "whiteboard" }),
        )
        .await;
        let page = made["page"].as_i64().expect("an id");

        let drawn = ok(
            &app,
            "draw_diagram",
            json!({
                "page": page,
                "title": "Team",
                "layout": "tree",
                "nodes": [
                    { "key": "lead", "text": "Lead" },
                    { "key": "a", "text": "Front end" },
                    { "key": "b", "text": "Back end" },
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
fn makes_renames_and_moves_pages_and_places_a_card() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        set_mode(&app, "write").await;
        let docs = ok(&app, "create_section", json!({ "name": "Docs" })).await["section"].clone();
        let guide = ok(
            &app,
            "create_page",
            json!({ "title": "Guide", "kind": "whiteboard", "section": docs }),
        )
        .await["page"]
            .clone();
        let child = ok(
            &app,
            "create_page",
            json!({ "title": "Setup", "kind": "note", "parent": guide }),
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

        // A card of the guide on the first page; the guide itself refuses a card of a note
        let placed = ok(&app, "place_page_card", json!({ "page": 1, "card": guide })).await;
        let card = placed["ids"]["card"].clone();
        let read = ok(&app, "read_whiteboard", json!({ "page": 1 })).await;
        assert_eq!(brick(&read, &card)["kind"], json!("card"));
        assert_eq!(brick(&read, &card)["page"], guide);
        let (refused, _) = tool(
            &app,
            "place_page_card",
            json!({ "page": guide, "card": child }),
        )
        .await;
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
    use applied_contracts::brick::SHAPE_FRAME;
    use applied_server::arrows::{ARROW_COLUMNS, fields_of};

    let board = TempBoard::new();

    serve(&board, async |app| {
        set_mode(&app, "write").await;
        let made = ok(
            &app,
            "create_page",
            json!({ "title": "System", "kind": "whiteboard" }),
        )
        .await;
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
        .filter(|row| row.5 != i64::from(SHAPE_FRAME))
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
        let made = ok(
            &app,
            "create_page",
            json!({ "title": "System", "kind": "whiteboard" }),
        )
        .await;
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
fn an_agent_draws_and_checks_a_database_by_name() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        set_mode(&app, "write").await;
        let _held = app.baker.hold();

        // A Database page; a type on a note is refused
        let made = ok(
            &app,
            "create_page",
            json!({ "title": "Shop", "kind": "diagram", "type": "database" }),
        )
        .await;
        assert_eq!(made["type"], json!("database"));
        let page = made["page"].clone();
        let (refused, _) = tool(
            &app,
            "create_page",
            json!({ "title": "N", "type": "database" }),
        )
        .await;
        assert!(refused);

        // edit_database refuses a whiteboard; check_page finds nothing on it
        let (refused, message) = tool(
            &app,
            "edit_database",
            json!({ "page": 1, "operations": [{ "op": "add_table", "name": "t", "columns": [] }] }),
        )
        .await;
        assert!(refused);
        assert!(
            message
                .as_str()
                .is_some_and(|text| text.contains("not a Database page"))
        );
        assert_eq!(
            ok(&app, "check_page", json!({ "page": 1 })).await["problems"],
            json!([])
        );

        // Two tables and a relation, by name, the columns as objects: the problems come back
        // with the answer, a column's naming its id
        let edited = ok(
            &app,
            "edit_database",
            json!({ "page": page, "operations": [
                { "op": "add_table", "name": "users", "icon": "user", "columns": [
                    { "name": "id", "type": "uuid", "pk": true },
                    { "name": "email", "type": "text", "unique": true, "not_null": true },
                ] },
                { "op": "add_table", "name": "orders" },
                { "op": "add_column", "table": "orders", "name": "user_id", "not_null": true },
                { "op": "add_column", "table": "orders", "name": "total", "type": "numeric(10,2)",
                  "check": "total >= 0" },
                { "op": "relate", "from": "orders.user_id", "to": "users.id", "on_delete": "cascade" },
                { "op": "add_table", "name": "notes", "columns": [{ "name": "body", "type": "text" }] },
            ] }),
        )
        .await;
        let users = edited["ids"]["users"].clone();
        let orders = edited["ids"]["orders"].clone();
        assert!(users.is_i64() && orders.is_i64());
        assert!(edited["ids"]["orders.user_id -> users.id"].is_i64());
        // A table given no columns starts with an integer id; the foreign key took its key's type
        assert_eq!(edited["columns"]["orders.id"], json!(1));
        assert_eq!(edited["columns"]["orders.user_id"], json!(2));
        assert_eq!(
            not_hints(&edited["problems"]),
            json!([{ "rule": "no-primary-key", "severity": "error",
                     "message": "notes has no primary key",
                     "bricks": [edited["ids"]["notes"]], "arrows": [], "columns": [],
                     "owner": { "brick": edited["ids"]["notes"] }, "fixes": [] }])
        );

        // A later call finds them by name as saved: a column added, one changed and renamed, the
        // keyless table removed, a column given an unknown type
        let again = ok(
            &app,
            "edit_database",
            json!({ "page": page, "operations": [
                { "op": "add_column", "table": "Users", "name": "name", "type": "text", "after": "id" },
                { "op": "rename", "table": "orders", "column": "total", "to": "amount" },
                { "op": "update_column", "table": "orders", "column": "amount", "not_null": true },
                { "op": "remove", "table": "notes" },
                { "op": "add_column", "table": "users", "name": "mood", "type": "feeling" },
            ] }),
        )
        .await;
        assert_eq!(
            not_hints(&again["problems"]),
            json!([{ "rule": "unknown-type", "severity": "warning",
                     "message": "feeling is not an SQL type",
                     "bricks": [users], "arrows": [], "columns": [{ "brick": users, "id": 4 }],
                     "owner": { "brick": users, "column": 4 }, "fixes": [] }])
        );
        ok(
            &app,
            "edit_database",
            json!({ "page": page, "operations": [{ "op": "remove", "table": "users", "column": "mood" }] }),
        )
        .await;
        assert_eq!(
            not_hints(&ok(&app, "check_page", json!({ "page": page })).await["problems"]),
            json!([])
        );

        // Read back as objects: the tables with their columns, the relation by its columns
        let read = ok(&app, "read_whiteboard", json!({ "page": page })).await;
        let database = &read["database"];
        let tables = database["tables"].as_array().expect("tables");
        assert_eq!(tables.len(), 2, "{database}");
        let users_view = &tables[0];
        assert_eq!(users_view["name"], "users");
        assert_eq!(users_view["icon"], "user");
        assert_eq!(users_view["color"], "blue");
        let names: Vec<&str> = users_view["columns"]
            .as_array()
            .expect("columns")
            .iter()
            .filter_map(|column| column["name"].as_str())
            .collect();
        assert_eq!(names, ["id", "name", "email"]);
        let amount = &tables[1]["columns"][2];
        assert_eq!(amount["name"], "amount");
        assert_eq!(amount["type"], "numeric(10,2)");
        assert_eq!(amount["not_null"], true);
        // Its check followed the rename (docs/specs/database-indexes.md, item 5)
        assert_eq!(amount["check"], "amount >= 0");
        assert_eq!(tables[1]["columns"][1]["type"], "uuid");
        assert_eq!(
            database["relations"],
            json!([{ "id": edited["ids"]["orders.user_id -> users.id"], "from": "orders.user_id",
                     "to": "users.id", "from_end": "0..N", "to_end": "1", "color": "ink",
                     "cardinality": "many_to_one", "on_delete": "cascade",
                     "on_update": null, "name": null, "ignore": [] }])
        );

        // One brick a table, its size its definition's: users 3 rows, its relation on the rows
        assert_eq!(read["bricks"].as_array().map(Vec::len), Some(2));
        let users_box = brick(&read, &users);
        assert_eq!(number(&users_box["width"]), 280.0, "{users_box}");
        assert_eq!(
            number(&users_box["height"]),
            2.0 + 44.0 + 10.0 + 3.0 * 34.0 + 2.0 * 2.0 + 10.0,
            "{users_box}"
        );
        let relation = &read["arrows"][0];
        assert_eq!(relation["role"], json!(4), "{relation}");
        // Its ends on the tables' facing sides (orders placed right of users), each at its
        // column's row middle: orders.user_id the second of its 3 rows (1 + 44 + 10 + 36 + 17 = 108
        // of 172), users.id the first (72 of 172), set again as users grew and shrank since
        let orders_box = brick(&read, &orders);
        assert_eq!(number(&orders_box["height"]), 172.0);
        assert_eq!(relation["from"]["side"], "left", "{relation}");
        assert_eq!(relation["to"]["side"], "right", "{relation}");
        let (start_at, end_at, text): (f64, f64, String) = board
            .connect()
            .query_row(
                "SELECT start_at, end_at, text FROM arrow WHERE role = 4",
                [],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            )
            .expect("the relation");
        assert!((start_at - 108.0 / 172.0).abs() < 1e-6, "{start_at}");
        assert!((end_at - 72.0 / 172.0).abs() < 1e-6, "{end_at}");
        assert_eq!(
            text,
            r#"{"v":1,"from":2,"to":1,"onDelete":"cascade","onUpdate":null,"name":null}"#
        );

        // An icon is a name of the icon library's form; an enum takes none
        for (operation, wanted) in [
            (
                json!({ "op": "add_table", "name": "x", "icon": "Not An Icon", "columns": [{ "name": "id", "type": "int", "pk": true }] }),
                "icon library",
            ),
            (
                json!({ "op": "add_enum", "name": "y", "icon": "user", "values": ["a"] }),
                "enum",
            ),
        ] {
            let (refused, message) = tool(
                &app,
                "edit_database",
                json!({ "page": page, "operations": [operation] }),
            )
            .await;
            assert!(refused);
            assert!(
                message.as_str().is_some_and(|text| text.contains(wanted)),
                "{message}"
            );
        }
    });
}

#[test]
fn an_agent_adds_indexes_checks_and_generated_columns() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        set_mode(&app, "write").await;
        let _held = app.baker.hold();
        let page = ok(
            &app,
            "create_page",
            json!({ "title": "Shop", "kind": "diagram", "type": "database" }),
        )
        .await["page"]
            .clone();

        // A table with its indexes and checks given at once, then more by operation
        let edited = ok(
            &app,
            "edit_database",
            json!({ "page": page, "operations": [
                { "op": "add_table", "name": "orders", "columns": [
                    { "name": "id", "type": "integer", "pk": true },
                    { "name": "customer_id", "type": "integer", "not_null": true },
                    { "name": "created_at", "type": "timestamptz", "default": "now()" },
                    { "name": "quantity", "type": "integer" },
                    { "name": "unit_price", "type": "numeric(10,2)" },
                    { "name": "total", "type": "numeric(10,2)", "default": "0",
                      "generated": "quantity * unit_price" },
                ], "indexes": [
                    { "columns": ["customer_id", { "column": "created_at", "desc": true }] },
                ], "checks": ["quantity > 0"] },
                { "op": "add_index", "table": "orders", "columns": [{ "expr": "lower(total::text)" }],
                  "unique": true, "name": "orders_total_key", "where": "quantity > 1" },
                { "op": "add_check", "table": "orders", "name": "orders_price_check",
                  "expr": "unit_price >= 0" },
                { "op": "update_index", "table": "orders",
                  "index": "orders_customer_id_created_at_idx", "method": "brin" },
            ] }),
        )
        .await;
        assert_eq!(not_hints(&edited["problems"]), json!([]), "{edited}");
        assert_eq!(
            edited["columns"]["orders.orders_customer_id_created_at_idx"],
            json!(7)
        );
        assert_eq!(edited["columns"]["orders.orders_check"], json!(8));
        assert_eq!(edited["columns"]["orders.orders_total_key"], json!(9));

        // Read back: the indexes by their columns' names, the checks, the generation
        let read = ok(&app, "read_whiteboard", json!({ "page": page })).await;
        let orders = &read["database"]["tables"][0];
        assert_eq!(
            orders["indexes"][0],
            json!({ "id": 7, "name": null, "auto_name": "orders_customer_id_created_at_idx",
                    "unique": false, "method": "brin",
                    "columns": [{ "column": "customer_id", "desc": false },
                                { "column": "created_at", "desc": true }],
                    "where": null, "note": null })
        );
        assert_eq!(
            orders["indexes"][1]["columns"],
            json!([{ "expr": "lower(total::text)", "desc": false }])
        );
        assert_eq!(orders["checks"][1]["auto_name"], "orders_price_check");
        let total = &orders["columns"][5];
        assert_eq!(
            total["generated"],
            json!({ "expr": "quantity * unit_price", "stored": true })
        );
        // A generated column takes no default
        assert_eq!(total["default"], json!(null));
        // The folded footer counts in the block's height: 6 rows and one line
        let height = number(&brick(&read, &edited["ids"]["orders"])["height"]);
        assert_eq!(
            height,
            2.0 + 44.0 + 10.0 + 6.0 * 34.0 + 5.0 * 2.0 + 10.0 + 39.0
        );

        // A rename follows into the expressions; a column removed leaves its indexes; two
        // indexes alike are warned, never refused
        let again = ok(
            &app,
            "edit_database",
            json!({ "page": page, "operations": [
                { "op": "rename", "table": "orders", "column": "quantity", "to": "qty" },
                { "op": "remove", "table": "orders", "column": "customer_id" },
                { "op": "add_index", "table": "orders", "columns": [{ "column": "created_at", "desc": true }], "method": "brin" },
                { "op": "rename", "table": "orders", "check": "orders_check", "to": "qty_positive" },
                { "op": "remove", "table": "orders", "check": "orders_price_check" },
            ] }),
        )
        .await;
        let read = ok(&app, "read_whiteboard", json!({ "page": page })).await;
        let orders = &read["database"]["tables"][0];
        assert_eq!(
            orders["checks"],
            json!([{ "id": 8, "name": "qty_positive",
            "auto_name": "qty_positive", "expr": "qty > 0", "note": null }])
        );
        assert_eq!(
            orders["columns"][4]["generated"]["expr"],
            "qty * unit_price"
        );
        assert_eq!(
            orders["indexes"][0]["columns"],
            json!([{ "column": "created_at", "desc": true }])
        );
        assert_eq!(orders["indexes"][1]["where"], "qty > 1");
        let messages: Vec<&str> = again["problems"]
            .as_array()
            .expect("problems")
            .iter()
            .filter_map(|problem| problem["message"].as_str())
            .collect();
        assert_eq!(
            messages,
            ["orders has two indexes alike: orders_created_at_idx and orders_created_at_idx"]
        );

        // What cannot be made is refused
        for (operation, wanted) in [
            (
                json!({ "op": "add_index", "table": "orders", "columns": ["nope"] }),
                "no column nope",
            ),
            (
                json!({ "op": "add_index", "table": "orders", "columns": ["qty"], "method": "magic" }),
                "method",
            ),
            (
                json!({ "op": "update_index", "table": "orders", "index": "missing", "unique": true }),
                "no index named missing",
            ),
            (json!({ "op": "add_check", "table": "orders" }), "expr"),
        ] {
            let (refused, message) = tool(
                &app,
                "edit_database",
                json!({ "page": page, "operations": [operation] }),
            )
            .await;
            assert!(refused, "{message}");
            assert!(
                message.as_str().is_some_and(|text| text.contains(wanted)),
                "{message}"
            );
        }
    });
}

#[test]
fn an_agent_relates_composite_keys_and_sets_a_relation_s_ends_and_colour() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        set_mode(&app, "write").await;
        let _held = app.baker.hold();
        let page = ok(
            &app,
            "create_page",
            json!({ "title": "Shop", "kind": "diagram", "type": "database" }),
        )
        .await["page"]
            .clone();

        // A composite key referred to by its table alone, the foreign key's columns typed as its
        // key's; a self relation on a nullable column; a colour and a mandatory start
        let edited = ok(
            &app,
            "edit_database",
            json!({ "page": page, "operations": [
                { "op": "add_table", "name": "order_items", "columns": [
                    { "name": "order_id", "type": "uuid", "pk": true },
                    { "name": "line", "type": "int", "pk": true },
                ] },
                { "op": "add_table", "name": "shipments", "columns": [
                    { "name": "id", "type": "int", "pk": true },
                    { "name": "order_id", "not_null": true },
                    { "name": "line", "not_null": true },
                    { "name": "parent_id", "type": "int" },
                ] },
                { "op": "relate", "from": { "table": "shipments", "columns": ["order_id", "line"] },
                  "to": { "table": "order_items" }, "from_min": 1, "color": "red" },
                { "op": "relate", "from": "shipments.parent_id", "to": "shipments.id" },
            ] }),
        )
        .await;
        let composite =
            edited["ids"]["shipments.(order_id, line) -> order_items.(order_id, line)"].clone();
        let selfish = edited["ids"]["shipments.parent_id -> shipments.id"].clone();
        assert!(composite.is_i64() && selfish.is_i64(), "{edited}");
        assert_eq!(not_hints(&edited["problems"]), json!([]), "{edited}");

        // Read back as relate takes them, the ends' notations derived: the composite's end
        // mandatory (its columns not null), the self relation's optional (parent_id nullable)
        let read = ok(&app, "read_whiteboard", json!({ "page": page })).await;
        let relations = read["database"]["relations"]
            .as_array()
            .expect("relations")
            .clone();
        let find = |id: &Value| {
            relations
                .iter()
                .find(|relation| &relation["id"] == id)
                .cloned()
                .expect("the relation")
        };
        let first = find(&composite);
        assert_eq!(
            first["from"],
            json!({ "table": "shipments", "columns": ["order_id", "line"] })
        );
        assert_eq!(
            first["to"],
            json!({ "table": "order_items", "columns": ["order_id", "line"] })
        );
        assert_eq!(first["from_end"], "1..N", "{first}");
        assert_eq!(first["to_end"], "1", "{first}");
        assert_eq!(first["color"], "red", "{first}");
        let second = find(&selfish);
        assert_eq!(second["from"], "shipments.parent_id");
        assert_eq!(second["to_end"], "0..1", "{second}");
        assert_eq!(second["color"], "ink", "{second}");
        let tables = read["database"]["tables"].as_array().expect("tables");
        let shipments = tables
            .iter()
            .find(|table| table["name"] == "shipments")
            .expect("shipments");
        assert_eq!(shipments["columns"][1]["type"], "uuid", "{shipments}");
        assert_eq!(shipments["columns"][2]["type"], "int", "{shipments}");

        // The stored heads: the composite's, and its text's extra pair
        let stored = |id: &Value| -> (u8, u8, u8, String) {
            board
                .connect()
                .query_row(
                    "SELECT start_head, end_head, color, text FROM arrow WHERE id = ?1",
                    [id.as_i64().expect("an id")],
                    |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
                )
                .expect("the relation")
        };
        let (start, end, _, text) = stored(&composite);
        assert_eq!((start, end), (12, 10), "1..N to 1");
        assert!(text.contains(r#""more":[[3,2]]"#), "{text}");

        // update_relation: optional at the start, one to one, blue, on delete cascade; the
        // read ends given back to relate's shape unchanged
        ok(
            &app,
            "edit_database",
            json!({ "page": page, "operations": [
                { "op": "update_relation", "relation": composite, "from_min": 0,
                  "cardinality": "one_to_one", "color": "blue", "on_delete": "cascade",
                  "from": first["from"], "to": first["to"] },
            ] }),
        )
        .await;
        let (start, end, color, text) = stored(&composite);
        assert_eq!((start, end), (11, 10), "0..1 to 1");
        assert_ne!(color, 0);
        assert!(text.contains(r#""onDelete":"cascade""#), "{text}");
        let again = ok(&app, "read_whiteboard", json!({ "page": page })).await;
        let relation = again["database"]["relations"]
            .as_array()
            .expect("relations")
            .iter()
            .find(|relation| relation["id"] == composite)
            .cloned()
            .expect("the relation");
        assert_eq!(relation["cardinality"], "one_to_one");
        assert_eq!(relation["from_end"], "0..1");
        assert_eq!(relation["color"], "blue");

        // An unknown relation and ends of different lengths are refused
        for (operation, wanted) in [
            (
                json!({ "op": "update_relation", "relation": 999_999, "color": "red" }),
                "no relation",
            ),
            (
                json!({ "op": "relate", "from": { "table": "shipments", "columns": ["order_id"] },
                        "to": { "table": "order_items" } }),
                "",
            ),
        ] {
            let (refused, message) = tool(
                &app,
                "edit_database",
                json!({ "page": page, "operations": [operation] }),
            )
            .await;
            assert!(refused, "{message}");
            assert!(
                message.as_str().is_some_and(|text| text.contains(wanted)),
                "{message}"
            );
        }
    });
}

#[test]
fn an_agent_draws_schemas_and_views_by_qualified_names() {
    // docs/specs/database-schemas-views.md, items 4, 9, 12, 23 and 24
    let board = TempBoard::new();

    serve(&board, async |app| {
        set_mode(&app, "write").await;
        let _held = app.baker.hold();
        let page = ok(
            &app,
            "create_page",
            json!({ "title": "Billing", "kind": "diagram", "type": "database" }),
        )
        .await["page"]
            .clone();

        // Two invoices tables in two schemas, an enum in billing, and a view reading one,
        // its columns taken from it by "schema.table.column"
        let edited = ok(
            &app,
            "edit_database",
            json!({ "page": page, "operations": [
                { "op": "add_table", "name": "billing.invoices", "columns": [
                    { "name": "id", "type": "uuid", "pk": true },
                    { "name": "total", "type": "numeric(10,2)" },
                    { "name": "state", "type": "status" },
                ] },
                { "op": "add_enum", "name": "status", "schema": "billing", "values": ["open", "paid"] },
                { "op": "add_table", "name": "invoices", "schema": "archive", "columns": [
                    { "name": "id", "type": "uuid", "pk": true },
                ] },
                { "op": "add_view", "name": "unpaid_invoices", "schema": "billing",
                  "query": "select id, total from billing.invoices where state = 'open'",
                  "reads": ["billing.invoices"],
                  "columns": [
                    { "name": "id", "from": "billing.invoices.id" },
                    { "name": "amount", "from": "billing.invoices.total", "note": "unpaid" },
                  ] },
            ] }),
        )
        .await;
        assert_eq!(not_hints(&edited["problems"]), json!([]), "{edited}");
        let view = edited["ids"]["billing.unpaid_invoices"].clone();
        assert!(view.is_i64(), "{edited}");
        assert_eq!(
            edited["columns"]["billing.unpaid_invoices.amount"],
            json!(3)
        );

        // A bare name found in two schemas is refused, naming both
        let (refused, message) = tool(
            &app,
            "edit_database",
            json!({ "page": page, "operations": [
                { "op": "add_column", "table": "invoices", "name": "x", "type": "int" },
            ] }),
        )
        .await;
        assert!(refused);
        assert!(
            message.as_str().is_some_and(|text| text.contains(
                "invoices is in archive and billing: write archive.invoices or billing.invoices"
            )),
            "{message}"
        );

        // A type changed on the table reaches the view's sourced column (one step); a read
        // added that the query does not name is warned
        let again = ok(
            &app,
            "edit_database",
            json!({ "page": page, "operations": [
                { "op": "update_column", "table": "billing.invoices", "column": "total", "type": "numeric(12,2)" },
                { "op": "update_view", "view": "billing.unpaid_invoices", "read": ["archive.invoices"], "materialized": true },
            ] }),
        )
        .await;
        assert_eq!(
            not_hints(&again["problems"]),
            json!([{ "rule": "", "severity": "warning",
                     "message": "billing.unpaid_invoices reads archive.invoices, which its query does not name",
                     "bricks": [view], "arrows": [], "columns": [], "owner": null, "fixes": [] }])
        );

        // Read back: schemas on tables and enums, the view with its reads and sources
        let read = ok(&app, "read_whiteboard", json!({ "page": page })).await;
        let database = &read["database"];
        assert_eq!(database["tables"][0]["schema"], "billing");
        assert_eq!(database["enums"][0]["schema"], "billing");
        let shown = &database["views"][0];
        assert_eq!(shown["name"], "unpaid_invoices");
        assert_eq!(shown["materialized"], true);
        assert_eq!(
            shown["reads"],
            json!([{ "name": "billing.invoices", "exists": true },
                   { "name": "archive.invoices", "exists": true }])
        );
        assert_eq!(shown["columns"][1]["type"], "numeric(12,2)");
        assert_eq!(shown["columns"][1]["from"], "billing.invoices.total");
        assert_eq!(shown["columns"][1]["note"], "unpaid");
        let links: Vec<&Value> = read["arrows"]
            .as_array()
            .expect("arrows")
            .iter()
            .filter(|arrow| arrow["role"] == json!(9))
            .collect();
        assert_eq!(links.len(), 2, "{read}");

        // The read taken off again, its link with it; the schema moved by rename
        let last = ok(
            &app,
            "edit_database",
            json!({ "page": page, "operations": [
                { "op": "update_view", "view": "unpaid_invoices", "unread": ["archive.invoices"] },
                { "op": "rename", "table": "archive.invoices", "schema": "old" },
            ] }),
        )
        .await;
        assert_eq!(not_hints(&last["problems"]), json!([]), "{last}");
        let count: i64 = board
            .connect()
            .query_row("SELECT count(*) FROM arrow WHERE role = 9", [], |row| {
                row.get(0)
            })
            .expect("links");
        assert_eq!(count, 1);
        let read = ok(&app, "read_whiteboard", json!({ "page": page })).await;
        assert_eq!(read["database"]["tables"][1]["schema"], "old");
    });
}

#[test]
fn an_agent_writes_sequences_functions_and_a_tables_parts() {
    // docs/specs/database-routines.md: the new operations by name, read back as objects, with
    // renames and removals followed by what refers to them
    let board = TempBoard::new();

    serve(&board, async |app| {
        set_mode(&app, "write").await;
        let _held = app.baker.hold();
        let page = ok(
            &app,
            "create_page",
            json!({ "title": "Audit", "kind": "diagram", "type": "database" }),
        )
        .await["page"]
            .clone();

        let edited = ok(
            &app,
            "edit_database",
            json!({ "page": page, "operations": [
                { "op": "add_table", "name": "invoices", "columns": [
                    { "name": "id", "type": "bigint", "pk": true },
                    { "name": "number", "type": "bigint", "not_null": true },
                    { "name": "owner", "type": "text" },
                    { "name": "updated_at", "type": "timestamptz" },
                ] },
                { "op": "add_sequence", "name": "invoice_number", "owned_by": "invoices.number",
                  "start": 1000, "increment": 1 },
                { "op": "update_column", "table": "invoices", "column": "number",
                  "default": "nextval('invoice_number')" },
                { "op": "add_function", "name": "set_updated_at", "returns": "trigger",
                  "body": "begin new.updated_at = now(); return new; end;" },
                { "op": "add_trigger", "table": "invoices", "name": "invoices_touch",
                  "timing": "before", "events": ["update"], "function": "set_updated_at" },
                { "op": "row_security", "table": "invoices", "mode": "enabled" },
                { "op": "add_policy", "table": "invoices", "name": "own_rows",
                  "using": "owner = current_user" },
            ] }),
        )
        .await;
        assert_eq!(not_hints(&edited["problems"]), json!([]), "{edited}");
        assert!(edited["ids"]["invoice_number"].is_i64(), "{edited}");
        assert!(edited["ids"]["set_updated_at"].is_i64(), "{edited}");

        // Read back: the sequence and the function as objects, the table's parts with it
        let read = ok(&app, "read_whiteboard", json!({ "page": page })).await;
        let database = &read["database"];
        let sequence = &database["sequences"][0];
        assert_eq!(sequence["name"], "invoice_number", "{database}");
        assert_eq!(sequence["start"], "1000");
        assert_eq!(sequence["owned_by"], "invoices.number");
        let function = &database["functions"][0];
        assert_eq!(function["name"], "set_updated_at", "{database}");
        assert_eq!(function["returns"], "trigger");
        assert_eq!(function["language"], "plpgsql");
        let table = &database["tables"][0];
        assert_eq!(
            table["triggers"][0]["function"], "set_updated_at",
            "{table}"
        );
        assert_eq!(table["row_security"], "enabled");
        assert_eq!(table["policies"][0]["using"], "owner = current_user");
        assert_eq!(read["bricks"].as_array().map(Vec::len), Some(3));

        // A trigger on a missing function, a partitioned table whose key is not in its key
        let wrong = ok(
            &app,
            "edit_database",
            json!({ "page": page, "operations": [
                { "op": "add_trigger", "table": "invoices", "name": "lost", "function": "nowhere" },
                { "op": "partition", "table": "invoices", "method": "range", "key": ["updated_at"],
                  "partitions": [{ "name": "invoices_2026", "from": "2026-01-01", "to": "2027-01-01" }] },
            ] }),
        )
        .await;
        let messages: Vec<&str> = wrong["problems"]
            .as_array()
            .expect("problems")
            .iter()
            .filter_map(|problem| problem["message"].as_str())
            .collect();
        assert!(
            messages.iter().any(|m| m.contains("nowhere")),
            "{messages:?}"
        );
        assert!(
            messages.iter().any(|m| m.contains("primary key")),
            "{messages:?}"
        );

        // Renames follow: the function's triggers, the sequence's defaults, the table's owners;
        // the bad parts taken away again
        ok(
            &app,
            "edit_database",
            json!({ "page": page, "operations": [
                { "op": "remove", "kind": "trigger", "table": "invoices", "name": "lost" },
                { "op": "partition", "table": "invoices", "method": null },
                { "op": "rename", "kind": "function", "name": "set_updated_at", "to": "touch" },
                { "op": "rename", "kind": "sequence", "name": "invoice_number", "to": "invoice_no" },
                { "op": "rename", "table": "invoices", "to": "bills" },
            ] }),
        )
        .await;
        let read = ok(&app, "read_whiteboard", json!({ "page": page })).await;
        let database = &read["database"];
        let table = &database["tables"][0];
        assert_eq!(
            table["triggers"].as_array().map(Vec::len),
            Some(1),
            "{table}"
        );
        assert_eq!(table["triggers"][0]["function"], "touch");
        assert!(table.get("partitioning").is_none(), "{table}");
        assert_eq!(table["columns"][1]["default"], "nextval('invoice_no')");
        assert_eq!(database["sequences"][0]["owned_by"], "bills.number");
        assert_eq!(
            ok(&app, "check_page", json!({ "page": page })).await["problems"],
            json!([])
        );

        // Removing the table takes the sequence it owns; the function stays
        ok(
            &app,
            "edit_database",
            json!({ "page": page, "operations": [{ "op": "remove", "table": "bills" }] }),
        )
        .await;
        let read = ok(&app, "read_whiteboard", json!({ "page": page })).await;
        assert_eq!(read["database"]["sequences"], json!([]), "{read}");
        assert_eq!(
            read["database"]["functions"].as_array().map(Vec::len),
            Some(1)
        );
    });
}

// docs/specs/database-detail-levels.md: an agent sets a table's level, which keeps its key and
// its linked columns and shrinks its height; the search finds the schema by its names only
#[test]
fn an_agent_compacts_a_table_and_the_search_finds_columns_by_name() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        set_mode(&app, "write").await;
        let _held = app.baker.hold();
        let made = ok(
            &app,
            "create_page",
            json!({ "title": "Shop", "kind": "diagram", "type": "database" }),
        )
        .await;
        let page = made["page"].clone();
        let edited = ok(
            &app,
            "edit_database",
            json!({ "page": page, "operations": [
                { "op": "add_table", "name": "users", "columns": [
                    { "name": "id", "type": "int", "pk": true },
                    { "name": "email", "type": "text" },
                ] },
                { "op": "add_table", "name": "orders", "columns": [
                    { "name": "id", "type": "int", "pk": true },
                    { "name": "user_id", "type": "int" },
                    { "name": "total", "type": "int" },
                ] },
                { "op": "relate", "from": "orders.user_id", "to": "users.id" },
                { "op": "detail", "tables": ["orders"], "level": "keys" },
            ] }),
        )
        .await;
        let orders = edited["ids"]["orders"].clone();

        // At Keys orders shows its key and the column its relation joins: 2 rows of 3, its width
        // that of Full
        let read = ok(&app, "read_whiteboard", json!({ "page": page })).await;
        let orders_box = brick(&read, &orders);
        assert_eq!(
            number(&orders_box["height"]),
            2.0 + 44.0 + 10.0 + 2.0 * 34.0 + 2.0 + 10.0,
            "{orders_box}"
        );
        assert_eq!(number(&orders_box["width"]), 280.0, "{orders_box}");
        let tables = read["database"]["tables"].as_array().expect("tables");
        assert_eq!(tables[1]["detail"], "keys", "{tables:?}");
        assert!(tables[0].get("detail").is_none(), "{tables:?}");
        let text: String = board
            .connect()
            .query_row(
                "SELECT text FROM brick WHERE id = ?1",
                [orders.as_i64().expect("an id")],
                |row| row.get(0),
            )
            .expect("orders");
        assert!(
            text.ends_with(r#","detail":"keys","linked":[2]}"#),
            "{text}"
        );

        // "user" finds users and orders.user_id by their own names (not users.email by its
        // table's), names starting with the words by label; "type" finds nothing (a JSON key)
        let found = request(
            &app,
            "GET",
            &format!("/v1/search?q=user&page={page}"),
            &[],
            Vec::new(),
        )
        .await
        .json();
        let labels: Vec<&str> = found["bricks"]
            .as_array()
            .expect("bricks")
            .iter()
            .filter_map(|brick| brick["label"].as_str())
            .collect();
        assert_eq!(labels, ["orders.user_id", "users"], "{found}");
        assert_eq!(found["bricks"][0]["kind"], "column");
        assert_eq!(found["bricks"][0]["column"], 2);
        assert_eq!(found["bricks"][0]["type"], "int");
        assert_eq!(found["bricks"][1]["kind"], "table");
        let none = request(&app, "GET", "/v1/search?q=type", &[], Vec::new())
            .await
            .json();
        assert_eq!(none["bricks"], json!([]), "{none}");
    });
}
