// A project whose `-wal` file has another page size than its database (RUSTSEC-2026-0459): a
// `.applied` file can come from someone else, with its log beside it. SQLite before 3.54.0 read a
// frame of the log's smaller page into a page of the database's size and left the rest of that
// page as it found it in memory, so a crafted cell could return what the process held before. The
// test writes such a log by hand (SQLite never writes one) and reads the project through the
// server's own `open`: the bytes past the frame must be zeros or the read refused, never memory.

use crate::common::TempBoard;

use applied_server::db::{migrate, open};

// The page size of a project's database, SQLite's default
const DATABASE_PAGE: usize = 4096;
// The page size the crafted log claims, smaller than the database's
const LOG_PAGE: usize = 1024;
// Where the crafted cell starts on its page: its header fits in the frame, its value runs past it
const CELL_AT: usize = 1017;
// The byte earlier work leaves in the process's freed pages, which a leak would return
const LEFT_IN_MEMORY: u8 = 0x5A;

// SQLite's checksum of a log's header and frames, its words read big-endian (the header's magic
// ends in 3), carried from one frame to the next
fn checksum(bytes: &[u8], first: u32, second: u32) -> (u32, u32) {
    let (mut s0, mut s1) = (first, second);

    for pair in bytes.as_chunks::<8>().0 {
        let [a, b, c, d, e, f, g, h] = *pair;
        s0 = s0
            .wrapping_add(u32::from_be_bytes([a, b, c, d]))
            .wrapping_add(s1);
        s1 = s1
            .wrapping_add(u32::from_be_bytes([e, f, g, h]))
            .wrapping_add(s0);
    }

    (s0, s1)
}

// A log of one committed frame, for page 2 (the first table's root), a leaf whose one cell starts
// near the frame's end: payload 103 bytes, row 1, a record of one blob of 100 bytes. Read into a
// page of 4096 bytes, 98 of the blob's bytes lie past the frame.
fn crafted_log(database_pages: u32) -> Vec<u8> {
    let mut log = Vec::new();

    for word in [
        0x377f_0683,
        3_007_000,
        LOG_PAGE as u32,
        0,
        0x1234_5678,
        0x9abc_def0,
    ] {
        log.extend(u32::to_be_bytes(word));
    }

    let (s0, s1) = checksum(&log, 0, 0);
    log.extend(s0.to_be_bytes());
    log.extend(s1.to_be_bytes());

    let mut page = vec![0u8; LOG_PAGE];
    page[0] = 0x0D;
    page[3..5].copy_from_slice(&1u16.to_be_bytes());
    page[5..7].copy_from_slice(&(CELL_AT as u16).to_be_bytes());
    page[8..10].copy_from_slice(&(CELL_AT as u16).to_be_bytes());
    page[CELL_AT..CELL_AT + 5].copy_from_slice(&[0x67, 0x01, 0x03, 0x81, 0x54]);

    let mut frame = Vec::new();
    frame.extend(2u32.to_be_bytes());
    frame.extend(database_pages.to_be_bytes());
    frame.extend_from_slice(&log[16..24]);
    let (f0, f1) = checksum(&frame, s0, s1);
    let (f0, f1) = checksum(&page, f0, f1);
    frame.extend(f0.to_be_bytes());
    frame.extend(f1.to_be_bytes());

    log.extend(frame);
    log.extend(page);

    log
}

// Pages of the database's size read and freed, so that a page allocated next likely holds them:
// with SQLite 3.50.2 the crafted blob then came back full of this byte
fn leave_pages_in_memory() {
    let board = TempBoard::new();
    let connection = open(&board.path).expect("open");
    connection
        .execute_batch("CREATE TABLE filler (x BLOB)")
        .expect("table");

    for _ in 0..40 {
        connection
            .execute(
                "INSERT INTO filler VALUES (?1)",
                [vec![LEFT_IN_MEMORY; 3500]],
            )
            .expect("insert");
    }

    let read: i64 = connection
        .query_row("SELECT sum(length(x)) FROM filler", [], |row| row.get(0))
        .expect("read");
    assert_eq!(read, 140_000);
}

#[test]
fn a_log_of_another_page_size_never_reads_the_process_s_memory() {
    let board = TempBoard::new();

    {
        // The table first, so that its root is page 2, then a project's tables
        let mut connection = open(&board.path).expect("open");
        connection
            .execute_batch("CREATE TABLE crafted (x BLOB); INSERT INTO crafted VALUES (x'00');")
            .expect("table");
        migrate(&mut connection).expect("migrate");
        let page_size: i64 = connection
            .query_row("PRAGMA page_size", [], |row| row.get(0))
            .expect("page size");
        assert_eq!(page_size, DATABASE_PAGE as i64);
        connection
            .query_row("PRAGMA wal_checkpoint(TRUNCATE)", [], |_| Ok(()))
            .expect("checkpoint");
    }

    let size = std::fs::metadata(&board.path).expect("the file").len();
    let pages = u32::try_from(size / DATABASE_PAGE as u64).expect("pages");
    std::fs::write(format!("{}-wal", board.path.display()), crafted_log(pages)).expect("the log");
    leave_pages_in_memory();

    let connection = open(&board.path).expect("open");
    let read: Result<Vec<Vec<u8>>, _> = connection
        .prepare("SELECT x FROM crafted")
        .and_then(|mut statement| statement.query_map([], |row| row.get(0))?.collect());

    // Refused is safe; read, the blob holds only what the files hold: zeros past the frame
    if let Ok(rows) = read {
        for blob in rows {
            assert!(
                blob.iter().all(|&byte| byte == 0),
                "the blob holds memory: {blob:02x?}"
            );
        }
    }
}
