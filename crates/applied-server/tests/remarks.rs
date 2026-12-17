// The remarks (docs/specs/variables-and-prefabs.md, step 7) in the server: a remark left on a brick,
// an arrow or a place of a page, answered under it and put away by "Done"; put aside with its
// object when it is deleted and brought back by the undo that re-creates it; copied with its object;
// gone with its page; the board's description told of each change; and the agents' tools, which
// read them with the objects they are on, answer them and mark them done (use case 13).

mod common;

use std::sync::Arc;

use applied_server::http::App;
use axum::http::StatusCode;
use common::{TempBoard, describe, get, plain, post_changes, request, send_json, serve};
use serde_json::{Value, json};

// The first page, the board itself
const PAGE: i64 = 1;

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
    let result = answer.json()["result"].clone();
    let text = result["content"][0]["text"].as_str().expect("a text");

    match result["isError"] == json!(true) {
        true => (true, json!(text)),
        false => (false, serde_json::from_str(text).expect("JSON text")),
    }
}

async fn ok(app: &Arc<App>, name: &str, arguments: Value) -> Value {
    let (error, value) = tool(app, name, arguments).await;
    assert!(!error, "{name} refused: {value}");
    value
}

async fn save(app: &Arc<App>, changes: Value) -> Value {
    let version = describe(app).await["version"].to_string();
    let answer = post_changes(app, &version, changes).await;
    assert_eq!(
        answer.status,
        StatusCode::OK,
        "{}",
        String::from_utf8_lossy(&answer.body)
    );
    answer.json()["ids"].clone()
}

fn arrow(reference: &str, start: Value, end: Value) -> Value {
    let end_of = |brick: Value| json!({ "brick": brick, "side": 1, "at": 0.5, "x": 0, "y": 0 });
    json!({ "kind": "arrow", "op": "create", "ref": reference, "arrow": {
        "start": end_of(start), "end": end_of(end), "width": 1, "dashed": false, "startHead": 0,
        "endHead": 1, "route": 0, "bends": [], "text": "",
    } })
}

// Two boxes and an arrow between them: their ids
async fn drawn(app: &Arc<App>) -> (i64, i64, i64) {
    let ids = save(
        app,
        json!([
            { "op": "create", "ref": "a", "brick": plain(0, 0) },
            { "op": "create", "ref": "b", "brick": plain(400, 0) },
            arrow("ab", json!("a"), json!("b")),
        ]),
    )
    .await;
    (
        ids["a"].as_i64().expect("a"),
        ids["b"].as_i64().expect("b"),
        ids["ab"].as_i64().expect("ab"),
    )
}

async fn remarks(app: &Arc<App>, page: i64) -> Vec<Value> {
    let answer = get(app, &format!("/v1/pages/{page}/remarks"), &[]).await;
    assert_eq!(answer.status, StatusCode::OK);
    answer.json()["remarks"]
        .as_array()
        .expect("remarks")
        .clone()
}

async fn add(app: &Arc<App>, page: i64, body: Value) -> Value {
    let answer = send_json(app, "POST", &format!("/v1/pages/{page}/remarks"), &body).await;
    assert_eq!(
        answer.status,
        StatusCode::OK,
        "{}",
        String::from_utf8_lossy(&answer.body)
    );
    answer.json()
}

