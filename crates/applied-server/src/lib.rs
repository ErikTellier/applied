// The board's server on SQLite (docs/specs/tauri-rust-sqlite.md): what apps/api did on
// PostgreSQL, in one process and one file, so the desktop app carries it and the browser keeps
// the same API. The binary (main.rs) serves it and seeds it; the desktop app will start it.

// The agents' tools say their arguments in one long json! each
#![recursion_limit = "256"]

pub mod agents;
pub mod arrows;
pub mod bake;
pub mod baker;
pub mod blocks;
pub mod boxes;
pub mod calculations;
pub mod cases;
pub mod changes;
pub mod clips;
pub mod colours;
pub mod containers;
pub mod database;
pub mod database_marks;
pub mod database_search;
pub mod db;
pub mod flows;
pub mod formulas_set;
pub mod gallery;
pub mod gallery_photos;
pub mod gallery_sheets;
pub mod gallery_steps;
pub mod grid_paint;
pub mod http;
pub mod images;
pub mod layers;
pub mod lettering;
pub mod lines;
pub mod listed;
pub mod looks;
pub mod notebook;
pub mod palette;
pub mod play;
pub mod png;
pub mod prefab_links;
pub mod prefab_routes;
pub mod prefabs;
pub mod project;
pub mod raster;
pub mod readers;
pub mod rebake;
pub mod remarks;
pub mod replace;
pub mod saving;
pub mod seed;
pub mod session_routes;
pub mod sessions;
pub mod site;
pub mod store;
mod surface_paint;
pub mod text_formulas;
pub mod text_links;
pub mod text_looks;
pub mod text_marks;
pub mod thumbs;
pub mod trace;
pub mod variable_routes;
pub mod variables;
pub mod versions;
pub mod writes;
