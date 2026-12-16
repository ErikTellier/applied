// The gallery kept current on the development board (src/gallery.rs): a board seeded with the
// gallery keeps its fingerprint and is left as it is while the code draws the same gallery; one
// holding an older gallery (another fingerprint, or none but the gallery's title) is seeded
// again; any other board is never touched. Its notebook: each diagram a subpage of the gallery's
// page, the pages lifted past the depth listed after the page holding their card, and a Notes
// section of its own.

mod common;

use applied_server::agents::board::read_whiteboard;
use applied_server::diagrams::{DIAGRAMS_TITLE, diagram_board};
use applied_server::gallery::{
    GALLERY_KEY, Gallery, LOOKS_TITLE, POC_TITLE, fingerprint, forget_gallery,
    keep_gallery_current, seed_gallery,
};
use applied_server::seed::generate_bricks;
use applied_server::store::write_title;
use common::{TempBoard, counts};
use rusqlite::Connection;
use serde_json::json;

// The fingerprint a board keeps, if any
fn kept(connection: &Connection) -> Option<i64> {
    connection
        .query_row(
            "SELECT value FROM meta WHERE key = ?1",
            [GALLERY_KEY],
            |row| row.get(0),
        )
        .ok()
}

// The board's title
fn title(connection: &Connection) -> String {
    connection
        .query_row("SELECT title FROM board", [], |row| row.get(0))
        .expect("title")
}

#[test]
fn fingerprints_the_same_gallery_alike_and_any_change_apart() {
    let gallery = diagram_board();
    assert_eq!(fingerprint(&gallery), fingerprint(&diagram_board()));

    let mut moved = diagram_board();
    moved.bricks.x[3] += 1.0;
    assert_ne!(fingerprint(&gallery), fingerprint(&moved));

    let mut recoloured = diagram_board();
    recoloured.arrows[0].color = 6;
    assert_ne!(fingerprint(&gallery), fingerprint(&recoloured));
}

#[test]
fn leaves_the_latest_gallery_as_it_is_with_the_edits_made_on_it() {
    let board = TempBoard::new();
    let mut connection = board.migrated();
    seed_gallery(&mut connection, &mut |_, _| {}).expect("seed");
    assert_eq!(kept(&connection), Some(fingerprint(&diagram_board())));
    assert_eq!(title(&connection), DIAGRAMS_TITLE);

    // A brick deleted by hand stays deleted while the gallery's code is the same
    connection
        .execute("DELETE FROM brick WHERE id = 1", [])
        .expect("delete");
    let before = counts(&connection);
    assert!(matches!(
        keep_gallery_current(&mut connection, &mut |_, _| {}).expect("keep"),
        Gallery::Current
    ));
    assert_eq!(counts(&connection), before);
}

// How many bricks the visual proofs of concept draw: the product's, and the looks'
const POC_BRICKS: usize = 739;
const LOOKS_BRICKS: usize = 92;

// The bricks of a seeded page, with its background; each brick but its screens, named in `screens`, lies
// in the frame that holds it
fn visual_page(
    connection: &Connection,
    title: &str,
    screens: &[&str],
) -> (serde_json::Value, Vec<serde_json::Value>) {
    let page: i64 = connection
        .query_row("SELECT id FROM page WHERE title = ?1", [title], |row| {
            row.get(0)
        })
        .expect("its page");
    let mut bricks = Vec::new();
    let mut offset = json!(0);

    // READ_LIMIT bricks at a time
    let style = loop {
        let read = read_whiteboard(connection, &json!({ "page": page, "offset": offset }))
            .unwrap_or_else(|error| panic!("{}", error.0));
        bricks.extend(read["bricks"].as_array().expect("bricks").iter().cloned());

        if read["nextOffset"].is_null() {
            break read["page"]["style"].clone();
        }

        offset = read["nextOffset"].clone();
    };
    let side = |brick: &serde_json::Value, name: &str| brick[name].as_f64().expect("a number");

    for brick in &bricks {
        let Some(frame) = bricks.iter().find(|one| one["id"] == brick["frame"]) else {
            assert!(
                screens.contains(&brick["text"].as_str().unwrap_or("")),
                "{brick}"
            );
            continue;
        };

        for (at, size) in [("x", "width"), ("y", "height")] {
            assert!(side(brick, at) >= side(frame, at), "{brick}");
            assert!(
                side(brick, at) + side(brick, size) <= side(frame, at) + side(frame, size) + 0.1,
                "{brick} past {frame}"
            );
        }
    }

    (style["background"].clone(), bricks)
}