#[test]
fn leaves_answers_and_puts_away_a_remark() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let (a, _, ab) = drawn(&app).await;
        let rev = describe(&app).await["remarksRev"].clone();
        let tag = get(&app, "/v1/board", &[])
            .await
            .header("etag")
            .map(str::to_owned);

        let on_brick = add(
            &app,
            PAGE,
            json!({ "brick": a, "text": "  Opens the basket  " }),
        )
        .await;
        assert_eq!(on_brick["text"], json!("Opens the basket"));
        assert_eq!(on_brick["brick"], json!(a));
        assert_eq!(on_brick["author"], json!(""));
        assert_eq!(on_brick["agent"], json!(false));
        assert_eq!(on_brick["done"], json!(false));
        let on_arrow = add(&app, PAGE, json!({ "arrow": ab, "text": "Dashed?" })).await;
        let on_place = add(
            &app,
            PAGE,
            json!({ "x": 50.5, "y": -20, "text": "A title here" }),
        )
        .await;
        assert_eq!(on_place["x"], json!(50.5));
        assert_eq!(on_arrow["arrow"], json!(ab));

        // The description changed: the page reads its remarks again
        assert_ne!(describe(&app).await["remarksRev"], rev);
        assert_ne!(
            get(&app, "/v1/board", &[])
                .await
                .header("etag")
                .map(str::to_owned),
            tag
        );

        // An answer goes on its remark's object
        let answer = add(
            &app,
            PAGE,
            json!({ "answers": on_brick["id"], "text": "Done, and disabled when empty" }),
        )
        .await;
        assert_eq!(answer["brick"], json!(a));
        assert_eq!(answer["answers"], on_brick["id"]);

        // An answer is not answered; nothing lands on what is not there
        for refused in [
            json!({ "answers": answer["id"], "text": "Again" }),
            json!({ "brick": 999_999, "text": "Lost" }),
            json!({ "arrow": 999_999, "text": "Lost" }),
            json!({ "brick": a, "text": "   " }),
            json!({ "brick": a, "text": "x".repeat(2001) }),
            json!({ "text": "Nowhere" }),
        ] {
            let status = send_json(&app, "POST", "/v1/pages/1/remarks", &refused)
                .await
                .status;
            assert!(status.is_client_error(), "{refused}: {status}");
        }

        assert_eq!(
            send_json(
                &app,
                "POST",
                "/v1/pages/77/remarks",
                &json!({ "x": 0, "y": 0, "text": "No page" })
            )
            .await
            .status,
            StatusCode::NOT_FOUND
        );

        // Done puts it away, not deleted; an answer's done is its remark's
        let done = send_json(
            &app,
            "PATCH",
            &format!("/v1/remarks/{}", answer["id"]),
            &json!({ "done": true }),
        )
        .await;
        assert_eq!(done.status, StatusCode::OK);
        assert_eq!(done.json()["id"], on_brick["id"]);
        assert_eq!(done.json()["done"], json!(true));
        let listed = remarks(&app, PAGE).await;
        assert_eq!(listed.len(), 4);
        assert_eq!(listed[0]["done"], json!(true));
        assert_eq!(listed[3]["answers"], on_brick["id"]);

        // A text changed, then a remark deleted with its answers
        let edited = send_json(
            &app,
            "PATCH",
            &format!("/v1/remarks/{}", on_place["id"]),
            &json!({ "text": "A larger title" }),
        )
        .await;
        assert_eq!(edited.json()["text"], json!("A larger title"));
        let deleted = send_json(
            &app,
            "DELETE",
            &format!("/v1/remarks/{}", on_brick["id"]),
            &json!({}),
        )
        .await;
        assert_eq!(deleted.json()["deleted"], json!(2));
        assert_eq!(remarks(&app, PAGE).await.len(), 2);
    });
}

#[test]
fn goes_with_its_object_and_comes_back_with_its_undo() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let (a, b, ab) = drawn(&app).await;
        let first = add(&app, PAGE, json!({ "brick": a, "text": "Too wide" })).await;
        add(
            &app,
            PAGE,
            json!({ "answers": first["id"], "text": "Narrowed" }),
        )
        .await;
        add(&app, PAGE, json!({ "arrow": ab, "text": "Curved" })).await;
        add(&app, PAGE, json!({ "brick": b, "text": "Stays" })).await;

        // The brick deleted: its remarks and the arrow's (freed, kept) are not listed with it
        let rev = describe(&app).await["remarksRev"].clone();
        save(&app, json!([{ "op": "delete", "id": a }])).await;
        let left = remarks(&app, PAGE).await;
        assert_eq!(left.len(), 2, "{left:?}");
        assert_ne!(describe(&app).await["remarksRev"], rev);

        // The arrow deleted too
        save(&app, json!([{ "op": "delete", "kind": "arrow", "id": ab }])).await;
        assert_eq!(remarks(&app, PAGE).await.len(), 1);

        // The undo re-creates them under new ids: their remarks brought back on them
        let ids = save(
            &app,
            json!([
                { "op": "create", "ref": "a2", "brick": plain(0, 0) },
                arrow("ab2", json!("a2"), json!(b)),
            ]),
        )
        .await;
        let carried = send_json(
            &app,
            "POST",
            "/v1/remarks/carry",
            &json!({ "page": PAGE, "copy": false, "bricks": [[a, ids["a2"]]], "arrows": [[ab, ids["ab2"]]] }),
        )
        .await;
        assert_eq!(carried.json()["carried"], json!(3));
        let back = remarks(&app, PAGE).await;
        assert_eq!(back.len(), 4);
        assert_eq!(
            back.iter()
                .filter(|remark| remark["brick"] == ids["a2"])
                .count(),
            2
        );
    });
}

#[test]
fn is_copied_with_its_object_and_gone_with_its_page() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let (a, _, _) = drawn(&app).await;
        let first = add(&app, PAGE, json!({ "brick": a, "text": "Primary" })).await;
        add(&app, PAGE, json!({ "answers": first["id"], "text": "Yes" })).await;
        send_json(
            &app,
            "PATCH",
            &format!("/v1/remarks/{}", first["id"]),
            &json!({ "done": true }),
        )
        .await;

        // A page of its own, and the copy pasted on it
        let page = send_json(&app, "POST", "/v1/pages", &json!({ "section": 1 }))
            .await
            .json();
        let page_id = page["id"].as_i64().expect("the page's id");
        let copy = save(
            &app,
            json!([{ "op": "create", "ref": "c", "brick": plain(900, 900) }]),
        )
        .await["c"]
            .as_i64()
            .expect("c");
        let carried = send_json(
            &app,
            "POST",
            "/v1/remarks/carry",
            &json!({ "page": page_id, "bricks": [[a, copy]] }),
        )
        .await;
        assert_eq!(carried.json()["carried"], json!(2));
        let copied = remarks(&app, page_id).await;
        assert_eq!(copied.len(), 2);
        assert_eq!(copied[0]["text"], json!("Primary"));
        assert_eq!(copied[0]["done"], json!(true));
        assert_eq!(copied[0]["day"], first["day"]);
        assert_eq!(copied[1]["answers"], copied[0]["id"]);
        // The original's are still there
        assert_eq!(remarks(&app, PAGE).await.len(), 2);

        // The page deleted takes its remarks along
        let gone = request(&app, "DELETE", &format!("/v1/pages/{page_id}"), &[], vec![]).await;
        assert_eq!(gone.status, StatusCode::OK);
        assert!(remarks(&app, page_id).await.is_empty());
    });
}

