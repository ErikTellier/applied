// The site a server answers (src/site.rs): the built front at every path but the API's, its
// hashed assets kept for good and a missing one a 404; and, in the desktop app, the guard that
// answers the window alone: its token set as a cookie by /open, the Host checked. Every answer
// carries the front's content policy, its inline scripts allowed by their hash alone.

use crate::common;

use std::path::PathBuf;

use applied_server::site::{Guard, TOKEN_HEADER, content_policy, site};
use axum::body::Body;
use axum::http::{Request, StatusCode, header};
use common::{TempBoard, serve};
use http_body_util::BodyExt;
use tower::ServiceExt;

const TOKEN: &str = "0123456789abcdef";
const HOST: &str = "127.0.0.1:5000";

// A built front of three files, in a folder of its own, removed when dropped
struct Front(PathBuf);

impl Front {
    fn new(board: &TempBoard) -> Self {
        let folder = board.path.with_extension("front");
        std::fs::create_dir_all(folder.join("assets")).unwrap();
        std::fs::write(folder.join("index.html"), "<!doctype html><p>page</p>").unwrap();
        std::fs::write(
            folder.join("session.html"),
            "<!doctype html><p>sessions</p>",
        )
        .unwrap();
        std::fs::write(folder.join("assets/index-abc.js"), "console.log(1)").unwrap();

        Self(folder)
    }
}

