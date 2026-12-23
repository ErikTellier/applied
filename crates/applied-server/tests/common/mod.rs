// What the server's integration tests share (ported from apps/api/test/board/*.int-spec.ts): a
// board file of its own for each test, removed once the test is done, and started from a copy of
// one file migrated once per run; the server on it, its routes driven in memory through tower's
// `oneshot`, without a socket; and small readers of the database the tests compare with. Some
// helpers serve only tests yet to come, hence the `dead_code` allowance.
#![allow(dead_code)]

use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, LazyLock, Mutex, MutexGuard};

use applied_contracts::arrow::ArrowFields;
use applied_contracts::brick::{Bricks, angle_step, groups_from_blob};
use applied_contracts::change::parse_changes;
use applied_contracts::chunk::BOARD_BACKGROUND;
use applied_server::changes::{SavedBatch, save_changes};
use applied_server::db::{migrate, open};
use applied_server::http::{App, router};
use applied_server::png::decode_png;
use applied_server::rebake::{ChunksBaked, bake_changes, bake_preview_again};
use applied_server::store::{BoardSummary, replace_bricks};
use applied_server::thumbs::{Shown, bake_thumbs, bake_thumbs_since};
use axum::body::Body;
use axum::http::{HeaderMap, Request, StatusCode};
use http_body_util::BodyExt;
use rusqlite::Connection;
use serde_json::{Value, json};
use tower::ServiceExt;

static NEXT: AtomicUsize = AtomicUsize::new(0);

// The bytes of a board file just migrated, made once per run by the server's own `migrate`. Every
// test used to migrate a new file of its own: about 180 ms each, mostly the file system's (its
// writes and the antivirus's look at each new file), which side by side barely went faster than
// in turn. A copy of these bytes is one write. What `migrate` makes of a new file is still checked
// through `serve_new_file`.
static MIGRATED: LazyLock<Vec<u8>> = LazyLock::new(|| {
    let board = TempBoard::new();
    let mut connection = board.connect();
    migrate(&mut connection).expect("migrate");

    file_bytes(&board, connection)
});

/// file_bytes
///
/// Args:    board: a test's file; connection: the last one open on it, closed here
/// Returns: the file's bytes, the whole board in them
/// Purpose: what a test made once (a file migrated, a gallery seeded) given to others as a copy,
/// through `TempBoard::copy_of`
pub fn file_bytes(board: &TempBoard, connection: Connection) -> Vec<u8> {
    // Everything in the main file, the WAL emptied, so that the file alone is the board
    connection
        .query_row("PRAGMA wal_checkpoint(TRUNCATE)", [], |_| Ok(()))
        .expect("checkpoint");
    drop(connection);

    std::fs::read(&board.path).expect("the board's file")
}

/// TempBoard
///
/// Usage:  a board file of the test's own in the system's temporary folder, a name no other test
/// (nor another run at the same time) takes; removed with its WAL files when dropped. It must be
/// dropped after every connection to it: Windows does not remove a file still open.
pub struct TempBoard {
    pub path: PathBuf,
}

impl TempBoard {
    /// new
    ///
    /// Returns: a file not yet created (the first connection creates it)
    pub fn new() -> Self {
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map_or(0, |elapsed| elapsed.as_nanos());
        let name = format!(
            "applied-server-test-{}-{}-{nanos}.sqlite",
            std::process::id(),
            NEXT.fetch_add(1, Ordering::Relaxed)
        );

        Self {
            path: std::env::temp_dir().join(name),
        }
    }

    /// seeded
    ///
    /// Args:    bricks, arrows: the board to write
    /// Returns: a file migrated and holding that board, as `seed` writes it
    pub fn seeded(bricks: &Bricks, arrows: &[ArrowFields]) -> Self {
        let board = Self::new();
        let mut connection = board.migrated();
        replace_bricks(&mut connection, bricks, arrows, &mut |_, _| {}).expect("seed");

        board
    }

    /// connect
    ///
    /// Returns: a connection with the server's settings (the file created when missing)
    pub fn connect(&self) -> Connection {
        open(&self.path).expect("open")
    }

