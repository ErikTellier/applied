// One database model shown on several pages (docs/specs/database-model-pages.md): a Database
// page may have views, other Database pages of its model (`settings.model` names the main page),
// and every page that shows a table, an enum or a relation holds a full copy of it, one brick or
// arrow whose text is its definition. The copies of one object carry the same `key` in their
// definition (`{"v":1,"key":<n>,…}`, right after `v`), and this file keeps them equal: after every
// batch that touches a model with views, the copies of an object written take the same text, size
// and colour (a relation's the same text and heads), whatever the definition holds, so the keys
// other specs add travel too. It also keeps the main page whole (a table made on a view gets its
// copy there), deletes a relation's copies when it is deleted on one page, and draws a relation on
// every page holding both its tables. A model without a view is left exactly as it was: nothing
// here runs for it.
//
// The copies are written by follow-up changes of the batch, logged as any change, so every window,
// the chunks and the thumbnails get them; the page that made the batch records only its own
// changes, and its undo is a batch in turn, which this file follows again.

use std::collections::{HashMap, HashSet};

use applied_contracts::arrow::{ArrowEnd, ArrowFields, SIDE_E, SIDE_W};
use applied_contracts::brick::inside_at;
use applied_contracts::change::{ArrowPatch, BoardChange, BrickFields, BrickPatch, BrickRef};
use rusqlite::{Connection, OptionalExtension, params};
use serde_json::{Value, json};

use crate::arrows::{ARROW_COLUMNS, fields_of};
use crate::changes::{BRICK_COLUMNS, brick_of_row};
use crate::db::{DbError, next_value};
use crate::diagram_rules::database::{ROLE_GROUP, ROLE_RELATION, ROLE_TABLE};
use crate::diagram_rules::layout::row_middle;
use crate::diagram_rules::model::{read_relation, read_table};
use crate::diagram_rules::{CheckedPages, Owner, Problem, Severity, checked_page, page_contents};

/// The start every definition's text has (docs/specs/database-editor.md, "Data").
pub const DEFINITION_START: &str = "{\"v\":";

// The room between the main page's objects and a copy put to their right
const COMPANION_GAP: f64 = 80.0;

/// is_definition
///
/// Args:    text: a brick's or an arrow's
/// Returns: whether it is a definition, a JSON object starting `{"v":`
pub fn is_definition(text: &str) -> bool {
    text.starts_with(DEFINITION_START)
}

// The end of `{"v":<digits>` in a definition, where the key goes
fn version_end(text: &str) -> Option<usize> {
    let rest = text.strip_prefix(DEFINITION_START)?;
    let digits = rest.bytes().take_while(u8::is_ascii_digit).count();

    (digits > 0).then_some(DEFINITION_START.len() + digits)
}

/// key_of
///
/// Args:    text: a brick's or an arrow's
/// Returns: its definition's key, written right after `v`; None for a text that is no definition
///          or a definition without one
pub fn key_of(text: &str) -> Option<u64> {
    let at = version_end(text)?;
    let rest = text[at..].strip_prefix(",\"key\":")?;
    let digits: String = rest.chars().take_while(char::is_ascii_digit).collect();

    digits.parse().ok()
}

/// with_key
///
/// Args:    text: a definition; key: the key it takes
/// Returns: the definition with `"key":<key>` right after `v` (in place of the one it had);
///          the text as it was when it is no definition
pub fn with_key(text: &str, key: u64) -> String {
    let Some(at) = version_end(text) else {
        return text.to_owned();
    };
    let mut rest = &text[at..];

    if let Some(after) = rest.strip_prefix(",\"key\":") {
        let digits = after.bytes().take_while(u8::is_ascii_digit).count();
        rest = &after[digits..];
    }

    format!("{},\"key\":{key}{rest}", &text[..at])
}

/// ModelPage
///
/// Usage:  a page of a model: its id, title and region.
#[derive(Clone, Debug, PartialEq)]
pub struct ModelPage {
    pub id: i64,
    pub title: String,
    pub region: u32,
}

/// Model
///
/// Usage:  a model's pages, its main page first, then its views by id. Its id is its main page's.
#[derive(Clone, Debug, PartialEq)]
pub struct Model {
    pub id: i64,
    pub pages: Vec<ModelPage>,
}

impl Model {
    /// Whether the model has a view: only then are its copies kept equal.
    pub fn has_views(&self) -> bool {
        self.pages.len() > 1
    }
}

/// main_of
///
/// Args:    settings: a Database page's
/// Returns: the main page it is a view of, None for a main page
pub fn main_of(settings: &Value) -> Option<i64> {
    settings.get("model").and_then(Value::as_i64)
}

