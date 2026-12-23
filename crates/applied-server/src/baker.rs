// When the board is baked again (docs/specs/live-layer.md, API), as apps/api's board.baker.ts
// timed it: the chunks a second after a batch, then at most every two seconds while batches come;
// the preview after a bake of the chunks, at most every ten seconds; a bake at start, for what
// the last run left unbaked. One task runs the bakes in turn, so a chunk bake and a preview bake
// never overlap (the preview's dirty tiles stay right). The portals' thumbnails (thumbs.rs,
// docs/specs/portals.md) follow each bake that baked chunks, without the preview's gap: a
// thumbnail is small, and a change inside a portal must show within a second of its bake.
//
// A write from outside the server (`applied-server seed`, the gallery seeded again by the dev
// server, which draws its pages with the agents' tools after the seed's own bake) tells no route:
// while idle, the baker asks SQLite every second whether another connection wrote the file
// (`PRAGMA data_version`), and bakes then as after a batch. The server's own writes move it too;
// a bake with nothing to bake reads one row.
//
// After its bakes it copies the write-ahead log into the file (db.rs, settle_log), which SQLite would do at
// the end of a request's write, all the others waiting behind.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use rusqlite::Connection;
use tokio::sync::Notify;
use tokio::time::{Instant, sleep, sleep_until};

use crate::db::settle_log;
use crate::rebake::{bake_changes, bake_preview_again};
use crate::sessions::Sessions;
use crate::thumbs::{Shown, bake_thumbs_since};
use crate::trace::Mark;

/// The baker's delays.
pub const AFTER_BATCH: Duration = Duration::from_millis(1_000);
pub const BETWEEN_BAKES: Duration = Duration::from_millis(2_000);
pub const BETWEEN_PREVIEWS: Duration = Duration::from_millis(10_000);
/// How often the idle baker looks whether the file was written from outside.
pub const WATCH_EVERY: Duration = Duration::from_millis(1_000);

/// Baker
///
/// Usage:  `changed` after each batch saved; the bakes follow on their own. Dropped (with its
/// server's app), its task ends after the bake under way and lets go of its connections, so the
/// desktop app can open another project (docs/specs/notebook.md, step 4).
pub struct Baker {
    notify: Arc<Notify>,
    stopping: Arc<AtomicBool>,
    held: Arc<AtomicBool>,
    // Whether a page's background changed since the thumbnails were baked last
    painted: Arc<AtomicBool>,
}

/// BakesHeld
///
/// Usage:  while it lives, the baker starts no bake of the chunks; dropped, the bake it put off
/// follows a second later. A test that reads what a batch left live holds the bakes before posting
/// it, rather than racing the second after the batch.
pub struct BakesHeld<'a> {
    baker: &'a Baker,
}

impl Drop for BakesHeld<'_> {
    fn drop(&mut self) {
        self.baker.held.store(false, Ordering::Release);
        self.baker.notify.notify_one();
    }
}

impl Drop for Baker {
    fn drop(&mut self) {
        self.stopping.store(true, Ordering::Release);
        self.notify.notify_one();
    }
}

impl Baker {
    /// start
    ///
    /// Args:    reader: a connection of the baker's own, for its snapshots; writer: the board's
    ///          writing connection, shared with the routes; sessions: the recordings, which time the bakes
    /// Returns: the baker, its task started (a bake of the chunks at once)
    pub fn start(
        reader: Connection,
        writer: Arc<Mutex<Connection>>,
        sessions: Arc<Sessions>,
    ) -> Self {
        let notify = Arc::new(Notify::new());
        let stopping = Arc::new(AtomicBool::new(false));
        let held = Arc::new(AtomicBool::new(false));
        let painted = Arc::new(AtomicBool::new(false));
        tokio::spawn(run(
            reader,
            writer,
            notify.clone(),
            stopping.clone(),
            held.clone(),
            painted.clone(),
            sessions,
        ));

        Self {
            notify,
            stopping,
            held,
            painted,
        }
    }

    /// hold
    ///
    /// Returns: a guard: no bake of the chunks starts until it is dropped (one under way when it
    ///          is taken ends, and finds the board changed by a batch saved meanwhile: it writes
    ///          nothing)
    /// Purpose: the server's tests that read what a batch left live, whatever the load
    pub fn hold(&self) -> BakesHeld<'_> {
        self.held.store(true, Ordering::Release);

