// The gallery kept current on the development board (src/gallery.rs): a board seeded with the
// gallery keeps its fingerprint and is left as it is while the code draws the same gallery; one
// holding an older gallery (another fingerprint, or none but the gallery's title) is seeded
// again; any other board is never touched. Its notebook: each diagram a subpage of the gallery's
// page, the pages lifted past the depth listed after the page holding their card, and a Notes
// section of its own.

mod common;

use applied_server::diagrams::{DIAGRAMS_TITLE, diagram_board};
use applied_server::gallery::{
    GALLERY_KEY, Gallery, fingerprint, forget_gallery, keep_gallery_current, seed_gallery,
};
use applied_server::seed::generate_bricks;
use applied_server::store::write_title;
use common::{TempBoard, counts};
use rusqlite::Connection;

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

#[test]
fn seeds_an_older_gallery_again() {
    let gallery = diagram_board();
    let count = i64::try_from(gallery.bricks.x.len()).expect("count");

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
    assert_eq!(
        pages
            .iter()
            .filter(|page| page.0 == "Diagrams" && page.2 == 1)
            .count(),
        14,
        "a subpage a diagram"
    );
    assert_eq!(
        pages
            .iter()
            .filter(|page| page.0 == "Notes")
            .map(|page| page.1.as_str())
            .collect::<Vec<_>>(),
        [
            "Welcome",
            "Meeting notes",
            "Sketchbook",
            "Lab notebook",
            "Reading notes"
        ]
    );
}
