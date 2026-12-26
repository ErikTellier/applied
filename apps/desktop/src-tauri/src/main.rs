// The desktop app (docs/specs/tauri-rust-sqlite.md, Key functionality 7; docs/specs/notebook.md,
// Key functionality 1): one window on a project, one `.applied` file. The project's server
// (applied-server) runs inside, on 127.0.0.1 and a free port, on that file, serving the built
// front too; the window opens it as a browser would, through HTTP only (no Tauri command). The
// server answers that window alone: a random token, given to the window's first address, then
// kept as a cookie (site.rs).
//
// The window's project commands (New, Open, a recent one, Save a copy, the example) reach the app through the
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
// The app keeps itself current (docs/specs/releases.md): at start and every 6 hours it asks the
// releases on GitHub for a newer version, downloads it quietly and tells the window, which offers
// Restart; pressed, the page is left (its note's text sent), the server stopped, and the installer,
// its signature checked against the key in tauri.conf.json, replaces the app and starts it again
// on the same project (the last one opened). Nothing is installed unless asked.
//
// The Session window (docs/specs/session-recorder.md) is a second window, on `/session` of the same server: the
// page opens it as a browser would (`window.open`), and the app gives it its frame. It goes with the project.
//
// Agents (docs/specs/mcp.md): the person lets MCP clients in from File › Agents, a choice kept in
// %APPDATA%\applied\settings.json; while the app is open, %APPDATA%\applied\agents.json says where
// the open project's server is, its agents' token and their mode, for `applied.exe mcp`, which an MCP client
// starts: it relays the client's messages to that server (applied-server's agents::relay) and
// never opens a window.
//
// The window's size and place are kept between launches; a second launch shows the first window;
// the server stops with the app. Closed, or pointed at another project, the page is left first: what it has not saved is
// sent and written, for a moment only (docs/specs/live-layer.md, "The page goes"). APPLIED_BOARD opens another file, for the bench: then the window
// opens at its first size, keeps nothing (no recent project), and runs beside the user's app;
// APPLIED_WINDOW then says where, and leaves the keyboard to the app in use.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use applied_server::agents::{AgentLink, AgentMode};
use applied_server::db::{migrate, open};
use applied_server::project::{
    Desktop, ProjectAction, RecentProject, UpdateState, bake_project, check_project_file,
    example_project, project_name, write_new_project, write_started_project,
};
use applied_server::site::{OPEN_PATH, Server, ServerOptions, new_token, start};
use tauri::webview::NewWindowResponse;
use tauri::{AppHandle, Manager, RunEvent, Url, WebviewUrl, WebviewWindowBuilder, WindowEvent};
use tauri_plugin_dialog::{DialogExt, MessageDialogKind};
use tauri_plugin_updater::{Update, UpdaterExt};

/// The window's label.
const MAIN: &str = "main";

/// The variable naming another file than the user's projects.
const BOARD_VARIABLE: &str = "APPLIED_BOARD";

/// The Session window's label, and its page.
const SESSION: &str = "session";
const SESSION_PATH: &str = "/session";

/// The variable saying where the bench's window opens, "x,y"; read with BOARD_VARIABLE alone.
const WINDOW_VARIABLE: &str = "APPLIED_WINDOW";

/// A project's extension.
const EXTENSION: &str = "applied";

/// How many recent projects are kept.
const RECENT_KEPT: usize = 10;

/// The first project's name, made at the first start.
const FIRST_PROJECT: &str = "My notebook";

/// The folder of Documents where the first project and the example are made.
const PROJECTS_FOLDER: &str = "Applied";

/// How long after the start the first check waits, so the window opens first.
const FIRST_CHECK: Duration = Duration::from_secs(10);

/// How often the app asks for a newer version while open.
const CHECK_EVERY: Duration = Duration::from_secs(6 * 60 * 60);

/// How long the page is given to send what it has not saved, and the server to write it, before the window goes.
const LEAVE_WAIT: Duration = Duration::from_millis(800);

/// How long the app, its window gone, still ends the writes its server was given: past it, they are lost. A save took
/// up to 10 s on a disk kept busy by other programs (docs/specs/session-recorder.md).
const LAST_WRITES: Duration = Duration::from_secs(10);

