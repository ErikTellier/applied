// The desktop app (docs/specs/tauri-rust-sqlite.md, Key functionality 7; docs/specs/notebook.md,
// Key functionality 1): one window on a project, one `.applied` file. The project's server
// (applied-server) runs inside, on 127.0.0.1 and a free port, on that file, serving the built
// front too; the window opens it as a browser would, through HTTP only (no Tauri command). The
// server answers that window alone: a random token, given to the window's first address, then
// kept as a cookie (site.rs).
//
// The window's project commands (New, Open, a recent one, Save a copy) reach the app through the
// server's /v1/project routes: the server hands them to `Projects`, which shows Tauri's dialogs on
// a thread of its own, and for another project starts a server on its file, points the window at
// it and stops the old one. The last ten projects are kept in %APPDATA%\applied\recent.json; the
// app opens the last one again at start, or at the very first start makes
// Documents\Applied\My notebook.applied.
//
// A project's file given as the first argument (`applied.exe "C:\...\Garden.applied"`, as Windows
// passes a file opened with the app) is opened instead, at start or, given to a second launch, in
// the window already open.
//
// The window's size and place are kept between launches; a second launch shows the first window;
// the server stops with the app. APPLIED_BOARD opens another file, for the bench: then the window
// opens at its first size, keeps nothing (no recent project), and runs beside the user's app.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use applied_server::db::{migrate, open};
use applied_server::project::{
    Desktop, ProjectAction, RecentProject, check_project_file, project_name, write_new_project,
};
use applied_server::site::{OPEN_PATH, Server, ServerOptions, new_token, start};
use tauri::{AppHandle, Manager, RunEvent, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_dialog::{DialogExt, MessageDialogKind};

/// The window's label.
const MAIN: &str = "main";

/// The variable naming another file than the user's projects.
const BOARD_VARIABLE: &str = "APPLIED_BOARD";

/// A project's extension.
const EXTENSION: &str = "applied";

/// How many recent projects are kept.
const RECENT_KEPT: usize = 10;

/// The first project's name, made at the first start.
const FIRST_PROJECT: &str = "My notebook";

type Failure = Box<dyn std::error::Error + Send + Sync>;

// The project open and its server, and how the window is pointed at another
struct Projects {
    app: AppHandle,
    // Built from the app's resources once: the front every server serves
    front: PathBuf,
    // Whether the projects opened are remembered (not for the bench's file)
    remembers: bool,
    state: Mutex<Open>,
}

struct Open {
    file: PathBuf,
    server: Option<Server>,
}

// The server's view of the app: an Arc of `Projects` given to each server it starts
struct Handle(Arc<Projects>);

impl Desktop for Handle {
    fn recent(&self) -> Vec<RecentProject> {
        if !self.0.remembers {
            return Vec::new();
        }

        let open = self.0.state.lock().map(|open| open.file.clone()).ok();

        read_recent()
            .into_iter()
            .filter(|path| path.is_file())
            .map(|path| RecentProject {
                name: project_name(&path),
                open: open.as_deref().is_some_and(|file| same_file(file, &path)),
                path,
            })
            .collect()
    }

    fn act(&self, action: ProjectAction) {
        // Taken off the list at once, so the window reads the list without it right after
        if let ProjectAction::Forget(path) = &action {
            forget_recent(path);
            return;
        }

        let projects = self.0.clone();
        // A dialog waits for the user, and switching stops the server that handed the action
        std::thread::spawn(move || {
            if let Err(error) = projects.act(action) {
                projects.tell(&error.to_string());
            }
        });
    }
}

impl Projects {
    fn act(self: &Arc<Self>, action: ProjectAction) -> Result<(), Failure> {
        match action {
            ProjectAction::New => {
                let Some(path) =
                    self.ask_where("New project", &format!("{FIRST_PROJECT}.applied"))?
                else {
                    return Ok(());
                };
                remove_project(&path)?;
                make_project(&path)?;
                self.switch(&path)
            }
            ProjectAction::Open => {
                let picked = self
                    .app
                    .dialog()
                    .file()
                    .set_title("Open project")
                    .add_filter("Applied project", &[EXTENSION])
                    .blocking_pick_file();
                let Some(path) = picked.and_then(|file| file.into_path().ok()) else {
                    return Ok(());
                };
                check_project_file(&path)?;
                self.switch(&path)
            }
            ProjectAction::Recent(path) => {
                if !path.is_file() {
                    forget_recent(&path);
                    return Err(format!("“{}” is no longer there.", path.display()).into());
                }

                check_project_file(&path)?;
                self.switch(&path)
            }
            ProjectAction::SaveCopy => {
                let current = self.current();
                let name = format!("{} copy.applied", project_name(&current));
                let Some(path) = self.ask_where("Save a copy", &name)? else {
                    return Ok(());
                };

                if same_file(&path, &current) {
                    return Err("A copy cannot replace the project open.".into());
                }

                remove_project(&path)?;
                // A file of its own, whole: nothing left in the log beside it
                open(&current)?.execute("VACUUM INTO ?1", [path.to_string_lossy()])?;
                Ok(())
            }
            ProjectAction::Forget(path) => {
                forget_recent(&path);
                Ok(())
            }
        }
    }

    // A place to save a project, asked: its folder the open project's, its extension added
    fn ask_where(&self, title: &str, name: &str) -> Result<Option<PathBuf>, Failure> {
        let folder = self
            .current()
            .parent()
            .map(Path::to_path_buf)
            .unwrap_or_else(documents_folder);
        let picked = self
            .app
            .dialog()
            .file()
            .set_title(title)
            .set_directory(folder)
            .set_file_name(name)
            .add_filter("Applied project", &[EXTENSION])
            .blocking_save_file();

        Ok(picked
            .and_then(|file| file.into_path().ok())
            .map(|path| path.with_extension(EXTENSION)))
    }

    fn current(&self) -> PathBuf {
        self.state
            .lock()
            .map(|open| open.file.clone())
            .unwrap_or_default()
    }

    // Another project open: its server started first (the old one keeps the window if it fails),
    // the window pointed at it, the old server stopped, the project remembered
    fn switch(self: &Arc<Self>, path: &Path) -> Result<(), Failure> {
        if same_file(path, &self.current()) {
            return Ok(());
        }

        let (server, url) = self.serve(path)?;
        let old = {
            let mut open = self
                .state
                .lock()
                .map_err(|_| "The app's lock is poisoned.")?;
            open.file = path.to_path_buf();
            open.server.replace(server)
        };

        if let Some(window) = self.app.get_webview_window(MAIN) {
            window.navigate(url.parse()?)?;
        }

        if let Some(old) = old {
            tauri::async_runtime::block_on(old.stop());
        }

        if self.remembers {
            remember(path);
        }

        Ok(())
    }

    // A server on a project's file, and the window's first address on it
    fn serve(self: &Arc<Self>, path: &Path) -> Result<(Server, String), Failure> {
        let token = new_token()?;
        let server = tauri::async_runtime::block_on(start(ServerOptions {
            db: path.to_path_buf(),
            port: 0,
            front: Some(self.front.clone()),
            token: Some(token.clone()),
            desktop: Some(Arc::new(Handle(self.clone()))),
        }))?;
        let url = format!("http://{}{OPEN_PATH}?token={token}", server.address);

        Ok((server, url))
    }

    // An error shown to the user, in the window's own dialog
    fn tell(&self, message: &str) {
        self.app
            .dialog()
            .message(message)
            .title("Applied")
            .kind(MessageDialogKind::Error)
            .blocking_show();
    }
}

fn main() {
    if let Err(error) = run() {
        eprintln!("applied: {error}");
        std::process::exit(1);
    }
}

fn run() -> Result<(), Failure> {
    let mut builder = tauri::Builder::default().plugin(tauri_plugin_dialog::init());
    let bench = std::env::var_os(BOARD_VARIABLE).map(PathBuf::from);

    // The user's projects: a second launch shows the window already open (one server on the
    // file), and the window is where it was left
    if bench.is_none() {
        builder = builder
            .plugin(tauri_plugin_single_instance::init(|app, arguments, _| {
                if let Some(window) = app.get_webview_window(MAIN) {
                    let _ = window.unminimize();
                    let _ = window.set_focus();
                }

                // A file given to the second launch: opened as a recent project is
                if let (Some(file), Some(projects)) = (
                    file_argument(arguments.into_iter().skip(1)),
                    app.try_state::<Arc<Projects>>(),
                ) {
                    Handle(projects.inner().clone()).act(ProjectAction::Recent(file));
                }
            }))
            .plugin(tauri_plugin_window_state::Builder::default().build());
    }

    let app = builder
        .setup(move |app| {
            let given = file_argument(std::env::args().skip(1));
            let file = match (&bench, given) {
                (Some(file), _) => file.clone(),
                (None, Some(file)) if check_project_file(&file).is_ok() => file,
                _ => first_project().map_err(|error| error.to_string())?,
            };
            let projects = Arc::new(Projects {
                app: app.handle().clone(),
                front: front_folder(app.path().resource_dir().ok()),
                remembers: bench.is_none(),
                state: Mutex::new(Open {
                    file: file.clone(),
                    server: None,
                }),
            });
            let (server, url) = projects.serve(&file).map_err(|error| error.to_string())?;

            if let Ok(mut open) = projects.state.lock() {
                open.server = Some(server);
            }

            if projects.remembers {
                remember(&file);
            }

            app.manage(projects);

            WebviewWindowBuilder::new(app, MAIN, WebviewUrl::External(url.parse()?))
                .title("applied")
                .inner_size(1280.0, 800.0)
                .min_inner_size(640.0, 480.0)
                // The page's and the project's names, as the page names itself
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
                .try_state::<Arc<Projects>>()
                .and_then(|projects| projects.state.lock().ok()?.server.take());

            if let Some(server) = server {
                tauri::async_runtime::block_on(server.stop());
            }
        }
    });

    Ok(())
}

