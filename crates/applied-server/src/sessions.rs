// The recordings of sessions (docs/specs/session-recorder.md, step S1): a folder a recording, holding the
// files of the spec's "The files of a recording". The page sends what it timed every two seconds
// (session_routes.rs); the server adds its own spans (trace.rs) and its memory every second. Everything is
// written as it comes, a whole line or a whole block at a time, so that a recording survives an app closed or
// crashed: only its last second or two are lost, and session.json, written again at each sending, is found
// without its end, which `list` then gives it.
//
// One recording runs at a time: another started ends it. It stops by itself after LIMITS, or when its page has
// said nothing for SILENT.

use std::collections::HashSet;
use std::fs::{File, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, Weak};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use serde_json::{Map, Value, json};

use crate::db::DbError;
use crate::trace::{Fact, Kind, Mark, Sink, Span, now, random};

/// The files' version, in session.json.
const VERSION: u64 = 1;

/// How many recordings are kept, those pinned aside.
pub const KEPT: usize = 20;

/// How often the server writes its spans and its memory.
const EVERY: Duration = Duration::from_secs(1);

/// How long a page may say nothing before its recording is over: a page out of sight has its timers run once
/// a minute.
const SILENT: Duration = Duration::from_secs(90);

const DESCRIPTION: &str = "session.json";
const TRACES: &str = "traces.jsonl";
const METRICS: &str = "metrics.jsonl";
const FRAMES: &str = "frames.bin";

// A block of frames.bin: its mark, its count, then a row's columns, one f64 and eight f32
const BLOCK_MARK: &[u8; 4] = b"SRF1";
const BLOCK_HEAD: usize = 8;
const ROW_BYTES: usize = 8 + 8 * 4;

/// Limits
///
/// Usage:  what ends a recording by itself: its length, its size on the disk.
#[derive(Clone, Copy)]
pub struct Limits {
    pub length: Duration,
    pub bytes: u64,
}

/// An hour, or 200 MB.
pub const LIMITS: Limits = Limits {
    length: Duration::from_secs(60 * 60),
    bytes: 200 * 1024 * 1024,
};

/// Stopped
///
/// Usage:  why a recording ended, as session.json says it.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Stopped {
    Person,
    Length,
    Size,
    Closed,
}

impl Stopped {
    /// word
    ///
    /// Returns: it as session.json has it
    pub fn word(self) -> &'static str {
        match self {
            Self::Person => "person",
            Self::Length => "length",
            Self::Size => "size",
            Self::Closed => "closed",
        }
    }
}

// The recording under way
struct Running {
    id: String,
    folder: PathBuf,
    sink: Arc<Sink>,
    // session.json as it was last written
    description: Map<String, Value>,
    bytes: u64,
    since: Instant,
    // When the page was last heard of
    heard: Instant,
    // The numbers of what it sent, written
    parts: HashSet<u64>,
}

/// Appended
///
/// Usage:  what became of what a page sent: written, let go since the recording had ended (why), or sent to
/// none there is.
#[derive(PartialEq, Eq, Debug)]
pub enum Appended {
    Written,
    Over(String),
    Unknown,
}

/// Sessions
///
/// Usage:  a server's recordings: `start`, `append` what the page sends, `stop`; `list`, `pin`, `delete`.
/// Its server ends the one under way as it goes (`close`).
pub struct Sessions {
    folder: PathBuf,
    place: &'static str,
    limits: Limits,
    running: Mutex<Option<Running>>,
}

impl Sessions {
    /// new
    ///
    /// Args:    folder: where a folder a recording is made, itself made at the first; desktop: whether the
    ///          desktop app is around the server; limits: LIMITS but in the tests
    /// Returns: the recordings of that folder, none under way; nothing read nor written yet
    pub fn new(folder: PathBuf, desktop: bool, limits: Limits) -> Arc<Self> {
        Arc::new(Self {
            folder,
            place: if desktop { "desktop" } else { "browser" },
            limits,
            running: Mutex::new(None),
        })
    }

