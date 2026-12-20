// The gallery kept current on the development board (src/gallery.rs): a board seeded with the
// gallery keeps its fingerprint and is left as it is while the code draws the same gallery; one
// holding an older gallery (another fingerprint, or none but the gallery's title) is seeded
// again; any other board is never touched. Its notebook: each diagram a subpage of the gallery's
// page, the pages lifted past the depth listed after the page holding their card, and a Notes
// section of its own. Its product, "Northbound" (docs/specs/variables-and-prefabs.md, acceptance
// criterion 5): made of variables and prefabs, a Dark page, and phones linked from the first
// screen to the last. And its "Features" folder, with what no other page of it shows.

mod common;

use applied_server::agents::board::{BOX_SHAPES, read_whiteboard};
use applied_server::agents::effects::EFFECT_NAMES;
use applied_server::agents::visual::LINE_STYLES;
use applied_server::diagrams::{DIAGRAMS_TITLE, diagram_board};
use applied_server::gallery::{
    DARK_TITLE, GALLERY_KEY, Gallery, LOOKS_TITLE, POC_TITLE, fingerprint, forget_gallery,
    keep_gallery_current, seed_gallery,
};
use applied_server::play::{ACTIONS, TRANSITIONS, read_play};
use applied_server::seed::generate_bricks;
use applied_server::store::write_title;
use applied_server::variables::{lines_json, read_variables, variables_json};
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

// How many objects the visual proofs of concept draw, a copy being one: the product's, its Dark
// page's, and the looks'
const POC_OBJECTS: usize = 656;
const DARK_OBJECTS: usize = 212;
const LOOKS_OBJECTS: usize = 92;

const PHONES: [&str; 5] = [
    "Discover",
    "Journey",
    "Dates",
    "Boarding pass",
    "On the way",
];

// The bricks of a seeded page, with its background; each brick but its screens, named in `screens`, lies
// in the frame that holds it, or past the bottom of one that scrolls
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
                (at == "y" && frame["scroll"] == json!("vertical"))
                    || side(brick, at) + side(brick, size)
                        <= side(frame, at) + side(frame, size) + 0.1,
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
    let others = [
        "Website",
        "Operations",
        "Components",
        "From the idea to the letter home",
        "Prefabs",
    ];
    let (background, bricks) =
        visual_page(&connection, POC_TITLE, &[&others[..], &PHONES].concat());
    assert_eq!(background, json!("#E9E5DE"));
    assert_eq!(bricks.len(), POC_OBJECTS);

    let (background, bricks) = visual_page(&connection, DARK_TITLE, &PHONES);
    assert_eq!(background, json!("#060B12"));
    assert_eq!(bricks.len(), DARK_OBJECTS);

    let (background, bricks) =
        visual_page(&connection, LOOKS_TITLE, &["Dashboard", "Sign in", "Looks"]);
    assert_eq!(background, json!("#EEF1F6"));
    assert_eq!(bricks.len(), LOOKS_OBJECTS);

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
    let fresh = TempBoard::new();
    let mut fresh = fresh.migrated();
    seed_gallery(&mut fresh, &mut |_, _| {}).expect("seeded");
    let fresh = held(&fresh);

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
    assert_eq!(kept(&connection), Some(fingerprint(&gallery)));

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
    write_title(&connection, DIAGRAMS_TITLE).expect("title");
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
    // The product's variables are a page of their own, under it (docs/specs/variables-pages.md)
    assert_eq!(after(POC_TITLE), "Design tokens");
    assert_eq!(after("Design tokens"), DARK_TITLE);
    assert_eq!(after(DARK_TITLE), LOOKS_TITLE);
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

// The links of Play on a page, as GET /v1/play gives them: the link, the screen its object is on,
// and the screen it goes to, both by title
fn links_on(connection: &Connection, title: &str) -> Vec<(serde_json::Value, String, String)> {
    let play = read_play(connection).expect("play");
    let page = page_of(connection, title);
    let text = |id: i64| -> String {
        connection
            .query_row("SELECT text FROM brick WHERE id = ?1", [id], |row| {
                row.get(0)
            })
            .expect("a brick")
    };
    let screen = |brick: i64| -> i64 {
        connection
            .query_row(
                "WITH RECURSIVE up(id, parent) AS (
                   SELECT id, parent FROM brick WHERE id = ?1
                   UNION ALL SELECT b.id, b.parent FROM brick b JOIN up ON b.id = up.parent)
                 SELECT id FROM up WHERE parent IS NULL",
                [brick],
                |row| row.get(0),
            )
            .expect("its screen")
    };

    play["links"]
        .as_array()
        .expect("links")
        .iter()
        .filter(|link| link["page"] == json!(page))
        .map(|link| {
            let from = text(screen(link["brick"].as_i64().expect("a brick")));
            let to = link["target"].as_i64().map_or(String::new(), text);
            (link.clone(), from, to)
        })
        .collect()
}

