// The server's part of a session's recording (docs/specs/session-recorder.md, step S1): what it timed,
// kept as spans of OpenTelemetry's until sessions.rs writes them. A request makes a span (session_routes.rs),
// known to the task that answers it; `spawn_working` hands it to the blocking thread that does the work, where
// the steps marked by hand (`mark`) become its children: the connection waited for, what is read and written
// with it, the formulas calculated, a version saved. Nothing of what a project holds goes in a span: a name
// written in the code, a route without its ids, counts and sizes.
//
// While nothing is recorded, a mark is one test of a flag (RECORDING), and nothing else.

use std::cell::RefCell;
use std::ops::{Deref, DerefMut};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Instant, SystemTime, UNIX_EPOCH};

use rusqlite::Connection;

use crate::db::DbError;
use crate::readers::{Reader, Readers};

/// The spans kept waiting to be written, at most: past it (a disk that does not answer), they are let go
/// rather than fill the memory.
const MAX_WAITING: usize = 100_000;

// How many recordings run in this process: the flag a mark tests (the desktop app has two servers for a
// moment, as it opens another project)
static RECORDING: AtomicUsize = AtomicUsize::new(0);

tokio::task_local! {
    // The request the task answers
    static ANSWERING: Cause;
}

thread_local! {
    // The request the blocking thread works for
    static WORKING: RefCell<Option<Cause>> = const { RefCell::new(None) };
}

/// Kind
///
/// Usage:  a span's kind, as OpenTelemetry numbers it.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Kind {
    Internal = 1,
    Server = 2,
}

/// Fact
///
/// Usage:  an attribute's value: a count, or words the code itself writes (a route, a method).
#[derive(Clone, PartialEq, Eq, Debug)]
pub enum Fact {
    Count(i64),
    Word(String),
}

/// Span
///
/// Usage:  one thing timed: its thread (`trace`), itself, what caused it, its name and kind, when it began and
/// ended (ns since the epoch), its attributes, and whether it failed.
#[derive(Clone, Debug)]
pub struct Span {
    pub trace: [u8; 16],
    pub id: [u8; 8],
    pub parent: Option<[u8; 8]>,
    pub name: String,
    pub kind: Kind,
    pub start: u64,
    pub end: u64,
    pub facts: Vec<(&'static str, Fact)>,
    pub failed: bool,
}

/// Sink
///
/// Usage:  where a recording's spans wait to be written. While one lives, RECORDING counts it.
pub struct Sink {
    waiting: Mutex<Vec<Span>>,
}

impl Sink {
    /// new
    ///
    /// Returns: a sink, the marks on until its last owner lets it go
    pub fn new() -> Arc<Sink> {
        RECORDING.fetch_add(1, Ordering::Relaxed);

        Arc::new(Sink {
            waiting: Mutex::default(),
        })
    }

    /// take
    ///
    /// Returns: the spans ended since the last call
    pub fn take(&self) -> Vec<Span> {
        self.waiting
            .lock()
            .map(|mut waiting| std::mem::take(&mut *waiting))
            .unwrap_or_default()
    }

    /// keep
    ///
    /// Args:    span: ended
    pub fn keep(&self, span: Span) {
        if let Ok(mut waiting) = self.waiting.lock()
            && waiting.len() < MAX_WAITING
        {
            waiting.push(span);
        }
    }
}

impl Drop for Sink {
    fn drop(&mut self) {
        RECORDING.fetch_sub(1, Ordering::Relaxed);
    }
}

/// Cause
///
/// Usage:  a span others are the children of: where they are kept, its thread and its id.
#[derive(Clone)]
pub struct Cause {
    pub sink: Arc<Sink>,
    pub trace: [u8; 16],
    pub id: [u8; 8],
}

impl Cause {
    /// answering
    ///
    /// Args:    work: a request being answered
    /// Returns: what it gives, this cause known to it all along
    pub async fn answering<T>(self, work: impl Future<Output = T>) -> T {
        ANSWERING.scope(self, work).await
    }
}

/// random
///
/// Returns: an id of N bytes, never all zeros, which OpenTelemetry reads as none
pub fn random<const N: usize>() -> [u8; N] {
    let mut bytes = [0u8; N];

    if getrandom::fill(&mut bytes).is_err() || bytes == [0; N] {
        bytes[N - 1] = 1;
    }

    bytes
}

/// now
///
/// Returns: the time, in ns since the epoch
pub fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |since| u64::try_from(since.as_nanos()).unwrap_or(0))
}

/// on
///
/// Returns: whether anything is recorded in this process: the one test a mark makes while nothing is
#[inline]
pub fn on() -> bool {
    RECORDING.load(Ordering::Relaxed) != 0
}

/// spawn_working
///
/// Args:    work: a request's work, for a blocking thread
/// Returns: as tokio's spawn_blocking
/// Purpose: the request's span handed to that thread, so that the steps marked there are its children, however
///          many requests are answered at once
pub fn spawn_working<T: Send + 'static>(
    work: impl FnOnce() -> T + Send + 'static,
) -> tokio::task::JoinHandle<T> {
    if !on() {
        return tokio::task::spawn_blocking(work);
    }

    let cause = ANSWERING.try_with(Cause::clone).ok();

    tokio::task::spawn_blocking(move || {
        let _working = Working::on(cause);

        work()
    })
}

// The thread's cause while it works, the one before given back whatever the work's end: tokio uses its
// blocking threads again for other requests
struct Working(Option<Cause>);

impl Working {
    fn on(cause: Option<Cause>) -> Self {
        Self(WORKING.with(|working| working.replace(cause)))
    }
}