#[test]
fn lets_an_agent_read_answer_and_finish_the_remarks() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let (a, b, ab) = drawn(&app).await;
        // The person leaves remarks on a screen
        let first = add(&app, PAGE, json!({ "brick": a, "text": "Make it red" })).await;
        add(&app, PAGE, json!({ "arrow": ab, "text": "Dashed" })).await;
        add(
            &app,
            PAGE,
            json!({ "x": 30, "y": 300, "text": "Add a footer here" }),
        )
        .await;

        // Read only, an agent reads them but writes none
        let mode = send_json(&app, "PUT", "/v1/agents", &json!({ "mode": "read" })).await;
        assert_eq!(mode.status, StatusCode::OK);
        let read = ok(&app, "read_whiteboard", json!({ "page": PAGE })).await;
        let listed = read["remarks"].as_array().expect("remarks");
        assert_eq!(listed.len(), 3);
        assert_eq!(listed[0]["on"], json!({ "brick": a }));
        assert_eq!(listed[0]["by"], json!("person"));
        assert_eq!(listed[1]["on"], json!({ "arrow": ab }));
        assert_eq!(listed[2]["on"], json!({ "x": 30.0, "y": 300.0 }));
        assert!(
            tool(&app, "finish_remark", json!({ "remark": first["id"] }))
                .await
                .0
        );

        // In write mode it answers, marks done and leaves its own
        send_json(&app, "PUT", "/v1/agents", &json!({ "mode": "write" })).await;
        let answered = ok(
            &app,
            "answer_remark",
            json!({ "remark": first["id"], "text": "Made it red", "author": "Claude" }),
        )
        .await;
        assert_eq!(answered["remark"], first["id"]);
        let finished = ok(&app, "finish_remark", json!({ "remark": first["id"] })).await;
        assert_eq!(finished["done"], json!(true));
        let own = ok(
            &app,
            "add_remark",
            json!({ "page": PAGE, "brick": b, "text": "Is this one still used?" }),
        )
        .await;
        assert_eq!(own["remark"]["by"], json!("agent"));
        assert_eq!(own["remark"]["author"], json!("Agent"));
        let place = ok(
            &app,
            "add_remark",
            json!({ "page": PAGE, "x": 10, "y": 20, "text": "Here" }),
        )
        .await;
        assert_eq!(place["remark"]["on"], json!({ "x": 10.0, "y": 20.0 }));

        // Refused: no object, two objects, an unknown remark
        assert!(
            tool(
                &app,
                "add_remark",
                json!({ "page": PAGE, "text": "Where?" })
            )
            .await
            .0
        );
        assert!(
            tool(
                &app,
                "add_remark",
                json!({ "page": PAGE, "brick": a, "arrow": ab, "text": "Both" })
            )
            .await
            .0
        );
        assert!(
            tool(
                &app,
                "answer_remark",
                json!({ "remark": 4242, "text": "?" })
            )
            .await
            .0
        );

        // Read again: the open ones first, the answer under its remark, signed
        let read = ok(&app, "read_whiteboard", json!({ "page": PAGE })).await;
        let listed = read["remarks"].as_array().expect("remarks");
        assert_eq!(listed.len(), 5);
        let done = listed.last().expect("the done one");
        assert_eq!(done["id"], first["id"]);
        assert_eq!(done["done"], json!(true));
        assert_eq!(done["answers"][0]["text"], json!("Made it red"));
        assert_eq!(done["answers"][0]["by"], json!("agent"));
        assert_eq!(done["answers"][0]["author"], json!("Claude"));

        // The page shows what the agent wrote
        let page = remarks(&app, PAGE).await;
        assert!(page.iter().any(|remark| remark["agent"] == json!(true)
            && remark["text"] == json!("Is this one still used?")));

        // A box read leaves out the remarks of what it does not hold
        let boxed = ok(
            &app,
            "read_whiteboard",
            json!({ "page": PAGE, "x": -10, "y": -10, "width": 200, "height": 100 }),
        )
        .await;
        let in_box = boxed["remarks"].as_array().expect("remarks");
        assert!(
            in_box
                .iter()
                .all(|remark| remark["on"] != json!({ "brick": b }))
        );
        assert!(
            in_box
                .iter()
                .any(|remark| remark["on"] == json!({ "brick": a }))
        );
    });
}
