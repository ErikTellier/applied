// The project's commands and the search (docs/specs/notebook.md, step 4): without the desktop app
// the commands answer 404 and the project says so; with it, each is handed to the app at once,
// a recent one with its file; a file of another program is refused untouched; the search finds
// pages by title and bricks by text, each brick with its page; the tree's search, the arrows too,
// parted by the page shown (docs/specs/layers-and-modes.md). A new project opens on its welcome
// page. The app's version and its update's state come with the project, and a check and the
// update's install are handed to it as the other commands (docs/specs/releases.md). A project of an older app
// is kept among its versions before it is brought up to date, once, and that version can be looked at and gone
// back to without its file changing.

use crate::common;

use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use applied_contracts::brick::{SHAPE_FRAME, inside_origin};
use applied_server::db::{MIGRATIONS, migrate_with};
use applied_server::http::App;
use applied_server::project::{
    Desktop, NewProject, ProjectAction, RecentProject, UpdateState, example_project,
    write_new_project, write_started_project,
};
use applied_server::versions::folder_of;
use axum::http::StatusCode;
use common::{TempBoard, describe, get, post_changes, send_json, serve, serve_with};
use serde_json::json;

// A desktop app that keeps what it is asked
#[derive(Default)]
struct Asked(Mutex<Vec<ProjectAction>>);

impl Desktop for Asked {
    fn recent(&self) -> Vec<RecentProject> {
        vec![RecentProject {
            path: PathBuf::from("C:/Projects/Bike frame.applied"),
            name: "Bike frame".into(),
            open: true,
        }]
    }

    fn act(&self, action: ProjectAction) {
        if let Ok(mut asked) = self.0.lock() {
            asked.push(action);
        }
    }

    fn version(&self) -> String {
        "0.2.0".into()
    }

    fn update(&self) -> UpdateState {
        UpdateState::Ready {
            version: "0.2.1".into(),
            notes: "- Notes: faster".into(),
        }
    }
}

#[test]
fn without_the_desktop_app_the_project_s_commands_are_not_there() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let project = get(&app, "/v1/project", &[]).await;
        assert_eq!(project.json(), json!({ "desktop": false, "recent": [] }));
        let refused = send_json(&app, "POST", "/v1/project/open", &json!({})).await;
        assert_eq!(refused.status, StatusCode::NOT_FOUND);
    });
}

#[test]
fn hands_each_command_to_the_desktop_app() {
    let board = TempBoard::new();
    let asked = Arc::new(Asked::default());
    let desktop: Arc<dyn Desktop> = asked.clone();

    serve_with(&board, Some(desktop), async |app| {
        let project = get(&app, "/v1/project", &[]).await.json();
        assert_eq!(project["desktop"], json!(true));
        assert_eq!(project["recent"][0]["name"], json!("Bike frame"));
        assert_eq!(project["recent"][0]["open"], json!(true));
        assert_eq!(project["version"], json!("0.2.0"));
        assert_eq!(
            project["update"],
            json!({ "state": "ready", "version": "0.2.1", "notes": "- Notes: faster" })
        );

        for (name, body) in [
            (
                "new",
                json!({ "name": " Drone ", "pages": [{ "title": "The idea", "kind": "whiteboard" }] }),
            ),
            ("open", json!({})),
            ("copy", json!({})),
            ("example", json!({})),
            (
                "recent",
                json!({ "path": "C:/Projects/Bike frame.applied" }),
            ),
            (
                "forget",
                json!({ "path": "C:/Projects/Bike frame.applied" }),
            ),
            ("check", json!({})),
            ("update", json!({})),
        ] {
            let answer = send_json(&app, "POST", &format!("/v1/project/{name}"), &body).await;
            assert_eq!(answer.status, StatusCode::ACCEPTED, "{name}");
        }

        let unknown = send_json(&app, "POST", "/v1/project/burn", &json!({})).await;
        assert_eq!(unknown.status, StatusCode::NOT_FOUND);
    });

    assert_eq!(
        *asked.0.lock().expect("asked"),
        vec![
            ProjectAction::New(NewProject {
                name: "Drone".to_owned(),
                pages: vec![json!({ "title": "The idea", "kind": "whiteboard" })],
            }),
            ProjectAction::Open,
            ProjectAction::SaveCopy,
            ProjectAction::Example,
            ProjectAction::Recent(PathBuf::from("C:/Projects/Bike frame.applied")),
            ProjectAction::Forget(PathBuf::from("C:/Projects/Bike frame.applied")),
            ProjectAction::CheckUpdates,
            ProjectAction::InstallUpdate,
        ]
    );
}

