// The gallery (src/gallery.rs, docs/specs/gallery.md), seeded on boards of the tests' own. Kept
// current: a board holding an older one (another fingerprint, or none but its old title) is seeded
// again, any other is never touched. Complete: whatever the agents' tools know, a shape, an arrow
// head, an effect, a layout, a transition of Play, a font, is on one of its check sheets, so that a
// feature added later cannot be forgotten; and every function the formulas know is calculated on one of its
// pages. Sound: no text cut by its box, no fault but those shown
// on purpose, every page reached from Welcome by cards, nothing shown twice. The gallery is seeded
// once per run and each test reads a copy, but where seeding again is what is checked.

use crate::common;

use std::collections::{HashMap, HashSet};
use std::sync::LazyLock;

use applied_contracts::brick::{FONT_FAMILIES, SHAPE_ICON, text_size_code};
use applied_formulas::parse::Func;
use applied_server::agents::board::{
    BOX_SHAPES, HEAD_NAMES, LAYOUT_NAMES, ROUTE_NAMES, read_whiteboard,
};
use applied_server::agents::database::read_database_tool;
use applied_server::agents::effects::EFFECT_NAMES;
use applied_server::agents::looks::GRADIENT_NAMES;
use applied_server::agents::visual::LINE_STYLES;
use applied_server::changes::read_brick;
use applied_server::gallery::{
    GALLERY_KEY, GALLERY_TITLE, Gallery, SHEETS_FOLDER, fingerprint, forget_gallery,
    keep_gallery_current, seed_gallery,
};
use applied_server::lettering::{Lettered, TextFont, layout_rich, layout_text};
use applied_server::play::{ACTIONS, EVENTS, TRANSITIONS, read_play};
use applied_server::seed::generate_bricks;
use applied_server::store::write_title;
use applied_server::variables::lines_json;
use common::{TempBoard, counts, file_bytes};
use rusqlite::Connection;
use serde_json::{Value, json};

// The file of a board seeded with the gallery by `seed_gallery`, once per run: a seed takes over a
// second, and six tests read one
static SEEDED: LazyLock<Vec<u8>> = LazyLock::new(|| {
    let board = TempBoard::new();
    let mut connection = board.migrated();
    seed_gallery(&mut connection, &mut |_, _| {}).expect("seeded");

    file_bytes(&board, connection)
});

// A board of the test's own holding the gallery as `seed_gallery` makes it
pub(crate) fn seeded() -> TempBoard {
    TempBoard::copy_of(&SEEDED)
}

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
fn leaves_the_latest_gallery_as_it_is_with_the_edits_made_on_it() {
    let board = seeded();
    let mut connection = board.migrated();
    assert_eq!(kept(&connection), Some(fingerprint()));
    assert_eq!(title(&connection), GALLERY_TITLE);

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
    // What a new board seeded with the gallery holds, and nothing left of the older one: its
    // variables, its links and the screen its Play started from were other bricks' and colours'
    let held = |connection: &Connection| -> Vec<i64> {
        [
            "brick",
            "variable",
            "colour",
            "brick_link",
            "brick_action",
            "play_start",
            "prefab",
            "prefab_original",
            "prefab_part",
        ]
        .iter()
        .map(|table| {
            connection
                .query_row(&format!("SELECT count(*) FROM {table}"), [], |row| {
                    row.get(0)
                })
                .expect("counted")
        })
        .collect()
    };
    let fresh = seeded();
    let fresh = held(&fresh.migrated());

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
    assert_eq!(held(&connection), fresh);
    assert_eq!(kept(&connection), Some(fingerprint()));

    // The gallery over an older one that had its variables, prefabs and links too
    connection
        .execute("UPDATE meta SET value = 42 WHERE key = ?1", [GALLERY_KEY])
        .expect("meta");
    assert!(matches!(
        keep_gallery_current(&mut connection, &mut |_, _| {}).expect("keep"),
        Gallery::Refreshed(_)
    ));
    assert_eq!(held(&connection), fresh);

    // Seeded before the fingerprint was kept: the gallery's title alone
    let board = TempBoard::seeded(&generate_bricks(40, 1), &[]);
    let mut connection = board.migrated();
    write_title(&connection, "Diagram gallery").expect("title");
    assert!(matches!(
        keep_gallery_current(&mut connection, &mut |_, _| {}).expect("keep"),
        Gallery::Refreshed(_)
    ));
    assert_eq!(held(&connection), fresh);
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
    let board = seeded();
    let mut connection = board.migrated();
    write_title(&connection, "Mine").expect("title");
    forget_gallery(&connection).expect("forget");
    assert!(matches!(
        keep_gallery_current(&mut connection, &mut |_, _| {}).expect("keep"),
        Gallery::NotGallery
    ));
}