// The page told that it goes, while it is still there: it sends all it keeps for that moment (typed text, a view, the
// changes not saved), counted. Sent as ordinary requests, which have no limit of size: the page stays until they are
// written
const TELL_LEAVING: &str = "(() => {
  const send = window.fetch;
  window.appliedSent = 0;
  window.fetch = (url, init = {}) => {
    window.appliedSent += (init.method ?? 'GET') === 'GET' ? 0 : 1;
    return send.call(window, url, { ...init, keepalive: false });
  };
  window.dispatchEvent(new PageTransitionEvent('pagehide'));
  return 0;
})()";

// How many requests it sent, asked in a second turn: some are sent a moment after the event
const SENT: &str = "window.appliedSent ?? 0";

type Failure = Box<dyn std::error::Error + Send + Sync>;

// The project open and its server, and how the window is pointed at another
struct Projects {
    app: AppHandle,
    // Built from the app's resources once: the front every server serves
    front: PathBuf,
    // Whether the projects opened are remembered and the app updated (not for the bench's file)
    remembers: bool,
    state: Mutex<Open>,
    updates: Updates,
    // Held while the example is made: a second press meanwhile does nothing
    making_example: Mutex<()>,
}

// The app's update: where it stands, the one downloaded waiting to be installed, and whether a
// check is under way (one at a time)
#[derive(Default)]
struct Updates {
    state: Mutex<UpdateState>,
    ready: Mutex<Option<(Update, Vec<u8>)>>,
    checking: AtomicBool,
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

    fn version(&self) -> String {
        self.0.app.package_info().version.to_string()
    }

    fn update(&self) -> UpdateState {
        self.0
            .updates
            .state
            .lock()
            .map(|state| state.clone())
            .unwrap_or_default()
    }

    fn agent_mode(&self) -> AgentMode {
        if !self.0.remembers {
            return AgentMode::Off;
        }

        read_settings()
            .get("agents")
            .and_then(serde_json::Value::as_str)
            .and_then(AgentMode::named)
            .unwrap_or(AgentMode::Off)
    }

    fn agents_changed(&self, link: &AgentLink) {
        if !self.0.remembers {
            return;
        }

        let mut settings = read_settings();

        if let Some(record) = settings.as_object_mut() {
            record.insert("agents".into(), serde_json::json!(link.mode.name()));
        }

        write_app_file(SETTINGS_FILE, &settings);

        // Written in every mode while the app is open, off included, so the relay tells agents
        // that are off from an app that is closed; removed at exit
        write_app_file(AGENTS_FILE, &link.to_json());
    }

    fn relay(&self) -> Option<PathBuf> {
        if !self.0.remembers {
            return None;
        }

        std::env::current_exe().ok()
    }

    // %APPDATA%\applied\sessions; beside the file opened for the bench or a test
    fn sessions(&self) -> Option<PathBuf> {
        if !self.0.remembers {
            return None;
        }

        app_file("sessions")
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
            ProjectAction::New(new) => {
                let name = if new.name.is_empty() {
                    FIRST_PROJECT.to_owned()
                } else {
                    file_name(&new.name)
                };
                let Some(path) = self.ask_where("New project", &format!("{name}.applied"))? else {
                    return Ok(());
                };
                remove_project(&path)?;
                make_project(&path, &new.pages)?;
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
            ProjectAction::Example => {
                let Ok(_making) = self.making_example.try_lock() else {
                    return Ok(());
                };
                let path = example_project(&self.projects_folder())?;

                if same_file(&path, &self.current()) {
                    return self.reload();
                }

                self.switch(&path)
            }
            ProjectAction::Forget(path) => {
                forget_recent(&path);
                Ok(())
            }
            ProjectAction::CheckUpdates => {
                self.check_updates();
                Ok(())
            }
            ProjectAction::InstallUpdate => self.install_update(),
        }
    }

    fn set_update(&self, state: UpdateState) {
        if let Ok(mut current) = self.updates.state.lock() {
            *current = state;
        }
    }

