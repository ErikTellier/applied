// The session recorder's server side (docs/specs/session-recorder.md, step S1): a request's spans hold
// together while others are answered, nothing the project holds is in a file, a recording ends by itself, is
// found again after a crash, and the last ones are kept.
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, SystemTime};

use applied_server::http::App;
use applied_server::sessions::{Appended, KEPT, LIMITS, Limits, Sent, Sessions, Stopped};
use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use serde_json::{Value, json};

use crate::common::{TempBoard, get, plain, request, send_json, serve};

// A folder of the test's own, with the project's file in it, removed at the end: the recordings are made
// beside that file
struct Place {
    folder: PathBuf,
}

impl Place {
    fn new(name: &str) -> (Place, TempBoard) {
        let folder =
            std::env::temp_dir().join(format!("applied-sessions-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&folder);
        std::fs::create_dir_all(&folder).unwrap();
        let path = folder.join("Zanzibar secrets.sqlite");

        (Place { folder }, TempBoard { path })
    }
}

impl Drop for Place {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.folder);
    }
}

fn text_of(folder: &Path, file: &str) -> String {
    std::fs::read_to_string(folder.join(file)).unwrap()
}

// The spans of a traces.jsonl, every line read
fn spans(folder: &Path) -> Vec<Value> {
    text_of(folder, "traces.jsonl")
        .lines()
        .flat_map(|line| {
            let line: Value = serde_json::from_str(line).unwrap();
            line["resourceSpans"][0]["scopeSpans"][0]["spans"]
                .as_array()
                .unwrap()
                .clone()
        })
        .collect()
}

fn fact(span: &Value, key: &str) -> Option<String> {
    let value = span["attributes"]
        .as_array()?
        .iter()
        .find(|one| one["key"] == key)?["value"]
        .clone();
    value["intValue"]
        .as_str()
        .or(value["stringValue"].as_str())
        .map(str::to_owned)
}

fn at(span: &Value, key: &str) -> u64 {
    span[key].as_str().unwrap().parse().unwrap()
}

async fn start(app: &Arc<App>) -> String {
    let answer = send_json(app, "POST", "/v1/sessions", &json!({})).await;
    assert_eq!(answer.status, 200);

    answer.json()["id"].as_str().unwrap().to_owned()
}

async fn stop(app: &Arc<App>, id: &str) -> PathBuf {
    let answer = send_json(app, "POST", &format!("/v1/sessions/{id}/stop"), &json!({})).await;
    assert_eq!(answer.status, 200);

    answer.json()["folder"].as_str().unwrap().into()
}

#[test]
fn holds_each_requests_spans_together_under_many_at_once() {
    let (_place, board) = Place::new("threads");
    serve(&board, async |app| {
        let id = start(&app).await;
        let version = get(&app, "/v1/board", &[]).await.json()["version"].clone();
        let mut asked = Vec::new();

        for i in 0..60_u32 {
            let app = app.clone();
            let version = version.clone();
            asked.push(tokio::spawn(async move {
                let mark = format!("00-{:032x}-{:016x}-01", i + 1, i + 1000);
                let headers = [("traceparent", mark.as_str())];
                // A write, a read, and a read of another kind, mixed
                let (method, uri, body) = match i % 3 {
                    0 => (
                        "POST",
                        format!("/v1/board/{version}/changes"),
                        json!({ "changes": [{ "op": "create", "ref": format!("r{i}"), "brick": plain(i64::from(i) * 300, 0) }] }),
                    ),
                    1 => ("GET", "/v1/search?q=a".to_owned(), Value::Null),
                    _ => ("GET", "/v1/pages/1/layers".to_owned(), Value::Null),
                };
                let body = if body.is_null() {
                    Vec::new()
                } else {
                    serde_json::to_vec(&body).unwrap()
                };
                let answer = request(&app, method, &uri, &headers, body).await;
                let route = answer.header("x-applied-route").map(str::to_owned);
                (i, method, answer.status.as_u16(), route)
            }));
        }

        let mut answers = Vec::new();

        for one in asked {
            answers.push(one.await.unwrap());
        }

        let folder = stop(&app, &id).await;
        let spans = spans(&folder);

        for (i, method, status, route) in answers {
            let trace = format!("{:032x}", i + 1);
            let thread: Vec<&Value> = spans
                .iter()
                .filter(|span| span["traceId"] == trace.as_str())
                .collect();
            let route = route.expect("the route told");
            let served: Vec<&&Value> = thread.iter().filter(|span| span["kind"] == 2).collect();
            assert_eq!(served.len(), 1, "request {i}");
            let served = served[0];
            assert_eq!(served["name"], format!("{method} {route}").as_str());
            assert_eq!(
                served["parentSpanId"],
                format!("{:016x}", i + 1000).as_str()
            );
            assert_eq!(
                fact(served, "http.response.status_code"),
                Some(status.to_string())
            );
            assert_eq!(status, 200, "request {i} to {route}");
            let steps: Vec<&&Value> = thread.iter().filter(|span| span["kind"] == 1).collect();
            let named = |name: &str| steps.iter().filter(|step| step["name"] == name).count();
            assert!(named("db wait") >= 1);

            if method == "POST" {
                assert_eq!(named("db write"), 1, "request {i}: {steps:?}");
                let write = steps
                    .iter()
                    .find(|step| step["name"] == "db write")
                    .unwrap();
                let rows: u64 = fact(write, "applied.rows").unwrap().parse().unwrap();
                assert!(rows >= 1);
            } else {
                assert!(named("db read") >= 1);
                assert_eq!(named("db write"), 0);
            }

            for step in steps {
                assert_eq!(step["parentSpanId"], served["spanId"]);
                assert!(
                    at(step, "startTimeUnixNano") + 1_000_000 >= at(served, "startTimeUnixNano")
                );
                assert!(at(step, "endTimeUnixNano") <= at(served, "endTimeUnixNano") + 1_000_000);
            }
        }
    });
}