    fn running(&self) -> Result<std::sync::MutexGuard<'_, Option<Running>>, DbError> {
        self.running
            .lock()
            .map_err(|_| DbError::from("The recordings' lock is poisoned."))
    }

    /// sink
    ///
    /// Returns: where the spans of the recording under way go; None while there is none
    pub fn sink(&self) -> Option<Arc<Sink>> {
        if !crate::trace::on() {
            return None;
        }

        self.running()
            .ok()?
            .as_ref()
            .map(|running| running.sink.clone())
    }

    /// work
    ///
    /// Args:    name: a work of the server's own (a bake), which no request asked for
    /// Returns: it begun, a thread of its own; nothing while there is no recording
    pub fn work(&self, name: &'static str) -> Option<Mark> {
        self.sink()
            .map(|sink| Mark::open(&sink, name, random(), None))
    }

    /// start
    ///
    /// Returns: the id of a recording begun, its folder's name; the one under way ended (`closed`), the
    ///          oldest of those kept past KEPT removed
    pub fn start(&self) -> Result<String, DbError> {
        let mut running = self.running()?;

        if let Some(before) = running.take() {
            before.end(Stopped::Closed)?;
        }

        std::fs::create_dir_all(&self.folder)?;
        self.make_room()?;
        let started = now();
        let mut at = started;
        let (id, folder) = loop {
            let id = id_of(at);
            let folder = self.folder.join(&id);

            match std::fs::create_dir(&folder) {
                Ok(()) => break (id, folder),
                // Another server's, begun in the same millisecond
                Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => {
                    at += 1_000_000;
                }
                Err(error) => return Err(error.into()),
            }
        };
        let mut machine = Map::new();

        if let Some(memory) = machine_memory() {
            machine.insert("memory".into(), json!(memory));
        }

        let mut description = Map::new();
        description.insert("version".into(), json!(VERSION));
        description.insert("id".into(), json!(id));
        description.insert("started".into(), json!(iso(started)));
        description.insert(
            "app".into(),
            json!({ "version": env!("CARGO_PKG_VERSION") }),
        );
        description.insert("place".into(), json!(self.place));
        description.insert("machine".into(), Value::Object(machine));
        description.insert("pinned".into(), json!(false));
        let begun = Running {
            id: id.clone(),
            folder,
            sink: Sink::new(),
            description,
            bytes: 0,
            since: Instant::now(),
            heard: Instant::now(),
            parts: HashSet::new(),
        };
        begun.describe()?;

        // There from the start, so that a recording cut short still has its three files
        for file in [TRACES, METRICS, FRAMES] {
            File::create(begun.folder.join(file))?;
        }

        *running = Some(begun);

        Ok(id)
    }

    /// watch
    ///
    /// Args:    id: a recording just started; must run inside tokio
    /// Purpose: the server's spans and memory written every second, and the limits looked at, until it ends
    ///          or the server goes
    pub fn watch(self: &Arc<Self>, id: String) {
        let sessions = Arc::downgrade(self);
        tokio::spawn(async move {
            loop {
                tokio::time::sleep(EVERY).await;
                let (sessions, id) = (Weak::clone(&sessions), id.clone());
                let goes_on = tokio::task::spawn_blocking(move || {
                    sessions
                        .upgrade()
                        .is_some_and(|sessions| sessions.tick(&id).unwrap_or(false))
                })
                .await;

                if !goes_on.unwrap_or(false) {
                    return;
                }
            }
        });
    }

    /// tick
    ///
    /// Args:    id: a recording
    /// Returns: whether it still runs, what the server timed since written, its memory with it
    pub fn tick(&self, id: &str) -> Result<bool, DbError> {
        let mut held = self.running()?;
        let Some(running) = held.as_mut().filter(|running| running.id == id) else {
            return Ok(false);
        };
        running.write_spans()?;

        if let Some(memory) = server_memory() {
            running.line(METRICS, &memory_line(memory))?;
        }

        let over = if running.since.elapsed() >= self.limits.length {
            Some(Stopped::Length)
        } else if running.bytes >= self.limits.bytes {
            Some(Stopped::Size)
        } else if running.heard.elapsed() >= SILENT {
            Some(Stopped::Closed)
        } else {
            None
        };

        if let (Some(why), Some(running)) = (over, over.and_then(|_| held.take())) {
            running.end(why)?;
            return Ok(false);
        }

        Ok(true)
    }

    /// append
    ///
    /// Args:    id: a recording; sent: what its page timed since the last time (`Sent`)
    /// Returns: what became of it; an error when the disk refused it
    pub fn append(&self, id: &str, sent: &Sent) -> Result<Appended, DbError> {
        let mut held = self.running()?;

        if let Some(running) = held.as_mut().filter(|running| running.id == id) {
            running.heard = Instant::now();

            // Sent again, its answer lost: written once
            if sent.part.is_none_or(|part| !running.parts.contains(&part)) {
                running.write(sent)?;
                running.parts.extend(sent.part);
            }

            if sent.last
                && let Some(running) = held.take()
            {
                running.end(Stopped::Closed)?;
            }

            return Ok(Appended::Written);
        }

        drop(held);

        Ok(self.read(id).map_or(Appended::Unknown, |description| {
            let why = description.get("stopped").and_then(Value::as_str);

            Appended::Over(why.unwrap_or(Stopped::Closed.word()).to_owned())
        }))
    }

    /// stop
    ///
    /// Args:    id: a recording; why: what ends it
    /// Returns: its folder, once everything is written; one already ended is left as it is; None for no such
    ///          recording
    pub fn stop(&self, id: &str, why: Stopped) -> Result<Option<PathBuf>, DbError> {
        let ended = {
            let mut running = self.running()?;

            if running.as_ref().is_some_and(|running| running.id == id) {
                running.take()
            } else {
                None
            }
        };

        if let Some(running) = ended {
            running.end(why)?;
        }

        Ok(self.read(id).map(|_| self.folder.join(id)))
    }

    /// close
    ///
    /// Purpose: the server goes: the recording under way ends, everything written
    pub fn close(&self) {
        if let Ok(mut running) = self.running()
            && let Some(running) = running.take()
        {
            let _ = running.end(Stopped::Closed);
        }
    }

    /// list
    ///
    /// Returns: the recordings kept, the latest first: each one's session.json, and `bytes`, its size on the
    ///          disk, `running` for the one under way; one cut short given its end
    pub fn list(&self) -> Result<Vec<Value>, DbError> {
        let running = self.running()?.as_ref().map(|running| running.id.clone());
        let mut found: Vec<Value> = self
            .ids()
            .into_iter()
            .rev()
            .filter_map(|id| {
                let mut description = self.read(&id)?;

                if running.as_deref() != Some(&id) && !description.contains_key("ended") {
                    self.end_lost(&id, &mut description);
                }

                description.insert("bytes".into(), json!(size_of(&self.folder.join(&id))));
                description.insert("running".into(), json!(running.as_deref() == Some(&id)));

                Some(Value::Object(description))
            })
            .collect();
        found.truncate(1_000);

        Ok(found)
    }

    /// file
    ///
    /// Args:    id: a recording; name: one of its files
    /// Returns: where it is; None for no such recording, or for any other name, which keeps a request inside
    ///          the folder
    pub fn file(&self, id: &str, name: &str) -> Option<PathBuf> {
        self.read(id)?;

        [DESCRIPTION, TRACES, METRICS, FRAMES]
            .contains(&name)
            .then(|| self.folder.join(id).join(name))
            .filter(|path| path.is_file())
    }

    /// pin
    ///
    /// Args:    id: a recording; pinned: whether it is kept whatever comes after it
    /// Returns: whether there is such a recording
    pub fn pin(&self, id: &str, pinned: bool) -> Result<bool, DbError> {
        let mut held = self.running()?;

        if let Some(running) = held.as_mut().filter(|running| running.id == id) {
            running.description.insert("pinned".into(), json!(pinned));
            running.describe()?;
            return Ok(true);
        }

        let Some(mut description) = self.read(id) else {
            return Ok(false);
        };
        description.insert("pinned".into(), json!(pinned));
        describe(&self.folder.join(id), &description)?;

        Ok(true)
    }

    /// delete
    ///
    /// Args:    id: a recording that ended
    /// Returns: whether it was there and is gone; false too for the one under way
    pub fn delete(&self, id: &str) -> Result<bool, DbError> {
        let under_way = self
            .running()?
            .as_ref()
            .is_some_and(|running| running.id == id);

        if under_way || self.read(id).is_none() {
            return Ok(false);
        }

        std::fs::remove_dir_all(self.folder.join(id))?;

        Ok(true)
    }

    // The recordings' ids, the oldest first: the folders named as one, whatever else is there left alone
    fn ids(&self) -> Vec<String> {
        let mut ids: Vec<String> = std::fs::read_dir(&self.folder)
            .into_iter()
            .flatten()
            .flatten()
            .filter_map(|entry| entry.file_name().into_string().ok())
            .filter(|name| is_id(name))
            .collect();
        ids.sort_unstable();

        ids
    }

    // A recording's session.json; None for a name that is not one, which keeps a request inside the folder
    fn read(&self, id: &str) -> Option<Map<String, Value>> {
        if !is_id(id) {
            return None;
        }

        let text = std::fs::read(self.folder.join(id).join(DESCRIPTION)).ok()?;

        match serde_json::from_slice(&text) {
            Ok(Value::Object(description)) => Some(description),
            _ => None,
        }
    }

    // Whether a recording with no end is another server's, still under way: its session.json was written
    // a moment ago (the end-to-end stands share a folder)
    fn elsewhere(&self, id: &str) -> bool {
        written(&self.folder.join(id))
            .and_then(|at| SystemTime::now().duration_since(at).ok())
            .is_some_and(|since| since < SILENT)
    }

    // A recording whose app was closed or crashed: it ended when it was last written
    fn end_lost(&self, id: &str, description: &mut Map<String, Value>) {
        let folder = self.folder.join(id);

        if self.elsewhere(id) {
            return;
        }

        if let Some(since) = written(&folder).and_then(|at| at.duration_since(UNIX_EPOCH).ok()) {
            let at = u64::try_from(since.as_nanos()).unwrap_or(0);
            description.insert("ended".into(), json!(iso(at)));
            description.insert("stopped".into(), json!(Stopped::Closed.word()));
            let _ = describe(&folder, description);
        }
    }

    // The oldest recordings removed, those pinned aside, so that KEPT are left with the one to come
    fn make_room(&self) -> Result<(), DbError> {
        let loose: Vec<String> = self
            .ids()
            .into_iter()
            .filter(|id| {
                self.read(id).is_none_or(|description| {
                    description.get("pinned") != Some(&json!(true))
                        && (description.contains_key("ended") || !self.elsewhere(id))
                })
            })
            .collect();
        let past = (loose.len() + 1).saturating_sub(KEPT);

        for id in &loose[..past] {
            std::fs::remove_dir_all(self.folder.join(id))?;
        }

        Ok(())
    }
}