    /// migrated
    ///
    /// Returns: a connection with the server's settings, the file migrated
    pub fn migrated(&self) -> Connection {
        self.place_migrated();
        let mut connection = self.connect();
        migrate(&mut connection).expect("migrate");
        connection
    }

    /// copy_of
    ///
    /// Args:    bytes: a board file's, from `file_bytes`
    /// Returns: a file of the test's own holding them
    pub fn copy_of(bytes: &[u8]) -> Self {
        let board = Self::new();
        std::fs::write(&board.path, bytes).expect("the copy");

        board
    }

    /// place_migrated
    ///
    /// Purpose: a file not yet created starts as a copy of the run's migrated file (`MIGRATED`);
    /// one already there, made by the test itself, is left as it is
    pub fn place_migrated(&self) {
        if !self.path.exists() {
            std::fs::write(&self.path, MIGRATED.as_slice()).expect("the migrated copy");
        }
    }
}

impl Drop for TempBoard {
    fn drop(&mut self) {
        for suffix in ["", "-wal", "-shm"] {
            let mut path = self.path.clone().into_os_string();
            path.push(suffix);
            let _ = std::fs::remove_file(Path::new(&path));
        }
    }
}

/// serve
///
/// Args:    board: the file; test: what to do with the server open on it
/// Returns: once the test is done and the server is closed
/// Purpose: the server runs on a multi-threaded runtime of the test's own, as it runs in the
/// binary; that runtime is shut down before the file is removed, so the baker's task, which never
/// ends on its own, lets go of its connections (a `#[tokio::test]` would keep them open until
/// after the test's body, where the file could not be removed)
pub fn serve(board: &TempBoard, test: impl AsyncFnOnce(Arc<App>)) {
    serve_with(board, None, test);
}

/// serve_new_file
///
/// Args:    board: a file not yet created; test: as `serve`
/// Returns: as `serve`
/// Purpose: the server started on no file at all, which it creates and migrates itself, rather
/// than on a copy of the run's migrated file as `serve` does
pub fn serve_new_file(board: &TempBoard, test: impl AsyncFnOnce(Arc<App>)) {
    run_server(board, None, test);
}

/// serve_with
///
/// Args:    board: the file; desktop: the app around the server, if any; test: as `serve`
/// Returns: as `serve`
pub fn serve_with(
    board: &TempBoard,
    desktop: Option<Arc<dyn applied_server::project::Desktop>>,
    test: impl AsyncFnOnce(Arc<App>),
) {
    board.place_migrated();
    run_server(board, desktop, test);
}

// The server on the file as it is, on a runtime of the test's own (see `serve`)
fn run_server(
    board: &TempBoard,
    desktop: Option<Arc<dyn applied_server::project::Desktop>>,
    test: impl AsyncFnOnce(Arc<App>),
) {
    let runtime = tokio::runtime::Builder::new_multi_thread()
        .worker_threads(2)
        .enable_all()
        .build()
        .expect("runtime");

    runtime.block_on(async {
        let app = App::open_with(&board.path, desktop).expect("App::open");
        test(app).await;
    });
    drop(runtime);
}

/// Answer
///
/// Usage:  a route's answer, read whole.
pub struct Answer {
    pub status: StatusCode,
    pub headers: HeaderMap,
    pub body: Vec<u8>,
}

impl Answer {
    /// header
    ///
    /// Args:    name: a header's name
    /// Returns: its value, None when it is not set
    pub fn header(&self, name: &str) -> Option<&str> {
        self.headers.get(name).and_then(|value| value.to_str().ok())
    }

    /// json
    ///
    /// Returns: the body read as JSON
    pub fn json(&self) -> Value {
        serde_json::from_slice(&self.body).expect("a JSON body")
    }
}