impl Drop for Working {
    fn drop(&mut self) {
        let before = self.0.take();
        WORKING.with(|working| working.replace(before));
    }
}

/// Mark
///
/// Usage:  `let mut step = mark("version save");`, `step.count("bytes", n)`; the span ends as it is dropped.
/// Empty while nothing is recorded, or outside a request.
pub struct Mark(Option<Box<Open>>);

struct Open {
    sink: Arc<Sink>,
    span: Span,
    // The span's length by the clock that never goes back
    since: Instant,
}

/// mark
///
/// Args:    name: the step's, one of the spec's table
/// Returns: the step begun, a child of the request this thread works for
#[inline]
pub fn mark(name: &'static str) -> Mark {
    if !on() {
        return Mark(None);
    }

    WORKING.with(|working| {
        working.borrow().as_ref().map_or(Mark(None), |cause| {
            Mark::open(&cause.sink, name, cause.trace, Some(cause.id))
        })
    })
}

impl Mark {
    /// open
    ///
    /// Args:    sink: the recording's; name; trace, parent: the thread it is part of
    /// Returns: a span begun now
    pub fn open(
        sink: &Arc<Sink>,
        name: impl Into<String>,
        trace: [u8; 16],
        parent: Option<[u8; 8]>,
    ) -> Mark {
        let start = now();

        Mark(Some(Box::new(Open {
            sink: sink.clone(),
            span: Span {
                trace,
                id: random(),
                parent,
                name: name.into(),
                kind: Kind::Internal,
                start,
                end: start,
                facts: Vec::new(),
                failed: false,
            },
            since: Instant::now(),
        })))
    }

    /// around
    ///
    /// Args:    work: what the step does, on this thread
    /// Returns: what it gives, the steps marked meanwhile this one's children: a work no request asked for
    ///          (a bake) tells its waits and its writes too
    pub fn around<T>(&self, work: impl FnOnce() -> T) -> T {
        let _working = self.0.as_ref().map(|open| {
            Working::on(Some(Cause {
                sink: open.sink.clone(),
                trace: open.span.trace,
                id: open.span.id,
            }))
        });

        work()
    }

    /// span
    ///
    /// Returns: the span, to say more of it; None while nothing is recorded
    pub fn span(&mut self) -> Option<&mut Span> {
        self.0.as_mut().map(|open| &mut open.span)
    }

    /// count
    ///
    /// Args:    name: an attribute's, without `applied.`; value
    pub fn count(&mut self, name: &'static str, value: impl TryInto<i64>) {
        if let (Some(span), Ok(value)) = (self.span(), value.try_into()) {
            span.facts.push((name, Fact::Count(value)));
        }
    }

    /// forget
    ///
    /// Purpose: a step that did nothing worth a line
    pub fn forget(mut self) {
        self.0 = None;
    }

    /// elapsed_ms
    ///
    /// Returns: how long it has lasted, 0 while nothing is recorded
    pub fn elapsed_ms(&self) -> f64 {
        self.0
            .as_ref()
            .map_or(0.0, |open| open.since.elapsed().as_secs_f64() * 1000.0)
    }
}

impl Drop for Mark {
    fn drop(&mut self) {
        if let Some(open) = self.0.take() {
            let mut span = open.span;
            let length = u64::try_from(open.since.elapsed().as_nanos()).unwrap_or(0);
            span.end = span.start + length;
            open.sink.keep(span);
        }
    }
}

/// Held
///
/// Usage:  a connection to the project's file, held: used as the connection; let go as it is dropped, which
/// ends the step it was held for.
pub struct Held<G: DerefMut<Target = Connection>> {
    // Let go before the step ends: the fields are dropped in this order
    guard: G,
    step: Mark,
    // The rows the connection had written before
    before: u64,
}

impl<G: DerefMut<Target = Connection>> Deref for Held<G> {
    type Target = Connection;

    fn deref(&self) -> &Connection {
        &self.guard
    }
}

impl<G: DerefMut<Target = Connection>> DerefMut for Held<G> {
    fn deref_mut(&mut self) -> &mut Connection {
        &mut self.guard
    }
}

impl<G: DerefMut<Target = Connection>> Drop for Held<G> {
    fn drop(&mut self) {
        if self.step.0.is_none() {
            return;
        }

        let rows = self.guard.total_changes().saturating_sub(self.before);

        // The writer taken only to look (a picture already known): a read
        if rows == 0 {
            if let Some(span) = self.step.span() {
                span.name = "db read".into();
            }
        } else {
            self.step.count("rows", rows);
        }
    }
}

/// reading
///
/// Args:    readers: the project's
/// Returns: one of them, held: the wait for it and the time it is held are steps of the request (`db wait`,
///          `db read`)
pub fn reading(readers: &Readers) -> Result<Held<Reader<'_>>, DbError> {
    held(|| Ok(readers.take()), "db read")
}

/// writing
///
/// Args:    connection: the project's writer
/// Returns: as `reading`, the step named `db write`, with the rows written
pub fn writing(
    connection: &Mutex<Connection>,
) -> Result<Held<MutexGuard<'_, Connection>>, DbError> {
    held(
        || {
            connection
                .lock()
                .map_err(|_| DbError::from("A lock is poisoned."))
        },
        "db write",
    )
}

fn held<G: DerefMut<Target = Connection>>(
    take: impl FnOnce() -> Result<G, DbError>,
    name: &'static str,
) -> Result<Held<G>, DbError> {
    let wait = mark("db wait");
    let guard = take()?;
    drop(wait);
    let step = mark(name);
    let before = if step.0.is_some() {
        guard.total_changes()
    } else {
        0
    };

    Ok(Held {
        guard,
        step,
        before,
    })
}
