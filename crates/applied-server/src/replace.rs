// Find and replace (docs/specs/one-simple-app.md, item 31): words written on the whiteboards changed for others, on one
// page or on all of them. The same reading of the texts says what will change and changes it, so what a person was
// shown is what is done. One page is one step: the answer holds what puts each page back, which the page posts as any
// batch, so the step is undone from that page's own history.
//
// The words alone are read: a link, a formula among them and a line a calculation writes are never touched, and a line
// keeps its kind and its style. Left out: the names of a database (its tables, its relations, its groups), those of the
// variables, the titles of the pages, and what is locked. A copy of a prefab follows its original. A small table is
// changed cell by cell, each cell a place: its widths, its alignments and its fills are never read as words.

use std::collections::{HashMap, HashSet};
use std::sync::Arc;

use applied_contracts::brick::{MAX_TEXT_LENGTH, SHAPE_FRAME, SHAPE_TEXT, SIZING_HUG, inside_at};
use applied_contracts::change::BrickFields;
use applied_contracts::fold::fold;
use applied_contracts::grid::{GRID_MARK, MAX_CELL_LENGTH, cell_text, read_grid, write_grid};
use applied_contracts::layout::{Sizes, sizes_of};
use applied_contracts::rich_text::{
    LINE_DIVIDER, LINE_NAME, LINE_PLOT, RichLine, RunPart, parse_lines, split_runs, untoned,
    write_lines, write_link, write_run,
};
use axum::Router;
use axum::body::Bytes;
use axum::extract::{Query, State};
use axum::routing::{get, post};
use rusqlite::{Connection, OptionalExtension};
use serde_json::{Value, json};

use crate::agents::board::{arrow_held, locked_around, save_changes_json, wrapped_height};
use crate::agents::journal::{Recorder, read_arrow};
use crate::agents::layout::{hugged_box, relayout};
use crate::agents::tree::Touched;
use crate::agents::visual::hugs_text;
use crate::agents::{Region, ToolError};
use crate::changes::read_brick;
use crate::db::DbError;
use crate::http::{Answer, App, HttpError, blocking, json_body};
use crate::notebook::DATABASE;
use crate::project::{ARROWS_HOLDING, BRICKS_HOLDING, register_fold};

use crate::trace::reading;
use crate::variable_routes::{ok, write};

// The places a preview lists at most, and the letters it shows on each side of what it found
const PLACES_SHOWN: usize = 200;
const LETTERS_AROUND: usize = 32;

// The longest words looked for, and written in their place
const MAX_WORDS: usize = 200;

/// routes
///
/// Returns: the routes of the find and replace, under /v1, for api_routes
pub fn routes() -> Router<Arc<App>> {
    Router::new()
        .route("/v1/replace", get(replace_get))
        .route("/v1/replace", post(replace_post))
        .route("/v1/replace/undo", post(undo_post))
}

// What is asked: the words, those in their place, the page alone when one is given, and the objects alone when
// they are (a step done again changes what it had changed)
struct Ask {
    find: Vec<char>,
    with: String,
    // Whether what stands in for a word with a capital takes one: when neither was typed with any
    follows: bool,
    page: Option<i64>,
    only: Option<HashSet<(bool, i64)>>,
}

impl Ask {
    fn of(find: &str, with: &str, page: Option<i64>) -> Result<Self, HttpError> {
        let find: Vec<char> = find.trim().chars().collect();

        if find.is_empty() || find.len() > MAX_WORDS || with.chars().count() > MAX_WORDS {
            return Err(HttpError::new(
                400,
                format!("find, with: words of {MAX_WORDS} characters at most"),
            ));
        }

        // One line, with none of the characters that mark a run or a line
        let with: String = with
            .chars()
            .filter(|c| !('\u{E000}'..='\u{F8FF}').contains(c))
            .map(|c| if c.is_control() { ' ' } else { c })
            .collect();
        let follows =
            !find.iter().copied().any(char::is_uppercase) && !with.chars().any(char::is_uppercase);

        Ok(Self {
            find,
            with,
            follows,
            page,
            only: None,
        })
    }

    // What stands in for the words found, written as they are
    fn instead(&self, found: &[char]) -> String {
        let mut letters = found.iter().filter(|c| c.is_alphabetic());

        if !self.follows || !found.first().is_some_and(|c| c.is_uppercase()) {
            return self.with.clone();
        }

        if found.iter().filter(|c| c.is_alphabetic()).count() > 1
            && letters.all(|c| c.is_uppercase())
        {
            return self.with.to_uppercase();
        }

        let mut with = self.with.chars();
        with.next()
            .map(|first| first.to_uppercase().chain(with).collect())
            .unwrap_or_default()
    }
}