/// request
///
/// Args:    app; method, uri; headers: the request's; body: its bytes
/// Returns: the router's answer, its body read whole
pub async fn request(
    app: &Arc<App>,
    method: &str,
    uri: &str,
    headers: &[(&str, &str)],
    body: Vec<u8>,
) -> Answer {
    let mut builder = Request::builder().method(method).uri(uri);

    for (name, value) in headers {
        builder = builder.header(*name, *value);
    }

    let response = router(app.clone())
        .oneshot(builder.body(Body::from(body)).expect("request"))
        .await
        .expect("an answer");
    let (parts, body) = response.into_parts();
    let body = body.collect().await.expect("a body").to_bytes().to_vec();

    Answer {
        status: parts.status,
        headers: parts.headers,
        body,
    }
}

/// get
///
/// Args:    app; uri; headers: the request's
/// Returns: the answer to GET uri
pub async fn get(app: &Arc<App>, uri: &str, headers: &[(&str, &str)]) -> Answer {
    request(app, "GET", uri, headers, Vec::new()).await
}

/// send_json
///
/// Args:    app; method, uri; body: sent as JSON
/// Returns: the answer
pub async fn send_json(app: &Arc<App>, method: &str, uri: &str, body: &Value) -> Answer {
    request(
        app,
        method,
        uri,
        &[("content-type", "application/json")],
        serde_json::to_vec(body).expect("JSON"),
    )
    .await
}

/// post_changes
///
/// Args:    app; version: the path's version; changes: the batch's
/// Returns: the answer to POST /v1/board/:version/changes (the baker told, as by the page)
pub async fn post_changes(app: &Arc<App>, version: &str, changes: Value) -> Answer {
    send_json(
        app,
        "POST",
        &format!("/v1/board/{version}/changes"),
        &json!({ "changes": changes }),
    )
    .await
}

/// Alone
///
/// Usage:  the tests that save and bake themselves, as the baker would, with connections of their
/// own; the server's writer held meanwhile, so the baker's own bakes (one at the server's start,
/// one a second after a batch posted) can never write between theirs: a bake of the baker's that
/// read the board meanwhile finds it changed once it gets the writer, and writes nothing.
pub struct Alone<'a> {
    _held: MutexGuard<'a, Connection>,
    pub writer: Mutex<Connection>,
    pub reader: Connection,
}

impl<'a> Alone<'a> {
    /// new
    ///
    /// Args:    app: the server, its writer held until this is dropped; board: its file
    /// Returns: a writer and a reader of the test's own
    pub fn new(app: &'a App, board: &TempBoard) -> Self {
        Self {
            _held: app.writer.lock().expect("the writer"),
            writer: Mutex::new(board.connect()),
            reader: board.connect(),
        }
    }

    /// save
    ///
    /// Args:    version: the board's; changes: the batch's
    /// Returns: the batch saved as the route saves it, the baker not told
    pub fn save(&self, version: i64, changes: Value) -> SavedBatch {
        let changes = parse_changes(&json!({ "changes": changes })).expect("a valid batch");
        let mut writer = self.writer.lock().expect("the writer");

        save_changes(&mut writer, version, &changes).expect("saved")
    }

    /// bake
    ///
    /// Returns: what bake_changes did
    pub fn bake(&mut self) -> Option<ChunksBaked> {
        bake_changes(&mut self.reader, &self.writer).expect("baked")
    }

    /// bake_preview
    ///
    /// Returns: whether bake_preview_again baked the preview
    pub fn bake_preview(&mut self) -> bool {
        bake_preview_again(&mut self.reader, &self.writer).expect("baked")
    }

    /// bake_thumbs
    ///
    /// Returns: the portals' thumbnails written with a new revision, as the baker bakes them
    /// after the chunks (docs/specs/portals.md)
    pub fn bake_thumbs(&mut self) -> usize {
        bake_thumbs(&mut self.reader, &self.writer).expect("baked")
    }

    /// bake_thumbs_since
    ///
    /// Args:    shown: what the bakes before painted
    /// Returns: as bake_thumbs, what has not changed since left alone, as the baker does
    pub fn bake_thumbs_since(&mut self, shown: &mut Shown) -> usize {
        bake_thumbs_since(&mut self.reader, &self.writer, shown).expect("baked")
    }
}

