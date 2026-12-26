// The variables' routes (docs/specs/variables-and-prefabs.md, step 2), apart from http.rs: the
// project's variables read and set, the links of bricks to numbers and styles, the colours a page
// paints with and a colour changed on a whole page. Each write runs in one transaction of the
// writer, so a variable changed and the bricks that follow it are one step for every page.
//
// A page's colours are counted once a change: the count, which reads every chunk of the page, is
// kept by the board's version and last change, so that the inspector asking again while nothing
// changed costs nothing.

use std::collections::HashMap;
use std::sync::Arc;

use axum::Router;
use axum::body::Bytes;
use axum::extract::{Path as UrlPath, State};
use axum::http::StatusCode;
use axum::routing::{get, post};
use rusqlite::{Connection, TransactionBehavior};
use serde_json::{Value, json};

use crate::changes::BatchError;
use crate::db::DbError;
use crate::http::{
    Answer, App, HttpError, blocking, integer, json_body, json_response, lock, region_of,
};
use crate::listed::Lines;
use crate::trace::{reading, spawn_working, writing};
use crate::variables::{
    PaintKey, RecolourTo, STYLE_FIELD, link_counts, linked_bricks, links_of, page_colours,
    painted_on_page, recolour_page, set_links, set_variables,
};
use applied_contracts::brick::parse_hex;

type Asked = axum::extract::Query<HashMap<String, String>>;

/// The colours of the pages counted last: by region, the board's version and last change. Kept by the
/// app, so another project opened in the same process never reads them.
pub(crate) type CountedColours = HashMap<i64, ((i64, i64), Arc<Value>)>;

/// routes
///
/// Returns: the variables' routes, under /v1, for api_routes
pub fn routes() -> Router<Arc<App>> {
    Router::new()
        .route("/v1/variables", get(variables_get).post(variables_post))
        .route("/v1/variables/{id}/bricks", get(variable_bricks))
        .route("/v1/variables/trial", post(trial_post))
        .route("/v1/variables/sets", get(sets_get))
        .route("/v1/variables/curve", post(curve_post))
        .route("/v1/variables/find", post(find_post))
        .route("/v1/pages/{id}/uses", get(uses_get))
        .route("/v1/numbers", post(numbers_post))
        .route("/v1/links", get(links_get).post(links_post))
        .route("/v1/blocks", post(blocks_post))
        .route("/v1/text-formulas", post(text_formula_post))
        .route("/v1/text-formulas/{id}", get(text_formula_get))
        .route("/v1/links/{kind}/{id}", get(link_get))
        .route("/v1/pages/{id}/colours", get(colours_get))
        .route("/v1/pages/{id}/recolour", post(recolour_post))
}

pub(crate) fn ok(value: &Value) -> Answer {
    Ok(json_response(
        StatusCode::OK,
        serde_json::to_vec(value).unwrap_or_default(),
    ))
}

// A refusal of the variables' writes with its status, or the store's error
fn refusal(error: DbError) -> HttpError {
    match error.downcast::<BatchError>() {
        Ok(error) => HttpError::new(error.status, error.message),
        Err(error) => HttpError::from(error),
    }
}

// A write in one transaction of the writer; the baker woken when a brick was logged or the
// preview is to be painted again
pub(crate) async fn write<T: Send + 'static>(
    app: &Arc<App>,
    work: impl FnOnce(&Connection) -> Result<T, DbError> + Send + 'static,
) -> Result<T, HttpError> {
    let writer = app.writer.clone();
    let done = spawn_working(move || -> Result<T, DbError> {
        let mut connection = writing(&writer)?;
        let transaction = connection.transaction_with_behavior(TransactionBehavior::Immediate)?;
        let done = work(&transaction)?;
        transaction.commit()?;
        Ok(done)
    })
    .await
    .map_err(|error| HttpError::from(DbError::from(error.to_string())))?
    .map_err(refusal)?;
    app.baker.changed();
    app.baker.page_painted();

    Ok(done)
}

