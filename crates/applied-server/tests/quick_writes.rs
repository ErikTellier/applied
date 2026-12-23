// A write calculates and says again only what it reaches (docs/specs/formulas.md, "As built"): what a line was
// worth, and what was said of it, goes from one write to the next. The danger is a block left showing an old value,
// so the example, which has every kind of line, is changed at random through the server's routes, by all that may
// change what a block shows: values, formulas, names, units, tolerances, lines and blocks deleted then given back,
// blocks copied, undone, done again, moved to another page, texts and fills changed by hand, arrows, sections, cases,
// the comma. After each change, everything is calculated and said afresh, and must be what the quick way left.
//
// APPLIED_WALK_STEPS and APPLIED_WALK_SEED ask for a longer walk or another one.

use crate::common;

use std::sync::Arc;

use applied_server::blocks::write_blocks;
use applied_server::flows::write_arrows;
use applied_server::http::App;
use applied_server::lines::Engine;
use applied_server::variables::{lines_json_with, read_variables};
use axum::http::StatusCode;
use common::{TempBoard, describe, plain, request, send_json, serve};
use rusqlite::Connection;
use serde_json::{Value, json};

const STEPS: u64 = 60;
const SEED: u64 = 20_261_223;

// Numbers drawn by chance, the same at every run (xorshift)
struct Chance(u64);

impl Chance {
    fn below(&mut self, count: usize) -> usize {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        (self.0 >> 11) as usize % count.max(1)
    }

    fn one<'a, T>(&mut self, of: &'a [T]) -> Option<&'a T> {
        of.get(self.below(of.len()))
    }
}

fn ids(connection: &Connection, sql: &str) -> Vec<i64> {
    connection
        .prepare(sql)
        .and_then(|mut found| found.query_map([], |row| row.get(0))?.collect())
        .expect(sql)
}

// The walk: what it changes, and what it may still undo
struct Walk<'a> {
    app: &'a Arc<App>,
    board: &'a TempBoard,
    chance: Chance,
    version: String,
    // What takes the last changes back: a route and its body
    undo: Vec<(&'static str, Value)>,
}