// The first words found in a text, with what is around them
struct Shown {
    before: String,
    found: String,
    with: String,
    after: String,
}

// An object whose text changes
struct Place {
    page: i64,
    arrow: bool,
    id: i64,
    at: [f64; 4],
    was: String,
    text: String,
    // Where the words are in it, and how many times: once for a text, once a cell for a small table
    found: Vec<(Shown, usize)>,
}

impl Place {
    fn times(&self) -> usize {
        self.found.iter().map(|(_, times)| times).sum()
    }
}

// What a replacement does: the texts it changes, in the order of the pages, and how many it leaves as they are:
// locked, or that it would make unreadable (too long, a mark of a style made or lost, a free text emptied)
#[derive(Default)]
struct Plan {
    places: Vec<Place>,
    locked: usize,
    kept: usize,
}

fn same_letter(a: char, b: char) -> bool {
    a == b || a.to_lowercase().eq(b.to_lowercase())
}

// Words with those looked for changed: how many times, the first told in `shown`
fn changed_words(ask: &Ask, words: &str, out: &mut String, shown: &mut Option<Shown>) -> usize {
    let letters: Vec<char> = words.chars().collect();
    let long = ask.find.len();
    let mut times = 0;
    let mut at = 0;

    while at < letters.len() {
        let found = letters
            .get(at..at + long)
            .filter(|part| part.iter().zip(&ask.find).all(|(&a, &b)| same_letter(a, b)));
        let Some(found) = found else {
            out.push(letters[at]);
            at += 1;
            continue;
        };
        let with = ask.instead(found);
        out.push_str(&with);
        times += 1;

        if shown.is_none() {
            let around = |part: &[char]| untoned(&part.iter().collect::<String>());
            *shown = Some(Shown {
                before: around(&letters[at.saturating_sub(LETTERS_AROUND)..at]),
                found: found.iter().collect(),
                with,
                after: around(&letters[at + long..(at + long + LETTERS_AROUND).min(letters.len())]),
            });
        }

        at += long;
    }

    times
}

// A line's text with its words changed, its formulas and its links as they are
fn changed_text(ask: &Ask, text: &str, shown: &mut Option<Shown>) -> (String, usize) {
    let mut out = String::with_capacity(text.len());
    let mut times = 0;

    for part in split_runs(text) {
        match part {
            RunPart::Words(words) => times += changed_words(ask, words, &mut out, shown),
            RunPart::Run(run) => out.push_str(&write_run(&run)),
            RunPart::Link(link) => out.push_str(&write_link(&link)),
        }
    }

    (out, times)
}

// A text once changed: None when it holds none of the words, Err when it would not be read again as it was, or would
// be too long
fn changed(ask: &Ask, text: &str, rich: bool) -> Result<Option<(String, usize, Shown)>, ()> {
    let mut shown = None;
    let (now, times) = if rich {
        let mut times = 0;
        let lines: Vec<RichLine> = parse_lines(text)
            .into_iter()
            .map(|line| {
                if line.kind == LINE_DIVIDER || (LINE_NAME..=LINE_PLOT).contains(&line.kind) {
                    return line;
                }

                let (text, found) = changed_text(ask, &line.text, &mut shown);
                times += found;
                RichLine { text, ..line }
            })
            .collect();
        let now = write_lines(&lines);
        // A line left with no words has no style to keep
        let same = parse_lines(&now).iter().zip(&lines).all(|(read, meant)| {
            read == meant || (meant.text.is_empty() && read.kind == meant.kind)
        });

        if times > 0 && !same {
            return Err(());
        }

        (now, times)
    } else {
        changed_text(ask, text, &mut shown)
    };

    match shown {
        Some(shown) if now != text => {
            if now.chars().count() > MAX_TEXT_LENGTH {
                Err(())
            } else {
                Ok(Some((now, times, shown)))
            }
        }
        _ => Ok(None),
    }
}

// A small table once changed, cell by cell, as `changed` says it, with where; and how many of its cells are left as they
// are, being too long
type Changed = Result<Option<(String, Vec<(Shown, usize)>)>, ()>;