// The project's file among the arguments: the first one naming a file
fn file_argument(arguments: impl Iterator<Item = String>) -> Option<PathBuf> {
    arguments
        .filter(|argument| !argument.starts_with('-'))
        .map(PathBuf::from)
        .find(|path| path.is_file())
}

// The project opened at start: the last one still there, else Documents\Applied\My
// notebook.applied, made when missing
fn first_project() -> Result<PathBuf, Failure> {
    if let Some(last) = read_recent().into_iter().find(|path| path.is_file()) {
        return Ok(last);
    }

    let path = documents_folder()
        .join("Applied")
        .join(format!("{FIRST_PROJECT}.{EXTENSION}"));

    if !path.is_file() {
        make_project(&path)?;
    }

    Ok(path)
}

// A new project's file: migrated, holding a board named after the file, its first page the
// welcome page
fn make_project(path: &Path) -> Result<(), Failure> {
    let mut connection = open(path)?;
    migrate(&mut connection)?;
    write_new_project(&mut connection, &project_name(path))?;

    Ok(())
}

// A project's file and its log removed, before one is made in its place (the save dialog asked
// whether to replace it)
fn remove_project(path: &Path) -> Result<(), Failure> {
    for suffix in ["", "-wal", "-shm"] {
        let file = PathBuf::from(format!("{}{suffix}", path.display()));

        if file.is_file() {
            std::fs::remove_file(&file)?;
        }
    }

    Ok(())
}