impl Running {
    // What the page sent, checked as it was read (`Sent`), written
    fn write(&mut self, sent: &Sent) -> Result<(), DbError> {
        if let Some(frames) = &sent.frames {
            self.add(FRAMES, frames)?;
        }

        if let Some(traces) = &sent.traces {
            self.line(TRACES, traces)?;
        }

        if let Some(metrics) = &sent.metrics {
            self.line(METRICS, metrics)?;
        }

        for (key, value) in &sent.about {
            match (self.description.get_mut(key), value) {
                (Some(Value::Object(known)), Value::Object(more)) => {
                    known.extend(more.clone());
                }
                _ => {
                    self.description.insert(key.clone(), value.clone());
                }
            }
        }

        self.describe()
    }

    fn write_spans(&mut self) -> Result<(), DbError> {
        let spans = self.sink.take();

        if spans.is_empty() {
            return Ok(());
        }

        self.line(TRACES, &spans_line(&spans))
    }

    // A line of a .jsonl, written in one go
    fn line(&mut self, file: &str, value: &Value) -> Result<(), DbError> {
        let mut bytes = serde_json::to_vec(value)?;
        bytes.push(b'\n');

        self.add(file, &bytes)
    }

    fn add(&mut self, file: &str, bytes: &[u8]) -> Result<(), DbError> {
        OpenOptions::new()
            .append(true)
            .create(true)
            .open(self.folder.join(file))?
            .write_all(bytes)?;
        self.bytes += bytes.len() as u64;

        Ok(())
    }

