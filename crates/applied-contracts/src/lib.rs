// The server's side of packages/contracts (docs/specs/tauri-rust-sqlite.md, Layout): the brick's
// and the arrow's constants, the chunk and the arrows snapshot as the server writes them, the
// changes and the title as the server checks them, a stroke's points (docs/specs/pencil.md), a
// frame's layout and its graph layouts (docs/specs/auto-layout.md), a brick's look and its outline
// (docs/specs/shape-settings.md), a rich text's lines (docs/specs/rich-text.md), a text folded for the search. The front keeps the TypeScript
// codecs; the shared fixtures (packages/contracts/fixtures) hold both sides to the same bytes and
// answers.

pub mod arrow;
pub mod brick;
pub mod change;
pub mod chunk;
pub mod corners;
pub mod database;
pub mod database_layout;
pub mod fold;
pub mod graph;
pub mod grid;
pub mod layout;
pub mod layout_more;
pub mod look;
pub mod numbers;
pub mod plot;
pub mod rich_text;
pub mod set_formula;
pub mod stroke;
pub mod style_more;
pub mod surface;
pub mod title;