/// reseed
///
/// Args:    app; bricks, arrows: the new board
/// Returns: the board written over the server's, as `seed` does while it runs
pub fn reseed(app: &Arc<App>, bricks: &Bricks, arrows: &[ArrowFields]) -> BoardSummary {
    let mut writer = app.writer.lock().expect("the writer");

    replace_bricks(&mut writer, bricks, arrows, &mut |_, _| {}).expect("seed")
}

/// describe
///
/// Args:    app
/// Returns: GET /v1/board's body
pub async fn describe(app: &Arc<App>) -> Value {
    let answer = get(app, "/v1/board", &[]).await;
    assert_eq!(answer.status, StatusCode::OK);
    answer.json()
}

/// plain
///
/// Args:    x, y: a place
/// Returns: a plain brick there, as a batch carries it
pub fn plain(x: i64, y: i64) -> Value {
    json!({
        "x": x, "y": y, "width": 120, "height": 60, "fill": 3, "border": 1, "dashed": false,
        "text": "Nouveau", "textSize": 1, "shape": 0, "handSized": false, "color": 0, "align": 0,
        "points": "",
    })
}

/// ordered
///
/// Args:    brick: a brick's JSON; order: its order
/// Returns: the brick with its order, as the board describes a brick live
pub fn ordered(mut brick: Value, order: u32) -> Value {
    brick["order"] = json!(order);
    // In no group, not turned, as the description says it (docs/specs/groups.md, rotation.md)
    brick["groups"] = json!([]);
    brick["angle"] = json!(0.0);
    brick["locked"] = json!(false);
    brick["image"] = json!("");
    brick
}

