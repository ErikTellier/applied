// The gallery kept current on the development board (src/gallery.rs): a board seeded with the
// gallery keeps its fingerprint and is left as it is while the code draws the same gallery; one
// holding an older gallery (another fingerprint, or none but the gallery's title) is seeded
// again; any other board is never touched. Its notebook: each diagram a subpage of the gallery's
// page, the pages lifted past the depth listed after the page holding their card, and a Notes
// section of its own; its Data model a Database page made by edit_database, with no problem.

mod common;

use applied_server::diagram_rules::layout::table_size;
use applied_server::diagram_rules::model::{read_relation, read_table};
use applied_server::diagrams::{DATA_MODEL_INSIDE, DIAGRAMS_TITLE, diagram_board};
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
    // The gallery's bricks as a board seeded afresh holds them: its drawing and the Data model's
    // tables, made once it is seeded
    let fresh = TempBoard::new();
    let mut fresh_connection = fresh.migrated();
    seed_gallery(&mut fresh_connection, &mut |_, _| {}).expect("seed");
    let count = counts(&fresh_connection).0;
    assert!(count > i64::try_from(gallery.bricks.x.len()).expect("count"));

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

#[test]
fn draws_the_data_model_as_a_database_page_with_no_problem() {
    let board = TempBoard::new();
    let mut connection = board.migrated();
    seed_gallery(&mut connection, &mut |_, _| {}).expect("seed");

    let (id, kind, diagram, settings): (i64, String, Option<String>, String) = connection
        .query_row(
            "SELECT id, kind, diagram, settings FROM page WHERE region = ?1",
            [DATA_MODEL_INSIDE],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
        )
        .expect("the Data model's page");
    assert_eq!(
        (kind.as_str(), diagram.as_deref()),
        ("diagram", Some("database"))
    );
    assert_eq!(settings, "{}");

    // Its view Billing (docs/specs/database-model-pages.md): under it, its 4 tables the main
    // page's, their 3 relations drawn, with no problem
    let (view, view_region, parent): (i64, i64, i64) = connection
        .query_row(
            "SELECT id, region, parent FROM page WHERE title = 'Billing'",
            [],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
        )
        .expect("the Billing view");
    assert_eq!(parent, id);
    let in_region = |region: u32| {
        let area = applied_server::agents::Region::of(region);
        format!(
            "x >= {} AND x < {} AND y >= {} AND y < {}",
            area.min.0, area.max.0, area.min.1, area.max.1
        )
    };
    let on_view = in_region(view_region as u32);
    let view_tables: i64 = connection
        .query_row(
            &format!("SELECT count(*) FROM brick WHERE role = 1 AND {on_view}"),
            [],
            |row| row.get(0),
        )
        .expect("count");
    assert_eq!(view_tables, 4);
    let view_relations: i64 = connection
        .query_row(
            &format!(
                "SELECT count(*) FROM arrow WHERE role = 4 AND {}",
                on_view.replace("x ", "start_x ").replace("y ", "start_y ")
            ),
            [],
            |row| row.get(0),
        )
        .expect("count");
    assert_eq!(view_relations, 3);
    // Design hints aside (docs/specs/database-design-checks.md, acceptance criterion 1)
    let view_problems: Vec<_> = applied_server::diagram_rules::problems_of_page(&connection, view)
        .expect("checked")
        .unwrap_or_default()
        .into_iter()
        .filter(|problem| problem.severity != applied_server::diagram_rules::Severity::Hint)
        .collect();
    assert!(view_problems.is_empty(), "{view_problems:?}");

    // Its 9 tables and 2 enums, its group, its 10 relations; no agent step left by the seed
    let main_area = in_region(DATA_MODEL_INSIDE);
    let main_arrows = main_area
        .replace("x ", "start_x ")
        .replace("y ", "start_y ");
    let count = |sql: &str| -> i64 {
        let sql = if sql.contains("agent_step") {
            sql.to_owned()
        } else if sql.contains("FROM arrow") {
            format!("{sql} AND {main_arrows}")
        } else {
            format!("{sql} AND {main_area}")
        };
        connection
            .query_row(&sql, [], |row| row.get(0))
            .expect("count")
    };
    assert_eq!(count("SELECT count(*) FROM brick WHERE role = 1"), 9);
    assert_eq!(count("SELECT count(*) FROM brick WHERE role = 6"), 2);
    // Its two views and their four read links (docs/specs/database-schemas-views.md)
    assert_eq!(count("SELECT count(*) FROM brick WHERE role = 8"), 2);
    assert_eq!(count("SELECT count(*) FROM arrow WHERE role = 9"), 4);
    assert_eq!(count("SELECT count(*) FROM brick WHERE role = 5"), 1);
    assert_eq!(count("SELECT count(*) FROM arrow WHERE role = 4"), 10);
    // Its sequence and its trigger function (docs/specs/database-routines.md)
    assert_eq!(count("SELECT count(*) FROM brick WHERE role = 10"), 1);
    assert_eq!(count("SELECT count(*) FROM brick WHERE role = 11"), 1);
    assert_eq!(count("SELECT count(*) FROM agent_step"), 0);

    // Every table is one brick whose text is its definition (docs/specs/database-editor.md): its
    // icon, its columns with their modifiers, and the size its definition gives; no row brick
    let tables: Vec<(String, f64, f64)> = connection
        .prepare(&format!(
            "SELECT text, width, height FROM brick WHERE role = 1 AND {} ORDER BY id",
            in_region(DATA_MODEL_INSIDE)
        ))
        .expect("tables")
        .query_map([], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)))
        .expect("tables")
        .collect::<Result<_, _>>()
        .expect("tables");
    let mut icons = Vec::new();
    let mut not_null = 0;

    for (text, width, height) in &tables {
        let table = read_table(text).expect("a definition");
        assert_eq!((*width, *height), table_size(&table), "{}", table.name);
        assert!(*width >= 280.0);
        icons.push(table.icon.clone().unwrap_or_default());
        not_null += table
            .columns
            .iter()
            .filter(|column| column.not_null && !column.pk)
            .count();
    }

    assert_eq!(
        icons,
        [
            "user",
            "shopping-cart",
            "list",
            "map-pin",
            "credit-card",
            "box",
            "box",
            "tag",
            "list"
        ]
    );
    assert_eq!(not_null, 27);
    assert_eq!(
        count("SELECT count(*) FROM brick WHERE role IN (2, 3, 7)"),
        0
    );
    // Each relation names its two columns in its text
    let texts: Vec<String> = connection
        .prepare("SELECT text FROM arrow WHERE role = 4")
        .expect("relations")
        .query_map([], |row| row.get(0))
        .expect("relations")
        .collect::<Result<_, _>>()
        .expect("relations");
    assert!(texts.iter().all(|text| {
        let relation = read_relation(text);
        relation.from > 0 && relation.to > 0
    }));

    // No error nor warning; design hints are advice (docs/specs/database-design-checks.md,
    // acceptance criterion 1)
    let problems: Vec<_> = applied_server::diagram_rules::problems_of_page(&connection, id)
        .expect("checked")
        .unwrap_or_default()
        .into_iter()
        .filter(|problem| problem.severity != applied_server::diagram_rules::Severity::Hint)
        .collect();
    assert!(
        problems.is_empty(),
        "{:?}",
        problems
            .iter()
            .map(|problem| &problem.message)
            .collect::<Vec<_>>()
    );
}