    fn describe(&self) -> Result<(), DbError> {
        describe(&self.folder, &self.description)
    }

    // Everything written, and why it ended
    fn end(mut self, why: Stopped) -> Result<(), DbError> {
        self.write_spans()?;
        self.description.insert("ended".into(), json!(iso(now())));
        self.description.insert("stopped".into(), json!(why.word()));

        self.describe()
    }
}

/// Sent
///
/// Usage:  what a page sends of its recording, read and checked: its frames (blocks of frames.bin), its spans
/// and its metrics (an OTLP request each), and what session.json says of the page.
#[derive(Debug, Default)]
pub struct Sent {
    frames: Option<Vec<u8>>,
    traces: Option<Value>,
    metrics: Option<Value>,
    about: Map<String, Value>,
    // Its number, when the page may send it twice: an answer lost on the way
    part: Option<u64>,
    // Whether it is the page's last, as it goes
    pub last: bool,
}

impl Sent {
    /// parse
    ///
    /// Args:    body: `{ part?, frames?, traces?, metrics?, about?, last? }`, the frames in base64
    /// Returns: it, or what is wrong with it, in words
    /// Purpose: a file is only ever added whole lines and whole blocks, and session.json what the spec lists
    pub fn parse(mut body: Value) -> Result<Sent, &'static str> {
        let frames = match body.get("frames") {
            None => None,
            Some(frames) => {
                let bytes = frames
                    .as_str()
                    .and_then(|text| STANDARD.decode(text).ok())
                    .ok_or("frames: not base64")?;

                if !whole_blocks(&bytes) {
                    return Err("frames: not whole blocks");
                }

                Some(bytes)
            }
        };
        let mut request = |name: &str, only: &str| match body.get_mut(name) {
            None => Ok(None),
            Some(Value::Object(request))
                if request.len() == 1 && request.get(only).is_some_and(Value::is_array) =>
            {
                Ok(Some(Value::Object(std::mem::take(request))))
            }
            Some(_) => Err("not an OTLP request"),
        };
        let traces = request("traces", "resourceSpans")?;
        let metrics = request("metrics", "resourceMetrics")?;