fn changed_cells(ask: &Ask, text: &str) -> (Changed, usize) {
    let Some(mut grid) = read_grid(text) else {
        return (Ok(None), 0);
    };
    let mut found = Vec::new();
    let mut left = 0;

    for cell in grid.rows.iter_mut().flatten() {
        match changed(ask, &cell.text, false) {
            Ok(None) => {}
            Ok(Some((now, times, shown))) if now.chars().count() <= MAX_CELL_LENGTH => {
                cell.text = cell_text(&now);
                found.push((shown, times));
            }
            _ => left += 1,
        }
    }

    if found.is_empty() {
        return (Ok(None), left);
    }

    // Too long as a whole, it is left whole
    let now = write_grid(&grid);
    match read_grid(&now) {
        Some(_) => (Ok(Some((now, found))), left),
        None => (Err(()), 0),
    }
}

// What a replacement does, nothing written
fn plan(connection: &Connection, ask: &Ask) -> Result<Plan, DbError> {
    let mut plan = Plan::default();
    let mut pages: HashMap<i64, (usize, i64, i64)> = HashMap::new();
    let mut statement =
        connection.prepare("SELECT region, id, kind FROM page ORDER BY section, ord")?;
    let mut rows = statement.query([])?;

    while let Some(row) = rows.next()? {
        pages.insert(row.get(0)?, (pages.len(), row.get(1)?, row.get(2)?));
    }

    drop(rows);
    register_fold(connection)?;
    let wanted = fold(&ask.find.iter().collect::<String>());
    let mut ordered: Vec<(usize, Place)> = Vec::new();

    for (arrow, sql) in [(false, BRICKS_HOLDING), (true, ARROWS_HOLDING)] {
        let mut statement = connection.prepare(sql)?;
        let mut rows = statement.query([&wanted])?;

        while let Some(row) = rows.next()? {
            let id: i64 = row.get(0)?;
            let at = [row.get(2)?, row.get(3)?, row.get(4)?, row.get(5)?];
            let Some(&(place, page, kind)) = pages.get(&i64::from(inside_at(at[0], at[1]))) else {
                continue;
            };
            let database = kind == DATABASE;

            if ask.page.is_some_and(|only| only != page)
                || ask
                    .only
                    .as_ref()
                    .is_some_and(|only| !only.contains(&(arrow, id)))
                || (database && arrow)
            {
                continue;
            }

            let was: String = row.get(1)?;
            let (now, left) = if was.starts_with(GRID_MARK) {
                changed_cells(ask, &was)
            } else {
                let now = changed(ask, &was, row.get::<_, i64>(7)? != 0);
                (
                    now.map(|now| now.map(|(text, times, shown)| (text, vec![(shown, times)]))),
                    0,
                )
            };

            if matches!(now, Ok(None)) && left == 0 {
                continue;
            }

            let locked = if arrow {
                if crate::flows::is_written(connection, id)? {
                    continue;
                }

                let Some(arrow) = read_arrow(connection, id)? else {
                    continue;
                };
                arrow.locked || arrow_held(connection, &arrow).map_err(told)?
            } else {
                let Some(brick) = read_brick(connection, id)? else {
                    continue;
                };
                let named = brick.shape == SHAPE_FRAME && !database;

                if (!hugs_text(brick.shape) && !named) || crate::blocks::is_block(connection, id)? {
                    continue;
                }

                // A free text of no words would be left on the board with nothing to see
                if brick.shape == SHAPE_TEXT
                    && matches!(&now, Ok(Some((now, ..))) if now.trim().is_empty())
                {
                    plan.kept += 1;
                    continue;
                }

                brick.locked || locked_around(connection, &brick).map_err(told)?
            };

            match now {
                _ if locked => plan.locked += 1,
                Ok(Some((text, found))) => {
                    plan.kept += left;
                    ordered.push((
                        place,
                        Place {
                            page,
                            arrow,
                            id,
                            at,
                            was,
                            text,
                            found,
                        },
                    ));
                }
                Ok(None) => plan.kept += left,
                Err(()) => plan.kept += 1,
            }
        }
    }

    // A prefab's copy says what its original says: changed with it, it goes on following it
    let said: HashMap<i64, String> = ordered
        .iter()
        .filter(|(_, place)| !place.arrow)
        .map(|(_, place)| (place.id, place.was.clone()))
        .collect();
    let mut source = connection.prepare("SELECT source FROM prefab_part WHERE brick = ?1")?;

    ordered.sort_by_key(|(at, _)| *at);

    for (_, place) in ordered {
        let from: Option<i64> = if place.arrow {
            None
        } else {
            source.query_row([place.id], |row| row.get(0)).optional()?
        };

        if from.and_then(|from| said.get(&from)) != Some(&place.was) {
            plan.places.push(place);
        }
    }

    Ok(plan)
}

fn told(error: ToolError) -> DbError {
    DbError::from(error.0)
}

