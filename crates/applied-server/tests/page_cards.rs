// Page cards (docs/specs/page-cards-tile.md): a card is a brick of its own. The frames bound to a
// page before it (a frame with an inside) become cards when the server starts, a white one in its
// page's folder colour; a plain frame stays a frame, and a second start changes nothing.

use crate::common;

use applied_contracts::brick::{Brick, Bricks, SHAPE_CARD, SHAPE_FRAME};
use common::{TempBoard, read_all_bricks, serve};

#[test]
fn makes_the_frames_bound_to_a_page_cards_in_their_folders_colour() {
    let frame = |x: f64, fill: u8| Brick {
        x,
        y: 0.0,
        width: 320.0,
        height: 200.0,
        fill,
        shape: SHAPE_FRAME,
        text: "Plans".into(),
        text_size: 1,
        ..Brick::default()
    };
    let mut bricks = Bricks::default();
    // A white card of a page in an Amber folder, a Green card of a page in no folder known, and a
    // plain frame
    bricks.push(&frame(0.0, 0));
    bricks.push(&frame(400.0, 3));
    bricks.push(&frame(800.0, 0));
    let board = TempBoard::seeded(&bricks, &[]);
    {
        // Bound to their pages as the frames of before were, which no chunk can hold any more
        let connection = board.migrated();
        connection
            .execute("UPDATE brick SET inside = id WHERE id <= 2", [])
            .unwrap();
        connection
            .execute(
                "INSERT INTO section (name, colour, ord) VALUES ('Plans', 4, 1)",
                [],
            )
            .unwrap();
        let section = connection.last_insert_rowid();
        connection
            .execute(
                "INSERT INTO page (section, ord, title, region) VALUES (?1, 0, 'Plans', 1)",
                [section],
            )
            .unwrap();
    }

    serve(&board, async |_app| {});
    let after = read_all_bricks(&board.connect());
    assert_eq!(after.shape, vec![SHAPE_CARD, SHAPE_CARD, SHAPE_FRAME]);
    assert_eq!(after.fill, vec![4, 3, 0]);
    assert_eq!(after.inside, vec![1, 2, 0]);

    // A second start: the cards stay as they are
    serve(&board, async |_app| {});
    let again = read_all_bricks(&board.connect());
    assert_eq!(again.shape, after.shape);
    assert_eq!(again.fill, after.fill);
}