// The lines as a write leaves them, at its end, for its answer: they are kept for the trials that follow
fn answer_lines(app: &App, connection: &Connection) -> Result<(Value, Lines), DbError> {
    let digest = crate::lines::digest(connection)?;
    let engine = match crate::lines::handed_engine(digest) {
        Some(engine) => engine,
        None => crate::lines::Engine::load(connection)?,
    };
    let mut lines = crate::variables::lines_json_with(connection, &engine)?;
    app.keep_lines(digest, engine)?;
    let variables = Lines::of(&lines["variables"].take())?;

    Ok((lines, variables))
}

// A write's answer, with the variables it left: those that differ from the list the page said it had
// (`known`, the stamp it was given with it) when it is remembered, else all of them
fn ok_with(app: &App, answer: &Value, variables: &Lines, known: Option<&str>) -> Answer {
    let known = {
        let mut listed = lock(&app.listed)?;
        let known = listed.find(known);
        listed.keep(&variables.listed);
        known
    };

    Ok(json_response(
        StatusCode::OK,
        variables.within(
            serde_json::to_vec(answer).map_err(|error| DbError::from(error.to_string()))?,
            known.as_deref(),
        ),
    ))
}

// The stamp of the list of variables the page that asks has, if it gave one
fn known_list(body: &Value) -> Option<String> {
    body.get("known").and_then(Value::as_str).map(str::to_owned)
}

// The variables, and how many bricks follow each number or style: `{ variables, links }`
async fn variables_get(State(app): State<Arc<App>>) -> Answer {
    let found = blocking(move || {
        let connection = reading(&app.reader)?;
        let mut lines = crate::variables::lines_json_with(&connection, &*app.engine(&connection)?)?;
        let links: serde_json::Map<String, Value> = link_counts(&connection)?
            .into_iter()
            .map(|(id, count)| (id.to_string(), json!(count)))
            .collect();

        lines["links"] = json!(links);

        Ok(lines)
    })
    .await?;

    ok(&found)
}

// Variables set, made and deleted (crate::variables::set_variables): answered with all of them,
// those made by the order given, the variables pages made for them (a variable made with no page
// when the project had none: docs/specs/variables-pages.md, item 16, whose undo takes that page
// away too), the last change logged and the links a deletion cut
async fn variables_post(State(app): State<Arc<App>>, body: Bytes) -> Answer {
    let body = json_body(&body)?;
    let known = known_list(&body);
    let kept = app.clone();
    let (done, variables) = write(&app, move |connection| {
        crate::lines::expect_engine();
        let before = variables_pages(connection)?;
        let done = set_variables(connection, &body)?;
        let made: Vec<i64> = variables_pages(connection)?
            .into_iter()
            .filter(|page| !before.contains(page))
            .collect();
        let (mut lines, variables) = answer_lines(&kept, connection)?;
        let answer = json!({
            "sections": lines["sections"].take(),
            "arrows": lines["arrows"].take(),
            "cases": lines["cases"].take(),
            "created": done.created,
            "filled": done.filled,
            "createdPages": made,
            "createdSections": done.sections,
            "seq": done.seq,
            "links": done.links.iter().map(|(brick, field, variable)| json!({ "brick": brick, "field": field, "variable": variable })).collect::<Vec<_>>(),
        });

        Ok((answer, variables))
    })
    .await?;

    ok_with(&app, &done, &variables, known.as_deref())
}

// The variables pages' ids, in the order they were made
fn variables_pages(connection: &Connection) -> Result<Vec<i64>, DbError> {
    let mut statement = connection.prepare("SELECT id FROM page WHERE kind = 1 ORDER BY id")?;
    let ids = statement
        .query_map([], |row| row.get(0))?
        .collect::<Result<Vec<i64>, _>>()?;

    Ok(ids)
}

// Blocks made to calculate, changed, or taken back to a state (crate::blocks::set_blocks): answered
// with all the variables, the blocks' states before and after, for the undo and the redo, the bricks
// written with what a page draws of them, and the last change logged
async fn blocks_post(State(app): State<Arc<App>>, body: Bytes) -> Answer {
    let body = json_body(&body)?;
    let known = known_list(&body);
    let kept = app.clone();
    let (done, variables) = write(&app, move |connection| {
        crate::lines::expect_engine();
        let since = crate::agents::journal::change_counter(connection)?;
        let mut done = crate::blocks::set_blocks(connection, &body)?;
        done["changed"] = json!(crate::blocks::changed_since(connection, since)?);
        done["changedArrows"] = json!(crate::blocks::arrows_since(connection, since)?);

        let (mut lines, variables) = answer_lines(&kept, connection)?;

        for key in ["sections", "arrows", "comma", "cases"] {
            done[key] = lines[key].take();
        }

        done["seq"] = json!(crate::agents::journal::change_counter(connection)?);

        Ok((done, variables))
    })
    .await?;

    ok_with(&app, &done, &variables, known.as_deref())
}