#[test]
fn refuses_another_program_s_database_untouched() {
    let board = TempBoard::new();
    {
        let connection = rusqlite::Connection::open(&board.path).expect("a file");
        connection
            .execute_batch("CREATE TABLE invoices (id INTEGER); INSERT INTO invoices VALUES (1);")
            .expect("a table");
    }

    let runtime = tokio::runtime::Runtime::new().expect("runtime");
    let opened = runtime.block_on(async { App::open(&board.path).map(|_| ()) });
    assert_eq!(
        opened.map_err(|error| error.to_string()),
        Err("This file is not an Applied project.".to_owned())
    );
    let tables: i64 = rusqlite::Connection::open(&board.path)
        .expect("the file")
        .query_row("SELECT count(*) FROM sqlite_master", [], |row| row.get(0))
        .expect("its tables");
    assert_eq!(tables, 1);
}

#[test]
fn finds_pages_by_title_and_bricks_by_text_with_their_page() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let page = send_json(
            &app,
            "POST",
            "/v1/pages",
            &json!({ "section": 1, "title": "Welds and joints" }),
        )
        .await
        .json();
        let region = page["region"].as_i64().unwrap_or(0) as u32;
        let (x, y) = inside_origin(region);
        let version = describe(&app).await["version"].to_string();
        let mut far = common::plain(0, 0);
        far["x"] = json!(x + 100.0);
        far["y"] = json!(y + 50.0);
        far["text"] = json!("TIG weld, 2 mm");
        let mut near = common::plain(10, 10);
        near["text"] = json!("Weld order, réunion du Comité");
        let saved = post_changes(
            &app,
            &version,
            json!([
                { "op": "create", "ref": "far", "brick": far },
                { "op": "create", "ref": "near", "brick": near },
            ]),
        )
        .await;
        assert_eq!(saved.status, StatusCode::OK);

        let found = get(&app, "/v1/search?q=weld", &[]).await.json();
        assert_eq!(
            found["pages"],
            json!([{ "id": page["id"], "title": "Welds and joints" }])
        );
        let bricks = found["bricks"].as_array().expect("bricks");
        assert_eq!(bricks.len(), 2);
        let far = bricks
            .iter()
            .find(|brick| brick["text"] == json!("TIG weld, 2 mm"));
        assert_eq!(
            far.map(|brick| brick["page"].clone()),
            Some(page["id"].clone())
        );
        let near = bricks
            .iter()
            .find(|brick| brick["text"] == json!("Weld order, réunion du Comité"));
        assert_eq!(near.map(|brick| brick["page"].clone()), Some(json!(1)));

        // A wildcard is a character like any other
        // Accents and case ignored, both ways
        for words in ["REUNION%20du%20comite", "r%C3%A9union"] {
            let found = get(&app, &format!("/v1/search?q={words}"), &[])
                .await
                .json();
            assert_eq!(found["bricks"].as_array().map(Vec::len), Some(1), "{words}");
        }

        let none = get(&app, "/v1/search?q=%25", &[]).await.json();
        assert_eq!(none, json!({ "pages": [], "bricks": [] }));
    });
}