        Ok(Sent {
            frames,
            traces,
            metrics,
            about: about(body.get("about")),
            part: body.get("part").and_then(Value::as_u64),
            last: body.get("last") == Some(&json!(true)),
        })
    }
}

// What session.json takes from the page: the figures and short words the spec lists, and nothing else
fn about(given: Option<&Value>) -> Map<String, Value> {
    let mut kept = Map::new();
    let Some(given) = given.and_then(Value::as_object) else {
        return kept;
    };

    if let Some(cost) = given.get("cost").filter(|cost| cost.is_number()) {
        kept.insert("cost".into(), cost.clone());
    }

    if let Some(commit) = given.get("commit").and_then(Value::as_str)
        && (7..=40).contains(&commit.len())
        && commit.bytes().all(|byte| byte.is_ascii_hexdigit())
    {
        kept.insert("app".into(), json!({ "commit": commit }));
    }

    if let Some(machine) = given.get("machine").and_then(Value::as_object) {
        let mut said = Map::new();

        for name in ["cores", "rate", "width", "height", "pixel_ratio"] {
            if let Some(value) = machine.get(name).filter(|value| value.is_number()) {
                said.insert(name.into(), value.clone());
            }
        }

        if let Some(gpu) = machine.get("gpu").and_then(Value::as_str) {
            said.insert(
                "gpu".into(),
                json!(gpu.chars().take(200).collect::<String>()),
            );
        }

        kept.insert("machine".into(), Value::Object(said));
    }

    if let Some(journey) = given.get("journey").and_then(Value::as_object) {
        let word = |name: &str| {
            journey
                .get(name)
                .and_then(Value::as_str)
                .filter(|word| is_word(word))
        };

        if let (Some(name), Some(play)) =
            (word("name"), journey.get("play").and_then(Value::as_u64))
        {
            let mut said = json!({ "name": name, "play": play });

            if let Some(run) = word("run") {
                said["run"] = json!(run);
            }

            kept.insert("journey".into(), said);
        }
    }

    kept
}

