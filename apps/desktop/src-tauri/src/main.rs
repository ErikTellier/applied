// The desktop app (docs/specs/tauri-rust-sqlite.md, Key functionality 7): one window on the board.
// The board's server (applied-server) runs inside, on 127.0.0.1 and a free port, on the board's
// SQLite file in the user's data folder, serving the built front too; the window opens it as a
// browser would, through HTTP only (no Tauri command). The server answers that window alone: a
// random token, given to the window's first address, then kept as a cookie (site.rs). The
// window's size and place are kept between launches; a second launch shows the first window; the
// server stops with the app. APPLIED_BOARD opens another board, for the bench: then the window
// opens at its first size, keeps nothing, and runs beside the user's app.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::path::PathBuf;
use std::sync::Mutex;

use applied_server::site::{OPEN_PATH, Server, ServerOptions, new_token, start};
use tauri::{Manager, RunEvent, WebviewUrl, WebviewWindowBuilder};

/// The window's label.
const MAIN: &str = "main";

/// The variable naming another board's file than the user's.
const BOARD_VARIABLE: &str = "APPLIED_BOARD";

// The server while the app runs, taken back to stop it at the end
struct Running(Mutex<Option<Server>>);

type Failure = Box<dyn std::error::Error>;

fn main() {
    if let Err(error) = run() {
        eprintln!("applied: {error}");
        std::process::exit(1);
    }
}

fn run() -> Result<(), Failure> {
    let mut builder = tauri::Builder::default();

    // The user's board: a second launch shows the window already open (one server on the file),
    // and the window is where it was left
    if std::env::var_os(BOARD_VARIABLE).is_none() {
        builder = builder
            .plugin(tauri_plugin_single_instance::init(|app, _, _| {
                if let Some(window) = app.get_webview_window(MAIN) {
                    let _ = window.unminimize();
                    let _ = window.set_focus();
                }
            }))
            .plugin(tauri_plugin_window_state::Builder::default().build());
    }

    let app = builder
        .setup(|app| {
            let token = new_token().map_err(|error| error.to_string())?;
            let server = tauri::async_runtime::block_on(start(ServerOptions {
                db: board_file()?,
                port: 0,
                front: Some(front_folder(app.path().resource_dir().ok())),
                token: Some(token.clone()),
            }))
            .map_err(|error| error.to_string())?;
            let url = format!("http://{}{OPEN_PATH}?token={token}", server.address);
            app.manage(Running(Mutex::new(Some(server))));

            WebviewWindowBuilder::new(app, MAIN, WebviewUrl::External(url.parse()?))
                .title("applied")
                .inner_size(1280.0, 800.0)
                .min_inner_size(640.0, 480.0)
                // The board's title, as the page names itself
                .on_document_title_changed(|window, title| {
                    let _ = window.set_title(&title);
                })
                .build()?;

            Ok(())
        })
        .build(tauri::generate_context!())?;

    app.run(|app, event| {
        if let RunEvent::Exit = event {
            let server = app
                .try_state::<Running>()
                .and_then(|running| running.0.lock().ok()?.take());

            if let Some(server) = server {
                tauri::async_runtime::block_on(server.stop());
            }
        }
    });

    Ok(())
}

// The board's file: APPLIED_BOARD when set (the bench opens its own board), else
// %APPDATA%\applied\board.sqlite
fn board_file() -> Result<PathBuf, Failure> {
    if let Some(file) = std::env::var_os(BOARD_VARIABLE) {
        return Ok(PathBuf::from(file));
    }

    let data = std::env::var_os("APPDATA").ok_or("APPDATA is not set.")?;

    Ok(PathBuf::from(data).join("applied").join("board.sqlite"))
}

// The built front: the installer's copy beside the app, else the workspace's (a debug build)
fn front_folder(resources: Option<PathBuf>) -> PathBuf {
    resources
        .map(|folder| folder.join("web"))
        .filter(|folder| folder.join("index.html").is_file())
        .unwrap_or_else(|| PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../web/dist"))
}