fn page_of(connection: &Connection, title: &str) -> i64 {
    connection
        .query_row("SELECT id FROM page WHERE title = ?1", [title], |row| {
            row.get(0)
        })
        .expect("its page")
}

// Acceptance criterion 5 of docs/specs/variables-and-prefabs.md
#[test]
fn makes_the_product_of_variables_and_prefabs_with_a_dark_page() {
    let board = TempBoard::new();
    let mut connection = board.migrated();
    seed_gallery(&mut connection, &mut |_, _| {}).expect("seeded");
    let count = |sql: &str| -> i64 {
        connection
            .query_row(sql, [], |row| row.get(0))
            .expect("counted")
    };

    // The brand's colours with their dark values, and numbers and text styles the objects follow
    let variables = read_variables(&connection).expect("variables");
    for name in ["Brand/Main", "Text/Main", "Surface/Page", "Surface/Card"] {
        assert!(
            variables
                .iter()
                .any(|one| one.name == name && one.page.is_none() && one.dark.is_some()),
            "{name}"
        );
    }
    let button = variables
        .iter()
        .find(|one| one.name == "Type/Button")
        .expect("a text style");
    assert_eq!(
        button.json()["value"],
        json!({ "font": 8, "size": 16.0, "lineHeight": 0 }),
        "semibold"
    );
    assert!(count("SELECT count(*) FROM brick_link") > 100);

    // A button with its kinds and states, and copies of each prefab placed
    let originals = count(
        "SELECT count(*) FROM prefab_original o JOIN prefab p ON p.id = o.prefab
         WHERE p.name = 'Button'",
    );
    assert_eq!(originals, 5);
    for prefab in ["Button", "Icon button", "Tab bar", "Chip", "Place row"] {
        let (_, bricks) = visual_page(&connection, DARK_TITLE, &PHONES);
        assert!(
            bricks
                .iter()
                .any(|brick| brick["copy"]["prefab"] == json!(prefab)),
            "{prefab} placed on the dark page"
        );
    }

    let dark: Vec<String> = connection
        .prepare("SELECT title FROM page WHERE dark = 1")
        .expect("prepared")
        .query_map([], |row| row.get(0))
        .expect("read")
        .collect::<Result<_, _>>()
        .expect("rows");
    assert_eq!(dark, [DARK_TITLE]);
}

#[test]
fn links_the_phones_from_the_first_screen_to_the_last_and_back() {
    let board = TempBoard::new();
    let mut connection = board.migrated();
    seed_gallery(&mut connection, &mut |_, _| {}).expect("seeded");

    for title in [POC_TITLE, DARK_TITLE] {
        let links = links_on(&connection, title);
        let goes = |from: &str, to: &str| {
            links
                .iter()
                .any(|(link, a, b)| link["event"] == json!("press") && a == from && b == to)
        };

        for pair in PHONES.windows(2) {
            assert!(
                goes(pair[0], pair[1]),
                "{title}: {} to {}",
                pair[0],
                pair[1]
            );
        }
        assert!(goes("On the way", "Discover"), "{title}: around again");

        for screen in ["Journey", "Dates"] {
            assert!(
                links
                    .iter()
                    .any(|(link, from, _)| link["action"] == json!("back") && from == screen),
                "{title}: a way back from {screen}"
            );
        }
        assert!(
            links
                .iter()
                .all(|(link, _, _)| link["broken"] != json!(true))
        );

        // Play starts from the first phone
        let start = read_play(&connection).expect("play")["starts"]
            [page_of(&connection, title).to_string()]
        .as_i64()
        .expect("a start");
        let text: String = connection
            .query_row("SELECT text FROM brick WHERE id = ?1", [start], |row| {
                row.get(0)
            })
            .expect("a screen");
        assert_eq!(text, PHONES[0]);
    }
}