impl Drop for Front {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

// A request's status, headers and body
async fn ask(
    router: &axum::Router,
    uri: &str,
    headers: &[(&str, &str)],
) -> (StatusCode, axum::http::HeaderMap, String) {
    let mut request = Request::builder().uri(uri);

    for (name, value) in headers {
        request = request.header(*name, *value);
    }

    let response = router
        .clone()
        .oneshot(request.body(Body::empty()).unwrap())
        .await
        .unwrap();
    let status = response.status();
    let headers = response.headers().clone();
    let body = response.into_body().collect().await.unwrap().to_bytes();

    (status, headers, String::from_utf8_lossy(&body).into_owned())
}

#[test]
fn serves_the_front_at_every_path_but_the_api() {
    let board = TempBoard::new();
    let front = Front::new(&board);

    serve(&board, async |app| {
        let router = site(app, Some(&front.0), None);

        let (status, headers, body) = ask(&router, "/", &[]).await;
        assert_eq!(status, StatusCode::OK);
        assert!(body.contains("page"));
        assert_eq!(headers[header::CACHE_CONTROL], "no-cache");

        let (status, _, body) = ask(&router, "/some/page", &[]).await;
        assert_eq!(status, StatusCode::OK);
        assert!(body.contains("page"));

        // The Session window is a front of its own (docs/specs/session-recorder.md), under the same policy
        let (status, headers, body) = ask(&router, "/session?recording=x", &[]).await;
        assert_eq!(status, StatusCode::OK);
        assert!(body.contains("sessions"));
        assert_eq!(headers[header::CACHE_CONTROL], "no-cache");
        assert!(headers.contains_key(header::CONTENT_SECURITY_POLICY));

        let (status, headers, _) = ask(&router, "/assets/index-abc.js", &[]).await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(
            headers[header::CACHE_CONTROL],
            "public, max-age=31536000, immutable"
        );

        let (status, _, _) = ask(&router, "/assets/missing.js", &[]).await;
        assert_eq!(status, StatusCode::NOT_FOUND);

        let (status, _, body) = ask(&router, "/v1/board", &[]).await;
        assert_eq!(status, StatusCode::OK);
        assert!(body.contains("\"version\""));

        let (status, _, body) = ask(&router, "/v1/nothing", &[]).await;
        assert_eq!(status, StatusCode::NOT_FOUND);
        assert_eq!(
            body,
            r#"{"statusCode":404,"message":"Cannot GET /v1/nothing","error":"Not Found"}"#
        );
    });
}

#[test]
fn the_page_s_inline_scripts_alone_are_allowed_by_their_hash() {
    let page = "<html><head><script>window.a = 1;</script>\
                <script type=\"module\" src=\"/assets/index-abc.js\"></script></head></html>";
    let policy = content_policy(page);

    // sha256 of `window.a = 1;`, in base64
    assert!(
        policy.contains("script-src 'self' 'sha256-ShPZs6SyOIfeOg7tsGkUC0BIIQiM/4HlSLumBwNEK6k=';")
    );
    assert_eq!(policy.matches("'sha256-").count(), 1);
    assert!(policy.starts_with("default-src 'self';"));
    assert!(policy.contains("object-src 'none'") && policy.contains("frame-ancestors 'none'"));
    assert!(!policy.contains("unsafe-inline") && !policy.contains("unsafe-eval"));
}

#[test]
fn every_answer_carries_the_policy_when_the_front_is_served() {
    let board = TempBoard::new();
    let front = Front::new(&board);

    serve(&board, async |app| {
        let router = site(app.clone(), Some(&front.0), None);

        for uri in ["/", "/assets/index-abc.js", "/v1/board"] {
            let (_, headers, _) = ask(&router, uri, &[]).await;
            assert_eq!(
                headers[header::CONTENT_SECURITY_POLICY],
                content_policy("<!doctype html><p>page</p>").as_str(),
                "{uri}"
            );
        }

        // The API alone (the front served by Vite in development) sets none
        let router = site(app, None, None);
        let (_, headers, _) = ask(&router, "/v1/board", &[]).await;
        assert!(!headers.contains_key(header::CONTENT_SECURITY_POLICY));
    });
}

#[test]
fn answers_the_window_alone() {
    let board = TempBoard::new();
    let front = Front::new(&board);

    serve(&board, async |app| {
        let guard = Guard::new(TOKEN.into(), HOST.parse().unwrap());
        let router = site(app, Some(&front.0), Some(guard));
        let host = ("host", HOST);

        // Nothing without the token, the page included
        assert_eq!(ask(&router, "/", &[host]).await.0, StatusCode::FORBIDDEN);
        assert_eq!(
            ask(&router, "/v1/board", &[host]).await.0,
            StatusCode::FORBIDDEN
        );
        assert_eq!(
            ask(&router, "/open?token=wrong", &[host]).await.0,
            StatusCode::FORBIDDEN
        );

        // The window opens /open with it: a cookie for the site only, then the page
        let (status, headers, _) = ask(&router, &format!("/open?token={TOKEN}"), &[host]).await;
        assert_eq!(status, StatusCode::SEE_OTHER);
        assert_eq!(headers[header::LOCATION], "/");
        let cookie = headers[header::SET_COOKIE].to_str().unwrap().to_owned();
        assert!(cookie.contains("HttpOnly") && cookie.contains("SameSite=Strict"));
        let sent = cookie.split(';').next().unwrap().to_owned();

        assert_eq!(
            ask(&router, "/", &[host, ("cookie", &sent)]).await.0,
            StatusCode::OK
        );
        assert_eq!(
            ask(&router, "/v1/board", &[host, ("cookie", &sent)])
                .await
                .0,
            StatusCode::OK
        );
        assert_eq!(
            ask(&router, "/v1/board", &[host, (TOKEN_HEADER, TOKEN)])
                .await
                .0,
            StatusCode::OK
        );
        assert_eq!(
            ask(
                &router,
                "/v1/board",
                &[host, ("cookie", "applied_token=0123456789abcdee")]
            )
            .await
            .0,
            StatusCode::FORBIDDEN
        );

        // Under another name (DNS rebinding), even with the token
        assert_eq!(
            ask(
                &router,
                "/v1/board",
                &[("host", "evil.example:5000"), (TOKEN_HEADER, TOKEN)]
            )
            .await
            .0,
            StatusCode::FORBIDDEN
        );
    });
}