// The visual proofs of concept (docs/specs/mcp-visual-settings.md), drawn by the MCP's own tools: a
// style on their page, their frames nested in one another, nothing left for the person to undo
#[test]
fn draws_the_visual_proofs_of_concept_through_the_agents_tools() {
    let board = TempBoard::new();
    let mut connection = board.migrated();
    seed_gallery(&mut connection, &mut |_, _| {}).expect("seeded");

    // A product whole: its website, its app, its team's desk, its components and the way through it
    let (background, bricks) = visual_page(
        &connection,
        POC_TITLE,
        &[
            "Website",
            "Discover",
            "Journey",
            "Dates",
            "Boarding pass",
            "On the way",
            "Operations",
            "Components",
            "From the idea to the letter home",
        ],
    );
    assert_eq!(background, json!("#E9E5DE"));
    assert_eq!(bricks.len(), POC_BRICKS);

    let (background, bricks) =
        visual_page(&connection, LOOKS_TITLE, &["Dashboard", "Sign in", "Looks"]);
    assert_eq!(background, json!("#EEF1F6"));
    assert_eq!(bricks.len(), LOOKS_BRICKS);

    // Its button and its input field are single bricks, a grey line around a dark text
    // (docs/specs/stroke-colour.md)
    for text in ["Orbit Studio", "Continue with Google"] {
        let brick = bricks
            .iter()
            .find(|brick| brick["text"] == text)
            .expect("drawn");
        assert_eq!(brick["color"], json!("#111827"), "{brick}");
        assert_eq!(brick["stroke"]["color"], json!("#D1D5DB"), "{brick}");
    }

    let steps: i64 = connection
        .query_row("SELECT count(*) FROM agent_step", [], |row| row.get(0))
        .expect("steps");
    assert_eq!(steps, 0);
}

#[test]
fn seeds_an_older_gallery_again() {
    let gallery = diagram_board();
    // With the visual proofs of concept's
    let count = i64::try_from(gallery.bricks.x.len() + POC_BRICKS + LOOKS_BRICKS).expect("count");

    // Seeded by older code: another fingerprint
    let board = TempBoard::seeded(&generate_bricks(40, 1), &[]);
    let mut connection = board.migrated();
    connection
        .execute(
            "INSERT INTO meta (key, value) VALUES (?1, 42)",
            [GALLERY_KEY],
        )
        .expect("meta");
    assert!(matches!(
        keep_gallery_current(&mut connection, &mut |_, _| {}).expect("keep"),
        Gallery::Refreshed(_)
    ));
    assert_eq!(counts(&connection).0, count);
    assert_eq!(kept(&connection), Some(fingerprint(&gallery)));

    // Seeded before the fingerprint was kept: the gallery's title alone
    let board = TempBoard::seeded(&generate_bricks(40, 1), &[]);
    let mut connection = board.migrated();
    write_title(&connection, DIAGRAMS_TITLE).expect("title");
    assert!(matches!(
        keep_gallery_current(&mut connection, &mut |_, _| {}).expect("keep"),
        Gallery::Refreshed(_)
    ));
    assert_eq!(counts(&connection).0, count);
}

#[test]
fn never_touches_a_board_that_is_not_the_gallery() {
    let board = TempBoard::seeded(&generate_bricks(40, 1), &[]);
    let mut connection = board.migrated();
    write_title(&connection, "Architecture").expect("title");
    assert!(matches!(
        keep_gallery_current(&mut connection, &mut |_, _| {}).expect("keep"),
        Gallery::NotGallery
    ));
    assert_eq!(counts(&connection).0, 40);

    // A random board seeded over the gallery is no longer the gallery
    let board = TempBoard::new();
    let mut connection = board.migrated();
    seed_gallery(&mut connection, &mut |_, _| {}).expect("seed");
    write_title(&connection, "Mine").expect("title");
    forget_gallery(&connection).expect("forget");
    assert!(matches!(
        keep_gallery_current(&mut connection, &mut |_, _| {}).expect("keep"),
        Gallery::NotGallery
    ));
}

#[test]
fn makes_each_diagram_a_subpage_and_lists_a_lifted_page_after_its_holder() {
    let board = TempBoard::new();
    let mut connection = board.migrated();
    seed_gallery(&mut connection, &mut |_, _| {}).expect("seeded");

    // The pages as the lists show them: by section, then in their order, each with its depth
    let pages: Vec<(String, String, i64)> = connection
        .prepare(
            "SELECT s.name, p.title, p.parent FROM page p JOIN section s ON s.id = p.section
             ORDER BY s.ord, p.ord",
        )
        .expect("prepared")
        .query_map([], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)))
        .expect("read")
        .collect::<Result<_, _>>()
        .expect("rows");
    let titles: Vec<&str> = pages.iter().map(|page| page.1.as_str()).collect();
    let after = |title: &str| titles[titles.iter().position(|&t| t == title).expect(title) + 1];

    assert_eq!(titles[0], DIAGRAMS_TITLE);
    assert_eq!(after(DIAGRAMS_TITLE), "Checkout flow");
    assert_eq!(after("Order service"), "orders table");
    assert_eq!(after("Shop platform"), "API");
    assert_eq!(after("API"), "Pricing");
    assert_eq!(after(POC_TITLE), LOOKS_TITLE);
    assert_eq!(
        pages
            .iter()
            .filter(|page| page.0 == "Diagrams" && page.2 == 1)
            .count(),
        15,
        "a subpage a diagram, and the visual proof of concept"
    );
    assert_eq!(
        pages
            .iter()
            .filter(|page| page.0 == "Notes")
            .map(|page| page.1.as_str())
            .collect::<Vec<_>>(),
        ["Welcome", "Meeting notes", "Sketchbook"]
    );
}