impl Walk<'_> {
    // A write; its answer, None when it was refused: a change drawn by chance may be
    async fn post(&self, uri: &str, body: &Value) -> Option<Value> {
        let answer = send_json(self.app, "POST", uri, body).await;
        assert!(
            answer.status.is_success() || answer.status == StatusCode::BAD_REQUEST,
            "{uri} {body}: {:?}",
            answer.json()
        );
        answer.status.is_success().then(|| answer.json())
    }

    async fn batch(&self, body: Value) -> Option<Value> {
        self.post(&format!("/v1/board/{}/changes", self.version), &body)
            .await
    }

    fn pick(&mut self, sql: &str) -> Option<i64> {
        let found = ids(&self.board.connect(), sql);
        self.chance.one(&found).copied()
    }

    fn line(&mut self) -> Option<i64> {
        self.pick("SELECT id FROM variable WHERE kind IN (1, 3) ORDER BY id")
    }

    // A line others read, more often than chance alone would give one
    fn read_line(&mut self) -> Option<i64> {
        self.pick(
            "SELECT id FROM variable WHERE kind = 1 AND EXISTS
               (SELECT 1 FROM variable AS reader WHERE reader.formula LIKE '%{' || variable.id || '}%')
             ORDER BY id",
        )
    }

    fn block(&mut self) -> Option<i64> {
        self.pick(
            "SELECT brick FROM brick_formula JOIN brick ON brick.id = brick
             WHERE gone IS NULL ORDER BY brick",
        )
    }

    fn input(&mut self) -> String {
        let read = self.line().unwrap_or(0);
        let name: String = self
            .board
            .connect()
            .query_row(
                "SELECT page.title || '.' || variable.name FROM variable
                   JOIN page ON page.id = home WHERE variable.id = ?1",
                [read],
                |row| row.get(0),
            )
            .unwrap_or_default();
        let name = name
            .replace('/', ".")
            .split('.')
            .map(|part| format!("'{part}'"))
            .collect::<Vec<_>>()
            .join(".");
        let number = self.chance.below(40) + 1;

        match self.chance.below(9) {
            0 => format!("= {name} * 2"),
            1 => format!("= {name} > {number}"),
            2 => format!("= {number} / 7"),
            3 => format!("= plot({name} * x, x = 0..{number})"),
            4 => format!("= nowhere{number} + 1"),
            5 => format!("= x -> x^2 + {number}"),
            6 => format!("{number} kg"),
            7 => format!("{number} mm"),
            _ => format!("{number}"),
        }
    }

    // Lines set, remembered as they were
    async fn set(&mut self, line: i64, mut entry: Value) -> Option<Value> {
        let connection = self.board.connect();
        let was = read_variables(&connection)
            .expect("the lines")
            .iter()
            .find(|one| one.id == line)?
            .stored_json();
        entry["id"] = json!(line);
        let done = self
            .post("/v1/variables", &json!({ "variables": [entry] }))
            .await?;
        self.undo
            .push(("/v1/variables", json!({ "variables": [was] })));
        Some(done)
    }

    async fn blocks(&mut self, blocks: Value) -> Option<Value> {
        let done = self
            .post("/v1/blocks", &json!({ "blocks": blocks }))
            .await?;
        self.undo
            .push(("/v1/blocks", json!({ "blocks": done["before"] })));
        Some(done)
    }

    // One change by chance: what it was, and whether it was taken
    async fn step(&mut self) -> (String, bool) {
        let kind = self.chance.below(24);
        let number = self.chance.below(50) as i64;
        let done = match kind {
            0 | 1 => {
                let Some(line) = self.read_line() else {
                    return ("no line read".into(), false);
                };
                self.set(line, json!({ "input": format!("{number}") }))
                    .await
            }
            2 | 3 => {
                let (line, input) = (self.line().unwrap_or(0), self.input());
                self.set(line, json!({ "input": input })).await
            }
            4 => {
                let line = self.read_line().unwrap_or(0);
                self.set(line, json!({ "name": format!("Named {number}") }))
                    .await
            }
            5 => {
                let line = self.line().unwrap_or(0);
                let unit = ["", "m", "kg", "mm", "%"][self.chance.below(5)];
                self.set(line, json!({ "unit": unit })).await
            }
            6 => {
                let line = self.read_line().unwrap_or(0);
                let tolerance = ["5 %", "0.5", "", "20 %"][self.chance.below(4)];
                self.set(line, json!({ "tolerance": tolerance })).await
            }
            7 => {
                let line = self.line().unwrap_or(0);
                let form = self.chance.below(3);
                self.set(line, json!({ "form": form, "loose": number % 2 == 0 }))
                    .await
            }
            // A line deleted, given back by an undo with its id
            8 | 9 => {
                let line = self.read_line().unwrap_or(0);
                let was = read_variables(&self.board.connect())
                    .expect("the lines")
                    .iter()
                    .find(|one| one.id == line)
                    .map(|one| one.stored_json());
                let done = self
                    .post("/v1/variables", &json!({ "delete": [line] }))
                    .await;
                self.undo
                    .push(("/v1/variables", json!({ "variables": [was] })));
                done
            }
            // A block's formula, its parts shown, its title, all undone by its state
            10 | 11 => {
                let (block, input) = (self.block(), self.input());
                self.blocks(json!([{ "brick": block, "input": input }]))
                    .await
            }
            12 => {
                let block = self.block();
                let shown = self.chance.below(7) + 1;
                self.blocks(json!([{ "brick": block, "shown": shown, "name": format!("Block {number} of it") }]))
                    .await
            }
            // A line shown by another block
            13 => {
                let (line, block) = (self.line(), self.block());
                self.blocks(json!([{ "brick": block, "show": line }])).await
            }
            // A block deleted, then made again from it
            14 => {
                let block = self.block();
                let done = self
                    .batch(json!({ "changes": [{ "op": "delete", "id": block }] }))
                    .await;
                self.undo.push((
                    "changes",
                    json!({ "changes": [{ "op": "create", "ref": "again", "brick": plain(number, 0) }],
                            "links": { "again": block } }),
                ));
                done
            }
            15 | 16 => {
                let (one, two) = (self.block(), self.block());
                self.batch(json!({
                    "changes": [
                        { "op": "create", "ref": "a", "brick": plain(number, 100) },
                        { "op": "create", "ref": "b", "brick": plain(number, 300) },
                    ],
                    "links": { "a": one, "b": two },
                }))
                .await
            }
            // By hand: a text, a fill, another page's inside
            17 => {
                let brick = self.pick("SELECT id FROM brick WHERE shape = 0 ORDER BY id");
                self.batch(json!({ "changes": [
                    { "op": "update", "id": brick, "fields": { "text": format!("{number} kg") } }
                ] }))
                .await
            }
            18 => {
                let block = self.block();
                let fill = self.chance.below(8);
                self.batch(json!({ "changes": [
                    { "op": "update", "id": block, "fields": { "fill": fill, "text": "by hand" } }
                ] }))
                .await
            }
            19 => {
                let (block, other) = (self.block(), self.block());
                let place: (f64, f64) = self
                    .board
                    .connect()
                    .query_row("SELECT x, y FROM brick WHERE id = ?1", [other], |row| {
                        Ok((row.get(0)?, row.get(1)?))
                    })
                    .expect("a place");
                self.batch(json!({ "changes": [
                    { "op": "update", "id": block, "fields": { "x": place.0 + 10.0, "y": place.1 + 10.0 } }
                ] }))
                .await
            }
            20 => {
                let (from, to) = (self.block(), self.block());
                self.batch(
                    json!({ "changes": [{ "op": "create", "kind": "arrow", "ref": "a", "arrow": {
                    "start": { "brick": from, "side": 1, "at": 0.5, "x": 120, "y": 30 },
                    "end": { "brick": to, "side": 3, "at": 0.5, "x": 400, "y": 30 },
                    "width": 1, "dashed": false, "startHead": 0, "endHead": 1, "bends": [],
                } }] }),
                )
                .await
            }
            21 => {
                let section = self.pick("SELECT id FROM variable_section ORDER BY id");
                self.post(
                    "/v1/variables",
                    &json!({ "sections": [{ "id": section, "title": format!("Part {number}") }] }),
                )
                .await
            }
            // Another case in use
            22 => {
                let listed = request(self.app, "GET", "/v1/variables", &[], Vec::new())
                    .await
                    .json();
                let mut cases = listed["cases"].as_array().cloned().unwrap_or_default();
                let page = cases.first().map(|case| case["page"].clone());
                cases.retain(|case| Some(&case["page"]) == page.as_ref());
                let used = self.chance.below(cases.len());

                for (at, case) in cases.iter_mut().enumerate() {
                    case["inUse"] = json!(at == used);
                }

                self.post(
                    "/v1/variables",
                    &json!({ "cases": [{ "page": page, "cases": cases }] }),
                )
                .await
            }
            _ => {
                self.post("/v1/numbers", &json!({ "comma": number % 2 == 0 }))
                    .await
            }
        };

        (format!("change {kind}, with {number}"), done.is_some())
    }

    // What a result says of a line beside its value, its name and its tolerance, which chance alone seldom meets:
    // a line that cannot be calculated renamed, then each tolerance changed, every time under lines that read it
    async fn said_of_others(&mut self) {
        // A copy's own formulas are its calculation's to change
        let line = self
            .pick(
                "SELECT id FROM variable WHERE kind = 1 AND source IS NULL AND EXISTS
                   (SELECT 1 FROM variable AS reader WHERE reader.formula LIKE '%{' || variable.id || '}%')
                 ORDER BY id",
            )
            .expect("a line read");
        let toleranced = ids(
            &self.board.connect(),
            "SELECT id FROM variable WHERE tolerance IS NOT NULL ORDER BY id",
        );
        assert!(!toleranced.is_empty(), "the example has tolerances");
        let mut changes = vec![
            (line, json!({ "input": "= 1 m + 1 s" })),
            (line, json!({ "name": "Called otherwise" })),
        ];
        changes.extend(
            toleranced
                .into_iter()
                .flat_map(|id| ["30 %", "1 %"].map(|by| (id, json!({ "tolerance": by })))),
        );

        for (id, entry) in changes {
            let what = format!("line {id} given {entry}");
            assert!(self.set(id, entry).await.is_some(), "{what}");
            self.check(&what).await;
        }
    }

    // The last change taken back, then done again when it is a block's
    async fn back(&mut self) -> (String, bool) {
        let Some((uri, body)) = self.undo.pop() else {
            return ("nothing to undo".into(), false);
        };
        let done = match uri {
            "changes" => self.batch(body.clone()).await,
            _ => self.post(uri, &body).await,
        };

        if self.chance.below(2) == 0
            && let Some(before) = done.as_ref().and_then(|done| done.get("before"))
        {
            self.post("/v1/blocks", &json!({ "blocks": before })).await;
        }

        (format!("undo at {uri}"), done.is_some())
    }

    // What the board shows and what the page is told, beside the same with nothing kept from before
    async fn check(&self, after: &str) {
        let told = request(self.app, "GET", "/v1/variables", &[], Vec::new())
            .await
            .json();
        let described = describe(self.app).await;
        let mut connection = self.board.connect();
        let strays = ids(
            &connection,
            "SELECT variable.id FROM variable JOIN variable_section AS held ON held.id = section
             WHERE variable.name <> CASE held.title WHEN '' THEN '' ELSE held.title || '/' END
                                    || replace(variable.name, rtrim(variable.name, replace(variable.name, '/', '')), '')",
        );
        assert!(
            strays.is_empty(),
            "{after}: the lines {strays:?} are not named by their section"
        );
        let transaction = connection
            .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
            .expect("a transaction");
        let afresh = Engine::load_afresh(&transaction).expect("the lines");
        let whole = lines_json_with(&transaction, &afresh).expect("the lines' JSON");
        let quick = Engine::load(&transaction).expect("the lines");
        let short = lines_json_with(&transaction, &quick).expect("the lines' JSON");

        // Read from its text as the page reads it: the last figure of a number may differ once read
        let whole: Value = serde_json::from_str(&whole.to_string()).expect("JSON");
        let short: Value = serde_json::from_str(&short.to_string()).expect("JSON");

        for (one, other) in [
            (&told, "the page"),
            (&described, "the board's description"),
            (&short, "the next write"),
        ] {
            let count = |of: &Value| of["variables"].as_array().map(Vec::len);
            assert_eq!(count(one), count(&whole), "{after}: the lines {other} has");

            for (is, should) in one["variables"]
                .as_array()
                .into_iter()
                .flatten()
                .zip(whole["variables"].as_array().into_iter().flatten())
            {
                assert_eq!(is, should, "{after}: a line as {other} has it");
            }
        }

        let seq = applied_server::agents::journal::change_counter(&transaction).expect("a count");
        write_blocks(&transaction, &afresh).expect("the blocks");
        write_arrows(&transaction, &afresh).expect("the arrows");
        let old = ids(
            &transaction,
            &format!("SELECT brick_id FROM brick_change WHERE seq > {seq}"),
        );
        let arrows = ids(
            &transaction,
            &format!("SELECT arrow_id FROM arrow_change WHERE seq > {seq}"),
        );
        assert!(
            old.is_empty() && arrows.is_empty(),
            "{after}: the blocks {old:?} and the arrows {arrows:?} showed something old"
        );
    }
}

fn asked(name: &str, usual: u64) -> u64 {
    std::env::var(name)
        .ok()
        .and_then(|given| given.parse().ok())
        .unwrap_or(usual)
}

#[test]
fn a_write_leaves_every_block_as_calculating_all_would() {
    let board = crate::gallery::seeded();

    serve(&board, async |app| {
        let mut walk = Walk {
            app: &app,
            board: &board,
            chance: Chance(asked("APPLIED_WALK_SEED", SEED)),
            version: describe(&app).await["version"].to_string(),
            undo: Vec::new(),
        };
        walk.check("the example opened").await;
        walk.said_of_others().await;
        let steps = asked("APPLIED_WALK_STEPS", STEPS);
        let mut taken = 0;

        for step in 0..steps {
            let (what, done) = if walk.chance.below(4) == 0 {
                walk.back().await
            } else {
                walk.step().await
            };
            taken += u64::from(done);

            if done {
                walk.check(&format!("step {step}, {what}")).await;
            }
        }

        assert!(taken * 2 > steps, "{taken} changes taken of {steps}");
    });
}