#[test]
fn parts_the_tree_s_search_into_the_pages_the_page_shown_and_the_others() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let page = send_json(
            &app,
            "POST",
            "/v1/pages",
            &json!({ "section": 1, "title": "Arrows everywhere" }),
        )
        .await
        .json();
        let region = page["region"].as_i64().unwrap_or(0) as u32;
        let (x, y) = inside_origin(region);
        let version = describe(&app).await["version"].to_string();
        let texted = |x: f64, y: f64, text: &str| {
            let mut brick = common::plain(0, 0);
            brick["x"] = json!(x);
            brick["y"] = json!(y);
            brick["width"] = json!(100);
            brick["height"] = json!(50);
            brick["text"] = json!(text);
            brick
        };
        let mut frame = texted(0.0, 0.0, "To do");
        frame["shape"] = json!(SHAPE_FRAME);
        frame["width"] = json!(400);
        frame["height"] = json!(400);
        let mut child = texted(20.0, 20.0, "Flèches to the grid: arrow");
        child["parent"] = json!("frame");
        // A rich text, found as it reads
        let mut alone = texted(600.0, 300.0, "# **ARROW heads**");
        alone["rich"] = json!(true);
        let end = |brick: &str| json!({ "brick": brick, "side": 0, "at": 0.5, "x": 9, "y": 9 });
        let mut changes = vec![
            json!({ "op": "create", "ref": "frame", "brick": frame }),
            json!({ "op": "create", "ref": "child", "brick": child }),
            json!({ "op": "create", "ref": "alone", "brick": alone }),
            json!({ "op": "create", "kind": "arrow", "ref": "link", "arrow": {
                "start": end("child"), "end": end("alone"),
                "width": 1, "dashed": false, "bends": [], "text": "an arrow's label" } }),
        ];
        changes.extend((0..25).map(|k| {
            let there = texted(x + 10.0, y + 100.0 * f64::from(k), "Arrow there");
            json!({ "op": "create", "ref": format!("far{k}"), "brick": there })
        }));
        let saved = post_changes(&app, &version, json!(changes)).await;
        assert_eq!(saved.status, StatusCode::OK, "{}", saved.json());

        let found = get(&app, "/v1/search?q=arrow&page=1", &[]).await.json();
        assert_eq!(
            found["pages"],
            json!({ "found": [{ "id": page["id"], "title": "Arrows everywhere" }], "more": false })
        );
        // The page shown: the bricks, one with its frame's title, then the arrow, its box from one
        // brick's middle to the other's
        let here = found["here"]["found"].as_array().expect("here");
        let texts: Vec<_> = here
            .iter()
            .map(|one| {
                (
                    one["kind"].clone(),
                    one["text"].clone(),
                    one["frame"].clone(),
                )
            })
            .collect();
        assert_eq!(
            texts,
            [
                (
                    json!("brick"),
                    json!("Flèches to the grid: arrow"),
                    json!("To do")
                ),
                (json!("brick"), json!("ARROW heads"), json!(null)),
                (json!("arrow"), json!("an arrow's label"), json!(null)),
            ]
        );
        assert_eq!(
            [
                &here[2]["x"],
                &here[2]["y"],
                &here[2]["width"],
                &here[2]["height"]
            ],
            [&json!(70.0), &json!(45.0), &json!(580.0), &json!(280.0)]
        );
        assert_eq!(found["here"]["more"], json!(false));
        // The others: twenty, and that there are more
        let elsewhere = &found["elsewhere"];
        assert_eq!(elsewhere["found"].as_array().map(Vec::len), Some(20));
        assert_eq!(elsewhere["found"][0]["page"], page["id"]);
        assert_eq!(elsewhere["more"], json!(true));

        // Nothing typed finds nothing
        let none = get(&app, "/v1/search?q=%20&page=1", &[]).await.json();
        assert_eq!(none["here"], json!({ "found": [], "more": false }));
    });
}