#[test]
fn tells_what_a_bake_waited_for_and_wrote() {
    let (_place, board) = Place::new("bakes");
    serve(&board, async |app| {
        let id = start(&app).await;
        let version = get(&app, "/v1/board", &[]).await.json()["version"].clone();
        let changes = json!({ "changes": [{ "op": "create", "ref": "a", "brick": plain(0, 0) }] });
        let to = format!("/v1/board/{version}/changes");
        assert_eq!(send_json(&app, "POST", &to, &changes).await.status, 200);
        tokio::time::sleep(Duration::from_millis(2_600)).await;
        let spans = spans(&stop(&app, &id).await);
        let bake = spans
            .iter()
            .find(|span| {
                span["name"] == "bake chunks" && fact(span, "applied.count").as_deref() == Some("1")
            })
            .expect("the bake of the change");
        let steps: Vec<&Value> = spans
            .iter()
            .filter(|span| span["parentSpanId"] == bake["spanId"])
            .collect();
        let names: Vec<&str> = steps
            .iter()
            .filter_map(|span| span["name"].as_str())
            .collect();
        assert_eq!(names, ["db wait", "db write"]);
        assert!(steps.iter().all(|step| step["traceId"] == bake["traceId"]));
    });
}

#[test]
fn writes_nothing_of_what_the_project_holds() {
    let (_place, board) = Place::new("words");
    serve(&board, async |app| {
        let id = start(&app).await;
        let version = get(&app, "/v1/board", &[]).await.json()["version"].clone();
        let mut brick = plain(0, 0);
        brick["text"] = json!("Quetzalcoatl dines");
        let changes =
            json!({ "changes": [{ "op": "create", "ref": "Xylophone", "brick": brick }] });
        let saved = send_json(
            &app,
            "POST",
            &format!("/v1/board/{version}/changes"),
            &changes,
        )
        .await;
        assert_eq!(saved.status, 200);

        for (method, uri, body) in [
            ("PUT", "/v1/board/title", json!({ "title": "Quetzalcoatl" })),
            (
                "POST",
                "/v1/pages",
                json!({ "section": 1, "title": "Quetzalcoatl" }),
            ),
            ("POST", "/v1/versions", json!({ "name": "Quetzalcoatl" })),
            (
                "POST",
                "/v1/variables",
                json!({ "Quetzalcoatl": "Quetzalcoatl = 3" }),
            ),
            ("POST", "/v1/numbers", json!({ "Quetzalcoatl": 1 })),
        ] {
            send_json(&app, method, uri, &body).await;
        }

        // Words in an address, a wrong one, a header, a wrong method
        for uri in [
            "/v1/search?q=Quetzalcoatl",
            "/v1/search?q=Quetzalcoatl&page=1",
            "/v1/Quetzalcoatl/dines",
            "/v1/project/Quetzalcoatl",
            "/v1/images/Quetzalcoatl",
        ] {
            get(
                &app,
                uri,
                &[
                    ("x-image-name", "Quetzalcoatl"),
                    ("traceparent", "Quetzalcoatl"),
                ],
            )
            .await;
            request(&app, "QUETZALCOATL", uri, &[], b"Quetzalcoatl".to_vec()).await;
        }

        // The bakes that follow a write are timed too
        tokio::time::sleep(Duration::from_millis(2_600)).await;
        let folder = stop(&app, &id).await;
        let spans = spans(&folder);
        let has = |name: &str| spans.iter().any(|span| span["name"] == name);
        assert!(has("GET /v1/search") && has("GET /v1/{*rest}") && has("_OTHER /v1/search"));
        assert!(has("version save") && has("db write") && has("bake chunks"));
        assert!(!text_of(&folder, "metrics.jsonl").is_empty());
        let user = std::env::var("USERNAME").unwrap_or_else(|_| "Zanzibar".into());

        for file in ["session.json", "traces.jsonl", "metrics.jsonl"] {
            let text = text_of(&folder, file).to_lowercase();

            for word in [
                "quetzalcoatl",
                "dines",
                "xylophone",
                "zanzibar",
                "sqlite",
                &user,
            ] {
                assert!(!text.contains(&word.to_lowercase()), "{word} is in {file}");
            }
        }
    });
}