// A formula to put among the words of a text (crate::text_formulas::make): `{ run, text }`, what the text is to
// hold. Nothing else changes until a text with it is saved
async fn text_formula_post(State(app): State<Arc<App>>, body: Bytes) -> Answer {
    let body = json_body(&body)?;
    let made = write(&app, move |connection| {
        crate::text_formulas::make(connection, &body)
    })
    .await?;

    ok(&made)
}

// A formula of a text as its field shows it: `{ run, input, shown, line? }`
async fn text_formula_get(State(app): State<Arc<App>>, UrlPath(id): UrlPath<String>) -> Answer {
    let id = integer(&id)?;
    let found = blocking(move || {
        let connection = reading(&app.reader)?;
        crate::text_formulas::said(&connection, id)
    })
    .await?
    .ok_or_else(|| HttpError::new(404, "No such formula."))?;

    ok(&found)
}

// Lines calculated without writing (docs/specs/formulas.md, step 2): `{ lines: [{ id, input }] }`
// answered `{ results: { id: result }, blocks: [{ brick, text, fill }], arrows: [{ arrow, text }] }`, for
// the lines given and every line they change, with what the blocks that show them and the arrows' labels
// would show. A line not made yet is given the `home` it is typed on; `case` is the page's case it is tried
// in, the one in use when there is none
async fn trial_post(State(app): State<Arc<App>>, body: Bytes) -> Answer {
    let body = json_body(&body)?;
    let mut lines = body
        .get("lines")
        .and_then(Value::as_array)
        .cloned()
        .ok_or_else(|| HttpError::new(400, "lines: a list of { id, input }"))?;
    let case = body.get("case").and_then(Value::as_i64);
    let found = blocking(move || {
        let connection = reading(&app.reader)?;
        let mut engine = app.engine(&connection)?;

        // Tried in a case that is not in use: its values below those tried
        if let Some(id) = case
            && let Some(case) = crate::cases::cases_json(&connection)?
                .iter()
                .find(|case| case["id"] == json!(id) && case["inUse"] == json!(false))
        {
            let other = crate::lines::Engine::load(&connection)?;
            let sheet = crate::cases::in_case(&other, case).0;
            engine = Arc::new(other.in_sheet(sheet));
        }

        // What a block's arrows bring, read by the first formula that does
        let typed = lines.iter().find_map(|line| {
            let input = line.get("input")?.as_str()?.to_lowercase();

            if !input.contains("arriving") && !input.contains("leaving") {
                return None;
            }

            Some((line.get("id")?.as_i64()?, line.get("brick")?.as_i64()?))
        });

        if case.is_none() && typed.is_some() {
            engine = Arc::new(crate::lines::Engine::load_typed(&connection, typed)?);
        }

        for line in &mut lines {
            if let Some(input) = line.get("input").and_then(Value::as_str) {
                line["input"] = json!(crate::boxes::resolved(&connection, input)?);
            }

            if let Some(home) = line.get("home").and_then(Value::as_i64) {
                line["page"] = json!(crate::blocks::page_title(&connection, home)?);
            }
        }

        let shown = crate::blocks::shown_lines(&connection)?;
        let holds = |group, line| crate::boxes::held(&connection, group, line).unwrap_or_default();
        let tried = match engine.trial(&lines, &shown, &holds) {
            Ok(tried) => tried,
            Err(message) => return Ok(Err(message)),
        };
        let arrows = json!(crate::flows::labels(
            &connection,
            &tried.carried,
            engine.comma
        )?);
        let blocks = json!(crate::blocks::faces(
            &connection,
            &engine,
            &tried.on_blocks
        )?);

        Ok(Ok(format!(
            r#"{{"results":{},"arrows":{arrows},"blocks":{blocks}}}"#,
            tried.results
        )))
    })
    .await?
    .map_err(|message| HttpError::new(400, message))?;

    Ok(json_response(StatusCode::OK, found.into_bytes()))
}

