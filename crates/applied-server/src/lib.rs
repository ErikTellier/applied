// The board's server on SQLite (docs/specs/tauri-rust-sqlite.md): what apps/api did on
// PostgreSQL, in one process and one file, so the desktop app carries it and the browser keeps
// the same API. The binary (main.rs) serves it and seeds it; the desktop app will start it.

pub mod agents;
pub mod arrows;
pub mod bake;
pub mod baker;
pub mod changes;
pub mod db;
pub mod diagram_rules;
pub mod diagrams;
pub mod gallery;
pub mod http;
pub mod images;
pub mod lettering;
pub mod models;
pub mod notebook;
pub mod notes;
pub mod palette;
pub mod png;
pub mod project;
pub mod raster;
pub mod rebake;
pub mod seed;
pub mod site;
pub mod store;
pub mod thumbs;