#[test]
fn takes_what_the_page_sends_and_gives_it_back() {
    let (_place, board) = Place::new("page");
    serve(&board, async |app| {
        // Off: nothing made, nothing said
        let answer = get(&app, "/v1/board", &[]).await;
        assert!(answer.header("x-applied-route").is_none());
        assert!(!app.path.with_file_name("sessions").exists());

        let id = start(&app).await;
        let to = format!("/v1/sessions/{id}");
        let mut block = b"SRF1".to_vec();
        block.extend(1u32.to_le_bytes());
        block.extend(1_798_020_930_123.5_f64.to_le_bytes());

        for value in 1..=8_u8 {
            block.extend(f32::from(value).to_le_bytes());
        }

        let sent = json!({
            "frames": STANDARD.encode(&block),
            "traces": { "resourceSpans": [] },
            "metrics": { "resourceMetrics": [] },
            "about": { "cost": 1.5, "machine": { "rate": 60 },
                "journey": { "name": "tour", "play": 2, "run": "a1" } },
        });
        assert_eq!(send_json(&app, "POST", &to, &sent).await.status, 200);

        for wrong in [
            json!({ "frames": "????" }),
            json!({ "frames": STANDARD.encode(&block[..20]) }),
            json!({ "traces": { "resourceSpans": [], "title": "x" } }),
            json!({ "metrics": [] }),
        ] {
            assert_eq!(send_json(&app, "POST", &to, &wrong).await.status, 400);
        }

        let folder = stop(&app, &id).await;
        assert_eq!(folder, app.path.with_file_name("sessions").join(&id));
        assert_eq!(std::fs::read(folder.join("frames.bin")).unwrap(), block);
        let description: Value = serde_json::from_str(&text_of(&folder, "session.json")).unwrap();
        assert_eq!(description["version"], 1);
        assert_eq!(description["stopped"], "person");
        assert_eq!(description["place"], "browser");
        assert_eq!(description["cost"], 1.5);
        assert_eq!(description["machine"]["rate"], 60);
        assert!(description["machine"]["memory"].as_u64().unwrap() > 1 << 30);
        assert_eq!(
            description["journey"],
            json!({ "name": "tour", "play": 2, "run": "a1" })
        );

        // Over: what comes late is told so, and changes nothing
        let late = send_json(&app, "POST", &to, &sent).await;
        assert_eq!(late.json()["stopped"], "person");
        assert_eq!(std::fs::read(folder.join("frames.bin")).unwrap(), block);

        assert_eq!(
            send_json(&app, "PATCH", &to, &json!({ "pinned": true }))
                .await
                .status,
            200
        );
        let listed = get(&app, "/v1/sessions", &[]).await.json();
        assert_eq!(listed["sessions"][0]["id"], id.as_str());
        assert_eq!(listed["sessions"][0]["pinned"], true);
        assert_eq!(listed["sessions"][0]["running"], false);
        assert_eq!(send_json(&app, "DELETE", &to, &json!({})).await.status, 200);
        assert!(!folder.exists());

        for (method, uri) in [
            ("POST", "/v1/sessions/..%2F..%2Fboards"),
            ("DELETE", "/v1/sessions/..%2Fsessions"),
            ("POST", "/v1/sessions/2026-12-23T10-15-30-123/stop"),
            ("POST", to.as_str()),
        ] {
            assert_eq!(
                send_json(&app, method, uri, &json!({})).await.status,
                404,
                "{uri}"
            );
        }

        assert!(app.path.exists());
    });
}

#[test]
fn ends_the_recording_under_way_as_the_server_goes() {
    let (_place, board) = Place::new("goes");
    let mut folder = PathBuf::new();
    serve(&board, async |app| {
        let id = start(&app).await;
        get(&app, "/v1/board", &[]).await;
        folder = app.path.with_file_name("sessions").join(id);
    });
    let description: Value = serde_json::from_str(&text_of(&folder, "session.json")).unwrap();
    assert_eq!(description["stopped"], "closed");
    assert!(
        spans(&folder)
            .iter()
            .any(|span| span["name"] == "GET /v1/board")
    );
}

fn sent() -> Sent {
    Sent::parse(json!({ "traces": { "resourceSpans": [] } })).unwrap()
}