// The formulas of a variables page as on paper, by the ids of their lines (docs/specs/formulas-for-people.md, item
// 30): `{ sets: { "12": "…" } }`. Apart from the lines themselves, which every page of the project has
async fn sets_get(State(app): State<Arc<App>>, axum::extract::Query(query): Asked) -> Answer {
    let page = integer(query.get("page").map_or("", String::as_str))?;
    let found = blocking(move || {
        let connection = reading(&app.reader)?;
        let engine = app.engine(&connection)?;
        let lines: Vec<i64> = connection
            .prepare_cached("SELECT id FROM variable WHERE home = ?1 AND formula <> ''")?
            .query_map([page], |row| row.get(0))?
            .collect::<Result<_, _>>()?;
        let none = serde_json::Map::new();
        let sets: serde_json::Map<String, Value> = lines
            .into_iter()
            .filter_map(|id| Some((id.to_string(), json!(*engine.set_line(id, &none, "")?.0))))
            .collect();

        Ok(json!({ "sets": sets }))
    })
    .await?;

    ok(&found)
}

// "Try a range": `{ line, of, from, to, count? }`, answered by crate::lines::Engine::curve
async fn curve_post(State(app): State<Arc<App>>, body: Bytes) -> Answer {
    let body = json_body(&body)?;
    let number = |key: &str| {
        body.get(key)
            .and_then(Value::as_f64)
            .ok_or_else(|| HttpError::new(400, format!("{key}: a number")))
    };
    let (line, of) = (number("line")? as i64, number("of")? as i64);
    let (from, to) = (number("from")?, number("to")?);
    let count = body.get("count").and_then(Value::as_u64).unwrap_or(200) as usize;
    let found = blocking(move || {
        let connection = reading(&app.reader)?;
        let engine = app.engine(&connection)?;

        Ok(engine.curve(line, of, from, to, count))
    })
    .await?
    .map_err(|message| HttpError::new(400, message))?;

    ok(&found)
}

// "Find a value": `{ line, goal, by, from?, to? }`, answered by crate::cases::find_value; nothing is written
async fn find_post(State(app): State<Arc<App>>, body: Bytes) -> Answer {
    let body = json_body(&body)?;
    let found = blocking(move || {
        let connection = reading(&app.reader)?;
        let engine = app.engine(&connection)?;

        Ok(crate::cases::find_value(&engine, &body))
    })
    .await?
    .map_err(|message| HttpError::new(400, message))?;

    ok(&found)
}

// The sign the person's PC writes its decimals with, `{ comma }`: the blocks and the arrows are written with
// it (docs/specs/formulas-for-people.md, item 18)
async fn numbers_post(State(app): State<Arc<App>>, body: Bytes) -> Answer {
    let body = json_body(&body)?;
    let comma = body
        .get("comma")
        .and_then(Value::as_bool)
        .ok_or_else(|| HttpError::new(400, "comma: true or false"))?;
    write(&app, move |connection| {
        connection.execute("UPDATE board SET comma = ?1 WHERE id = 1", [comma])?;

        if crate::blocks::any(connection)? {
            crate::lines::recalculate(connection)?;
            crate::variables::bump(connection)?;
        }

        Ok(())
    })
    .await?;

    ok(&json!({ "comma": comma }))
}

// What uses a variables page's lines, asked before it is deleted: `{ lines, objects, formulas }`
async fn uses_get(State(app): State<Arc<App>>, UrlPath(id): UrlPath<String>) -> Answer {
    let id = integer(&id)?;
    let found = blocking(move || {
        let connection = reading(&app.reader)?;

        crate::lines::uses_of_page(&connection, id)
    })
    .await?;

    ok(&found)
}