// A journey's name or run: a short word, no path nor sentence
fn is_word(word: &str) -> bool {
    (1..=64).contains(&word.len())
        && word
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || b"-_.".contains(&byte))
}

// Whether bytes are blocks of frames.bin, one after another, nothing over
fn whole_blocks(mut bytes: &[u8]) -> bool {
    while !bytes.is_empty() {
        if bytes.len() < BLOCK_HEAD || &bytes[..4] != BLOCK_MARK {
            return false;
        }

        let count = u32::from_le_bytes([bytes[4], bytes[5], bytes[6], bytes[7]]) as usize;
        let Some(rest) = count
            .checked_mul(ROW_BYTES)
            .and_then(|length| bytes.get(BLOCK_HEAD + length..))
        else {
            return false;
        };
        bytes = rest;
    }

    true
}

// session.json written beside, then put in its place: it is never found half written
fn describe(folder: &Path, description: &Map<String, Value>) -> Result<(), DbError> {
    let text = serde_json::to_vec_pretty(description)?;
    let (whole, part) = (
        folder.join(DESCRIPTION),
        folder.join(format!("{DESCRIPTION}.part")),
    );
    std::fs::write(&part, &text)?;

    // Held open by a reader for a moment, on Windows: written over instead
    if std::fs::rename(&part, &whole).is_err() {
        std::fs::write(&whole, &text)?;
        let _ = std::fs::remove_file(&part);
    }

    Ok(())
}

fn written(folder: &Path) -> Option<SystemTime> {
    std::fs::metadata(folder.join(DESCRIPTION))
        .and_then(|file| file.modified())
        .ok()
}

fn size_of(folder: &Path) -> u64 {
    std::fs::read_dir(folder)
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|entry| entry.metadata().ok())
        .map(|file| file.len())
        .sum()
}

// A recording's folder: `2026-12-23T10-15-30-123`, digits and dashes at their places
fn is_id(name: &str) -> bool {
    const SHAPE: &[u8] = b"0000-00-00T00-00-00-000";

    name.len() == SHAPE.len()
        && name.bytes().zip(SHAPE).all(|(byte, shape)| {
            if *shape == b'0' {
                byte.is_ascii_digit()
            } else {
                byte == *shape
            }
        })
}

fn id_of(at: u64) -> String {
    iso(at).trim_end_matches('Z').replace([':', '.'], "-")
}