// A board holding the gallery opened, with a view of which page each brick is on
fn gallery_on(board: &TempBoard) -> Connection {
    let connection = board.migrated();
    connection
        .execute_batch(
            "CREATE TEMP VIEW on_page AS SELECT b.*, p.id AS page FROM (SELECT *, (CASE WHEN x < 1073741824.0 OR y < 1073741824.0 THEN 0
        ELSE CAST((y - 1073741824.0) / 1048576.0 AS INTEGER) * 1024
           + CAST((x - 1073741824.0) / 1048576.0 AS INTEGER) + 1 END) AS region
             FROM brick) b JOIN page p ON p.region = b.region",
        )
        .expect("a view");
    connection
}

// A page of the notebook: its id, its title, its folder and its kind (0, a whiteboard)
struct Page {
    id: i64,
    title: String,
    folder: String,
    kind: i64,
}

fn pages(connection: &Connection) -> Vec<Page> {
    connection
        .prepare(
            "SELECT p.id, p.title, s.name, p.kind FROM page p JOIN section s ON s.id = p.section
             ORDER BY s.ord, p.ord",
        )
        .expect("prepared")
        .query_map([], |row| {
            Ok(Page {
                id: row.get(0)?,
                title: row.get(1)?,
                folder: row.get(2)?,
                kind: row.get(3)?,
            })
        })
        .expect("read")
        .collect::<Result<_, _>>()
        .expect("rows")
}

// All a whiteboard holds, as the agents read it: its page, then its bricks and its arrows
fn drawn(connection: &Connection, page: i64) -> (Value, Vec<Value>) {
    let mut all = Vec::new();
    let mut offset = json!(0);

    loop {
        let read = read_whiteboard(
            connection,
            &json!({ "page": page, "offset": offset, "open": true }),
        )
        .unwrap_or_else(|error| panic!("{}", error.0));

        for part in ["bricks", "arrows"] {
            all.extend(read[part].as_array().into_iter().flatten().cloned());
        }

        if read["nextOffset"].is_null() {
            return (read["page"].clone(), all);
        }

        offset = read["nextOffset"].clone();
    }
}

fn count(connection: &Connection, sql: &str) -> i64 {
    connection
        .query_row(sql, [], |row| row.get(0))
        .expect("counted")
}

#[test]
fn shows_on_its_sheets_all_that_the_agents_tools_know() {
    let board = seeded();
    let connection = gallery_on(&board);
    let sheets: Vec<Page> = pages(&connection)
        .into_iter()
        .filter(|page| page.folder == SHEETS_FOLDER)
        .collect();
    let shown: String = sheets
        .iter()
        .filter(|page| page.kind == 0)
        .map(|page| {
            let (style, all) = drawn(&connection, page.id);
            format!("{style}{}", Value::Array(all))
        })
        .collect();

    // What each list names, where it is read; the first of each, the default, is left out of a reading
    let lists: [(&[&str], &[&str]); 8] = [
        (&BOX_SHAPES[1..], &["shape"]),
        (&HEAD_NAMES[2..], &["endHead", "startHead"]),
        (&ROUTE_NAMES[1..], &["route"]),
        (&LAYOUT_NAMES[1..], &["mode"]),
        (&EFFECT_NAMES, &["kind"]),
        (&LINE_STYLES[1..], &["style"]),
        (&GRADIENT_NAMES, &["gradient"]),
        (&FONT_FAMILIES[1..], &["family"]),
    ];

    for (names, fields) in lists {
        for name in names {
            assert!(
                fields
                    .iter()
                    .any(|field| shown.contains(&format!("\"{field}\":\"{name}\""))),
                "{name}: on no check sheet"
            );
        }
    }

    let on_sheets = format!(
        "JOIN on_page b ON b.id = a.brick JOIN page p ON p.id = b.page
         JOIN section s ON s.id = p.section WHERE s.name = '{SHEETS_FOLDER}'"
    );
    for (event, name) in EVENTS.iter().enumerate() {
        let sql = format!("SELECT count(*) FROM brick_action a {on_sheets} AND a.event = {event}");
        assert!(count(&connection, &sql) > 0, "{name}: on no check sheet");
    }
    for (column, names) in [("action", &ACTIONS), ("transition", &TRANSITIONS)] {
        for name in names {
            let sql = format!(
                "SELECT count(*) FROM brick_action a {on_sheets} AND a.{column} = '{name}'"
            );
            assert!(count(&connection, &sql) > 0, "{name}: on no check sheet");
        }
    }
}

