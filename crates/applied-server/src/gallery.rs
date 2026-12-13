// The diagram gallery kept current on a board that shows it (`applied-server gallery`, which
// `pnpm dev` runs each time it starts the server): the gallery the code draws (diagrams.rs) is
// fingerprinted, the fingerprint kept in the board's meta when the gallery is seeded, and the
// board seeded again when the code draws a different gallery, so the development board always
// shows the latest one. A board that is not the gallery is left alone; edits made on the gallery
// last until its code changes.

use rusqlite::{Connection, OptionalExtension};
use serde_json::{Value, json};

use crate::agents::database::edit_database;
use crate::db::DbError;
use crate::diagrams::{
    DATA_MODEL_INSIDE, DIAGRAMS_TITLE, Diagrams, MEETING_INSIDE, NOTEBOOK_INSIDE, SKETCH_INSIDE,
    WELCOME_INSIDE, diagram_board,
};
use crate::images::{decode_picture, keep_picture};
use crate::notebook::pages_for_cards;
use crate::store::{BoardSummary, replace_bricks, reserve_groups, write_title};

/// The meta key holding the fingerprint of the gallery a board was seeded with.
pub const GALLERY_KEY: &str = "gallery";

// FNV-1a, 64 bits: a stable hash, the same in every build of the same gallery
const FNV_OFFSET: u64 = 0xcbf2_9ce4_8422_2325;
const FNV_PRIME: u64 = 0x0000_0100_0000_01b3;

/// fingerprint
///
/// Args:    diagrams: a gallery
/// Returns: a hash of all its bricks and arrows, and of its notes' texts, as SQLite stores an
///          integer
/// Purpose: telling the gallery a board holds from the one the code draws now: a note changed is
///          a gallery changed
pub fn fingerprint(diagrams: &Diagrams) -> i64 {
    let drawn = format!(
        "{:?}{:?}{LAB_NOTE}{READING_NOTE}{DATA_MODEL}{BILLING_VIEW}",
        diagrams.bricks, diagrams.arrows
    );
    let hash = drawn.bytes().fold(FNV_OFFSET, |hash, byte| {
        (hash ^ u64::from(byte)).wrapping_mul(FNV_PRIME)
    });

    i64::from_ne_bytes(hash.to_ne_bytes())
}

/// seed_gallery
///
/// Args:    connection: migrated; step: told each step of the seed and its time, in ms
/// Returns: the board written: the gallery, titled, its fingerprint kept
pub fn seed_gallery(
    connection: &mut Connection,
    step: &mut dyn FnMut(&str, f64),
) -> Result<BoardSummary, DbError> {
    let diagrams = diagram_board();

    // Its pictures kept first, as an upload keeps them, so its images are drawn at once
    for (file, name) in &diagrams.pictures {
        let picture = decode_picture(file, "image/png")?;
        keep_picture(connection, &picture, file, name)?;
    }

    let summary = replace_bricks(connection, &diagrams.bricks, &diagrams.arrows, step)?;
    write_title(connection, DIAGRAMS_TITLE)?;
    // Its one page and its section named after it (docs/specs/notebook.md); its diagrams become
    // pages of their own with the page cards
    connection.execute("UPDATE page SET title = ?1", [DIAGRAMS_TITLE])?;
    connection.execute("UPDATE section SET name = 'Diagrams'", [])?;
    pages_for_cards(connection)?;
    notes_section(connection)?;
    data_model_page(connection)?;
    connection.execute(
        "INSERT INTO meta (key, value) VALUES (?1, ?2)
           ON CONFLICT (key) DO UPDATE SET value = excluded.value",
        (GALLERY_KEY, fingerprint(&diagrams)),
    )?;

    Ok(summary)
}

// The Data model's page made a Database page (docs/specs/diagram-pages.md), in PostgreSQL, and
// its tables, enums, group and relations made by the agents' own tool, so the gallery shows the
// tables as a person or an agent makes them; the agent step it records is dropped, the gallery
// being no agent's work
fn data_model_page(connection: &Connection) -> Result<(), DbError> {
    let page: i64 = connection.query_row(
        "SELECT id FROM page WHERE region = ?1",
        [DATA_MODEL_INSIDE],
        |row| row.get(0),
    )?;
    connection.execute(
        "UPDATE page SET kind = 'diagram', diagram = 'database', settings = '{}' WHERE id = ?1",
        [page],
    )?;
    let before: i64 =
        connection.query_row("SELECT coalesce(max(id), 0) FROM agent_step", [], |row| {
            row.get(0)
        })?;
    let mut args: Value = serde_json::from_str(DATA_MODEL)?;
    args["page"] = json!(page);
    edit_database(connection, &args).map_err(|error| error.0)?;
    billing_view(connection, page)?;
    connection.execute("DELETE FROM agent_step WHERE id > ?1", [before])?;

    Ok(())
}