        BakesHeld { baker: self }
    }

    /// changed
    ///
    /// Purpose: a batch was saved: the chunks are baked again a second later (sooner never than
    ///          two seconds after the last bake)
    pub fn changed(&self) {
        self.notify.notify_one();
    }

    /// page_painted
    ///
    /// Purpose: a page's background changed (docs/specs/page-settings.md): no chunk does, but the
    ///          page's thumbnail is painted again, a second later as after a batch
    pub fn page_painted(&self) {
        self.painted.store(true, Ordering::Release);
        self.notify.notify_one();
    }
}

async fn run(
    reader: Connection,
    writer: Arc<Mutex<Connection>>,
    notify: Arc<Notify>,
    stopping: Arc<AtomicBool>,
    held: Arc<AtomicBool>,
    painted: Arc<AtomicBool>,
    sessions: Arc<Sessions>,
) {
    // What SQLite said of the file's writes by other connections when last asked
    let mut written = data_version(&reader);
    let reader = Arc::new(Mutex::new(reader));
    let mut last_bake: Option<Instant> = None;
    let mut last_preview: Option<Instant> = None;
    let mut chunks_due: Option<Instant> = Some(Instant::now());
    let mut preview_due: Option<Instant> = None;
    // The thumbnails are baked once at start, for what the last run left unbaked
    let mut thumbs_due = true;
    // What the thumbnails show, from one bake to the next
    let shown = Arc::new(Mutex::new(Shown::default()));

    loop {
        if stopping.load(Ordering::Acquire) {
            return;
        }

        let next = match (chunks_due, preview_due) {
            (Some(a), Some(b)) => Some(a.min(b)),
            (a, b) => a.or(b),
        };

        match next {
            Some(at) => {
                tokio::select! {
                    () = sleep_until(at) => {}
                    () = notify.notified() => {
                        chunks_due.get_or_insert_with(|| later(Instant::now() + AFTER_BATCH, last_bake, BETWEEN_BAKES));
                        continue;
                    }
                }
            }
            None => {
                tokio::select! {
                    () = notify.notified() => {}
                    () = sleep(WATCH_EVERY) => {
                        // Written by another connection since: maybe from outside, which no
                        // route told
                        let now = reader.lock().ok().and_then(|reader| data_version(&reader));

                        if now == written {
                            continue;
                        }

                        written = now;
                    }
                }

                if stopping.load(Ordering::Acquire) {
                    return;
                }

                chunks_due = Some(later(
                    Instant::now() + AFTER_BATCH,
                    last_bake,
                    BETWEEN_BAKES,
                ));
                continue;
            }
        }

        let now = Instant::now();

        // Held (a test reading what was left live): the bake waits for the hold's end, which
        // wakes the baker
        if chunks_due.is_some_and(|at| at <= now) && held.load(Ordering::Acquire) {
            notify.notified().await;
            chunks_due = Some(Instant::now() + AFTER_BATCH);
            continue;
        }

        if chunks_due.is_some_and(|at| at <= now) {
            chunks_due = None;
            thumbs_due |= painted.swap(false, Ordering::AcqRel);
            let (chunk_reader, chunk_writer) = (reader.clone(), writer.clone());
            let timing = sessions.clone();
            let baked = tokio::task::spawn_blocking(move || {
                let mut reader = chunk_reader
                    .lock()
                    .map_err(|_| "The baker's lock is poisoned.")?;
                let work = timing.work("bake chunks");
                let baked = around(work.as_ref(), || bake_changes(&mut reader, &chunk_writer));
                baked_so_many(
                    work,
                    baked
                        .as_ref()
                        .ok()
                        .and_then(Option::as_ref)
                        .map(|b| b.chunks),
                );
                baked
            })
            .await;
            last_bake = Some(Instant::now());

            if let Ok(Ok(Some(baked))) = &baked {
                thumbs_due |= baked.chunks > 0;
            }

            if thumbs_due && matches!(baked, Ok(Ok(Some(_)))) {
                let (reader, writer) = (reader.clone(), writer.clone());
                let shown = shown.clone();
                let timing = sessions.clone();
                let thumbs = tokio::task::spawn_blocking(move || {
                    let mut reader = reader.lock().map_err(|_| "The baker's lock is poisoned.")?;
                    let mut shown = shown.lock().map_err(|_| "The baker's lock is poisoned.")?;
                    let work = timing.work("bake thumbnails");
                    let baked = around(work.as_ref(), || {
                        bake_thumbs_since(&mut reader, &writer, &mut shown)
                    });
                    baked_so_many(work, baked.as_ref().ok().copied());
                    baked
                })
                .await;

                match thumbs {
                    Ok(Ok(_)) => thumbs_due = false,
                    // Tried again with the next bake, a second later at the latest
                    Ok(Err(error)) => {
                        eprintln!("applied-server: baking the thumbnails failed: {error}");
                        chunks_due.get_or_insert_with(|| Instant::now() + AFTER_BATCH);
                    }
                    Err(error) => {
                        eprintln!("applied-server: baking the thumbnails failed: {error}")
                    }
                }
            }

            match baked {
                Ok(Ok(Some(baked))) => {
                    if baked.chunks > 0 || preview_due.is_none() {
                        preview_due.get_or_insert_with(|| {
                            later(Instant::now(), last_preview, BETWEEN_PREVIEWS)
                        });
                    }
                }
                Ok(Ok(None)) => chunks_due = Some(Instant::now() + AFTER_BATCH),
                Ok(Err(error)) => {
                    eprintln!("applied-server: baking the changes failed: {error}");
                    chunks_due = Some(Instant::now() + AFTER_BATCH);
                }
                Err(error) => eprintln!("applied-server: baking the changes failed: {error}"),
            }
        } else if preview_due.is_some_and(|at| at <= now) {
            preview_due = None;
            let (reader, writer) = (reader.clone(), writer.clone());
            let timing = sessions.clone();
            let baked = tokio::task::spawn_blocking(move || {
                let mut reader = reader.lock().map_err(|_| "The baker's lock is poisoned.")?;
                let work = timing.work("bake preview");
                let baked = around(work.as_ref(), || bake_preview_again(&mut reader, &writer));
                baked_so_many(work, baked.as_ref().ok().map(|baked| usize::from(*baked)));
                baked
            })
            .await;
            last_preview = Some(Instant::now());

            match baked {
                Ok(Ok(_)) => {}
                Ok(Err(error)) => eprintln!("applied-server: baking the preview failed: {error}"),
                Err(error) => eprintln!("applied-server: baking the preview failed: {error}"),
            }
        }

        // What the bake and the requests before it wrote, copied from the log into the file, off the writer
        let log = reader.clone();
        let settled = tokio::task::spawn_blocking(move || {
            let reader = log.lock().map_err(|_| "The baker's lock is poisoned.")?;
            settle_log(&reader)
        })
        .await;

        match settled {
            Ok(Ok(_)) => {}
            // Tried again after the next bake; the writer does it itself in the end
            Ok(Err(error)) => eprintln!("applied-server: copying the log failed: {error}"),
            Err(error) => eprintln!("applied-server: copying the log failed: {error}"),
        }

        // Batches saved during the bake were noticed by the notify: nothing more to do here
        sleep(Duration::ZERO).await;
    }
}

// A bake done, its wait for the writer and its write told under its step while a session is recorded
fn around<T>(step: Option<&Mark>, bake: impl FnOnce() -> T) -> T {
    match step {
        Some(step) => step.around(bake),
        None => bake(),
    }
}

// A bake's step ended with how many it baked. One that found nothing to bake reads a row or two at each write:
// a line only when that took a while
fn baked_so_many(work: Option<Mark>, count: Option<usize>) {
    let Some(mut work) = work else {
        return;
    };
    let count = count.unwrap_or(0);

    if count == 0 && work.elapsed_ms() < 1.0 {
        work.forget();
        return;
    }

    work.count("count", count);
}

// SQLite's count of the commits other connections made to the file, as this one sees it; None when
// it cannot say (the bake after a batch is then the only one)
fn data_version(connection: &Connection) -> Option<i64> {
    connection
        .query_row("PRAGMA data_version", [], |row| row.get(0))
        .ok()
}

// The later of `at` and `gap` after `last`
fn later(at: Instant, last: Option<Instant>, gap: Duration) -> Instant {
    match last {
        Some(last) => at.max(last + gap),
        None => at,
    }
}