#[test]
fn calculates_with_every_function_the_formulas_know() {
    let board = seeded();
    let connection = board.migrated();
    // As they are stored: a function under its one name, whatever word it was typed with
    let formulas: Vec<String> = connection
        .prepare("SELECT formula FROM variable WHERE formula IS NOT NULL AND written = 0")
        .expect("prepared")
        .query_map([], |row| row.get(0))
        .expect("read")
        .collect::<Result<_, _>>()
        .expect("rows");
    // "sin(" is not in "asin("
    let calls = |formula: &str, name: &str| {
        formula.match_indices(&format!("{name}(")).any(|(at, _)| {
            !formula[..at]
                .chars()
                .next_back()
                .is_some_and(|before| before.is_alphanumeric())
        })
    };
    let missing: Vec<&str> = Func::names()
        .filter(|name| !formulas.iter().any(|formula| calls(formula, name)))
        .collect();
    assert!(
        missing.is_empty(),
        "on no page of the example: {missing:?} (docs/specs/gallery.md, 26)"
    );
}

// A text's lines as its box shows them, the last ending in "…" when some do not fit
fn shown_lines(connection: &Connection, id: i64) -> Option<Vec<String>> {
    let brick = read_brick(connection, id)
        .expect("read")
        .filter(|brick| brick.shape != SHAPE_ICON)?;
    let text = Lettered {
        text: &brick.text,
        size: text_size_code(brick.text_size, brick.text_px),
        shape: brick.shape,
        look: brick.look.unwrap_or(0),
        rich: brick.rich == Some(true),
        font: TextFont::of(brick.font, brick.line_height, &brick.style_more),
    };

    if text.rich {
        let layout = layout_rich(
            text.text,
            text.size,
            brick.width,
            brick.height,
            text.shape,
            brick.align,
            text.font,
        )?;
        return Some(layout.rows.iter().map(|row| row.text.clone()).collect());
    }

    Some(
        layout_text(
            text.text,
            text.size,
            brick.width,
            brick.height,
            text.shape,
            brick.align,
            text.font,
        )?
        .lines,
    )
}

// The texts cut to show how a text is cut (the sheet Texts)
const CUT_ON_PURPOSE: &str = "Texts";

#[test]
fn cuts_no_text_and_shows_no_fault_but_on_purpose() {
    let board = seeded();
    let connection = gallery_on(&board);
    let pages = pages(&connection);
    let title = |id: i64| {
        pages
            .iter()
            .find(|page| page.id == id)
            .map_or("", |page| page.title.as_str())
    };
    let texts: Vec<(i64, i64, String)> = connection
        .prepare("SELECT id, page, text FROM on_page WHERE text != ''")
        .expect("prepared")
        .query_map([], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)))
        .expect("read")
        .collect::<Result<_, _>>()
        .expect("rows");
    let cut: Vec<String> = texts
        .iter()
        .filter(|(_, page, text)| title(*page) != CUT_ON_PURPOSE && !text.ends_with('…'))
        .filter(|(id, _, _)| {
            shown_lines(&connection, *id)
                .is_some_and(|lines| lines.last().is_none_or(|line| line.ends_with('…')))
        })
        .map(|(_, page, text)| format!("{}: {text}", title(*page)))
        .collect();
    assert!(cut.is_empty(), "cut by their box:\n{}", cut.join("\n"));

    let lines = lines_json(&connection).expect("lines");
    let faults: HashSet<String> = lines["variables"]
        .as_array()
        .expect("variables")
        .iter()
        .filter(|line| !line["result"]["error"].is_null())
        .map(|line| {
            let name = line["name"].as_str().unwrap_or("");
            format!("{}/{name}", title(line["home"].as_i64().unwrap_or(0)))
        })
        .collect();
    let meant = [
        "Formulas on a page/Faults, in words/Units apart",
        "Formulas on a page/Faults, in words/By zero",
        "Formulas on a page/Faults, in words/Follows a fault",
        // A box of a formula just typed, whose letters are to be filled
        "Formulas on a whiteboard/mass",
        "Formulas on a whiteboard/E",
    ];
    assert_eq!(faults, meant.map(str::to_owned).into());
    assert!(
        lines["arrows"]
            .as_array()
            .expect("arrows")
            .iter()
            .all(|arrow| arrow["result"]["error"].is_null())
    );
    assert!(
        read_play(&connection).expect("play")["links"]
            .as_array()
            .expect("links")
            .iter()
            .all(|link| link["broken"] != json!(true))
    );
    // Drawn as if it had always been there: no agent's step for the person to undo
    assert_eq!(count(&connection, "SELECT count(*) FROM agent_step"), 0);
}