// The Data model's view Billing (docs/specs/database-model-pages.md, Gallery): a page of the same
// model holding the tables of an order's payment, placed by the agents' own tools; the relations
// to products and addresses, not on it, are hinted
fn billing_view(connection: &Connection, main: i64) -> Result<(), DbError> {
    let made = crate::agents::tools::create_page_tool(
        connection,
        &json!({ "view_of": main, "title": "Billing" }),
    )
    .map_err(|error| error.0)?;
    let mut args: Value = serde_json::from_str(BILLING_VIEW)?;
    args["page"] = made["page"].clone();
    edit_database(connection, &args).map_err(|error| error.0)?;

    Ok(())
}

// The tables Billing places, left to right as their relations read
const BILLING_VIEW: &str = r#"{"operations": [
  {"op": "place", "tables": ["customers", "orders", "payments", "order_lines"]}
]}"#;

// The Data model's tables, enums, group and relations, as `edit_database`'s operations: a shop's
// database in columns, each table right of the one it refers to, so its relations read left to
// right (x and y from the region's corner), 400 apart across for the relations' elbows. Each
// column is an object (docs/specs/database-editor.md, item 21): its type, its key, `not_null`
// wherever a value is needed, a check, a default, a note; each table has its icon, and some
// relations their actions; categories refer to their parent, and shipment_lines to an order
// line by its two-column key (docs/specs/database-relations-plus.md). Some tables have indexes
// (a composite, a partial, an expression), a table check and a generated column
// (docs/specs/database-indexes.md). The payments are in a `billing` schema with their enum, and
// two views read the tables, one materialized (docs/specs/database-schemas-views.md). A sequence
// numbers the orders, a trigger function keeps two tables' updated_at, and the orders are read
// under a row security policy (docs/specs/database-routines.md).
const DATA_MODEL: &str = r#"{"operations": [
  {"op": "add_table", "name": "customers", "icon": "user", "x": 40, "y": 180,
   "note": "Who orders: one row a person or a company",
   "columns": [
     {"name": "id", "type": "uuid", "pk": true, "default": "gen_random_uuid()"},
     {"name": "name", "type": "text", "not_null": true},
     {"name": "email", "type": "text", "unique": true, "not_null": true},
     {"name": "created_at", "type": "timestamptz", "not_null": true, "default": "now()"},
     {"name": "updated_at", "type": "timestamptz", "not_null": true, "default": "now()"}]},
  {"op": "add_table", "name": "orders", "icon": "shopping-cart", "x": 440, "y": 180,
   "columns": [
     {"name": "id", "type": "uuid", "pk": true},
     {"name": "number", "type": "bigint", "unique": true, "not_null": true,
      "default": "nextval('order_number')"},
     {"name": "customer_id", "type": "uuid", "not_null": true},
     {"name": "placed_at", "type": "timestamptz", "not_null": true},
     {"name": "status", "type": "order_status", "not_null": true, "default": "'placed'"}],
   "indexes": [
     {"columns": ["customer_id", {"column": "placed_at", "desc": true}]},
     {"columns": ["placed_at"], "where": "status = 'placed'", "name": "orders_open_idx",
      "note": "the orders still to pay, by date"}]},
  {"op": "add_table", "name": "order_lines", "icon": "list", "x": 840, "y": 180,
   "columns": [
     {"name": "order_id", "type": "uuid", "pk": true},
     {"name": "product_id", "type": "uuid", "pk": true},
     {"name": "quantity", "type": "integer", "not_null": true, "check": "quantity > 0"},
     {"name": "unit_price", "type": "numeric(10,2)", "not_null": true,
      "note": "copied when the order is placed"},
     {"name": "line_total", "type": "numeric(12,2)", "generated": "quantity * unit_price"}]},
  {"op": "add_table", "name": "addresses", "icon": "map-pin", "x": 440, "y": 500, "color": "grey",
   "columns": [
     {"name": "id", "type": "uuid", "pk": true},
     {"name": "customer_id", "type": "uuid", "not_null": true},
     {"name": "street", "type": "text", "not_null": true},
     {"name": "city", "type": "text", "not_null": true},
     {"name": "country", "type": "char(2)", "not_null": true}]},
  {"op": "add_table", "name": "billing.payments", "icon": "credit-card", "x": 840, "y": 460,
   "color": "green",
   "columns": [
     {"name": "id", "type": "uuid", "pk": true},
     {"name": "order_id", "type": "uuid", "not_null": true},
     {"name": "amount", "type": "numeric(10,2)", "not_null": true, "check": "amount > 0"},
     {"name": "method", "type": "text", "not_null": true},
     {"name": "state", "type": "payment_state", "not_null": true}]},
  {"op": "add_table", "name": "products", "icon": "box", "x": 1240, "y": 230, "color": "amber",
   "columns": [
     {"name": "id", "type": "uuid", "pk": true},
     {"name": "category_id", "type": "uuid", "not_null": true},
     {"name": "sku", "type": "text", "unique": true, "not_null": true},
     {"name": "name", "type": "text", "not_null": true},
     {"name": "price", "type": "numeric(10,2)", "not_null": true},
     {"name": "updated_at", "type": "timestamptz", "not_null": true, "default": "now()"}],
   "indexes": [{"columns": [{"expr": "lower(name)"}], "method": "btree"}]},
  {"op": "add_table", "name": "shipments", "icon": "box", "x": 840, "y": 780, "color": "grey",
   "columns": [
     {"name": "id", "type": "uuid", "pk": true},
     {"name": "address_id", "type": "uuid", "not_null": true},
     {"name": "carrier", "type": "text", "not_null": true},
     {"name": "tracking", "type": "text"},
     {"name": "sent_at", "type": "timestamptz"}],
   "checks": [{"expr": "tracking IS NULL OR sent_at IS NOT NULL",
               "name": "shipments_tracked_when_sent"}]},
  {"op": "add_table", "name": "categories", "icon": "tag", "x": 1640, "y": 230, "color": "amber",
   "columns": [
     {"name": "id", "type": "uuid", "pk": true},
     {"name": "parent_id", "type": "uuid"},
     {"name": "name", "type": "text", "not_null": true}]},
  {"op": "add_table", "name": "shipment_lines", "icon": "list", "x": 1240, "y": 780,
   "color": "grey",
   "columns": [
     {"name": "shipment_id", "type": "uuid", "pk": true},
     {"name": "order_id", "type": "uuid", "pk": true},
     {"name": "product_id", "type": "uuid", "pk": true},
     {"name": "quantity", "type": "integer", "not_null": true, "check": "quantity > 0"}]},
  {"op": "add_enum", "name": "order_status", "x": 40, "y": 500,
   "values": ["placed", "paid", "shipped", "cancelled"]},
  {"op": "add_enum", "name": "billing.payment_state", "x": 40, "y": 780,
   "values": ["pending", "captured", {"name": "refunded", "note": "in part or whole"}]},
  {"op": "add_sequence", "name": "order_number", "owned_by": "orders.number", "start": 1000,
   "x": 40, "y": 1040},
  {"op": "add_function", "name": "set_updated_at", "returns": "trigger", "language": "plpgsql",
   "body": "begin\n  new.updated_at = now();\n  return new;\nend;", "x": 440, "y": 900,
   "note": "keeps updated_at current"},
  {"op": "add_trigger", "table": "customers", "name": "customers_touch", "timing": "before",
   "events": ["update"], "function": "set_updated_at"},
  {"op": "add_trigger", "table": "products", "name": "products_touch", "timing": "before",
   "events": ["update"], "function": "set_updated_at"},
  {"op": "row_security", "table": "orders", "mode": "enabled"},
  {"op": "add_policy", "table": "orders", "name": "own_orders", "command": "select",
   "using": "customer_id = current_setting('app.customer')::uuid"},
  {"op": "group", "name": "Catalogue", "tables": ["products", "categories"], "color": "amber"},
  {"op": "relate", "from": "orders.customer_id", "to": "customers.id", "on_delete": "restrict"},
  {"op": "relate", "from": "order_lines.order_id", "to": "orders.id", "on_delete": "cascade"},
  {"op": "relate", "from": "order_lines.product_id", "to": "products.id"},
  {"op": "relate", "from": "billing.payments.order_id", "to": "orders.id"},
  {"op": "relate", "from": "addresses.customer_id", "to": "customers.id",
   "on_delete": "cascade"},
  {"op": "relate", "from": "shipments.address_id", "to": "addresses.id"},
  {"op": "relate", "from": "products.category_id", "to": "categories.id"},
  {"op": "relate", "from": "categories.parent_id", "to": "categories.id",
   "on_delete": "set null", "name": "category_parent"},
  {"op": "relate", "from": "shipment_lines.shipment_id", "to": "shipments.id",
   "on_delete": "cascade"},
  {"op": "relate", "from": {"table": "shipment_lines", "columns": ["order_id", "product_id"]},
   "to": {"table": "order_lines"}, "color": "blue"},
  {"op": "add_view", "name": "billing.unpaid_orders", "x": 1240, "y": 1060,
   "note": "Orders not paid in full yet",
   "query": "select o.id, o.placed_at, coalesce(sum(p.amount), 0) as paid\nfrom orders o\nleft join billing.payments p on p.order_id = o.id\nwhere o.status <> 'paid'\ngroup by o.id, o.placed_at",
   "reads": ["orders", "billing.payments"],
   "columns": [
     {"name": "order_id", "from": "orders.id"},
     {"name": "placed_at", "from": "orders.placed_at"},
     {"name": "paid", "from": "billing.payments.amount"}]},
  {"op": "add_view", "name": "sales_by_product", "materialized": true, "x": 1640, "y": 1060,
   "query": "select p.id, p.sku, sum(l.quantity * l.unit_price) as revenue\nfrom order_lines l\njoin products p on p.id = l.product_id\ngroup by p.id, p.sku",
   "reads": ["order_lines", "products"],
   "columns": [
     {"name": "product_id", "from": "products.id"},
     {"name": "sku", "from": "products.sku"},
     {"name": "revenue", "type": "numeric(12,2)"}]}
]}"#;