/// iso
///
/// Args:    at: ns since the epoch
/// Returns: that time in ISO 8601, UTC, to the millisecond
pub fn iso(at: u64) -> String {
    let ms = at / 1_000_000;
    let (days, in_day) = (ms / 86_400_000, ms % 86_400_000);
    // The civil date from a count of days (Howard Hinnant's algorithm), years beginning in March
    let shifted = days + 719_468;
    let era = shifted / 146_097;
    let of_era = shifted % 146_097;
    let year_of_era = (of_era - of_era / 1_460 + of_era / 36_524 - of_era / 146_096) / 365;
    let of_year = of_era - (365 * year_of_era + year_of_era / 4 - year_of_era / 100);
    let shifted_month = (5 * of_year + 2) / 153;
    let day = of_year - (153 * shifted_month + 2) / 5 + 1;
    let month = if shifted_month < 10 {
        shifted_month + 3
    } else {
        shifted_month - 9
    };
    let year = year_of_era + era * 400 + u64::from(month <= 2);

    format!(
        "{year:04}-{month:02}-{day:02}T{:02}:{:02}:{:02}.{:03}Z",
        in_day / 3_600_000,
        in_day / 60_000 % 60,
        in_day / 1_000 % 60,
        in_day % 1_000
    )
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|byte| format!("{byte:02x}")).collect()
}

fn resource() -> Value {
    json!({ "attributes": [
        { "key": "service.name", "value": { "stringValue": "applied-server" } },
        { "key": "service.version", "value": { "stringValue": env!("CARGO_PKG_VERSION") } },
    ] })
}

// Spans as one OTLP request
fn spans_line(spans: &[Span]) -> Value {
    let spans: Vec<Value> = spans.iter().map(span_json).collect();

    json!({ "resourceSpans": [{
        "resource": resource(),
        "scopeSpans": [{ "scope": { "name": "applied" }, "spans": spans }],
    }] })
}

fn span_json(span: &Span) -> Value {
    let facts: Vec<Value> = span
        .facts
        .iter()
        .map(|(name, fact)| {
            // OpenTelemetry's own names have a dot; the others are ours
            let key = if name.contains('.') {
                (*name).to_owned()
            } else {
                format!("applied.{name}")
            };
            let value = match fact {
                Fact::Count(count) => json!({ "intValue": count.to_string() }),
                Fact::Word(word) => json!({ "stringValue": word }),
            };

            json!({ "key": key, "value": value })
        })
        .collect();
    let mut line = json!({
        "traceId": hex(&span.trace),
        "spanId": hex(&span.id),
        "name": span.name,
        "kind": match span.kind { Kind::Internal => 1, Kind::Server => 2 },
        "startTimeUnixNano": span.start.to_string(),
        "endTimeUnixNano": span.end.to_string(),
        "attributes": facts,
    });

    if let Some(parent) = span.parent {
        line["parentSpanId"] = json!(hex(&parent));
    }

    if span.failed {
        line["status"] = json!({ "code": 2 });
    }

    line
}

fn memory_line(bytes: u64) -> Value {
    json!({ "resourceMetrics": [{
        "resource": resource(),
        "scopeMetrics": [{ "scope": { "name": "applied" }, "metrics": [{
            "name": "applied.server.memory",
            "unit": "By",
            "gauge": { "dataPoints": [{
                "timeUnixNano": now().to_string(),
                "asInt": bytes.to_string(),
            }] },
        }] }],
    }] })
}

// The memory this process holds and the machine's, asked of Windows itself: no library for two calls
#[cfg(windows)]
mod memory {
    use std::ffi::c_void;

    // PROCESS_MEMORY_COUNTERS
    #[repr(C)]
    #[derive(Default)]
    struct Counters {
        size: u32,
        page_faults: u32,
        peak_working_set: usize,
        working_set: usize,
        quotas: [usize; 4],
        page_file: usize,
        peak_page_file: usize,
    }

    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn GetCurrentProcess() -> *mut c_void;
        fn K32GetProcessMemoryInfo(process: *mut c_void, counters: *mut Counters, size: u32)
        -> i32;
        fn GetPhysicallyInstalledSystemMemory(kilobytes: *mut u64) -> i32;
    }

    pub fn server() -> Option<u64> {
        let size = u32::try_from(size_of::<Counters>()).ok()?;
        let mut counters = Counters {
            size,
            ..Counters::default()
        };
        // SAFETY: `counters` is a PROCESS_MEMORY_COUNTERS of the size given, written by the call alone; the
        // process's own handle is never closed
        let known = unsafe { K32GetProcessMemoryInfo(GetCurrentProcess(), &mut counters, size) };

        (known != 0).then_some(counters.working_set as u64)
    }

    pub fn machine() -> Option<u64> {
        let mut kilobytes = 0;
        // SAFETY: the call writes the one number it is given
        let known = unsafe { GetPhysicallyInstalledSystemMemory(&mut kilobytes) };

        (known != 0).then_some(kilobytes * 1024)
    }
}