// A brick with its text changed, at the size the board would give it had someone typed that text: what hugs its
// text goes on hugging it, a box grows when its lines need more room
fn resized(before: &BrickFields, text: &str) -> BrickFields {
    let mut after = BrickFields {
        text: text.to_owned(),
        ..before.clone()
    };

    if !hugs_text(after.shape) {
        return after;
    }

    let hugs = Sizes {
        width: SIZING_HUG,
        height: SIZING_HUG,
    };

    if let Some(sizes) = sizes_of(after.sizing, after.hand_sized) {
        (after.width, after.height) = hugged_box(&after, Some(sizes), None);
    } else if after.shape == SHAPE_TEXT && !after.hand_sized {
        (after.width, after.height) = hugged_box(&after, Some(hugs), None);
    } else {
        let needed = wrapped_height(&after);

        if after.shape == SHAPE_TEXT || (needed > after.height && needed > wrapped_height(before)) {
            after.height = needed;
        }
    }

    after
}

// One page's texts written, its layouts placed again: what puts the page back
fn write_page(connection: &Connection, places: &[Place]) -> Result<Value, DbError> {
    let Some(first) = places.first() else {
        return Ok(json!([]));
    };
    let mut recorder = Recorder::start(connection)?;
    let mut touched = Touched::default();
    let mut changes = Vec::with_capacity(places.len());

    for place in places {
        if place.arrow {
            changes.push(json!({
                "kind": "arrow", "op": "update", "id": place.id, "fields": { "text": place.text },
            }));
            continue;
        }

        let Some(before) = read_brick(connection, place.id)? else {
            continue;
        };
        let after = resized(&before, &place.text);
        let mut fields = json!({ "text": place.text });

        if after.width != before.width || after.height != before.height {
            fields["width"] = json!(after.width);
            fields["height"] = json!(after.height);
        }

        touched.changed.push(place.id);
        changes.push(json!({ "op": "update", "id": place.id, "fields": fields }));
    }

    let region = Region::of(inside_at(first.at[0], first.at[1]));
    save_changes_json(connection, Some(&mut recorder), changes).map_err(told)?;
    relayout(connection, &region, &touched, &mut recorder).map_err(told)?;

    Ok(recorder.undo(connection)?["changes"].take())
}

// What will change: `{ places, times, objects, pages, locked, kept }`, PLACES_SHOWN places at most
fn preview(plan: &Plan) -> Value {
    let places: Vec<Value> = plan
        .places
        .iter()
        .flat_map(|place| place.found.iter().map(move |found| (place, found)))
        .take(PLACES_SHOWN)
        .map(|(place, (shown, times))| {
            json!({
                "page": place.page,
                "kind": if place.arrow { "arrow" } else { "brick" },
                "id": place.id,
                "x": place.at[0],
                "y": place.at[1],
                "width": place.at[2],
                "height": place.at[3],
                "times": times,
                "before": shown.before,
                "found": shown.found,
                "with": shown.with,
                "after": shown.after,
            })
        })
        .collect();
    let pages: HashSet<i64> = plan.places.iter().map(|place| place.page).collect();

    json!({
        "places": places,
        "times": plan.places.iter().map(Place::times).sum::<usize>(),
        "objects": plan.places.len(),
        "listed": plan.places.iter().map(|place| place.found.len()).sum::<usize>(),
        "pages": pages.len(),
        "locked": plan.locked,
        "kept": plan.kept,
    })
}

// `?find=&with=&page=`: what a replacement would change, on that page or on all of them
async fn replace_get(
    State(app): State<Arc<App>>,
    Query(asked): Query<HashMap<String, String>>,
) -> Answer {
    let given = |name: &str| asked.get(name).map(String::as_str).unwrap_or_default();
    let ask = Ask::of(
        given("find"),
        given("with"),
        asked.get("page").and_then(|page| page.parse().ok()),
    )?;
    let found = blocking(move || {
        let connection = reading(&app.reader)?;
        Ok(preview(&plan(&connection, &ask)?))
    })
    .await?;

    ok(&found)
}