// The notebook's own pages (diagrams.rs) in a section of their own, "Notes", after the diagrams:
// the welcome page, which no card shows, made here, and the two pages its cards show (made under
// the first page by pages_for_cards, no page holding their cards then) moved under it; then a
// note (docs/specs/notes.md) showing what a note's text holds
fn notes_section(connection: &Connection) -> Result<(), DbError> {
    connection.execute(
        "INSERT INTO section (name, colour, ord)
           VALUES ('Notes', 4, (SELECT coalesce(max(ord) + 1, 0) FROM section))",
        [],
    )?;
    let section = connection.last_insert_rowid();
    connection.execute(
        "INSERT INTO page (section, parent, ord, title, region) VALUES (?1, 0, 0, 'Welcome', ?2)",
        (section, WELCOME_INSIDE),
    )?;
    let welcome = connection.last_insert_rowid();

    for (ord, region) in [(1, MEETING_INSIDE), (2, SKETCH_INSIDE)] {
        connection.execute(
            "UPDATE page SET section = ?1, parent = ?2, ord = ?3 WHERE region = ?4",
            (section, welcome, ord, region),
        )?;
    }

    // The notes: the notebook showing every block a note holds (its page made by pages_for_cards,
    // for its card on the meeting's page, then made a note of this section), and a short one
    // under it, whose card the notebook shows
    let Some(reading_region) = reserve_groups(connection, 1)? else {
        return Ok(());
    };
    let page_of = |region: u32| -> Result<i64, DbError> {
        Ok(
            connection.query_row("SELECT id FROM page WHERE region = ?1", [region], |row| {
                row.get(0)
            })?,
        )
    };
    let (meeting, sketch) = (page_of(MEETING_INSIDE)?, page_of(SKETCH_INSIDE)?);
    let lab = page_of(NOTEBOOK_INSIDE)?;
    connection.execute(
        "UPDATE page SET section = ?1, parent = 0, ord = 3, kind = 'note' WHERE id = ?2",
        (section, lab),
    )?;
    connection.execute(
        "INSERT INTO page (section, parent, ord, title, region, kind, body)
           VALUES (?1, ?2, 4, 'Reading notes', ?3, 'note', ?4)",
        (section, lab, reading_region, READING_NOTE),
    )?;
    let reading = connection.last_insert_rowid();
    // The gallery's mock-up, the picture its review diagram shows
    let picture: String = connection
        .query_row(
            "SELECT hash FROM image WHERE name = 'home-page-v3.png'",
            [],
            |row| row.get(0),
        )
        .optional()?
        .unwrap_or_default();
    let body = LAB_NOTE
        .replace("{meeting}", &meeting.to_string())
        .replace("{sketch}", &sketch.to_string())
        .replace("{reading}", &reading.to_string())
        .replace("{picture}", &picture);
    connection.execute("UPDATE page SET body = ?1 WHERE id = ?2", (body, lab))?;

    Ok(())
}