// Elsewhere, what Linux says of them; none where it does not (a figure missing rather than a wrong one)
#[cfg(not(windows))]
mod memory {
    fn kilobytes(file: &str, name: &str) -> Option<u64> {
        let text = std::fs::read_to_string(file).ok()?;
        let line = text.lines().find_map(|line| line.strip_prefix(name))?;

        line.split_whitespace().next()?.parse::<u64>().ok()
    }

    pub fn server() -> Option<u64> {
        kilobytes("/proc/self/status", "VmRSS:").map(|kilobytes| kilobytes * 1024)
    }

    pub fn machine() -> Option<u64> {
        kilobytes("/proc/meminfo", "MemTotal:").map(|kilobytes| kilobytes * 1024)
    }
}

fn server_memory() -> Option<u64> {
    memory::server()
}

fn machine_memory() -> Option<u64> {
    memory::machine()
}

#[cfg(test)]
mod tests {
    use super::{BLOCK_MARK, Sent, id_of, is_id, iso, machine_memory, server_memory, whole_blocks};
    use serde_json::json;

    #[test]
    fn writes_a_time_as_iso_says() {
        assert_eq!(iso(0), "1970-01-01T00:00:00.000Z");
        assert_eq!(iso(951_782_400_000_000_000), "2000-02-29T00:00:00.000Z");
        assert_eq!(iso(1_798_020_930_123_456_789), "2026-12-23T10:15:30.123Z");
        assert_eq!(id_of(1_798_020_930_123_456_789), "2026-12-23T10-15-30-123");
    }

    #[test]
    fn knows_a_recordings_id_from_a_path() {
        assert!(is_id("2026-12-23T10-15-30-123"));

        for name in [
            "",
            "..",
            "../../boards",
            "2026-12-23T10-15-30-12a",
            "2026-12-23",
        ] {
            assert!(!is_id(name), "{name}");
        }
    }

    #[test]
    fn takes_whole_blocks_alone() {
        let mut block = BLOCK_MARK.to_vec();
        block.extend(2u32.to_le_bytes());
        block.extend([0; 80]);
        assert!(whole_blocks(&block));
        assert!(whole_blocks(&[block.clone(), block.clone()].concat()));
        assert!(!whole_blocks(&block[..87]));
        block.push(0);
        assert!(!whole_blocks(&block));
    }

    #[test]
    fn keeps_of_the_page_what_the_spec_lists() {
        let sent = Sent::parse(json!({ "about": {
            "title": "My garden",
            "place": "C:\\garden",
            "commit": "not one",
            "machine": { "cores": 8, "gpu": "A card", "user": "someone" },
            "journey": { "name": "a tour of my garden", "play": 1 },
        } }))
        .unwrap();
        assert_eq!(
            serde_json::to_value(&sent.about).unwrap(),
            json!({ "machine": { "cores": 8, "gpu": "A card" } })
        );
        assert!(Sent::parse(json!({ "traces": { "text": "words" } })).is_err());
    }

    #[test]
    fn asks_the_system_for_the_memory() {
        let (server, machine) = (server_memory().unwrap(), machine_memory().unwrap());
        assert!(
            server > 1024 * 1024 && server < machine,
            "{server} of {machine}"
        );
    }
}
