// The server's integration tests, gathered in one test program (docs/specs/faster-safer-development.md,
// item 6): each file of this folder was its own program, linked apart and run one after another,
// about two minutes after a one-line change. As modules of one program they link once and their
// tests run side by side. A test is still picked by its file's name, which is its module:
// `cargo test -p applied-server site::` runs tests/site.rs alone. A new file is declared here
// (Cargo.toml sets `autotests = false`, so a file left out would silently never run; `listed` below
// fails when one is missing).

mod common;

mod arrows;
mod bakes_told;
mod blocks;
mod border_widths;
mod boxes;
mod calculations;
mod cases;
mod clips;
mod colours;
mod containers;
mod controller;
mod database;
mod database_behaviour;
mod every_layout;
mod formula_agents;
mod formulas_set;
mod free_anchors;
mod gallery;
mod graph_layouts;
mod icons;
mod images;
mod insides;
mod layers;
mod layouts;
mod lines;
mod lists;
mod looks;
mod mcp;
mod mcp_grids;
mod mcp_looks;
mod mcp_play;
mod mcp_undo;
mod mcp_visual;
mod notebook;
mod outside_writes;
mod page_cards;
mod page_guides;
mod page_settings;
mod page_thumbs;
mod play;
mod pocs_storage;
mod portals;
mod prefab_agents;
mod prefab_links;
mod prefabs;
mod project;
mod quick_writes;
mod remarks;
mod replace;
mod rich_text;
mod saving;
mod schema;
mod sessions;
mod set_formulas;
mod site;
mod store;
mod stroke_colour;
mod style_more;
mod text_formulas;
mod text_links;
mod text_looks;
mod text_sizes;
mod variables;
mod versions;
mod waits;
mod wal_page_size;
mod wide_preview;

/// listed
///
/// Purpose: every `.rs` file beside this one is declared above as a module: with `autotests` off,
/// Cargo no longer finds them by itself, and a file left out would pass by never running.
#[test]
fn listed() {
    let folder = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("tests");
    let declared = include_str!("main.rs");
    let entries = std::fs::read_dir(&folder).expect("tests folder");
    for entry in entries {
        let name = entry
            .expect("entry")
            .file_name()
            .to_string_lossy()
            .into_owned();
        let Some(module) = name.strip_suffix(".rs") else {
            continue;
        };
        if module == "main" {
            continue;
        }
        assert!(
            declared.contains(&format!("\nmod {module};")),
            "tests/{name} is not declared in tests/main.rs: add `mod {module};`"
        );
    }
}