#[test]
fn shows_the_drone_s_data_as_a_database_with_all_a_page_of_it_holds() {
    let board = seeded();
    let connection = gallery_on(&board);
    let read = |title: &str| {
        let pages = pages(&connection);
        let page = pages.iter().find(|page| page.title == title);
        let page = page.expect("the page").id;
        read_database_tool(&connection, &json!({ "page": page }))
            .unwrap_or_else(|error| panic!("{}", error.0))
    };
    let count = |read: &Value| ["groups", "tables"].map(|what| read[what].as_array().map(Vec::len));
    let (own, workshop) = (read("Its data"), read("The workshop's data"));
    assert_eq!(count(&own), [Some(3), Some(9)]);
    assert_eq!(count(&workshop), [Some(2), Some(5)]);
    let shown = own.to_string();

    for said in [
        "\"state\":\"planned\"",
        "\"state\":\"remove\"",
        "\"enforced\":false",
        "\"descending\":true",
    ] {
        assert!(shown.contains(said), "nothing of it {said}");
    }

    // One database a page: what one knows of the other is an ordinary column, never a relation
    assert!(!workshop.to_string().contains("\"enforced\":false"));

    // What a page says the database does and who may touch it, on the workshop's (docs/specs/database-behaviour.md)
    let named = |what: &str| {
        let list = workshop[what].as_array().expect("a list").iter();
        list.filter_map(|one| one["name"].as_str())
            .collect::<Vec<_>>()
    };
    assert_eq!(named("views"), ["open_orders", "late_orders", "to_buy"]);
    assert_eq!(named("roles"), ["mechanic", "storekeeper", "office"]);
    assert_eq!(named("functions").len(), 5);
    assert_eq!(workshop["extensions"], json!(["citext", "pg_trgm"]));
    let shown = workshop.to_string();

    for said in [
        "\"keyOrder\":[\"part_no\",\"order_id\"]",
        "\"name\":\"order_parts_spare_fkey\"",
        "\"function\":\"refuse_deletion\"",
        "\"update(due_on)\"",
        "\"revoked\":[\"delete\"]",
        "\"filtered\":true",
        "\"state\":\"planned\"",
    ] {
        assert!(shown.contains(said), "nothing of it {said}");
    }

    // Each page says what every table is for, and each type is with the tables of its group. No page has a
    // slip but one on purpose, listed under To check: of the three tables with a site, one is not filtered
    assert_eq!(own["marks"], json!([]));
    assert_eq!(
        workshop["marks"].as_array().map(Vec::len),
        Some(1),
        "{}",
        workshop["marks"]
    );
    assert!(workshop["marks"][0].to_string().contains("machines"));

    for page in [own, workshop] {
        for one in ["enums", "types"]
            .iter()
            .flat_map(|what| page[*what].as_array().expect("types"))
        {
            assert!(one["group"].is_string(), "{one}");
        }
    }
}

#[test]
fn goes_from_welcome_to_every_page_by_cards_and_shows_nothing_twice() {
    let board = seeded();
    let connection = gallery_on(&board);
    let pages = pages(&connection);
    assert_eq!(pages[0].title, "Welcome");

    let mut reached = HashSet::from([pages[0].id]);
    let mut open = vec![pages[0].id];
    while let Some(page) = open.pop() {
        let held: Vec<i64> = connection
            .prepare_cached(
                "SELECT p.id FROM on_page b JOIN page p ON p.region = b.inside
                 WHERE b.page = ?1 AND b.inside != 0",
            )
            .expect("prepared")
            .query_map([page], |row| row.get(0))
            .expect("read")
            .collect::<Result<_, _>>()
            .expect("rows");
        open.extend(held.into_iter().filter(|&to| reached.insert(to)));
    }
    let apart: Vec<&str> = pages
        .iter()
        .filter(|page| !reached.contains(&page.id))
        .map(|page| page.title.as_str())
        .collect();
    assert!(apart.is_empty(), "no card leads to {apart:?}");

    // A sentence is written once in the whole file, but in the app, drawn by day and by night
    let mut written: HashMap<String, i64> = HashMap::new();
    let mut twice = Vec::new();
    for page in pages
        .iter()
        .filter(|page| page.kind == 0 && page.title != "The control app, at night")
    {
        let texts: HashSet<String> = connection
            .prepare_cached("SELECT text FROM on_page WHERE page = ?1 AND length(text) > 40")
            .expect("prepared")
            .query_map([page.id], |row| row.get(0))
            .expect("read")
            .collect::<Result<_, _>>()
            .expect("rows");
        for text in texts {
            if let Some(other) = written.insert(text.clone(), page.id) {
                twice.push(format!("{other} and {}: {text}", page.id));
            }
        }
    }
    assert!(twice.is_empty(), "written twice:\n{}", twice.join("\n"));
}
