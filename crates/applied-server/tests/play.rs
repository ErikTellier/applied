// Playing the screens (docs/specs/variables-and-prefabs.md, step 5) in the server: an object's links
// written, read back with their target's box and page, refused when they lead nowhere, broken once
// their target is deleted; the screen a page's Play starts from; a board with none pays nothing.

use crate::common;

use std::sync::Arc;

use applied_server::http::App;
use axum::http::StatusCode;
use common::{TempBoard, describe, get, plain, post_changes, send_json, serve};
use serde_json::{Value, json};

// A frame, or a box, at a place
fn brick(x: i64, y: i64, shape: u8) -> Value {
    let mut brick = plain(x, y);
    brick["shape"] = json!(shape);
    brick["width"] = json!(390);
    brick["height"] = json!(800);
    brick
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

async fn play(app: &Arc<App>) -> Value {
    let answer = get(app, "/v1/play", &[]).await;
    assert_eq!(answer.status, StatusCode::OK);
    answer.json()
}

#[test]
fn links_are_written_read_and_broken() {
    serve(&TempBoard::new(), async |app| {
        // A board with none: nothing to read
        assert_eq!(play(&app).await, json!({ "links": [], "starts": {} }));

        let ids = save(
            &app,
            json!([
                { "op": "create", "ref": "a", "brick": brick(0, 0, 5) },
                { "op": "create", "ref": "b", "brick": brick(600, 0, 5) },
                { "op": "create", "ref": "button", "brick": plain(40, 600) },
            ]),
        )
        .await;
        let (a, b, button) = (ids["a"].clone(), ids["b"].clone(), ids["button"].clone());
        let uri = format!("/v1/bricks/{button}/links");

        let answer = send_json(
            &app,
            "PUT",
            &uri,
            &json!({ "press": { "action": "screen", "target": b, "transition": "left" },
                     "hover": { "action": "back" } }),
        )
        .await;
        assert_eq!(answer.status, StatusCode::OK);
        assert_eq!(
            answer.json(),
            json!({ "press": { "action": "screen", "target": b, "transition": "left" },
                    "hover": { "action": "back" } })
        );

        let read = play(&app).await;
        let links = read["links"].as_array().expect("links");
        assert_eq!(links.len(), 2);
        assert_eq!(links[0]["brick"], button);
        assert_eq!(links[0]["event"], "press");
        assert_eq!(links[0]["page"], 1);
        assert_eq!(links[0]["targetPage"], 1);
        assert_eq!(
            links[0]["box"],
            json!({ "x": 600.0, "y": 0.0, "width": 390.0, "height": 800.0 })
        );
        assert_eq!(links[0].get("broken"), None);
        assert_eq!(links[1]["event"], "hover");

        // Refused: a screen that is no frame, a page that is not, an unknown event, no object
        for (body, status) in [
            (
                json!({ "press": { "action": "screen", "target": button } }),
                400,
            ),
            (
                json!({ "press": { "action": "overlay", "target": 9999 } }),
                400,
            ),
            (json!({ "press": { "action": "page", "target": 77 } }), 400),
            (json!({ "click": { "action": "back" } }), 400),
            (json!({ "press": { "action": "back", "target": 3 } }), 400),
        ] {
            let answer = send_json(&app, "PUT", &uri, &body).await;
            assert_eq!(answer.status.as_u16(), status, "{body}");
        }
        assert_eq!(
            send_json(
                &app,
                "PUT",
                "/v1/bricks/9999/links",
                &json!({ "hover": null })
            )
            .await
            .status,
            StatusCode::NOT_FOUND
        );
        // Nothing was written by a refusal
        assert_eq!(play(&app).await["links"].as_array().map(Vec::len), Some(2));

        // An event set to null alone goes; the other stays
        send_json(&app, "PUT", &uri, &json!({ "hover": null })).await;
        assert_eq!(play(&app).await["links"].as_array().map(Vec::len), Some(1));

        // The page's first screen
        let start = send_json(
            &app,
            "PUT",
            "/v1/pages/1/play-start",
            &json!({ "brick": a }),
        )
        .await;
        assert_eq!(start.status, StatusCode::OK);
        assert_eq!(play(&app).await["starts"], json!({ "1": a }));
        assert_eq!(
            send_json(
                &app,
                "PUT",
                "/v1/pages/1/play-start",
                &json!({ "brick": button })
            )
            .await
            .status,
            StatusCode::BAD_REQUEST
        );

        // The target deleted: the link stays, broken; the start screen deleted: no start
        save(
            &app,
            json!([{ "op": "delete", "id": b }, { "op": "delete", "id": a }]),
        )
        .await;
        let read = play(&app).await;
        assert_eq!(read["links"][0]["broken"], true);
        assert_eq!(read["links"][0].get("box"), None);
        assert_eq!(read["starts"], json!({}));

        // The object deleted: its links are no longer read
        save(&app, json!([{ "op": "delete", "id": button }])).await;
        assert_eq!(play(&app).await["links"], json!([]));
    });
}