// `{ find, with, page?, only?: { bricks, arrows } }`: the words changed, in one transaction; `{ times, pages: [{ page,
// bricks, arrows, undo }] }`, `undo` the batch that puts that page back
async fn replace_post(State(app): State<Arc<App>>, body: Bytes) -> Answer {
    let body = json_body(&body)?;
    let words = |name: &str| body.get(name).and_then(Value::as_str).unwrap_or_default();
    let mut ask = Ask::of(
        words("find"),
        words("with"),
        body.get("page").and_then(Value::as_i64),
    )?;
    ask.only = body
        .get("only")
        .filter(|only| only.is_object())
        .map(|only| {
            [("bricks", false), ("arrows", true)]
                .into_iter()
                .flat_map(|(name, arrow)| {
                    only.get(name)
                        .and_then(Value::as_array)
                        .into_iter()
                        .flatten()
                        .filter_map(Value::as_i64)
                        .map(move |id| (arrow, id))
                })
                .collect()
        });

    let done = write(&app, move |connection| {
        let plan = plan(connection, &ask)?;
        let mut pages = Vec::new();

        for places in plan.places.chunk_by(|a, b| a.page == b.page) {
            let ids = |arrow: bool| -> Vec<i64> {
                places
                    .iter()
                    .filter(|place| place.arrow == arrow)
                    .map(|place| place.id)
                    .collect()
            };
            pages.push(json!({
                "page": places[0].page,
                "bricks": ids(false),
                "arrows": ids(true),
                "undo": write_page(connection, places)?,
            }));
        }

        Ok(json!({
            "times": plan.places.iter().map(Place::times).sum::<usize>(),
            "pages": pages,
        }))
    })
    .await?;

    ok(&done)
}

// `{ changes }`: a page put back by what a replacement answered. What was deleted or locked since is left as it is:
// it must not keep the rest from coming back
async fn undo_post(State(app): State<Arc<App>>, body: Bytes) -> Answer {
    let mut body = json_body(&body)?;
    let Some(Value::Array(changes)) = body.get_mut("changes").map(Value::take) else {
        return Err(HttpError::new(400, "changes: a list"));
    };

    if changes.iter().any(|change| change["op"] != "update") {
        return Err(HttpError::new(400, "changes: updates alone"));
    }

    let done = write(&app, move |connection| {
        let mut kept = Vec::with_capacity(changes.len());

        for change in changes {
            let id = change["id"].as_i64().unwrap_or_default();
            let there = if change["kind"] == "arrow" {
                read_arrow(connection, id)?.is_some_and(|arrow| !arrow.locked)
            } else {
                read_brick(connection, id)?.is_some_and(|brick| !brick.locked)
            };

            if there {
                kept.push(change);
            }
        }

        let count = kept.len();
        save_changes_json(connection, None, kept).map_err(told)?;
        Ok(json!({ "changed": count }))
    })
    .await?;

    ok(&done)
}

#[cfg(test)]
mod tests {
    use super::*;
    use applied_contracts::rich_text::{LinkKind, TextLink};

    fn now(find: &str, with: &str, text: &str, rich: bool) -> Option<String> {
        let ask = Ask::of(find, with, None).unwrap_or_else(|_| panic!("words"));
        changed(&ask, text, rich)
            .unwrap_or_else(|()| panic!("left out"))
            .map(|(text, ..)| text)
    }

    #[test]
    fn changes_the_words_whatever_their_capitals_and_keeps_them() {
        assert_eq!(
            now("kestrel", "falcon", "Kestrel, KESTREL and kestrels", false).as_deref(),
            Some("Falcon, FALCON and falcons")
        );
        assert_eq!(
            now("kestrel", "iPhone", "Kestrel", false).as_deref(),
            Some("iPhone")
        );
        assert_eq!(now("élan", "x", "elan", false), None);
        // Nothing but the capitals changes: said as nothing to change
        assert_eq!(now("a", "a", "A a", false), None);
    }

    #[test]
    fn keeps_the_lines_their_style_and_what_is_not_words() {
        let link = write_link(&TextLink {
            kind: LinkKind::Page,
            id: 4,
            url: "",
            gone: false,
            text: "The plan",
        });
        let text = format!("# **plan**\n- [x] _the plan_\nsee {link}, a plan\n\u{E001}plan");
        assert_eq!(
            now("plan", "route", &text, true),
            Some(format!(
                "# **route**\n- [x] _the route_\nsee {link}, a route\n\u{E001}plan"
            ))
        );
        // Emptied, a line keeps its kind
        assert_eq!(now("plan", "", "- **plan**", true).as_deref(), Some("- "));
    }

    #[test]
    fn leaves_a_text_it_would_make_another() {
        let ask = |with: &str| Ask::of("plan", with, None).unwrap_or_else(|_| panic!("words"));
        // A line of words made a rule, a title or bold by what is written
        assert!(changed(&ask("---"), "plan", true).is_err());
        assert!(changed(&ask("# a"), "plan", true).is_err());
        assert!(changed(&ask("**a**"), "plan", true).is_err());
        assert!(changed(&ask("a plan"), &"plan ".repeat(1_000), false).is_err());
    }
}