    // A newer release asked for and, found, downloaded and kept; one already downloaded is kept
    // (the window offers it), and a check under way is not started again. A failure (offline,
    // the releases unreachable) is only said: the app works as before
    fn check_updates(&self) {
        if !self.remembers
            || self.updates.ready.lock().is_ok_and(|ready| ready.is_some())
            || self.updates.checking.swap(true, Ordering::SeqCst)
        {
            return;
        }

        self.set_update(UpdateState::Checking);
        let found = tauri::async_runtime::block_on(async {
            let Some(update) = self.app.updater()?.check().await? else {
                return Ok::<_, tauri_plugin_updater::Error>(None);
            };
            self.set_update(UpdateState::Downloading {
                version: update.version.clone(),
            });
            let bytes = update.download(|_, _| {}, || {}).await?;
            Ok(Some((update, bytes)))
        });
        let state = match found {
            Ok(None) => UpdateState::Current,
            Ok(Some((update, bytes))) => {
                let state = UpdateState::Ready {
                    version: update.version.clone(),
                    notes: update.body.clone().unwrap_or_default(),
                };

                if let Ok(mut ready) = self.updates.ready.lock() {
                    *ready = Some((update, bytes));
                }

                state
            }
            Err(error) => {
                eprintln!("applied: the update could not be checked: {error}");
                UpdateState::Failed
            }
        };
        self.set_update(state);
        self.updates.checking.store(false, Ordering::SeqCst);
    }

    // The update downloaded installed: the page left first, so a note's text not saved yet is
    // sent (its pagehide), the server stopped with the project's file closed, then the installer
    // run; it ends the app and starts the new one, which opens the last project again
    fn install_update(self: &Arc<Self>) -> Result<(), Failure> {
        let Some((update, bytes)) = self
            .updates
            .ready
            .lock()
            .ok()
            .and_then(|mut ready| ready.take())
        else {
            return Err("No update is ready to install.".into());
        };

        close_session(&self.app);

        if let Some(window) = self.app.get_webview_window(MAIN) {
            window.navigate("about:blank".parse()?)?;
        }

        std::thread::sleep(LEAVE_WAIT);
        let server = self
            .state
            .lock()
            .ok()
            .and_then(|mut open| open.server.take());

        if let Some(server) = server {
            stop_server(server);
        }

        update.install(bytes)?;
        // Past here only where the installer does not end the app itself
        self.app.restart();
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

    // Where the example goes, beside the first project; a file opened for the bench or a test keeps
    // everything in its own folder, away from the user's
    fn projects_folder(&self) -> PathBuf {
        let current = self.current();

        match current.parent() {
            Some(folder) if !self.remembers => folder.to_path_buf(),
            _ => documents_folder().join(PROJECTS_FOLDER),
        }
    }

    // The project open shown again from its start: the example asked for while it is the one open
    fn reload(&self) -> Result<(), Failure> {
        if let Some(window) = self.app.get_webview_window(MAIN) {
            let mut url = window.url()?;
            url.set_path("/");
            url.set_query(None);
            url.set_fragment(None);
            window.navigate(url)?;
        }

        Ok(())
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
        self.leave_page();
        let old = {
            let mut open = self
                .state
                .lock()
                .map_err(|_| "The app's lock is poisoned.")?;
            open.file = path.to_path_buf();
            open.server.replace(server)
        };

        // Its recordings are the server's that stops
        close_session(&self.app);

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

    // The page told that it goes, then waited for while the server writes what it sent: not at all when there is
    // nothing, LEAVE_WAIT at most, whatever the page or the server does
    fn leave_page(&self) {
        let writes = self
            .state
            .lock()
            .ok()
            .and_then(|open| Some(open.server.as_ref()?.writes.clone()));
        let (Some(window), Some(writes)) = (self.app.get_webview_window(MAIN), writes) else {
            return;
        };
        let until = Instant::now() + LEAVE_WAIT;
        let begun = writes.begun();

        if asked(&window, TELL_LEAVING, until).is_none() {
            return;
        }

        if let Some(sent) = asked(&window, SENT, until).filter(|sent| *sent > 0) {
            writes.wait(
                begun + sent,
                until.saturating_duration_since(Instant::now()),
            );
        }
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
    // An MCP client's relay (docs/specs/mcp.md): no window, no second instance's hand-over
    if std::env::args().nth(1).as_deref() == Some("mcp") {
        let link = app_file(AGENTS_FILE).unwrap_or_else(|| PathBuf::from(AGENTS_FILE));
        let relayed = applied_server::agents::relay::run(
            std::io::stdin().lock(),
            std::io::stdout().lock(),
            &link,
        );
        std::process::exit(i32::from(relayed.is_err()));
    }

    if let Err(error) = run() {
        eprintln!("applied: {error}");
        std::process::exit(1);
    }
}

fn run() -> Result<(), Failure> {
    let mut builder = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build());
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
                updates: Updates::default(),
                making_example: Mutex::new(()),
            });
            let (server, url) = projects.serve(&file).map_err(|error| error.to_string())?;

            if let Ok(mut open) = projects.state.lock() {
                open.server = Some(server);
            }