// The bricks that use a variable, on a page when `?page=` is given: `{ bricks: [ids] }`; of the
// whole project, with `pages: [{ page, count, bricks, box }]` too
async fn variable_bricks(
    State(app): State<Arc<App>>,
    UrlPath(id): UrlPath<String>,
    axum::extract::Query(query): Asked,
) -> Answer {
    let id = integer(&id)?;
    let page = query.get("page").map(|page| integer(page)).transpose()?;
    let found = blocking(move || {
        let connection = reading(&app.reader)?;
        let region = match page {
            Some(page) => Some(region_of(&connection, page)?.ok_or("No such page.")?),
            None => None,
        };

        let bricks = linked_bricks(&connection, id, region)?;

        // Of the whole project: by page too, for the inspector's "Used by"
        if region.is_none() {
            let pages: Vec<Value> = crate::variables::uses_by_page(&connection, &bricks)?
                .into_iter()
                .map(|uses| {
                    let (x, y, width, height) = uses.bounds;
                    json!({
                        "page": uses.page,
                        "count": uses.bricks.len(),
                        "bricks": uses.bricks,
                        "box": { "x": x, "y": y, "width": width, "height": height },
                    })
                })
                .collect();
            return Ok(json!({ "bricks": bricks, "pages": pages }));
        }

        Ok(json!({ "bricks": bricks }))
    })
    .await?;

    ok(&found)
}

// The links of some bricks: `?bricks=1,2,3`, answered `{ links: [{ brick, field, variable }] }`
async fn links_get(State(app): State<Arc<App>>, axum::extract::Query(query): Asked) -> Answer {
    let bricks: Vec<i64> = query
        .get("bricks")
        .map(|list| {
            list.split(',')
                .filter(|id| !id.is_empty())
                .map(integer)
                .collect::<Result<_, _>>()
        })
        .transpose()?
        .unwrap_or_default();
    let found = blocking(move || {
        let connection = reading(&app.reader)?;
        let links: Vec<Value> = links_of(&connection, &bricks)?
            .into_iter()
            .map(|(brick, field, variable)| json!({ "brick": brick, "field": field, "variable": variable }))
            .collect();

        Ok(json!({ "links": links }))
    })
    .await?;

    ok(&found)
}

// Links set or cut: `{ set: [{ brick, field, variable | null }] }`, answered with the links as
// they were (`before`) and the last change logged (the variable's value written on the brick)
async fn links_post(State(app): State<Arc<App>>, body: Bytes) -> Answer {
    let body = json_body(&body)?;
    let Some(list) = body.get("set").and_then(Value::as_array) else {
        return Err(HttpError::new(400, "set: not a list"));
    };
    let mut links = Vec::with_capacity(list.len());

    for (index, link) in list.iter().enumerate() {
        let brick = link.get("brick").and_then(Value::as_i64);
        let field = link.get("field").and_then(Value::as_str);
        let variable = link.get("variable");

        match (brick, field, variable) {
            (Some(brick), Some(field), Some(variable))
                if crate::variables::NUMBER_FIELDS.contains(&field) || field == STYLE_FIELD =>
            {
                links.push((brick, field.to_owned(), variable.as_i64()));
            }
            _ => {
                return Err(HttpError::new(
                    400,
                    format!("set[{index}]: not {{ brick, field, variable }}"),
                ));
            }
        }
    }

    let done = write(&app, move |connection| {
        let (before, seq) = set_links(connection, &links)?;

        Ok(json!({
            "before": before.iter().map(|(brick, field, variable)| json!({ "brick": brick, "field": field, "variable": variable })).collect::<Vec<_>>(),
            "seq": seq,
        }))
    })
    .await?;

    ok(&done)
}

// The key of a colour as a query or a body names it: its paint and row
fn paint_key(paint: Option<u64>, row: Option<&str>) -> Result<PaintKey, HttpError> {
    let paint = paint
        .and_then(|paint| u8::try_from(paint).ok())
        .ok_or_else(|| HttpError::new(400, "paint: not a colour's index"))?;

    match row {
        Some("fill") if paint < 8 => Ok(PaintKey::Fill(paint)),
        Some("color") if paint < 8 => Ok(PaintKey::Line(paint)),
        _ if paint >= 8 => Ok(PaintKey::Own(paint)),
        _ => Err(HttpError::new(
            400,
            "row: fill or color for a theme's colour",
        )),
    }
}