// The gallery's notebook: every kind of block a note draws, in a workshop's words. {meeting},
// {sketch} and {reading} are pages' ids, {picture} a picture's hash, filled in by notes_section
const LAB_NOTE: &str = r#"Notes beside the drawings, for **the new welding bench**. Type `/` for a block, `[[` to link a page, `@` for a date and `:` for an emoji. Started @2026-12-12, reviewed with the team in [the kick-off](page:{meeting}) 🚀

## Goals
1. A bench that holds a **2 m** frame flat while it cools
2. Parts ordered *before* the holidays
   - plates and rods from the usual supplier
   - ~~a new torch~~ the old one is fine
3. Every weld logged, ==its current and its time==

## To do
- [x] Sketch the room — see [the sketchbook](page:{sketch})
- [x] Measure the floor, **twice**
- [ ] Order the TIG rods @2026-12-16
- [ ] Book the crane for the delivery @2026-12-22
- [ ] Read [the welding guide](https://en.wikipedia.org/wiki/Gas_tungsten_arc_welding)

---

## The room
The layout agreed at the kick-off, as a card: click it to open the whiteboard.

![Meeting notes](page:{meeting})

## The mock-up
![home-page-v3.png|520](/v1/images/{picture}/original "The bench's control screen, version 3")

## Parts
| Part | Size | Count | Price |
| :--- | :---: | ---: | ---: |
| Plate | 2 mm | 4 | 120 € |
| Rod `ER70S-2` | 1.6 mm | 20 | 36 € |
| **Total** | | | **156 €** |

## Heat
A plate of mass $m$ heated by $\Delta T$ takes $Q = m \, c \, \Delta T$. For steel, $c \approx 490 \ \mathrm{J\,kg^{-1}\,K^{-1}}$:

$$
Q = 4 \times 7.85 \times 490 \times 300 \approx 4.6 \ \mathrm{MJ}
$$

## Callouts
> [!NOTE] Keep it flat
> Clamp the plates every 30 cm while they cool.

> [!TIP]
> Tack the corners first, then weld from the middle out.

> [!IMPORTANT]
> The bench is earthed before the first weld.

> [!WARNING] Fumes
> Open the roller door, or run the extractor.

> [!CAUTION]
> Never weld near the solvent shelf.

> [!TIP]- The settings, folded
> 90 A for 2 mm, 110 A for 3 mm, the gas at 8 L/min.

> [!TOGGLE]+ Why TIG and not MIG
> Thin plates, clean welds, and no spatter to grind away.

> The best weld is the one you do not have to grind.
> — the workshop's saying

## Code
The current for a plate, as the log computes it:

```python
def current(thickness_mm: float) -> int:
    """About 40 A a millimetre, at least 50 A."""
    return max(50, round(40 * thickness_mm))
```

```sql
SELECT day, sum(minutes) AS welded
FROM weld_log
GROUP BY day
ORDER BY day;
```

## Reading
![Reading notes](page:{reading})
"#;

// The short note under the notebook, its card drawn in the notebook
const READING_NOTE: &str = "Notes from the welding guide.

## Gases
- **Argon** for steel and aluminium
- Argon and helium for thick aluminium

## To remember
> [!TIP]
> A tungsten ground to a point for steel, rounded for aluminium.
";

/// forget_gallery
///
/// Args:    connection: migrated
/// Returns: once the board no longer counts as the gallery (another board was seeded over it)
pub fn forget_gallery(connection: &Connection) -> Result<(), DbError> {
    connection.execute("DELETE FROM meta WHERE key = ?1", [GALLERY_KEY])?;

    Ok(())
}

/// Gallery
///
/// Usage:  what keep_gallery_current found: not the gallery, the latest gallery already, or a
/// gallery seeded again, with what was written.
pub enum Gallery {
    NotGallery,
    Current,
    Refreshed(BoardSummary),
}

/// keep_gallery_current
///
/// Args:    connection: migrated; step: told each step of a seed and its time, in ms
/// Returns: the board seeded again with the gallery when it holds an older one; a board is the
/// gallery when it was seeded as one, or, seeded before the fingerprint was kept, when it bears
/// the gallery's title
pub fn keep_gallery_current(
    connection: &mut Connection,
    step: &mut dyn FnMut(&str, f64),
) -> Result<Gallery, DbError> {
    let kept: Option<i64> = connection
        .query_row(
            "SELECT value FROM meta WHERE key = ?1",
            [GALLERY_KEY],
            |row| row.get(0),
        )
        .optional()?;
    let title: Option<String> = connection
        .query_row("SELECT title FROM board", [], |row| row.get(0))
        .optional()?;

    if kept.is_none() && title.as_deref() != Some(DIAGRAMS_TITLE) {
        return Ok(Gallery::NotGallery);
    }

    if kept == Some(fingerprint(&diagram_board())) {
        return Ok(Gallery::Current);
    }

    Ok(Gallery::Refreshed(seed_gallery(connection, step)?))
}