            if projects.remembers {
                remember(&file);
            }

            // The update asked for at start, then every CHECK_EVERY, on a thread of its own
            if projects.remembers {
                let checker = projects.clone();
                std::thread::spawn(move || {
                    std::thread::sleep(FIRST_CHECK);

                    loop {
                        checker.check_updates();
                        std::thread::sleep(CHECK_EVERY);
                    }
                });
            }

            app.manage(projects);

            let mut window =
                WebviewWindowBuilder::new(app, MAIN, WebviewUrl::External(url.parse()?))
                    .title("applied")
                    .inner_size(1280.0, 800.0)
                    .min_inner_size(640.0, 480.0)
                    // On Windows the window would take every drag for itself, the page's own included: the
                    // tree's, the layers' and the icons' rows could not be dragged
                    .disable_drag_drop_handler()
                    // The page's and the project's names, as the page names itself
                    .on_document_title_changed(|window, title| {
                        let _ = window.set_title(&title);
                    })
                    .on_new_window(beside(app.handle().clone()));

            // The bench's window: where it was asked, the keyboard left to the app in use
            let asked = std::env::var(WINDOW_VARIABLE)
                .ok()
                .filter(|_| std::env::var_os(BOARD_VARIABLE).is_some());

            if let Some((x, y)) = asked.as_deref().and_then(place) {
                window = window.position(x, y).focused(false);
            }

            let window = window.build()?;
            let handle = app.handle().clone();
            // The app ends with its board: the Session window alone would keep it, and its server, running
            let closing = AtomicBool::new(false);
            window.on_window_event(move |event| match event {
                // The page leaves first, on a thread of its own: it needs this one to answer. Pressed again
                // meanwhile, the window closes at once
                WindowEvent::CloseRequested { api, .. }
                    if !closing.swap(true, Ordering::SeqCst) =>
                {
                    api.prevent_close();
                    let app = handle.clone();
                    std::thread::spawn(move || {
                        if let Some(projects) = app.try_state::<Arc<Projects>>() {
                            projects.leave_page();
                        }

                        if let Some(window) = app.get_webview_window(MAIN) {
                            let _ = window.destroy();
                        }
                    });
                }
                WindowEvent::Destroyed => close_session(&handle),
                _ => {}
            });

            Ok(())
        })
        .build(tauri::generate_context!())?;

    app.run(|app, event| {
        if let RunEvent::Exit = event {
            let server = app
                .try_state::<Arc<Projects>>()
                .and_then(|projects| projects.state.lock().ok()?.server.take());

            if let Some(server) = server {
                stop_server(server);
            }

            // Agents reach no server once the app is closed
            if app
                .try_state::<Arc<Projects>>()
                .is_some_and(|projects| projects.remembers)
            {
                remove_app_file(AGENTS_FILE);
            }
        }
    });

    Ok(())
}

// What a page asks to open in a window of its own: the Session window, shown and pointed at the recording asked
// for, made the first time; the board, from the Session window ("Record this session"), in the window it
// already has. Nothing else of this server's; another's address goes to the system's browser.
fn open_beside(app: &AppHandle, url: &Url) -> Result<(), Failure> {
    let Some(main) = app.get_webview_window(MAIN) else {
        return Ok(());
    };

    if main.url()?.origin() != url.origin() {
        return open_outside(url);
    }

    if url.path() == "/" {
        main.navigate(url.clone())?;
        main.unminimize()?;
        main.set_focus()?;
        return Ok(());
    }

    if url.path() != SESSION_PATH {
        return Ok(());
    }

    if let Some(window) = app.get_webview_window(SESSION) {
        window.navigate(url.clone())?;
        window.unminimize()?;
        window.set_focus()?;
        return Ok(());
    }

    WebviewWindowBuilder::new(app, SESSION, WebviewUrl::External(url.clone()))
        .title("Sessions")
        .inner_size(1280.0, 800.0)
        .min_inner_size(900.0, 600.0)
        .on_document_title_changed(|window, title| {
            let _ = window.set_title(&title);
        })
        .on_new_window(beside(app.clone()))
        .build()?;

    Ok(())
}

// The answer to a page that opens a window: ours is made apart, once the page has its answer (a window cannot
// be made inside this call on Windows)
fn beside(
    app: AppHandle,
) -> impl Fn(Url, tauri::webview::NewWindowFeatures) -> NewWindowResponse<tauri::Wry> + Send + 'static
{
    move |url, _| {
        let app = app.clone();
        std::thread::spawn(move || {
            if let Err(error) = open_beside(&app, &url) {
                eprintln!("applied: the window could not be opened: {error}");
            }
        });

        NewWindowResponse::Deny
    }
}

