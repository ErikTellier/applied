// Tauri's build step: the app's configuration (tauri.conf.json) and icons compiled in. A worktree
// just made has no built front (apps/web/dist), which Tauri refuses to compile without, as it
// embeds it and ships it as a resource: a build that is not a release (`cargo check`, `clippy`,
// `test`) is then given an empty folder in its place. The window shows the page the app's server
// serves, which takes the built front from the disk when it is there (main.rs, `front_folder`).
// A release (`pnpm desktop:build`, the release workflow, which build the front first) is refused
// without it.
use std::path::{Path, PathBuf};

// Where tauri.conf.json takes the built front from, relative to this folder
const FRONT: &str = "../../web/dist";

fn main() {
    if Path::new(FRONT).exists() {
        // A change of the built front is taken at the next build. Not watched while it is missing:
        // Cargo would run this script again at every build
        println!("cargo:rerun-if-changed={FRONT}");
    } else {
        stand_in_for_the_front();
    }

    tauri_build::build();
}

/// stand_in_for_the_front
///
/// Args:    none
/// Returns: once an empty folder stands in for the built front, for tauri_build and for
///          `generate_context!`, which both read TAURI_CONFIG over tauri.conf.json
/// Purpose: lets `cargo check`, `clippy` and `test` compile the app in a fresh worktree; a release
///          must carry the real front
fn stand_in_for_the_front() {
    // PROFILE is "release" for the release profile and those that inherit it
    let release = std::env::var("PROFILE").is_ok_and(|profile| profile == "release");

    assert!(
        !release,
        "{FRONT} is missing: build the front first (pnpm --filter @applied/web build)"
    );

    let out = PathBuf::from(std::env::var("OUT_DIR").expect("Cargo gives OUT_DIR"));
    let empty = out.join("front-stand-in");
    std::fs::create_dir_all(&empty).expect("an empty folder in OUT_DIR");
    // A JSON string: forward slashes need no escaping, and Windows takes them
    let folder = empty.to_string_lossy().replace('\\', "/");
    // The front's folder replaced, and its resource removed (null, in a JSON merge patch)
    let config = format!(
        r#"{{"build":{{"frontendDist":"{folder}"}},"bundle":{{"resources":{{"{FRONT}/":null}}}}}}"#
    );

    // SAFETY: the build script is single-threaded here; tauri_build reads it just after
    unsafe { std::env::set_var("TAURI_CONFIG", &config) };
    // And for `generate_context!`, which runs inside rustc
    println!("cargo:rustc-env=TAURI_CONFIG={config}");
}