// The colours a page paints with, the most used first (crate::variables::page_colours); with
// `?paint=&row=`, the bricks and arrows that paint with that one
async fn colours_get(
    State(app): State<Arc<App>>,
    UrlPath(page): UrlPath<String>,
    axum::extract::Query(query): Asked,
) -> Answer {
    let page = integer(&page)?;
    let asked = match query.get("paint") {
        Some(paint) => Some(paint_key(
            paint.parse().ok(),
            query.get("row").map(String::as_str),
        )?),
        None => None,
    };
    let found = blocking(move || {
        let mut connection = reading(&app.reader)?;
        let snapshot = connection.transaction()?;
        let Some(region) = region_of(&snapshot, page)? else {
            return Ok(None);
        };

        if let Some(key) = asked {
            let (bricks, arrows) = painted_on_page(&snapshot, region, key)?;
            return Ok(Some(Arc::new(
                json!({ "bricks": bricks, "arrows": arrows }),
            )));
        }

        let at: (i64, i64) = snapshot.query_row(
            "SELECT version, max(baked, coalesce((SELECT max(seq) FROM brick_change), 0),
               coalesce((SELECT max(seq) FROM arrow_change), 0))
               + 1000000000 * variables_rev FROM board",
            [],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )?;

        if let Some((known, value)) = lock(&app.page_colours)?.get(&region)
            && *known == at
        {
            return Ok(Some(value.clone()));
        }

        let value = Arc::new(json!({ "colours": page_colours(&snapshot, region)? }));
        lock(&app.page_colours)?.insert(region, (at, value.clone()));

        Ok(Some(value))
    })
    .await?
    .ok_or_else(|| HttpError::new(404, "No such page."))?;

    ok(&found)
}

// A colour that is no variable changed on a whole page: `{ paint, row: "own" | "fill" | "color",
// to: "#RRGGBB[AA]", only?: { bricks, arrows } }`, answered with what was rewritten
async fn recolour_post(
    State(app): State<Arc<App>>,
    UrlPath(page): UrlPath<String>,
    body: Bytes,
) -> Answer {
    let page = integer(&page)?;
    let body = json_body(&body)?;
    let from = paint_key(
        body.get("paint").and_then(Value::as_u64),
        body.get("row").and_then(Value::as_str),
    )?;
    let to = match body.get("to") {
        Some(Value::String(hex)) => parse_hex(hex).map(RecolourTo::Value),
        Some(Value::Number(paint)) => paint
            .as_u64()
            .and_then(|paint| u8::try_from(paint).ok())
            .map(RecolourTo::Paint),
        _ => None,
    }
    .ok_or_else(|| HttpError::new(400, "to: not a colour nor a paint"))?;
    let ids = |key: &str| -> Vec<i64> {
        body.get("only")
            .and_then(|only| only.get(key))
            .and_then(Value::as_array)
            .map(|ids| ids.iter().filter_map(Value::as_i64).collect())
            .unwrap_or_default()
    };
    let only = body
        .get("only")
        .is_some_and(|only| !only.is_null())
        .then(|| (ids("bricks"), ids("arrows")));
    let done = write(&app, move |connection| {
        let region = region_of(connection, page)?.ok_or_else(|| {
            Box::new(BatchError {
                status: 404,
                message: "No such page.".into(),
            }) as DbError
        })?;
        let done = recolour_page(
            connection,
            region,
            from,
            to,
            only.as_ref()
                .map(|(bricks, arrows)| (bricks.as_slice(), arrows.as_slice())),
        )?;

        Ok(json!({
            "paint": done.paint,
            "bricks": done.bricks,
            "arrows": done.arrows,
            "seq": done.seq,
            "colours": crate::colours::colours_json(connection)?,
        }))
    })
    .await?;

    ok(&done)
}

// What a link among the words of a text leads to (crate::text_links::target): `{ text, page, object?, box? }`
async fn link_get(
    State(app): State<Arc<App>>,
    UrlPath((kind, id)): UrlPath<(String, String)>,
) -> Answer {
    let id = integer(&id)?;
    let found = blocking(move || {
        let Some(kind) = crate::text_links::kind_named(&kind) else {
            return Ok(None);
        };
        let connection = reading(&app.reader)?;
        crate::text_links::target(&connection, kind, id)
    })
    .await?
    .ok_or_else(|| HttpError::new(404, "Not there any more."))?;

    ok(&found)
}