#[test]
fn lets_go_of_its_file_once_its_app_is_dropped() {
    let board = TempBoard::new();
    let runtime = tokio::runtime::Builder::new_multi_thread()
        .worker_threads(2)
        .enable_all()
        .build()
        .expect("runtime");

    runtime.block_on(async {
        let app = App::open(&board.path).expect("App::open");
        drop(app);
        // The baker's task ends after its bake under way, its connections closed
        let moved = board.path.with_extension("moved");
        let mut renamed = false;

        for _ in 0..50 {
            tokio::time::sleep(std::time::Duration::from_millis(100)).await;

            if std::fs::rename(&board.path, &moved).is_ok() {
                renamed = true;
                std::fs::rename(&moved, &board.path).expect("moved back");
                break;
            }
        }

        assert!(renamed, "the file is still held");
    });
}

#[test]
fn writes_a_new_project_named_after_its_file_its_first_page_the_welcome_page() {
    let board = TempBoard::new();
    let mut connection = board.migrated();
    write_new_project(&mut connection, "Garden").expect("written");

    let title: String = connection
        .query_row("SELECT title FROM board", [], |row| row.get(0))
        .expect("title");
    let pages: Vec<(String, i64)> = connection
        .prepare("SELECT title, region FROM page")
        .expect("prepared")
        .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))
        .expect("read")
        .collect::<Result<_, _>>()
        .expect("rows");
    let texts: Vec<String> = connection
        .prepare("SELECT text FROM brick ORDER BY id")
        .expect("prepared")
        .query_map([], |row| row.get(0))
        .expect("read")
        .collect::<Result<_, _>>()
        .expect("rows");

    assert_eq!(title, "Garden");
    assert_eq!(pages, [("Welcome".to_owned(), 0)]);
    assert_eq!(texts.len(), 3);
    assert!(texts[0].starts_with("# How it works"), "{}", texts[0]);
}

#[test]
fn writes_a_project_with_the_pages_it_starts_from() {
    let board = TempBoard::new();
    let mut connection = board.migrated();
    let pages = [
        json!({ "title": "The system", "kind": "whiteboard" }),
        json!({ "title": "The data", "kind": "database" }),
        json!({ "title": "The numbers", "kind": "variables" }),
    ];
    write_started_project(&mut connection, "Shop", &pages).expect("written");

    let made: Vec<(String, i64)> = connection
        .prepare("SELECT title, kind FROM page ORDER BY ord")
        .expect("prepared")
        .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))
        .expect("read")
        .collect::<Result<_, _>>()
        .expect("rows");
    let titles: Vec<&str> = made.iter().map(|(title, _)| title.as_str()).collect();
    assert_eq!(titles, ["The system", "The data", "The numbers"]);
    assert_eq!(made[0].1, 0);
    assert_ne!(made[1].1, made[2].1);

    let unknown = [
        json!({ "title": "A", "kind": "whiteboard" }),
        json!({ "kind": "spell" }),
    ];
    assert!(write_started_project(&mut connection, "Shop", &unknown).is_err());
}