/// model_of_page
///
/// Args:    connection; id: a page's
/// Returns: the model it is a page of (a Database page's: its main page and its views); None for
///          another kind of page or no page
pub fn model_of_page(connection: &Connection, id: i64) -> Result<Option<Model>, DbError> {
    let page: Option<(Option<String>, String)> = connection
        .query_row(
            "SELECT diagram, settings FROM page WHERE id = ?1",
            [id],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()?;
    let Some((Some(diagram), settings)) = page else {
        return Ok(None);
    };

    if diagram != "database" {
        return Ok(None);
    }

    let settings: Value = serde_json::from_str(&settings).unwrap_or_else(|_| json!({}));
    let main = main_of(&settings).unwrap_or(id);
    let mut statement = connection.prepare_cached(
        "SELECT id, title, region FROM page
         WHERE diagram = 'database' AND (id = ?1 OR json_extract(settings, '$.model') = ?1)
         ORDER BY id != ?1, id",
    )?;
    let pages: Vec<ModelPage> = statement
        .query_map([main], |row| {
            Ok(ModelPage {
                id: row.get(0)?,
                title: row.get(1)?,
                region: row.get::<_, i64>(2)?.clamp(0, i64::from(u32::MAX)) as u32,
            })
        })?
        .collect::<Result<_, _>>()?;

    // A view whose main page is gone (deleted, its views kept by an old app) is a model of its own
    if pages.first().is_none_or(|page| page.id != main) {
        return Ok(Some(Model {
            id,
            pages: pages.into_iter().filter(|page| page.id == id).collect(),
        }));
    }

    Ok(Some(Model { id: main, pages }))
}

// The model of a region's page, None for a region no Database page has
fn model_of_region(connection: &Connection, region: u32) -> Result<Option<Model>, DbError> {
    let page: Option<i64> = connection
        .query_row(
            "SELECT id FROM page WHERE region = ?1 AND diagram = 'database'",
            [region],
            |row| row.get(0),
        )
        .optional()?;

    match page {
        Some(page) => model_of_page(connection, page),
        None => Ok(None),
    }
}

/// Touched
///
/// Usage:  what a batch did to the objects of Database pages, as `apply_changes` notes it: the
/// bricks and arrows created and updated (by id), and those deleted with their fields before.
#[derive(Default)]
pub struct Touched {
    pub created: Vec<i64>,
    // An update's brick, and its text before when the update wrote its text
    pub updated: Vec<(i64, Option<String>)>,
    pub deleted: Vec<(i64, BrickFields)>,
    pub arrows_created: Vec<i64>,
    pub arrows_updated: Vec<(i64, Option<String>)>,
    pub arrows_deleted: Vec<(i64, ArrowFields)>,
}

impl Touched {
    /// Whether the batch touched nothing this file follows.
    pub fn is_empty(&self) -> bool {
        self.created.is_empty()
            && self.updated.is_empty()
            && self.deleted.is_empty()
            && self.arrows_created.is_empty()
            && self.arrows_updated.is_empty()
            && self.arrows_deleted.is_empty()
    }
}

/// read_arrow
///
/// Args:    connection; id: an arrow's
/// Returns: its fields, None when there is none
pub fn read_arrow(connection: &Connection, id: i64) -> Result<Option<ArrowFields>, DbError> {
    Ok(connection
        .query_row(
            &format!("SELECT {ARROW_COLUMNS} FROM arrow WHERE id = ?1"),
            [id],
            |row| fields_of(row, 0),
        )
        .optional()?)
}

// A model's pages as read for one batch: each page's objects with a role, by id
struct Loaded {
    model: Model,
    // Per page: its bricks and arrows with a role
    bricks: Vec<HashMap<i64, BrickFields>>,
    arrows: Vec<HashMap<i64, ArrowFields>>,
}

impl Loaded {
    fn read(connection: &Connection, model: Model) -> Result<Self, DbError> {
        let mut bricks = Vec::new();
        let mut arrows = Vec::new();

        for page in &model.pages {
            let (page_bricks, page_arrows) = page_contents(connection, page.region)?;
            bricks.push(page_bricks.into_iter().collect());
            arrows.push(page_arrows.into_iter().collect());
        }

        Ok(Self {
            model,
            bricks,
            arrows,
        })
    }

    fn page_of_brick(&self, id: i64) -> Option<usize> {
        self.bricks.iter().position(|page| page.contains_key(&id))
    }

    fn page_of_arrow(&self, id: i64) -> Option<usize> {
        self.arrows.iter().position(|page| page.contains_key(&id))
    }

    // The copies of an object (a brick with a definition and a key), by key: (page, id)
    fn copies(&self) -> HashMap<u64, Vec<(usize, i64)>> {
        let mut copies: HashMap<u64, Vec<(usize, i64)>> = HashMap::new();

        for (page, bricks) in self.bricks.iter().enumerate() {
            let mut ids: Vec<&i64> = bricks.keys().collect();
            ids.sort_unstable();

            for id in ids {
                if let Some(key) = object_key(&bricks[id]) {
                    copies.entry(key).or_default().push((page, *id));
                }
            }
        }

        copies
    }

    fn arrow_copies(&self) -> HashMap<u64, Vec<(usize, i64)>> {
        let mut copies: HashMap<u64, Vec<(usize, i64)>> = HashMap::new();

        for (page, arrows) in self.arrows.iter().enumerate() {
            let mut ids: Vec<&i64> = arrows.keys().collect();
            ids.sort_unstable();

            for id in ids {
                if arrows[id].role == ROLE_RELATION
                    && let Some(key) = key_of(&arrows[id].text)
                {
                    copies.entry(key).or_default().push((page, *id));
                }
            }
        }

        copies
    }
}

// An object's key: a brick with a role but a group's, whose text is a keyed definition
fn object_key(brick: &BrickFields) -> Option<u64> {
    (brick.role > 0 && brick.role != ROLE_GROUP)
        .then(|| key_of(&brick.text))
        .flatten()
}

// Whether a brick is an object of a model: a role but a group's, and a definition
fn is_object(brick: &BrickFields) -> bool {
    brick.role > 0 && brick.role != ROLE_GROUP && is_definition(&brick.text)
}

/// fresh_key
///
/// Args:    connection: in the batch's transaction
/// Returns: a key no object has had: the project's counter's next
pub fn fresh_key(connection: &Connection) -> Result<u64, DbError> {
    // A file made before the counter (a seed's own meta) starts it
    connection.execute(
        "INSERT OR IGNORE INTO meta (key, value) VALUES ('model_key', 0)",
        [],
    )?;

    Ok(next_value(connection, "model_key")? as u64)
}

/// follow_batch
///
/// Args:    connection: the batch's transaction; touched: what the batch did
/// Returns: the changes that keep the models it touched whole: keys given, copies made equal, a
///          new object's copy on the main page, a relation's copies made or deleted. None for a
///          batch touching no model with views
pub fn follow_batch(
    connection: &Connection,
    touched: &Touched,
) -> Result<Vec<BoardChange>, DbError> {
    if touched.is_empty() {
        return Ok(Vec::new());
    }

    // The regions the batch touched, each once, then their models
    let mut regions: Vec<u32> = Vec::new();
    let mut note = |x: f64, y: f64| {
        let region = inside_at(x, y);

        if region > 0 && !regions.contains(&region) {
            regions.push(region);
        }
    };

    for id in touched
        .created
        .iter()
        .chain(touched.updated.iter().map(|(id, _)| id))
    {
        if let Some(brick) = crate::changes::read_brick(connection, *id)? {
            note(brick.x, brick.y);
        }
    }

    for (_, brick) in &touched.deleted {
        note(brick.x, brick.y);
    }

    for id in touched
        .arrows_created
        .iter()
        .chain(touched.arrows_updated.iter().map(|(id, _)| id))
    {
        if let Some(arrow) = read_arrow(connection, *id)? {
            note(arrow.start.x, arrow.start.y);
        }
    }

    for (_, arrow) in &touched.arrows_deleted {
        note(arrow.start.x, arrow.start.y);
    }

    let mut models: Vec<Model> = Vec::new();

    for region in regions {
        if let Some(model) = model_of_region(connection, region)?
            && model.has_views()
            && !models.iter().any(|known| known.id == model.id)
        {
            models.push(model);
        }
    }

    let mut changes = Vec::new();

    for model in models {
        let loaded = Loaded::read(connection, model)?;
        follow_model(connection, loaded, touched, true, &mut changes)?;
    }

    Ok(changes)
}

/// follow_restored
///
/// Args:    connection: in a transaction; page: a page just given back (undo of its deletion)
/// Returns: for a view, the changes giving its copies the model's definitions as they are now, and
///          drawing the relations it lacks; none for another page. An object deleted from the model
///          meanwhile is left on it, a stray its problems name (item 19)
pub fn follow_restored(connection: &Connection, page: i64) -> Result<Vec<BoardChange>, DbError> {
    let Some(model) = model_of_page(connection, page)?.filter(Model::has_views) else {
        return Ok(Vec::new());
    };
    let Some(index) = model.pages.iter().position(|known| known.id == page) else {
        return Ok(Vec::new());
    };
    let loaded = Loaded::read(connection, model)?;
    let mut created: Vec<i64> = loaded.bricks[index]
        .iter()
        .filter(|(_, brick)| is_object(brick))
        .map(|(id, _)| *id)
        .collect();
    created.sort_unstable();
    let mut arrows_created: Vec<i64> = loaded.arrows[index]
        .iter()
        .filter(|(_, arrow)| arrow.role == ROLE_RELATION)
        .map(|(id, _)| *id)
        .collect();
    arrows_created.sort_unstable();
    let touched = Touched {
        created,
        arrows_created,
        ..Touched::default()
    };
    let mut changes = Vec::new();
    follow_model(connection, loaded, &touched, false, &mut changes)?;

    Ok(changes)
}

// A model's follow-ups, added to `changes`
fn follow_model(
    connection: &Connection,
    mut loaded: Loaded,
    touched: &Touched,
    make_companions: bool,
    changes: &mut Vec<BoardChange>,
) -> Result<(), DbError> {
    let mut patches: HashMap<i64, BrickPatch> = HashMap::new();
    let mut arrow_patches: HashMap<i64, ArrowPatch> = HashMap::new();
    let created: HashSet<i64> = touched.created.iter().copied().collect();
    let arrows_created: HashSet<i64> = touched.arrows_created.iter().copied().collect();

    // 1. Keys: a definition keeps the key it had; one made without a key, or with a key its page
    // already has, takes a fresh one
    // The objects made new by this batch: given a fresh key as they were made (an object made
    // with its key is a copy put back, never a new one)
    let mut fresh: HashSet<i64> = HashSet::new();
    let written: Vec<(i64, Option<String>, bool)> = touched
        .created
        .iter()
        .map(|id| (*id, None, true))
        .chain(
            touched
                .updated
                .iter()
                .map(|(id, before)| (*id, before.clone(), false)),
        )
        .collect();

    for (id, before, made) in &written {
        let Some(page) = loaded.page_of_brick(*id) else {
            continue;
        };
        let brick = &loaded.bricks[page][id];

        if !is_object(brick) {
            continue;
        }

        let now = key_of(&brick.text);
        let kept = before.as_deref().and_then(key_of);
        let taken = |key: u64| {
            loaded.bricks[page]
                .iter()
                .any(|(other, fields)| other != id && object_key(fields) == Some(key))
        };
        let wanted = match (now, kept) {
            (_, Some(kept)) => kept,
            (Some(key), None) if !(*made && taken(key)) => key,
            _ => {
                if *made {
                    fresh.insert(*id);
                }

                fresh_key(connection)?
            }
        };

        if now != Some(wanted) {
            let text = with_key(&brick.text, wanted);
            if let Some(brick) = loaded.bricks[page].get_mut(id) {
                brick.text.clone_from(&text);
            }
            patches.entry(*id).or_default().text = Some(text);
        }
    }

    let arrows_written: Vec<(i64, Option<String>, bool)> = touched
        .arrows_created
        .iter()
        .map(|id| (*id, None, true))
        .chain(
            touched
                .arrows_updated
                .iter()
                .map(|(id, before)| (*id, before.clone(), false)),
        )
        .collect();

    for (id, before, made) in &arrows_written {
        let Some(page) = loaded.page_of_arrow(*id) else {
            continue;
        };
        let arrow = &loaded.arrows[page][id];

        if arrow.role != ROLE_RELATION || !is_definition(&arrow.text) {
            continue;
        }

        let now = key_of(&arrow.text);
        let kept = before.as_deref().and_then(key_of);
        let taken = |key: u64| {
            loaded.arrows[page].iter().any(|(other, fields)| {
                other != id && fields.role == ROLE_RELATION && key_of(&fields.text) == Some(key)
            })
        };
        let wanted = match (now, kept) {
            (_, Some(kept)) => kept,
            (Some(key), None) if !(*made && taken(key)) => key,
            _ => fresh_key(connection)?,
        };

        if now != Some(wanted) {
            let text = with_key(&arrow.text, wanted);
            if let Some(arrow) = loaded.arrows[page].get_mut(id) {
                arrow.text.clone_from(&text);
            }
            arrow_patches.entry(*id).or_default().text = Some(text);
        }
    }

    // 2. The copies of every object written made equal: to the last one updated, or, when the
    // batch only made copies, to one it did not touch (a copy put back takes the model's text)
    let copies = loaded.copies();
    let touched_ids: Vec<i64> = written.iter().map(|(id, _, _)| *id).collect();

    for (key, list) in &copies {
        let in_batch: Vec<&(usize, i64)> = list
            .iter()
            .filter(|(_, id)| touched_ids.contains(id))
            .collect();

        if in_batch.is_empty() || list.len() < 2 {
            continue;
        }

        let updated = touched_ids
            .iter()
            .rev()
            .find(|id| !created.contains(id) && list.iter().any(|(_, other)| other == *id));
        let source = match updated {
            Some(id) => list.iter().find(|(_, other)| other == id).copied(),
            None => list
                .iter()
                .find(|(_, id)| !touched_ids.contains(id))
                .or(in_batch.first().copied())
                .copied(),
        };
        let Some((source_page, source_id)) = source else {
            continue;
        };
        let model = loaded.bricks[source_page][&source_id].clone();

        for (page, id) in list {
            if *id == source_id {
                continue;
            }

            let copy = loaded.bricks[*page]
                .get_mut(id)
                .expect("a copy listed is loaded");
            let patch = patches.entry(*id).or_default();

            if copy.text != model.text {
                copy.text.clone_from(&model.text);
                patch.text = Some(model.text.clone());
            }

            if copy.width != model.width || copy.height != model.height {
                copy.width = model.width;
                copy.height = model.height;
                patch.width = Some(model.width);
                patch.height = Some(model.height);
            }

            if copy.color != model.color {
                copy.color = model.color;
                patch.color = Some(model.color);
            }
        }

        let _ = key;
    }

    // The relations' copies: the same text and heads
    let arrow_copies = loaded.arrow_copies();
    let arrows_touched: Vec<i64> = arrows_written.iter().map(|(id, _, _)| *id).collect();

    for list in arrow_copies.values() {
        if list.len() < 2 || !list.iter().any(|(_, id)| arrows_touched.contains(id)) {
            continue;
        }

        let updated = arrows_touched
            .iter()
            .rev()
            .find(|id| !arrows_created.contains(id) && list.iter().any(|(_, other)| other == *id));
        let source = match updated {
            Some(id) => list.iter().find(|(_, other)| other == id).copied(),
            None => list
                .iter()
                .find(|(_, id)| !arrows_touched.contains(id))
                .or(list.first())
                .copied(),
        };
        let Some((source_page, source_id)) = source else {
            continue;
        };
        let model = loaded.arrows[source_page][&source_id].clone();

        for (page, id) in list {
            if *id == source_id {
                continue;
            }

            let copy = loaded.arrows[*page]
                .get_mut(id)
                .expect("a copy listed is loaded");
            let patch = arrow_patches.entry(*id).or_default();

            if copy.text != model.text {
                copy.text.clone_from(&model.text);
                patch.text = Some(model.text.clone());
            }

            if copy.start_head != model.start_head || copy.end_head != model.end_head {
                copy.start_head = model.start_head;
                copy.end_head = model.end_head;
                patch.start_head = Some(model.start_head);
                patch.end_head = Some(model.end_head);
            }
        }
    }

    // 3. A relation deleted on a page that still holds both its tables is deleted from the model:
    // its copies on the other pages go too (a table taken off a page takes its arrows there only)
    let mut gone: HashSet<i64> = HashSet::new();

    for (_, arrow) in &touched.arrows_deleted {
        let (Some(key), Some(start), Some(end)) =
            (key_of(&arrow.text), arrow.start.brick, arrow.end.brick)
        else {
            continue;
        };

        if arrow.role != ROLE_RELATION || loaded.page_of_brick(start as i64).is_none() {
            continue;
        }

        if loaded.page_of_brick(end as i64).is_none() {
            continue;
        }

        for (_, id) in arrow_copies.get(&key).into_iter().flatten() {
            if gone.insert(*id) {
                changes.push(BoardChange::DeleteArrow { id: *id as u64 });
            }
        }
    }

    // A relation's arrow left on a brick the batch deleted (a page that took a table off before
    // it knew the arrows drawn for it) goes with it
    for (brick, _) in &touched.deleted {
        for arrows in &loaded.arrows {
            for (id, arrow) in arrows {
                let tied = [arrow.start.brick, arrow.end.brick].contains(&Some(*brick as u64));

                if arrow.role == ROLE_RELATION && tied && gone.insert(*id) {
                    changes.push(BoardChange::DeleteArrow { id: *id as u64 });
                }
            }
        }
    }

    for id in &gone {
        if let Some(page) = loaded.page_of_arrow(*id) {
            loaded.arrows[page].remove(id);
        }

        arrow_patches.remove(id);
    }

    // 4. An object made new on a view gets its copy on the main page, to the right of the main
    // page's objects
    let main_box = objects_box(&loaded.bricks[0]);
    let mut companion_y = main_box.map_or(0.0, |(_, top, _, _)| top);
    let companion_x = main_box.map_or_else(
        || {
            crate::agents::Region::of(loaded.model.pages[0].region)
                .origin
                .0
        },
        |(_, _, right, _)| right + COMPANION_GAP,
    );

    if main_box.is_none() {
        companion_y = crate::agents::Region::of(loaded.model.pages[0].region)
            .origin
            .1;
    }

    let mut companions: Vec<(u64, BrickFields)> = Vec::new();

    for id in &touched.created {
        let Some(page) = loaded.page_of_brick(*id) else {
            continue;
        };

        if page == 0 || !make_companions || !fresh.contains(id) {
            continue;
        }

        let brick = &loaded.bricks[page][id];
        let Some(key) = object_key(brick) else {
            continue;
        };

        if copies_on(&loaded, 0, key) || companions.iter().any(|(made, _)| *made == key) {
            continue;
        }

        let mut copy = brick.clone();
        copy.x = companion_x;
        copy.y = companion_y;
        copy.groups = Vec::new();
        copy.order = None;
        companion_y += copy.height + COMPANION_GAP / 2.0;
        companions.push((key, copy));
    }

    // The updates, then the copies made
    let mut ids: Vec<&i64> = patches.keys().collect();
    ids.sort_unstable();

    for id in ids {
        let patch = &patches[id];

        if *patch != BrickPatch::default() {
            changes.push(BoardChange::UpdateBrick {
                id: *id as u64,
                fields: patch.clone(),
            });
        }
    }

    let mut ids: Vec<&i64> = arrow_patches.keys().collect();
    ids.sort_unstable();

    for id in ids {
        let patch = &arrow_patches[id];

        if *patch != ArrowPatch::default() {
            changes.push(BoardChange::UpdateArrow {
                id: *id as u64,
                fields: patch.clone(),
            });
        }
    }

    let mut references: HashMap<(usize, u64), BrickRef> = HashMap::new();

    for (index, (key, copy)) in companions.into_iter().enumerate() {
        let reference = format!("model:{}:{index}", loaded.model.id);
        references.insert((0, key), BrickRef::Ref(reference.clone()));
        loaded.bricks[0].insert(-(index as i64) - 1, copy.clone());
        changes.push(BoardChange::CreateBrick {
            reference,
            brick: copy,
        });
    }

    // 5. Every relation drawn on every page holding both its tables, once: when the batch made or
    // deleted an object or a relation (a table put on a page, a relation made or put back)
    let structural = !touched.created.is_empty()
        || !touched.deleted.is_empty()
        || !touched.arrows_created.is_empty()
        || !touched.arrows_deleted.is_empty();

    if structural {
        relations_drawn(&loaded, &references, changes);
    }

    Ok(())
}

// Whether a page holds a copy of an object
fn copies_on(loaded: &Loaded, page: usize, key: u64) -> bool {
    loaded.bricks[page]
        .values()
        .any(|brick| object_key(brick) == Some(key))
}

// The box of a page's objects (tables, enums, groups): left, top, right, bottom
fn objects_box(bricks: &HashMap<i64, BrickFields>) -> Option<(f64, f64, f64, f64)> {
    bricks
        .values()
        .filter(|brick| brick.role > 0)
        .fold(None, |held, brick| {
            let (left, top, right, bottom) = (
                brick.x,
                brick.y,
                brick.x + brick.width,
                brick.y + brick.height,
            );

            Some(match held {
                None => (left, top, right, bottom),
                Some((l, t, r, b)) => (l.min(left), t.min(top), r.max(right), b.max(bottom)),
            })
        })
}

// A relation of the model: its key, its tables' keys, and one of its arrows (its definition,
// heads, route and look)
struct ModelRelation {
    key: u64,
    from: u64,
    to: u64,
    arrow: ArrowFields,
}

// The relations missing on a page that holds both their tables, made there
fn relations_drawn(
    loaded: &Loaded,
    references: &HashMap<(usize, u64), BrickRef>,
    changes: &mut Vec<BoardChange>,
) {
    // The model's relations, read from their arrows, each key once (its first arrow by page)
    let mut relations: Vec<ModelRelation> = Vec::new();

    for (page, arrows) in loaded.arrows.iter().enumerate() {
        let mut ids: Vec<&i64> = arrows.keys().collect();
        ids.sort_unstable();

        for id in ids {
            let arrow = &arrows[id];

            if arrow.role != ROLE_RELATION {
                continue;
            }

            let (Some(key), Some(start), Some(end)) =
                (key_of(&arrow.text), arrow.start.brick, arrow.end.brick)
            else {
                continue;
            };
            let bricks = &loaded.bricks[page];
            let (Some(from), Some(to)) = (
                bricks.get(&(start as i64)).and_then(object_key),
                bricks.get(&(end as i64)).and_then(object_key),
            ) else {
                continue;
            };

            if !relations.iter().any(|known| known.key == key) {
                relations.push(ModelRelation {
                    key,
                    from,
                    to,
                    arrow: arrow.clone(),
                });
            }
        }
    }

    let mut made = 0;

    for (page, bricks) in loaded.bricks.iter().enumerate() {
        let drawn: HashSet<u64> = loaded.arrows[page]
            .values()
            .filter(|arrow| arrow.role == ROLE_RELATION)
            .filter_map(|arrow| key_of(&arrow.text))
            .collect();
        // The page's tables by key: (target, box, definition's text)
        let mut tables: HashMap<u64, (BrickRef, &BrickFields)> = HashMap::new();

        for (id, brick) in bricks {
            if brick.role != ROLE_TABLE {
                continue;
            }

            if let Some(key) = object_key(brick) {
                let target = if *id < 0 {
                    references
                        .get(&(page, key))
                        .cloned()
                        .unwrap_or(BrickRef::None)
                } else {
                    BrickRef::Id(*id as u64)
                };
                tables.insert(key, (target, brick));
            }
        }

        for relation in &relations {
            if drawn.contains(&relation.key) {
                continue;
            }

            let (Some(from), Some(to)) = (tables.get(&relation.from), tables.get(&relation.to))
            else {
                continue;
            };

            if from.0 == BrickRef::None || to.0 == BrickRef::None {
                continue;
            }

            let def = read_relation(&relation.arrow.text);
            let same = relation.from == relation.to;
            let (from_side, to_side) = if same {
                (SIDE_E, SIDE_E)
            } else if from.1.x + from.1.width / 2.0 <= to.1.x + to.1.width / 2.0 {
                (SIDE_E, SIDE_W)
            } else {
                (SIDE_W, SIDE_E)
            };
            let end = |table: &(BrickRef, &BrickFields), column: u32, side: u8| {
                let brick = table.1;
                let place = read_table(&brick.text)
                    .and_then(|def| def.column(column).map(|(place, _)| place))
                    .unwrap_or(0);
                let at = row_middle(place, brick.height);

                ArrowEnd {
                    brick: table.0.clone(),
                    side,
                    at,
                    x: if side == SIDE_E {
                        brick.x + brick.width
                    } else {
                        brick.x
                    },
                    y: brick.y + at * brick.height,
                    arrow: BrickRef::None,
                    carried: false,
                }
            };
            let sample = &relation.arrow;
            changes.push(BoardChange::CreateArrow {
                reference: format!("model:relation:{made}"),
                arrow: ArrowFields {
                    start: end(from, def.from, from_side),
                    end: end(to, def.to, to_side),
                    width: sample.width,
                    dashed: sample.dashed,
                    start_head: sample.start_head,
                    end_head: sample.end_head,
                    route: sample.route,
                    bends: Vec::new(),
                    text: sample.text.clone(),
                    text_size: sample.text_size,
                    label_at: sample.label_at,
                    color: sample.color,
                    groups: Vec::new(),
                    locked: false,
                    role: ROLE_RELATION,
                },
            });
            made += 1;
        }
    }
}

/// key_page
///
/// Args:    connection: in a transaction; page: a Database page's id
/// Returns: the changes giving a key to each of its objects and relations without one (done when
///          its model gets its first view, so every copy made from it carries one)
pub fn key_page(connection: &Connection, page: &ModelPage) -> Result<Vec<BoardChange>, DbError> {
    let (bricks, arrows) = page_contents(connection, page.region)?;
    let mut changes = Vec::new();

    for (id, brick) in bricks {
        if is_object(&brick) && key_of(&brick.text).is_none() {
            changes.push(BoardChange::UpdateBrick {
                id: id as u64,
                fields: BrickPatch {
                    text: Some(with_key(&brick.text, fresh_key(connection)?)),
                    ..BrickPatch::default()
                },
            });
        }
    }

    for (id, arrow) in arrows {
        if arrow.role == ROLE_RELATION
            && is_definition(&arrow.text)
            && key_of(&arrow.text).is_none()
        {
            changes.push(BoardChange::UpdateArrow {
                id: id as u64,
                fields: ArrowPatch {
                    text: Some(with_key(&arrow.text, fresh_key(connection)?)),
                    ..ArrowPatch::default()
                },
            });
        }
    }

    Ok(changes)
}

/// model_json
///
/// Args:    connection; model: a model
/// Returns: the model as `GET /v1/models/<id>` gives it: its pages, its objects (key, role, name,
///          colour, definition once, and each copy's page and id), and its relations (key, the
///          keys of their tables, definition, heads, and each copy's page and id)
pub fn model_json(connection: &Connection, model: &Model) -> Result<Value, DbError> {
    let loaded = Loaded::read(connection, model.clone())?;
    let mut objects: Vec<(u64, Value, Vec<Value>)> = Vec::new();

    for (page, bricks) in loaded.bricks.iter().enumerate() {
        let mut ids: Vec<&i64> = bricks.keys().collect();
        ids.sort_unstable();

        for id in ids {
            let brick = &bricks[id];
            let Some(key) = object_key(brick) else {
                continue;
            };
            let copy = json!({ "page": model.pages[page].id, "id": id });

            if let Some(entry) = objects.iter_mut().find(|(known, _, _)| *known == key) {
                entry.2.push(copy);
                continue;
            }

            let name = serde_json::from_str::<Value>(&brick.text)
                .ok()
                .and_then(|value| value.get("name").and_then(Value::as_str).map(str::to_owned))
                .unwrap_or_default();
            objects.push((
                key,
                json!({
                    "key": key,
                    "role": brick.role,
                    "name": name,
                    "color": brick.color,
                    "width": brick.width,
                    "height": brick.height,
                    "text": brick.text,
                }),
                vec![copy],
            ));
        }
    }

    let mut relations: Vec<(u64, Value, Vec<Value>)> = Vec::new();

    for (page, arrows) in loaded.arrows.iter().enumerate() {
        let mut ids: Vec<&i64> = arrows.keys().collect();
        ids.sort_unstable();

        for id in ids {
            let arrow = &arrows[id];

            if arrow.role != ROLE_RELATION {
                continue;
            }

            let Some(key) = key_of(&arrow.text) else {
                continue;
            };
            let copy = json!({ "page": model.pages[page].id, "id": id });

            if let Some(entry) = relations.iter_mut().find(|(known, _, _)| *known == key) {
                entry.2.push(copy);
                continue;
            }

            let bricks = &loaded.bricks[page];
            let end_key = |brick: Option<u64>| {
                brick
                    .and_then(|brick| bricks.get(&(brick as i64)))
                    .and_then(object_key)
            };
            relations.push((
                key,
                json!({
                    "key": key,
                    "from": end_key(arrow.start.brick),
                    "to": end_key(arrow.end.brick),
                    "text": arrow.text,
                    "startHead": arrow.start_head,
                    "endHead": arrow.end_head,
                }),
                vec![copy],
            ));
        }
    }

    let with_copies = |list: Vec<(u64, Value, Vec<Value>)>| -> Vec<Value> {
        list.into_iter()
            .map(|(_, mut value, copies)| {
                if let Some(fields) = value.as_object_mut() {
                    fields.insert("copies".into(), json!(copies));
                }

                value
            })
            .collect()
    };

    Ok(json!({
        "id": model.id,
        "pages": model.pages.iter().map(|page| json!({
            "id": page.id, "title": page.title, "region": page.region,
        })).collect::<Vec<_>>(),
        "objects": with_copies(objects),
        "relations": with_copies(relations),
    }))
}

/// removed_from_model
///
/// Args:    connection: in a transaction; model; keys: objects' keys; except: a page whose copies
///          are left (the page that deletes them itself, in its own step)
/// Returns: the changes deleting every other copy of those objects, and the arrows on them
pub fn removed_from_model(
    connection: &Connection,
    model: &Model,
    keys: &[u64],
    except: Option<i64>,
) -> Result<Vec<BoardChange>, DbError> {
    let loaded = Loaded::read(connection, model.clone())?;
    let mut changes = Vec::new();
    let mut arrows: HashSet<i64> = HashSet::new();

    for (page, bricks) in loaded.bricks.iter().enumerate() {
        if Some(model.pages[page].id) == except {
            continue;
        }

        let mut ids: Vec<&i64> = bricks.keys().collect();
        ids.sort_unstable();

        for id in ids {
            if !object_key(&bricks[id]).is_some_and(|key| keys.contains(&key)) {
                continue;
            }

            let tied: Vec<i64> = connection
                .prepare_cached("SELECT id FROM arrow WHERE start_brick = ?1 OR end_brick = ?1")?
                .query_map([id], |row| row.get(0))?
                .collect::<Result<_, _>>()?;

            for arrow in tied {
                if arrows.insert(arrow) {
                    changes.push(BoardChange::DeleteArrow { id: arrow as u64 });
                }
            }

            changes.push(BoardChange::DeleteBrick { id: *id as u64 });
        }
    }

    // The arrows first: an arrow's end may not outlive its brick in the batch
    changes.sort_by_key(|change| !matches!(change, BoardChange::DeleteArrow { .. }));

    Ok(changes)
}

/// keys_of_bricks
///
/// Args:    connection; ids: bricks', deleted or not
/// Returns: the keys of their definitions: read on the brick, or for a brick deleted, in the last
///          text the change log kept of it (an undo names a table it made, which its own step may
///          already have deleted)
pub fn keys_of_bricks(connection: &Connection, ids: &[i64]) -> Result<Vec<u64>, DbError> {
    let mut keys = Vec::new();

    for id in ids {
        let text: Option<String> = connection
            .query_row("SELECT text FROM brick WHERE id = ?1", [id], |row| {
                row.get(0)
            })
            .optional()?;
        let text = match text {
            Some(text) => Some(text),
            None => connection
                .query_row(
                    "SELECT text FROM brick_change WHERE brick_id = ?1 AND text IS NOT NULL
                     ORDER BY seq DESC LIMIT 1",
                    [id],
                    |row| row.get(0),
                )
                .optional()?,
        };

        if let Some(key) = text.as_deref().and_then(key_of)
            && !keys.contains(&key)
        {
            keys.push(key);
        }
    }

    Ok(keys)
}

/// restore_of
///
/// Args:    connection: before `deletes` are applied; deletes: bricks and arrows to delete
/// Returns: the changes making them again, as a batch carries them: the bricks first, each by the
///          reference `r<id>`, then the arrows, their ends naming the bricks made again by those
///          references (and the others by id)
pub fn restore_of(connection: &Connection, deletes: &[BoardChange]) -> Result<Vec<Value>, DbError> {
    let mut bricks: Vec<Value> = Vec::new();
    let mut arrows: Vec<Value> = Vec::new();
    let mut made: HashSet<u64> = HashSet::new();

    for change in deletes {
        if let BoardChange::DeleteBrick { id } = change {
            made.insert(*id);
        }
    }

    for change in deletes {
        match change {
            BoardChange::DeleteBrick { id } => {
                let brick: Option<BrickFields> = connection
                    .query_row(
                        &format!("SELECT {BRICK_COLUMNS} FROM brick WHERE id = ?1"),
                        params![*id as i64],
                        |row| brick_of_row(row, 0),
                    )
                    .optional()?;

                if let Some(brick) = brick {
                    bricks.push(json!({
                        "op": "create",
                        "ref": format!("r{id}"),
                        "brick": crate::agents::journal::brick_json(&brick),
                    }));
                }
            }
            BoardChange::DeleteArrow { id } => {
                if let Some(arrow) = read_arrow(connection, *id as i64)? {
                    let mut value = crate::store::arrow_json(&arrow);

                    for end in ["start", "end"] {
                        if let Some(brick) = value.get_mut(end).and_then(|end| end.get_mut("brick"))
                            && let Some(id) = brick.as_u64()
                            && made.contains(&id)
                        {
                            *brick = json!(format!("r{id}"));
                        }

                        // An arrow's host is never one of a model's relations: left out
                        if let Some(fields) = value.get_mut(end).and_then(Value::as_object_mut) {
                            fields.remove("arrow");
                        }
                    }

                    arrows.push(json!({
                        "op": "create",
                        "kind": "arrow",
                        "ref": format!("a:r{id}"),
                        "arrow": value,
                    }));
                }
            }
            _ => {}
        }
    }

    bricks.extend(arrows);

    Ok(bricks)
}

/// model_problems
///
/// Args:    connection; model: a model with views; page: one of its pages
/// Returns: the model's problems, found on its main page, each with the page whose ids it names:
///          `page`'s when it holds a copy of every object of the problem, else the main page's;
///          then, on a view, its objects that are not in the model (item 19)
pub fn model_problems(
    connection: &Connection,
    model: &Model,
    page: i64,
) -> Result<CheckedPages, DbError> {
    let main = model.id;
    let found = checked_page(connection, main)?.unwrap_or_default();
    let on_main = |list: Vec<Problem>| -> Vec<(Problem, i64)> {
        list.into_iter().map(|problem| (problem, main)).collect()
    };

    if page == main {
        return Ok(CheckedPages {
            problems: on_main(found.problems),
            ignored: on_main(found.ignored),
        });
    }

    let loaded = Loaded::read(connection, model.clone())?;
    let Some(index) = model.pages.iter().position(|known| known.id == page) else {
        return Ok(CheckedPages {
            problems: on_main(found.problems),
            ignored: on_main(found.ignored),
        });
    };
    // The view's copies by key, and the main page's keys by id
    let mut here: HashMap<u64, i64> = HashMap::new();

    for (id, brick) in &loaded.bricks[index] {
        if let Some(key) = object_key(brick) {
            here.insert(key, *id);
        }
    }

    let mut here_arrows: HashMap<u64, i64> = HashMap::new();

    for (id, arrow) in &loaded.arrows[index] {
        if arrow.role == ROLE_RELATION
            && let Some(key) = key_of(&arrow.text)
        {
            here_arrows.insert(key, *id);
        }
    }

    let brick_here = |id: &i64| {
        loaded.bricks[0]
            .get(id)
            .and_then(object_key)
            .and_then(|key| here.get(&key).copied())
    };
    let arrow_here = |id: &i64| {
        loaded.arrows[0]
            .get(id)
            .and_then(|arrow| key_of(&arrow.text))
            .and_then(|key| here_arrows.get(&key).copied())
    };
    // A problem named by the view's copies when it holds them all: its objects, its owner and
    // its fixes' edits (docs/specs/database-design-checks.md, items 23 and 25); else the main
    // page's
    let placed = |problem: Problem| -> (Problem, i64) {
        let bricks: Option<Vec<i64>> = problem.bricks.iter().map(brick_here).collect();
        let arrows: Option<Vec<i64>> = problem.arrows.iter().map(arrow_here).collect();
        let columns: Option<Vec<(i64, u32)>> = problem
            .columns
            .iter()
            .map(|(brick, column)| brick_here(brick).map(|id| (id, *column)))
            .collect();
        let owner = match problem.owner {
            Owner::None => Some(Owner::None),
            Owner::Brick(brick) => brick_here(&brick).map(Owner::Brick),
            Owner::Column(brick, column) => brick_here(&brick).map(|id| Owner::Column(id, column)),
            Owner::Arrow(arrow) => arrow_here(&arrow).map(Owner::Arrow),
        };
        let fixes: Option<Vec<crate::diagram_rules::Fix>> = problem
            .fixes
            .iter()
            .map(|fix| {
                let mut edit = fix.edit.clone();

                if let Some(id) = edit.get("brick").and_then(Value::as_i64) {
                    edit["brick"] = json!(brick_here(&id)?);
                }

                if let Some(id) = edit.get("arrow").and_then(Value::as_i64) {
                    edit["arrow"] = json!(arrow_here(&id)?);
                }

                Some(crate::diagram_rules::Fix {
                    edit,
                    ..fix.clone()
                })
            })
            .collect();

        match (bricks, arrows, columns, owner, fixes) {
            (Some(bricks), Some(arrows), Some(columns), Some(owner), Some(fixes))
                if !(bricks.is_empty() && arrows.is_empty()) =>
            {
                (
                    Problem {
                        bricks,
                        arrows,
                        columns,
                        owner,
                        fixes,
                        ..problem
                    },
                    page,
                )
            }
            _ => (problem, main),
        }
    };
    let mut problems: Vec<(Problem, i64)> = found.problems.into_iter().map(placed).collect();
    let ignored: Vec<(Problem, i64)> = found.ignored.into_iter().map(placed).collect();
    let mut strays: Vec<(&i64, &BrickFields)> = loaded.bricks[index]
        .iter()
        .filter(|(_, brick)| object_key(brick).is_some_and(|key| !copies_on(&loaded, 0, key)))
        .collect();
    strays.sort_by_key(|(id, _)| **id);

    for (id, brick) in strays {
        let name = serde_json::from_str::<Value>(&brick.text)
            .ok()
            .and_then(|value| value.get("name").and_then(Value::as_str).map(str::to_owned))
            .unwrap_or_default();
        // Owned by nothing: kept in no definition, it cannot be ignored
        let mut stray = Problem::new(
            "not-in-model",
            Severity::Warning,
            format!("{name} is on this view but not in the model"),
        );
        stray.bricks = vec![*id];
        problems.push((stray, page));
    }

    // Errors, then warnings, then hints, each in the order found
    problems.sort_by_key(|(problem, _)| problem.severity);

    Ok(CheckedPages { problems, ignored })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_key_is_read_written_and_replaced_after_v() {
        let text = r#"{"v":1,"name":"a","columns":[]}"#;
        assert_eq!(key_of(text), None);
        let keyed = with_key(text, 42);
        assert_eq!(keyed, r#"{"v":1,"key":42,"name":"a","columns":[]}"#);
        assert_eq!(key_of(&keyed), Some(42));
        assert_eq!(
            with_key(&keyed, 7),
            r#"{"v":1,"key":7,"name":"a","columns":[]}"#
        );
        assert_eq!(with_key("orders", 7), "orders");
        assert_eq!(key_of("{\"v\":1}"), None);
        assert_eq!(with_key("{\"v\":1}", 3), "{\"v\":1,\"key\":3}");
    }
}