// The folder of the features no other page shows (src/gallery_features.rs): each shape, line style,
// effect and action of Play is there once at least, and its calculations give what they should
#[test]
fn shows_every_feature_in_a_folder_of_its_own() {
    let board = TempBoard::new();
    let mut connection = board.migrated();
    seed_gallery(&mut connection, &mut |_, _| {}).expect("seeded");
    let read = |title: &str| {
        read_whiteboard(
            &connection,
            &json!({ "page": page_of(&connection, title), "open": true }),
        )
        .unwrap_or_else(|error| panic!("{}", error.0))
    };

    let settings = read("Every setting");
    let drawn = settings.to_string();
    for shape in BOX_SHAPES {
        // A rectangle's name is left out, as the default
        assert!(
            shape == "rectangle" || drawn.contains(&format!("\"shape\":\"{shape}\"")),
            "{shape}"
        );
    }
    for style in LINE_STYLES {
        assert!(drawn.contains(&format!("\"style\":\"{style}\"")), "{style}");
    }
    for effect in EFFECT_NAMES {
        assert!(
            drawn.contains(&format!("\"kind\":\"{effect}\"")),
            "{effect}"
        );
    }
    assert!(drawn.contains("\"hidden\":true"));

    let count = |sql: &str| -> i64 {
        connection
            .query_row(sql, [], |row| row.get(0))
            .expect("counted")
    };
    for action in ACTIONS {
        assert!(
            count(&format!(
                "SELECT count(*) FROM brick_action WHERE action = '{action}'"
            )) > 0,
            "{action}"
        );
    }
    for transition in TRANSITIONS {
        assert!(
            count(&format!(
                "SELECT count(*) FROM brick_action WHERE transition = '{transition}'"
            )) > 0,
            "{transition}"
        );
    }
    assert!(count("SELECT count(*) FROM brick_action WHERE event = 1") > 0);
    assert_eq!(count("SELECT count(*) FROM page_guide"), 4);
    assert_eq!(count("SELECT count(*) FROM remark"), 4);

    // The card's numbers are calculated from one unit, and reach its bricks
    for field in [
        "corners",
        "borderWidth",
        "gap",
        "padding",
        "height",
        "textSize",
    ] {
        assert!(
            count(&format!(
                "SELECT count(*) FROM brick_link l JOIN variable v ON v.id = l.variable
                 WHERE l.field = '{field}' AND v.formula IS NOT NULL"
            )) > 0,
            "{field}"
        );
    }

    let lines = variables_json(&connection).expect("lines").to_string();
    for result in [
        "495 Ω",
        "1.592 kHz",
        "36.85 MPa",
        "540 /min",
        "25 px",
        "True, 50 of 50",
        "False from n = 40",
        "V and Ω cannot be subtracted",
    ] {
        assert!(lines.contains(result), "{result}");
    }

    // The formulas among the words of a text: two calculated from a box, two only written
    assert_eq!(count("SELECT count(*) FROM text_formula WHERE held = 1"), 4);
    let sentence: String = connection
        .query_row(
            "SELECT text FROM brick WHERE text LIKE 'The water runs%'",
            [],
            |row| row.get(0),
        )
        .expect("the sentence");
    let sentence = applied_contracts::rich_text::without_runs(&sentence).into_owned();
    assert_eq!(
        sentence,
        "The water runs at v = Q / A = 2.8 in this channel: in an hour, 80641 of it goes by."
    );

    // The factory: its copies of one calculation, each arrow with what it carries; a page with its
    // cases, and values that are never exact
    let all = lines_json(&connection).expect("lines");
    let gives = |name: &str| {
        all["variables"]
            .as_array()
            .expect("variables")
            .iter()
            .find(|line| line["name"] == name)
            .unwrap_or_else(|| panic!("no line {name}"))["result"]["text"]
            .clone()
    };
    assert_eq!(gives("Cables/machines"), "3");
    assert_eq!(gives("Circuits/machines"), "2");
    assert_eq!(gives("Heater/Under a quarter watt"), "False at worst");
    let carried: Vec<&serde_json::Value> = all["arrows"]
        .as_array()
        .expect("arrows")
        .iter()
        .map(|arrow| &arrow["result"]["text"])
        .collect();
    assert_eq!(carried, ["180 /min", "540 /min", "180 /min", "270 /min"]);
    assert_eq!(all["cases"].as_array().expect("cases").len(), 3);
}