// Whether two paths name one file, as Windows compares them (case ignored)
fn same_file(a: &Path, b: &Path) -> bool {
    match (a.canonicalize(), b.canonicalize()) {
        (Ok(a), Ok(b)) => a == b,
        _ => a
            .to_string_lossy()
            .eq_ignore_ascii_case(&b.to_string_lossy()),
    }
}

// The user's Documents folder (the profile's, then the current folder)
fn documents_folder() -> PathBuf {
    std::env::var_os("USERPROFILE")
        .map(|profile| PathBuf::from(profile).join("Documents"))
        .unwrap_or_else(|| PathBuf::from("."))
}

// %APPDATA%\applied\recent.json
fn recent_file() -> Option<PathBuf> {
    std::env::var_os("APPDATA").map(|data| PathBuf::from(data).join("applied").join("recent.json"))
}

// The recent projects, the last opened first; none when the file is missing or unreadable
fn read_recent() -> Vec<PathBuf> {
    recent_file()
        .and_then(|file| std::fs::read(file).ok())
        .and_then(|bytes| serde_json::from_slice::<Vec<String>>(&bytes).ok())
        .unwrap_or_default()
        .into_iter()
        .map(PathBuf::from)
        .collect()
}

fn write_recent(paths: &[PathBuf]) {
    let Some(file) = recent_file() else {
        return;
    };
    let listed: Vec<String> = paths
        .iter()
        .map(|path| path.to_string_lossy().into_owned())
        .collect();

    if let Some(folder) = file.parent() {
        let _ = std::fs::create_dir_all(folder);
    }

    if let Ok(bytes) = serde_json::to_vec_pretty(&listed) {
        let _ = std::fs::write(file, bytes);
    }
}

// A project opened: first of the recent ones, RECENT_KEPT at most
fn remember(path: &Path) {
    let path = path.canonicalize().unwrap_or_else(|_| path.to_path_buf());
    let mut paths = read_recent();
    paths.retain(|kept| !same_file(kept, &path));
    paths.insert(0, simplified(&path));
    paths.truncate(RECENT_KEPT);
    write_recent(&paths);
}

fn forget_recent(path: &Path) {
    let mut paths = read_recent();
    paths.retain(|kept| !same_file(kept, path));
    write_recent(&paths);
}

// A path without Windows' `\\?\` prefix, which canonicalize adds, as the user reads it
fn simplified(path: &Path) -> PathBuf {
    let text = path.to_string_lossy();

    text.strip_prefix(r"\\?\")
        .map_or_else(|| path.to_path_buf(), PathBuf::from)
}

// The built front: the installer's copy beside the app, else the workspace's (a debug build)
fn front_folder(resources: Option<PathBuf>) -> PathBuf {
    resources
        .map(|folder| folder.join("web"))
        .filter(|folder| folder.join("index.html").is_file())
        .unwrap_or_else(|| PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../web/dist"))
}
