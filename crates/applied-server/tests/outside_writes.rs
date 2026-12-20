// The board written from outside while the server runs (`applied-server seed`, the gallery seeded
// again by the dev server): no route tells the baker, yet what was written is baked all the same,
// as it would be at the server's next start. The gallery's pages are drawn by the agents' tools
// after its bake, so a reseed leaves changes in the log: here a seed, then a batch, written by
// another connection as another process writes them.

use crate::common;

use std::time::{Duration, Instant};

use applied_contracts::change::parse_changes;
use applied_server::changes::save_changes;
use applied_server::store::{read_state, replace_bricks};
use common::{TempBoard, plain, serve};
use serde_json::json;

// The board's state as a reader of its own sees it: its version, its last change and the last baked
fn state(board: &TempBoard) -> (i64, i64, i64) {
    let connection = board.connect();
    let state = read_state(&connection).expect("a read").expect("a board");

    (state.version, state.seq, state.baked)
}

// Waits until every change is baked, at most `within`; whether it was
async fn baked_within(board: &TempBoard, within: Duration) -> bool {
    let deadline = Instant::now() + within;

    loop {
        let (_, seq, baked) = state(board);

        if seq == baked {
            return true;
        }

        if Instant::now() >= deadline {
            return false;
        }

        tokio::time::sleep(Duration::from_millis(50)).await;
    }
}

#[test]
fn a_board_reseeded_from_outside_is_baked_by_the_running_server() {
    let board = TempBoard::new();

    serve(&board, async |_app| {
        // What the server's start left baked, and its baker idle since: its bake at start and the
        // preview's after it done (a seed during a bake would make that bake try again)
        assert!(baked_within(&board, Duration::from_secs(5)).await);
        tokio::time::sleep(Duration::from_secs(3)).await;

        // Another process seeds the board, then draws on it as the gallery's pages are drawn
        let mut outside = board.connect();
        let bricks = applied_server::seed::generate_bricks(50, 3);
        replace_bricks(&mut outside, &bricks, &[], &mut |_, _| {}).expect("seed");
        let (version, _, _) = state(&board);
        let changes = parse_changes(&json!({ "changes": [
            { "op": "create", "ref": "a", "brick": plain(100, 100) },
            { "op": "create", "ref": "b", "brick": plain(400, 100) },
        ] }))
        .expect("a valid batch");
        save_changes(&mut outside, version, &changes).expect("saved");
        let (_, seq, baked) = state(&board);
        assert!(seq > baked, "the batch is left to bake");

        // No route told the baker: it sees the file changed, and bakes within a few seconds
        assert!(
            baked_within(&board, Duration::from_secs(6)).await,
            "the outside batch was never baked: {:?}",
            state(&board)
        );
        let chunks: i64 = board
            .connect()
            .query_row(
                "SELECT count(*) FROM board_chunk WHERE rev > 0",
                [],
                |row| row.get(0),
            )
            .expect("a count");
        assert!(chunks > 0, "the batch's chunks baked again");
    });
}