/// counts
///
/// Args:    connection
/// Returns: how many bricks and logged changes of bricks the database holds
pub fn counts(connection: &Connection) -> (i64, i64) {
    connection
        .query_row(
            "SELECT (SELECT count(*) FROM brick), (SELECT count(*) FROM brick_change)",
            [],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .expect("counts")
}

/// read_all_bricks
///
/// Args:    connection
/// Returns: every brick of the database, in id order, as columns
pub fn read_all_bricks(connection: &Connection) -> Bricks {
    let mut bricks = Bricks::default();
    let mut statement = connection
        .prepare(
            "SELECT x, y, width, height, fill, border, dashed, text, text_size, shape, hand_sized, color, align, points, ord, groups, angle, locked, image, inside, inside_scale, layout, look, rich, border_width, text_px, font, line_height, shadow, sizing, image_fit, stroke_color, parent, absolute, clip, layout_more, hidden, name, style_more, definition FROM brick ORDER BY id",
        )
        .expect("prepare");
    let mut rows = statement.query([]).expect("query");

    while let Some(row) = rows.next().expect("row") {
        bricks.x.push(row.get(0).expect("x"));
        bricks.y.push(row.get(1).expect("y"));
        bricks
            .width
            .push(row.get::<_, f64>(2).expect("width") as f32);
        bricks
            .height
            .push(row.get::<_, f64>(3).expect("height") as f32);
        bricks.fill.push(row.get(4).expect("fill"));
        bricks.border.push(row.get(5).expect("border"));
        bricks.dashed.push(row.get(6).expect("dashed"));
        bricks.text.push(row.get(7).expect("text"));
        bricks.text_size.push(row.get(8).expect("text_size"));
        bricks.shape.push(row.get(9).expect("shape"));
        bricks.hand_sized.push(row.get(10).expect("hand_sized"));
        bricks.color.push(row.get(11).expect("color"));
        bricks.align.push(row.get(12).expect("align"));
        bricks.points.push(row.get(13).expect("points"));
        bricks.order.push(row.get(14).expect("ord"));
        bricks.groups.push(groups_from_blob(
            &row.get::<_, Vec<u8>>(15).expect("groups"),
        ));
        bricks.angle.push(angle_step(row.get(16).expect("angle")));
        bricks.locked.push(row.get(17).expect("locked"));
        bricks.image.push(
            row.get::<_, Option<String>>(18)
                .expect("image")
                .unwrap_or_default(),
        );
        bricks.image_average.push(0);
        bricks.inside.push(row.get(19).expect("inside"));
        bricks
            .inside_scale
            .push(row.get::<_, f64>(20).expect("inside_scale") as f32);
        bricks.layout.push(row.get(21).expect("layout"));
        bricks.look.push(row.get(22).expect("look"));
        bricks.rich.push(row.get(23).expect("rich"));
        bricks.border_width.push(row.get(24).expect("border_width"));
        bricks.text_px.push(row.get(25).expect("text_px"));
        bricks.push_extras(
            row.get(26).expect("font"),
            row.get(27).expect("line_height"),
            row.get(28).expect("shadow"),
            row.get(29).expect("sizing"),
            row.get(30).expect("image_fit"),
            row.get(31).expect("stroke_color"),
        );
        bricks.push_parent(
            row.get::<_, Option<u32>>(32).expect("parent").unwrap_or(0),
            row.get(33).expect("absolute"),
            row.get(34).expect("clip"),
            &row.get::<_, String>(35).expect("layout_more"),
        );
        bricks.push_layer(
            row.get(36).expect("hidden"),
            &row.get::<_, String>(37).expect("name"),
        );
        bricks.push_style(&row.get::<_, String>(38).expect("style_more"));
        bricks.push_definition(&row.get::<_, String>(39).expect("definition"));
    }

    bricks
}

/// stored_chunk
///
/// Args:    connection; cx, cy: a chunk
/// Returns: its bytes as stored (gzipped), None when there is no such chunk
pub fn stored_chunk(connection: &Connection, cx: i64, cy: i64) -> Option<Vec<u8>> {
    rusqlite::OptionalExtension::optional(connection.query_row(
        "SELECT bytes FROM board_chunk WHERE cx = ?1 AND cy = ?2",
        [cx, cy],
        |row| row.get(0),
    ))
    .expect("chunk")
}

/// stored_preview
///
/// Args:    connection
/// Returns: the preview atlas's PNG as stored
pub fn stored_preview(connection: &Connection) -> Vec<u8> {
    connection
        .query_row("SELECT png FROM board_preview", [], |row| row.get(0))
        .expect("a preview")
}

/// gunzip
///
/// Args:    bytes: gzipped
/// Returns: them ungzipped
pub fn gunzip(bytes: &[u8]) -> Vec<u8> {
    let mut plain = Vec::new();
    flate2::read::GzDecoder::new(bytes)
        .read_to_end(&mut plain)
        .expect("gzip");
    plain
}

/// same_pixels
///
/// Args:    a, b: two preview atlases
/// Returns: whether they show the same colours, pixel for pixel (their palettes may be ordered
/// otherwise, and their compression differ)
pub fn same_pixels(a: &[u8], b: &[u8]) -> bool {
    pixels_within(a, b, 0)
}

/// pixels_within
///
/// Args:    a, b: two PNGs; tolerance: the largest difference allowed on a channel
/// Returns: whether they have the same size and every pixel's colour, seen on the board's own
///          background, is within the tolerance
/// Purpose: a preview patched once its palette is full paints a colour it lacks with the nearest
/// one it holds (palette.rs, to_given_palette), so it may differ a little from a whole bake
pub fn pixels_within(a: &[u8], b: &[u8], tolerance: u8) -> bool {
    let (a, a_width, a_height) = decode_png(a).expect("a PNG");
    let (b, b_width, b_height) = decode_png(b).expect("a PNG");
    let (a_looks, b_looks) = (a.over(BOARD_BACKGROUND), b.over(BOARD_BACKGROUND));
    let rgb = |palette: &[u8], index: u8| {
        let at = usize::from(index) * 3;
        [palette[at], palette[at + 1], palette[at + 2]]
    };

    a_width == b_width
        && a_height == b_height
        && a.indices.iter().zip(&b.indices).all(|(&i, &j)| {
            let (p, q) = (rgb(&a_looks, i), rgb(&b_looks, j));
            (0..3).all(|k| p[k].abs_diff(q[k]) <= tolerance)
        })
}