#[test]
fn makes_the_example_once_opens_it_again_as_left_and_never_writes_over_a_file() {
    let home = TempBoard::new();
    let folder = home.path.with_extension("projects");
    let first = example_project(&folder).expect("made");
    assert_eq!(
        first.file_name().and_then(|name| name.to_str()),
        Some("Applied, the tour.applied")
    );
    // Nothing else is left beside it
    assert_eq!(std::fs::read_dir(&folder).expect("listed").count(), 1);

    let rename = |path: &PathBuf, sql: &str| {
        let connection = rusqlite::Connection::open(path).expect("opened");
        connection.execute_batch(sql).expect("changed");
    };
    let welcome = |path: &PathBuf| -> String {
        rusqlite::Connection::open(path)
            .expect("opened")
            .query_row("SELECT title FROM page ORDER BY id LIMIT 1", [], |row| {
                row.get(0)
            })
            .expect("a page")
    };

    // Baked already: its first page's bounds are known, so that it opens framed
    let (count, width): (i64, f64) = rusqlite::Connection::open(&first)
        .expect("opened")
        .query_row("SELECT count, max_x - min_x FROM board", [], |row| {
            Ok((row.get(0)?, row.get(1)?))
        })
        .expect("a board");
    assert!(count > 0 && width > 1000.0, "{count} objects, {width} wide");

    // Changed by the person, it is opened again as they left it
    rename(
        &first,
        "UPDATE page SET title = 'Mine' WHERE id = (SELECT min(id) FROM page)",
    );
    assert_eq!(example_project(&folder).expect("found"), first);
    assert_eq!(welcome(&first), "Mine");

    // An older example is kept, the new one made beside it
    rename(&first, "UPDATE meta SET value = 42 WHERE key = 'gallery'");
    let second = example_project(&folder).expect("made");
    assert_eq!(
        second.file_name().and_then(|name| name.to_str()),
        Some("Applied, the tour 2.applied")
    );
    assert_eq!(welcome(&first), "Mine");
    assert_ne!(welcome(&second), "Mine");

    std::fs::remove_dir_all(&folder).expect("removed");
}

#[test]
fn keeps_a_project_of_an_older_app_among_its_versions_before_its_update() {
    let board = TempBoard::new();
    let released = MIGRATIONS
        .iter()
        .position(|(name, _)| *name == "20270107000000_section_parent.sql")
        .expect("the first migration after 0.3.0");

    {
        let mut connection = board.connect();
        migrate_with(&mut connection, &MIGRATIONS[..released]).expect("migrated as 0.3.0 does");
        connection
            .execute_batch(
                "INSERT INTO board (id, version, count, min_x, min_y, max_x, max_y) VALUES (1, 1, 1, 0, 0, 100, 100);
                 INSERT INTO brick (x, y, width, height, fill, border, dashed, text, text_size, shape, ord, cell_x, cell_y)
                   VALUES (0, 0, 100, 100, 0, 1, 0, 'Kept', 1, 0, 1, 0, 0);",
            )
            .expect("a board");
    }

    let desktop = || -> Option<Arc<dyn Desktop>> { Some(Arc::new(Asked::default())) };
    let folder = folder_of(&board.path);
    let copy = || -> PathBuf {
        std::fs::read_dir(&folder)
            .expect("the versions' folder")
            .map(|entry| entry.expect("an entry").path())
            .find(|path| path.extension().is_some_and(|end| end == "sqlite"))
            .expect("a copy")
    };
    let mut before = Vec::new();

    serve_with(&board, desktop(), async |app| {
        before = std::fs::read(copy()).expect("read");
        let versions = get(&app, "/v1/versions", &[]).await.json()["versions"].clone();
        assert_eq!(versions.as_array().map(Vec::len), Some(1));
        assert_eq!(
            versions[0]["name"],
            json!(format!(
                "Before the update to {}",
                env!("CARGO_PKG_VERSION")
            ))
        );

        // Looked at, then gone back to
        let id = &versions[0]["id"];
        let view = get(&app, &format!("/v1/versions/{id}/view/search?q=Kept"), &[]).await;
        assert_eq!(view.status, StatusCode::OK, "{}", view.json());
        let back = send_json(&app, "POST", &format!("/v1/versions/{id}/back"), &json!({})).await;
        assert_eq!(back.status, StatusCode::OK, "{}", back.json());
    });

    assert_eq!(std::fs::read(copy()).expect("read"), before);
    let text: String = board
        .connect()
        .query_row("SELECT text FROM brick", [], |row| row.get(0))
        .expect("the brick");
    assert_eq!(text, "Kept");

    // Up to date, it is not kept again
    serve_with(&board, desktop(), async |app| {
        let versions = get(&app, "/v1/versions", &[]).await.json()["versions"].clone();
        assert_eq!(versions.as_array().map(Vec::len), Some(2));
    });
    std::fs::remove_dir_all(&folder).expect("removed");
}