#[test]
fn stops_by_itself_at_its_length_and_its_size() {
    let (place, _board) = Place::new("limits");
    let folder = place.folder.join("sessions");
    let within = Sessions::new(folder.clone(), false, LIMITS);
    let id = within.start().unwrap();
    assert!(within.tick(&id).unwrap());
    within.close();
    let long = Sessions::new(
        folder.clone(),
        false,
        Limits {
            length: Duration::ZERO,
            ..LIMITS
        },
    );
    let id = long.start().unwrap();
    assert!(!long.tick(&id).unwrap());
    assert_eq!(
        long.append(&id, &sent()).unwrap(),
        Appended::Over("length".into())
    );

    let large = Sessions::new(
        folder,
        true,
        Limits {
            bytes: 100,
            ..LIMITS
        },
    );
    let id = large.start().unwrap();

    for _ in 0..5 {
        large.append(&id, &sent()).unwrap();
    }

    assert!(!large.tick(&id).unwrap());
    assert_eq!(
        large.append(&id, &sent()).unwrap(),
        Appended::Over("size".into())
    );
    assert_eq!(large.list().unwrap()[0]["place"], "desktop");
}

#[test]
fn finds_a_recording_again_after_a_crash() {
    let (place, _board) = Place::new("crash");
    let folder = place.folder.join("sessions");
    let crashed = Sessions::new(folder.clone(), false, LIMITS);
    let id = crashed.start().unwrap();
    crashed.append(&id, &sent()).unwrap();
    // Nothing ends it: the process is gone
    std::mem::forget(crashed);
    let again = Sessions::new(folder.clone(), false, LIMITS);
    // Written a moment ago: another server's, maybe still under way
    assert!(again.list().unwrap()[0].get("ended").is_none());
    let long_ago = SystemTime::now() - Duration::from_secs(600);
    std::fs::File::options()
        .write(true)
        .open(folder.join(&id).join("session.json"))
        .unwrap()
        .set_modified(long_ago)
        .unwrap();
    let found = again.list().unwrap();
    assert_eq!(found[0]["stopped"], "closed");
    assert!(found[0]["ended"].as_str().unwrap() < found[0]["started"].as_str().unwrap());
    assert_eq!(
        text_of(&folder.join(&id), "traces.jsonl"),
        "{\"resourceSpans\":[]}\n"
    );
}

#[test]
fn keeps_the_last_recordings_and_those_pinned() {
    let (place, _board) = Place::new("kept");
    let sessions = Sessions::new(place.folder.join("sessions"), false, LIMITS);
    let mut ids = Vec::new();

    for _ in 0..KEPT + 3 {
        let id = sessions.start().unwrap();
        sessions.stop(&id, Stopped::Person).unwrap();

        if ids.is_empty() {
            assert!(sessions.pin(&id, true).unwrap());
        }

        ids.push(id);
    }

    let kept: Vec<String> = sessions
        .list()
        .unwrap()
        .iter()
        .rev()
        .map(|one| one["id"].as_str().unwrap().to_owned())
        .collect();
    let mut expected = vec![ids[0].clone()];
    expected.extend_from_slice(&ids[3..]);
    assert_eq!(kept, expected);
}

#[test]
fn gives_a_recordings_files_and_nothing_else_of_the_folder() {
    let (place, board) = Place::new("files");
    serve(&board, async |app| {
        let id = start(&app).await;
        let folder = stop(&app, &id).await;
        std::fs::write(folder.join("traces.jsonl"), "{\"resourceSpans\":[]}\n").unwrap();
        std::fs::write(folder.join("frames.bin"), [0, 159, 146, 150]).unwrap();
        // Beside the recordings, and not one of them
        std::fs::write(place.folder.join("sessions").join("session.json"), "{}").unwrap();

        let traces = get(&app, &format!("/v1/sessions/{id}/traces.jsonl"), &[]).await;
        assert_eq!(traces.status, 200);
        assert_eq!(traces.body, b"{\"resourceSpans\":[]}\n");
        assert_eq!(traces.header("cache-control"), Some("no-store"));
        let frames = get(&app, &format!("/v1/sessions/{id}/frames.bin"), &[]).await;
        assert_eq!(frames.body, [0, 159, 146, 150]);
        let session = get(&app, &format!("/v1/sessions/{id}/session.json"), &[]).await;
        assert_eq!(session.json()["id"], id.as_str());

        for wrong in [
            format!("/v1/sessions/{id}/other.txt"),
            format!("/v1/sessions/{id}/..%2Fsession.json"),
            "/v1/sessions/..%2F..%2Fsessions/session.json".to_owned(),
            "/v1/sessions/2020-01-01T00-00-00-000/session.json".to_owned(),
        ] {
            assert_eq!(get(&app, &wrong, &[]).await.status, 404, "{wrong}");
        }
    });
}