// A web address of a text, pressed with Ctrl (docs/specs/one-simple-app.md, item 25): given to the system's browser,
// never to a window of the app. http and https alone: any other scheme could start a program. The address is one
// argument of a program started without a shell, so that nothing in it is read as a command
fn open_outside(url: &Url) -> Result<(), Failure> {
    if !matches!(url.scheme(), "http" | "https") {
        return Ok(());
    }

    let (program, before): (&str, &[&str]) = if cfg!(windows) {
        ("rundll32.exe", &["url.dll,FileProtocolHandler"])
    } else if cfg!(target_os = "macos") {
        ("open", &[])
    } else {
        ("xdg-open", &[])
    };
    std::process::Command::new(program)
        .args(before)
        .arg(url.as_str())
        .spawn()?;

    Ok(())
}

// A server stopped as the app ends: what it was given to write is written first, LAST_WRITES at most
fn stop_server(server: Server) {
    if !server.writes.wait(0, LAST_WRITES) {
        eprintln!("applied: the last changes could not be written in time");
    }

    tauri::async_runtime::block_on(server.stop());
}

// What a script gives in the window's page, a number; None when the page has not answered by then
fn asked(window: &tauri::WebviewWindow, script: &str, until: Instant) -> Option<u64> {
    let (tell, told) = std::sync::mpsc::channel();
    window
        .eval_with_callback(script, move |answer| {
            let _ = tell.send(answer);
        })
        .ok()?;

    told.recv_timeout(until.saturating_duration_since(Instant::now()))
        .ok()?
        .parse()
        .ok()
}

fn close_session(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(SESSION) {
        let _ = window.close();
    }
}

// "x,y" read as a place on the desktop
fn place(text: &str) -> Option<(f64, f64)> {
    let (x, y) = text.split_once(',')?;

    Some((x.trim().parse().ok()?, y.trim().parse().ok()?))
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
        .join(PROJECTS_FOLDER)
        .join(format!("{FIRST_PROJECT}.{EXTENSION}"));

    if !path.is_file() {
        make_project(&path, &[])?;
    }

    Ok(path)
}

// A project's name as a file may have it: what Windows refuses in one is left out
fn file_name(name: &str) -> String {
    name.replace(['<', '>', ':', '"', '/', '\\', '|', '?', '*'], " ")
        .trim_end_matches(['.', ' '])
        .to_owned()
}

// A new project's file: migrated, holding a board named after the file, and the pages it starts
// with, the welcome page when none is given
fn make_project(path: &Path, pages: &[serde_json::Value]) -> Result<(), Failure> {
    let mut connection = open(path)?;
    migrate(&mut connection)?;

    if pages.is_empty() {
        write_new_project(&mut connection, &project_name(path))?;
    } else {
        write_started_project(&mut connection, &project_name(path), pages)?;
    }

    drop(connection);

    bake_project(path)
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

/// The app's settings kept on this computer: what agents may do (docs/specs/mcp.md).
const SETTINGS_FILE: &str = "settings.json";

/// Where agents reach the open project's server, while they are in.
const AGENTS_FILE: &str = "agents.json";

// A file of %APPDATA%\applied
fn app_file(name: &str) -> Option<PathBuf> {
    std::env::var_os("APPDATA").map(|data| PathBuf::from(data).join("applied").join(name))
}

// The settings, an empty object when the file is missing or unreadable
fn read_settings() -> serde_json::Value {
    app_file(SETTINGS_FILE)
        .and_then(|file| std::fs::read(file).ok())
        .and_then(|bytes| serde_json::from_slice::<serde_json::Value>(&bytes).ok())
        .filter(serde_json::Value::is_object)
        .unwrap_or_else(|| serde_json::json!({}))
}

fn write_app_file(name: &str, value: &serde_json::Value) {
    let Some(file) = app_file(name) else {
        return;
    };

    if let Some(folder) = file.parent() {
        let _ = std::fs::create_dir_all(folder);
    }

    if let Ok(bytes) = serde_json::to_vec_pretty(value) {
        let _ = std::fs::write(file, bytes);
    }
}

fn remove_app_file(name: &str) {
    if let Some(file) = app_file(name) {
        let _ = std::fs::remove_file(file);
    }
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
