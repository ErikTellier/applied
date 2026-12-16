// A board of real diagrams laid out by hand (`pnpm seed --kind diagrams`), each a subpage of the
// gallery's page, which shows a card of each (docs/specs/notebook.md), where the random seed
// (seed.rs) only measures: a gallery of panels (a checkout flowchart, a system's
// architecture, an order's lifecycle, an organisation chart, a mind map, a data model, a sprint
// board, a legend of every shape and link, a cloud deployment drawn with icons and a design
// review annotated by hand, services whose frames hold their insides, revealed by zooming, and a
// system drawn from its context down to its code in frames inside frames: docs/specs/insides.md;
// a sequence diagram and a Venn diagram),
// each drawn with what the tools draw today, aligned on a grid. It is the board to look at a feature on, so it grows with them: when a shape or a
// link's look lands (the diamond, colours, heads and curves), the panels that want it take it, as
// the comments marked "Later" say. The board's and the panels' titles, the groups' headings and the
// side notes are free texts (docs/specs/free-text.md). The sprint's columns are frames that lay out
// what they hold (docs/specs/container-layout.md), placed here as the front places them. The data
// model's classes and the C4 cards of the system's levels are one brick each of styled lines, a
// title, dividers, mono and italic lines (docs/specs/rich-text.md), sized by the server's layout of
// their text. The checkout flow, the organisation chart and the mind map are frames
// that arrange their linked bricks in layers, as a tree and around a centre
// (docs/specs/auto-layout.md), arranged by the contracts' copy of the front's rule. The checkout
// flow's start and end are pills, its input a parallelogram and its preparation a hexagon, the
// order's lifecycle starts and ends on dots, and a Venn diagram's circles are seen through
// (docs/specs/shape-settings.md). A notebook's own pages follow the panels, in their regions
// (docs/specs/notebook.md): a welcome page written in rich text with page cards, and under it a
// meeting's notes and a sketchbook of pencil strokes, turned, grouped and locked bricks; the
// gallery's seed puts them in a section of their own (gallery.rs).

use applied_contracts::arrow::{
    ARROW_TEXT_SIZE, ARROW_THICK, ARROW_THIN, ArrowEnd, ArrowFields, HEAD_ARROW, HEAD_KINDS,
    HEAD_MANY, HEAD_NONE, HEAD_ONE, HEAD_ONE_OR_MANY, HEAD_ZERO_OR_MANY, LABEL_MIDDLE,
    ROUTE_CURVED, ROUTE_ELBOW, ROUTE_STRAIGHT, SIDE_E, SIDE_N, SIDE_S, SIDE_W,
};
use applied_contracts::brick::{
    ALIGN_CENTER, ALIGN_LEFT, BORDER_WIDTHS, Bricks, INSIDE_ORIGIN, MAX_BRICK_SIDE, SHAPE_CARD,
    SHAPE_DIAMOND, SHAPE_ELLIPSE, SHAPE_FRAME, SHAPE_ICON, SHAPE_IMAGE, SHAPE_NOTE,
    SHAPE_RECTANGLE, SHAPE_STROKE, SHAPE_TEXT, TEXT_SIZES, angle_step, inside_origin,
    numbered_order,
};
use applied_contracts::graph::{GraphLink, arrange_graph, graph_route};
use applied_contracts::layout::{
    CHILDREN_FILL, DEFAULT_LAYOUT, DIRECTION_DOWN, LAYOUT_COLUMN, LAYOUT_LAYERS, LAYOUT_RADIAL,
    LAYOUT_TREE, Layout, LayoutBox, LayoutChild, pack_layout, place_children,
};
use applied_contracts::layout_more::LayoutMore;
use applied_contracts::look::{
    CORNERS_PILL, Look as ShapeLook, LookBox, NO_LOOK, anchor_on, has_outline, pack_look,
    unpack_look,
};
use applied_contracts::stroke::{STROKE_FORMAT, STROKE_HIGHLIGHTER, STROKE_PEN};

use crate::images::decode_picture;
use crate::lettering::{LINE_HEIGHT_RATIO, TEXT_PADDING, TextFont, layout_rich};

// The fills, by their index in BRICK_FILLS
const WHITE: u8 = 0;
const GREY: u8 = 1;
const BLUE: u8 = 2;
const GREEN: u8 = 3;
const YELLOW: u8 = 4;
const ORANGE: u8 = 5;
const PINK: u8 = 6;
const VIOLET: u8 = 7;

// The colours of the lines and texts, by index in BRICK_COLORS (docs/specs/diamond-and-colours.md),
// apart from the fills, which share some of their names
#[allow(dead_code)]
mod colour {
    pub const INK: u8 = 0;
    pub const GREY: u8 = 1;
    pub const BLUE: u8 = 2;
    pub const GREEN: u8 = 3;
    pub const AMBER: u8 = 4;
    pub const ORANGE: u8 = 5;
    pub const RED: u8 = 6;
    pub const VIOLET: u8 = 7;
}

// The borders, by their index in BORDER_WIDTHS
const NO_BORDER: u8 = 0;
const THIN: u8 = 1;
const THICK: u8 = 2;

// The text sizes, by their index in TEXT_SIZES
const S: u8 = 0;
const M: u8 = 1;
const L: u8 = 2;
const XL: u8 = 3;
const H3: u8 = 4;
const H2: u8 = 5;
const H1: u8 = 6;

// The panels: each a page of its own, as large; the gallery's page shows a card of each, four a
// row, a gap between them, each showing its page at a quarter
const PANEL_WIDTH: f64 = 1600.0;
const PANEL_HEIGHT: f64 = 1400.0;
const CARD_SCALE: f64 = 0.25;
const CARD_GAP: f64 = 80.0;
const CARDS_A_ROW: usize = 4;

/// The first panel's region: the panels' pages follow the insides they show (1 to 10).
pub const FIRST_PANEL_INSIDE: u32 = 11;

// A free text's box: as wide as its text needs at its size, a little more so it never wraps, and
// as high as its line, with the front's padding (text-layout.ts)
const TITLE_CHAR_WIDTH: f64 = 0.62;
const FREE_TEXT_PADDING: f64 = 4.0;

/// Diagrams
///
/// Usage:  the bricks and arrows of the diagrams' board, and which bricks are containers (a
/// panel, a group, a title over it): the others never overlap one another.
pub struct Diagrams {
    pub bricks: Bricks,
    pub arrows: Vec<ArrowFields>,
    pub containers: Vec<bool>,
    /// The pictures its images show, each its file (PNG) and its name: kept with the board.
    pub pictures: Vec<(Vec<u8>, String)>,
}

/// The board's title, drawn above the panels too, in the largest size.
pub const DIAGRAMS_TITLE: &str = "Diagram gallery";

/// diagram_board
///
/// Returns: the gallery's bricks and arrows, the same every time
/// Purpose: a board that looks like the work people do on it, to see a feature in use
pub fn diagram_board() -> Diagrams {
    let mut sheet = Sheet::new();

    let panels: [(&str, Draw); 14] = [
        ("Checkout flow", checkout_flow),
        ("Web platform architecture", architecture),
        ("Order lifecycle", order_lifecycle),
        ("Product organisation", organisation),
        ("Product launch", launch_mind_map),
        ("Data model", data_model),
        ("Sprint 24", sprint_board),
        ("Shapes and links", legend),
        ("Cloud deployment", deployment),
        ("Home page review", design_review),
        ("Zoom into a service", insides),
        ("From the system to its code", system_levels),
        ("Checkout, in sequence", checkout_sequence),
        ("What a product team knows", venn),
    ];

    // Each panel a subpage of the gallery's page (docs/specs/notebook.md): its card there, titled
    // as the page, and its diagram drawn in its region
    let (card_width, card_height) = (PANEL_WIDTH * CARD_SCALE, PANEL_HEIGHT * CARD_SCALE);

    for (i, (title, draw)) in panels.into_iter().enumerate() {
        sheet.origin = (
            (i % CARDS_A_ROW) as f64 * (card_width + CARD_GAP),
            (i / CARDS_A_ROW) as f64 * (card_height + CARD_GAP),
        );
        let card = sheet.add(
            0.0,
            0.0,
            card_width,
            card_height,
            title,
            BOX.frame().fill(WHITE).color(colour::GREY).size(L),
        );
        let region = FIRST_PANEL_INSIDE + i as u32;
        sheet.bricks.inside[card] = region;
        sheet.bricks.inside_scale[card] = CARD_SCALE as f32;
        sheet.origin = inside_origin(region);
        draw(&mut sheet);
    }

    notebook_pages(&mut sheet);
    cards_of_their_own(&mut sheet.bricks);

    Diagrams {
        bricks: sheet.bricks,
        arrows: sheet.arrows,
        containers: sheet.containers,
        pictures: sheet.pictures,
    }
}

// A panel's drawing, on the sheet placed at its corner
type Draw = fn(&mut Sheet);

// The gallery's folder colours, as gallery.rs names its sections: Diagrams (the first section's,
// Blue) and Notes (Amber)
const DIAGRAMS_COLOUR: u8 = 2;
const NOTES_COLOUR: u8 = 4;

// Every frame drawn with an inside made a page card (docs/specs/page-cards-tile.md): a card of its
// own, not turned, of no layout, look or rich title; a white one in its folder's colour, the
// Notes' pages' cards already given theirs
fn cards_of_their_own(bricks: &mut Bricks) {
    for i in 0..bricks.shape.len() {
        if bricks.inside[i] == 0 {
            continue;
        }

        bricks.shape[i] = SHAPE_CARD;
        bricks.hand_sized[i] = 1;
        bricks.angle[i] = 0;
        bricks.layout[i] = 0;
        bricks.look[i] = 0;
        bricks.rich[i] = 0;

        if bricks.fill[i] == 0 {
            bricks.fill[i] = DIAGRAMS_COLOUR;
        }
    }
}

// The height a rich brick of the look and width given needs for its text: its rows as the server
// lays them out, its padding, and a line of the text's size to spare, which a wrap the browser
// makes and the server does not takes; read through the shape's share of its box (an ellipse
// writes in its inscribed square), rounded up to the unit
fn rich_height(text: &str, look: Look, width: f64) -> f64 {
    let layout = layout_rich(
        text,
        look.text_size,
        width,
        MAX_BRICK_SIDE,
        look.shape,
        look.align,
        TextFont::default(),
    )
    .expect("the fonts are built in");
    let share = match look.shape {
        SHAPE_ELLIPSE => std::f64::consts::FRAC_1_SQRT_2,
        SHAPE_DIAMOND => 0.5,
        _ => 1.0,
    };
    let rows: f64 = layout.rows.iter().map(|row| row.height).sum();
    let spare = TEXT_SIZES[usize::from(look.text_size)] * LINE_HEIGHT_RATIO;

    ((rows + 2.0 * TEXT_PADDING + spare) / share).ceil()
}

// A brick's look, its shape's settings among it (docs/specs/shape-settings.md: corners, slant,
// points and fill opacity, packed)
#[derive(Clone, Copy)]
struct Look {
    fill: u8,
    border: u8,
    dashed: bool,
    text_size: u8,
    align: u8,
    shape: u8,
    color: u8,
    settings: u32,
    // Whether its text is read as rich text (docs/specs/rich-text.md)
    rich: bool,
}

const BOX: Look = Look {
    fill: WHITE,
    border: THIN,
    dashed: false,
    text_size: M,
    align: ALIGN_CENTER,
    shape: SHAPE_RECTANGLE,
    color: colour::INK,
    settings: NO_LOOK,
    rich: false,
};

// A free text: no fill, no border, left-aligned
const TEXT: Look = Look {
    fill: WHITE,
    border: NO_BORDER,
    dashed: false,
    text_size: M,
    align: ALIGN_LEFT,
    shape: SHAPE_TEXT,
    color: colour::INK,
    settings: NO_LOOK,
    rich: false,
};

impl Look {
    const fn fill(self, fill: u8) -> Self {
        Self { fill, ..self }
    }

    const fn border(self, border: u8) -> Self {
        Self { border, ..self }
    }

    const fn dashed(self) -> Self {
        Self {
            dashed: true,
            ..self
        }
    }

    const fn size(self, text_size: u8) -> Self {
        Self { text_size, ..self }
    }

    const fn ellipse(self) -> Self {
        Self {
            shape: SHAPE_ELLIPSE,
            ..self
        }
    }

    const fn diamond(self) -> Self {
        Self {
            shape: SHAPE_DIAMOND,
            ..self
        }
    }

    const fn color(self, color: u8) -> Self {
        Self { color, ..self }
    }

    // A frame: drawn behind every other brick, its text the title above it, on one line.
    const fn frame(self) -> Self {
        Self {
            shape: SHAPE_FRAME,
            align: ALIGN_LEFT,
            ..self
        }
    }

    const fn left(self) -> Self {
        Self {
            align: ALIGN_LEFT,
            ..self
        }
    }

    // An icon of the library (docs/specs/icon-library.md): its name the text, no fill, no
    // border, square, in the look's colour
    const fn icon(self) -> Self {
        Self {
            shape: SHAPE_ICON,
            fill: WHITE,
            border: NO_BORDER,
            ..self
        }
    }

    const fn centred(self) -> Self {
        Self {
            align: ALIGN_CENTER,
            ..self
        }
    }

    // The shape's settings given, packed (docs/specs/shape-settings.md)
    const fn settings(self, settings: ShapeLook) -> Self {
        Self {
            settings: pack_look(settings),
            ..self
        }
    }

    // A terminal: a rectangle whose ends are half circles
    const fn pill(self) -> Self {
        self.settings(ShapeLook {
            corners: CORNERS_PILL,
            ..unpack_look(self.settings as u16)
        })
    }

    // An input or an output: a rectangle leaning right by 15 % of its height
    const fn slanted(self) -> Self {
        self.settings(ShapeLook {
            slant: 1,
            ..unpack_look(self.settings as u16)
        })
    }

    // A preparation: a rectangle whose ends point 25 % of its height deep, a hexagon
    const fn pointed(self) -> Self {
        self.settings(ShapeLook {
            points: 2,
            ..unpack_look(self.settings as u16)
        })
    }

    // A fill seen through at half its opacity
    const fn half_seen(self) -> Self {
        self.settings(ShapeLook {
            opacity: 2,
            ..unpack_look(self.settings as u16)
        })
    }

    // A text of styled lines: a title, dividers, mono and italic lines (docs/specs/rich-text.md)
    const fn rich(self) -> Self {
        Self { rich: true, ..self }
    }

    const fn note(self) -> Self {
        Self {
            shape: SHAPE_NOTE,
            fill: YELLOW,
            border: NO_BORDER,
            ..self
        }
    }
}

// A link's look: an elbow arrow with a head at its end, unless told otherwise
#[derive(Clone)]
struct Link {
    width: u8,
    dashed: bool,
    start_head: u8,
    end_head: u8,
    route: u8,
    text: &'static str,
    text_size: u8,
    label_at: f64,
    color: u8,
    bends: Vec<(f64, f64)>,
}

fn arrow() -> Link {
    Link {
        width: ARROW_THIN,
        dashed: false,
        start_head: HEAD_NONE,
        end_head: HEAD_ARROW,
        route: ROUTE_ELBOW,
        text: "",
        text_size: ARROW_TEXT_SIZE,
        label_at: LABEL_MIDDLE,
        color: colour::INK,
        bends: Vec::new(),
    }
}

fn line() -> Link {
    Link {
        end_head: HEAD_NONE,
        ..arrow()
    }
}

impl Link {
    fn thick(self) -> Self {
        Self {
            width: ARROW_THICK,
            ..self
        }
    }

    fn dashed(self) -> Self {
        Self {
            dashed: true,
            ..self
        }
    }

    fn both(self) -> Self {
        Self {
            start_head: HEAD_ARROW,
            end_head: HEAD_ARROW,
            ..self
        }
    }

    // The head at each end (docs/specs/arrow-heads-and-curves.md)
    fn heads(self, start_head: u8, end_head: u8) -> Self {
        Self {
            start_head,
            end_head,
            ..self
        }
    }

    fn straight(self) -> Self {
        Self {
            route: ROUTE_STRAIGHT,
            ..self
        }
    }

    fn curved(self) -> Self {
        Self {
            route: ROUTE_CURVED,
            ..self
        }
    }

    fn label(self, text: &'static str) -> Self {
        Self { text, ..self }
    }

    fn color(self, color: u8) -> Self {
        Self { color, ..self }
    }

    // Corners the route passes through (the points a curve passes through), in the panel's units
    fn through(self, bends: &[(f64, f64)]) -> Self {
        Self {
            bends: bends.to_vec(),
            ..self
        }
    }
}

// A brick's end of a link: the brick, its side, and where along it (0 to 1, from the left or
// the top)
type Port = (usize, u8, f64);

fn n(brick: usize) -> Port {
    (brick, SIDE_N, 0.5)
}

fn e(brick: usize) -> Port {
    (brick, SIDE_E, 0.5)
}

fn s(brick: usize) -> Port {
    (brick, SIDE_S, 0.5)
}

fn w(brick: usize) -> Port {
    (brick, SIDE_W, 0.5)
}

// The board being drawn, and the panel's corner its coordinates start from
struct Sheet {
    bricks: Bricks,
    arrows: Vec<ArrowFields>,
    containers: Vec<bool>,
    pictures: Vec<(Vec<u8>, String)>,
    origin: (f64, f64),
}

impl Sheet {
    fn new() -> Self {
        Self {
            bricks: Bricks::with_capacity(256),
            arrows: Vec::new(),
            containers: Vec::new(),
            pictures: Vec::new(),
            origin: (0.0, 0.0),
        }
    }

    // A brick at (x, y) of the panel, its index
    fn add(&mut self, x: f64, y: f64, width: f64, height: f64, text: &str, look: Look) -> usize {
        self.push(x, y, width, height, text, look, false)
    }

    // A brick others lie on: a panel, a group, a title; sized by hand so a text written in it
    // never refits it
    fn container(&mut self, x: f64, y: f64, width: f64, height: f64, text: &str, look: Look) {
        self.push(x, y, width, height, text, look, true);
    }

    #[allow(clippy::too_many_arguments)]
    fn push(
        &mut self,
        x: f64,
        y: f64,
        width: f64,
        height: f64,
        text: &str,
        look: Look,
        container: bool,
    ) -> usize {
        let bricks = &mut self.bricks;
        // A float32's place, as the gallery always laid it out; whole in an inside's region,
        // where a float32 would lose it
        let place = |value: f64| {
            if value >= INSIDE_ORIGIN {
                value
            } else {
                f64::from(value as f32)
            }
        };
        bricks.x.push(place(self.origin.0 + x));
        bricks.y.push(place(self.origin.1 + y));
        bricks.width.push(width as f32);
        bricks.height.push(height as f32);
        bricks.fill.push(look.fill);
        bricks.border.push(look.border);
        bricks.dashed.push(u8::from(look.dashed));
        bricks.text_size.push(look.text_size);
        bricks.align.push(look.align);
        bricks.shape.push(look.shape);
        bricks.color.push(look.color);
        bricks.hand_sized.push(u8::from(container));
        bricks.text.push(text.to_owned());
        bricks.points.push(Vec::new());
        bricks.order.push(numbered_order(bricks.order.len()));
        bricks.groups.push(Vec::new());
        bricks.angle.push(0);
        bricks.locked.push(0);
        bricks.image.push(String::new());
        bricks.image_average.push(0);
        bricks.inside.push(0);
        bricks.inside_scale.push(1.0);
        bricks.layout.push(0);
        bricks.look.push(look.settings);
        bricks.rich.push(u8::from(look.rich));
        bricks.border_width.push(0);
        bricks.text_px.push(0);
        bricks.push_extras(0, 0, 0, 0, 0, None);
        bricks.push_parent(0, 0, 0, "");
        bricks.push_layer(0, "");
        bricks.push_style("");
        self.containers.push(container);

        bricks.len() - 1
    }

    // A title, a free text of one line at (x, y), as wide as its text
    fn title(&mut self, x: f64, y: f64, text: &str, size: u8) {
        let points = TEXT_SIZES[usize::from(size)];
        let width =
            text.chars().count() as f64 * points * TITLE_CHAR_WIDTH + 4.0 * FREE_TEXT_PADDING;
        let height = points * LINE_HEIGHT_RATIO + 2.0 * FREE_TEXT_PADDING;
        self.container(x, y, width, height, text, TEXT.size(size));
    }

    // A side note: a free text of `lines` lines, `width` wide
    fn aside(&mut self, x: f64, y: f64, width: f64, lines: f64, text: &str, look: Look) -> usize {
        let points = TEXT_SIZES[usize::from(look.text_size)];
        let height = lines * points * LINE_HEIGHT_RATIO + 2.0 * FREE_TEXT_PADDING;
        self.add(x, y, width, height, text, look)
    }

    // An icon at (x, y), `side` square, its name below it in a free text, the two grouped
    // (docs/specs/groups.md) so they move as one; the icon's index
    #[allow(clippy::too_many_arguments)]
    fn icon(
        &mut self,
        x: f64,
        y: f64,
        side: f64,
        name: &str,
        label: &str,
        color: u8,
        group: u32,
    ) -> usize {
        let icon = self.add(x, y, side, side, name, BOX.icon().color(color));
        let width = 200.0;
        let text = self.aside(
            x + side / 2.0 - width / 2.0,
            y + side + 8.0,
            width,
            1.0,
            label,
            TEXT.centred(),
        );
        self.group(&[icon, text], group);
        icon
    }

    // Bricks made one group (docs/specs/groups.md): each gets the group's id, outermost first
    fn group(&mut self, members: &[usize], id: u32) {
        for &i in members {
            self.bricks.groups[i].push(id);
        }
    }

    // A brick turned by `degrees`, clockwise (docs/specs/rotation.md)
    fn turn(&mut self, i: usize, degrees: f64) {
        self.bricks.angle[i] = angle_step(degrees / 360.0);
    }

    // A brick locked (docs/specs/lock.md): kept as it is, passed over by the marquee
    fn lock(&mut self, i: usize) {
        self.bricks.locked[i] = 1;
    }

    // A picture (docs/specs/images.md) at (x, y), `width` wide at its proportions, kept with the
    // board; something others lie on, so the strokes drawn over it may overlap it
    fn picture(&mut self, x: f64, y: f64, width: f64, file: Vec<u8>, name: &str) -> usize {
        let picture = decode_picture(&file, "image/png").expect("the gallery's picture decodes");
        let height = (width * f64::from(picture.height) / f64::from(picture.width)).round();
        let look = Look {
            shape: SHAPE_IMAGE,
            fill: WHITE,
            border: NO_BORDER,
            ..BOX
        };
        let i = self.push(x, y, width, height, "", look, true);
        self.bricks.image[i] = picture.hash;
        self.bricks.image_average[i] = picture.average;
        self.pictures.push((file, name.to_owned()));
        i
    }

    // A pencil stroke (docs/specs/pencil.md) through the points of the panel, its box theirs, the
    // pen's pressure easing in and out; its index
    fn stroke(&mut self, points: &[(f64, f64)], color: u8, width: u8, kind: u8) -> usize {
        let (mut left, mut top) = (f64::MAX, f64::MAX);
        let (mut right, mut bottom) = (f64::MIN, f64::MIN);

        for &(x, y) in points {
            (left, top) = (left.min(x), top.min(y));
            (right, bottom) = (right.max(x), bottom.max(y));
        }

        let (box_width, box_height) = ((right - left).max(1.0), (bottom - top).max(1.0));
        let unit = |value: f64| (value * 65_535.0).round().clamp(0.0, 65_535.0) as u16;
        let mut bytes = vec![STROKE_FORMAT, width, kind, 0];

        for (k, &(x, y)) in points.iter().enumerate() {
            let along = k as f64 / (points.len() - 1).max(1) as f64;
            let pressure = 170.0 + 85.0 * (along * std::f64::consts::PI).sin();
            bytes.extend_from_slice(&unit((x - left) / box_width).to_le_bytes());
            bytes.extend_from_slice(&unit((y - top) / box_height).to_le_bytes());
            bytes.push(pressure as u8);
        }

        let look = Look {
            shape: SHAPE_STROKE,
            fill: WHITE,
            border: NO_BORDER,
            text_size: S,
            color,
            ..BOX
        };
        let i = self.add(
            left.round(),
            top.round(),
            box_width.round(),
            box_height.round(),
            "",
            look,
        );
        self.bricks.points[i] = bytes;
        i
    }

    // A brick of styled lines (docs/specs/rich-text.md) at (x, y), `width` wide, as tall as the
    // server's layout of its text needs and a line more, so that the front's layout of the same
    // text, measured by the browser, fits it too; its index
    fn card(&mut self, x: f64, y: f64, width: f64, lines: &[&str], look: Look) -> usize {
        let text = lines.join("\n");
        let look = look.rich();
        let height = rich_height(&text, look, width);
        self.add(x, y, width, height, &text, look)
    }

    // Where along a rich brick's side the middle of one of its lines lies, from 0 at the top to 1:
    // its lines centred on the box as a whole, each its own height (no line of the gallery's wraps)
    fn line_at(&self, brick: usize, line: usize) -> f64 {
        let height = f64::from(self.bricks.height[brick]);
        let layout = layout_rich(
            &self.bricks.text[brick],
            self.bricks.text_size[brick],
            f64::from(self.bricks.width[brick]),
            height,
            self.bricks.shape[brick],
            self.bricks.align[brick],
            TextFont {
                font: self.bricks.font[brick],
                line_height: self.bricks.line_height[brick],
            },
        )
        .expect("the fonts are built in");
        let total: f64 = layout.rows.iter().map(|row| row.height).sum();
        let above: f64 = layout.rows[..line].iter().map(|row| row.height).sum();

        ((height - total) / 2.0 + above + layout.rows[line].height / 2.0) / height
    }

    // A frame at (x, y), `width` wide, laying out the bricks given (each its height, text and
    // look) by `layout` (docs/specs/container-layout.md): placed as the front places them, the
    // frame as long as they need. The frame's index, then theirs.
    #[allow(clippy::too_many_arguments)]
    fn laid_out(
        &mut self,
        x: f64,
        y: f64,
        width: f64,
        title: &str,
        look: Look,
        layout: Layout,
        items: &[(f64, &str, Look)],
    ) -> (usize, Vec<usize>) {
        let children: Vec<LayoutChild> = items
            .iter()
            .map(|&(height, _, look)| LayoutChild {
                x,
                y,
                width,
                height,
                border: BORDER_WIDTHS[usize::from(look.border)],
            })
            .collect();
        let frame = LayoutBox {
            x,
            y,
            width,
            height: 0.0,
        };
        let placed = place_children(frame, layout, &children);
        let f = &placed.frame;
        let frame = self.push(f.x, f.y, f.width, f.height, title, look, true);
        self.bricks.layout[frame] = pack_layout(layout);
        let members = placed
            .children
            .iter()
            .zip(items)
            .map(|(b, &(_, text, look))| self.add(b.x, b.y, b.width, b.height, text, look))
            .collect();

        (frame, members)
    }

    // A frame with its corner at (x, y) arranging the bricks given (each its width, height, text and
    // look) from the links given (each from a brick to a brick, by their index among them, and its
    // look) by a graph `layout` (docs/specs/auto-layout.md): placed as the front places them, the
    // frame fitted to them, each link's sides and route as the layout sets them. The bricks are
    // read in the order given, the order the front reads them in from a scattered start; a Tree's
    // and the Layers' places read back in the same order (a test checks it), so the front finds
    // them as they are when it arranges them again. The frame's index, then the bricks'.
    #[allow(clippy::too_many_arguments)]
    fn graph(
        &mut self,
        x: f64,
        y: f64,
        title: &str,
        look: Look,
        layout: Layout,
        items: &[(f64, f64, &str, Look)],
        links: Vec<(usize, usize, Link)>,
    ) -> (usize, Vec<usize>) {
        // In board units, as the front arranges them: the same sums give the same places
        let frame = LayoutBox {
            x: self.origin.0 + x,
            y: self.origin.1 + y,
            width: 40.0,
            height: 40.0,
        };
        let children: Vec<LayoutBox> = items
            .iter()
            .map(|&(width, height, _, _)| LayoutBox {
                width,
                height,
                ..frame
            })
            .collect();
        let graph_links: Vec<GraphLink> = links
            .iter()
            .map(|&(from, to, _)| GraphLink { from, to })
            .collect();
        let placed = arrange_graph(
            frame,
            layout,
            &children,
            &graph_links,
            &LayoutMore::default(),
        );
        let f = placed.frame;
        let frame = self.push(
            f.x - self.origin.0,
            f.y - self.origin.1,
            f.width,
            f.height,
            title,
            look,
            true,
        );
        self.bricks.layout[frame] = pack_layout(layout);
        let members: Vec<usize> = placed
            .children
            .iter()
            .zip(items)
            .map(|(b, &(_, _, text, look))| {
                self.add(
                    b.x - self.origin.0,
                    b.y - self.origin.1,
                    b.width,
                    b.height,
                    text,
                    look,
                )
            })
            .collect();
        let route = graph_route(layout.mode);

        for (((from, to, link), &(start, end)), bends) in
            links.into_iter().zip(&placed.sides).zip(&placed.bends)
        {
            // A link that skips layers through its lane, its bends from the panel's corner
            let link = Link {
                route,
                bends: bends
                    .chunks(2)
                    .map(|pair| (pair[0] - self.origin.0, pair[1] - self.origin.1))
                    .collect(),
                ..link
            };
            self.link((members[from], start, 0.5), (members[to], end, 0.5), link);
        }

        (frame, members)
    }

    // A link from a brick's side to another's
    fn link(&mut self, from: Port, to: Port, link: Link) {
        let start = self.end_of(from);
        let end = self.end_of(to);
        self.push_link(start, end, link);
    }

    // A link between two points of the panel, held by no brick
    fn free(&mut self, from: (f64, f64), to: (f64, f64), link: Link) {
        let point = |(x, y): (f64, f64)| ArrowEnd {
            brick: None,
            side: SIDE_E,
            at: 0.5,
            x: self.origin.0 + x,
            y: self.origin.1 + y,
            arrow: None,
            carried: false,
        };
        let (start, end) = (point(from), point(to));
        self.push_link(start, end, link);
    }

    // A lifeline (docs/specs/free-anchors.md): a dashed line from the middle of a brick's bottom,
    // its end carried `length` below it; its index among the arrows
    fn lifeline(&mut self, brick: usize, length: f64) -> usize {
        let start = self.end_of(s(brick));
        let end = ArrowEnd {
            brick: None,
            side: 0,
            at: 0.0,
            x: 0.0,
            y: length,
            arrow: None,
            carried: true,
        };
        self.push_link(start, end, line().dashed().straight().color(colour::GREY));
        self.arrows.len() - 1
    }

    // A message between two lifelines, `y` down the panel, each end on its lifeline
    fn message(&mut self, from: usize, to: usize, y: f64, link: Link) {
        let on = |sheet: &Self, lifeline: usize| {
            let start = &sheet.arrows[lifeline].start;
            let length = sheet.arrows[lifeline].end.y;
            let y = sheet.origin.1 + y;
            ArrowEnd {
                brick: None,
                side: 0,
                at: ((y - start.y) / length).clamp(0.0, 1.0),
                x: start.x,
                y,
                arrow: Some(lifeline as u64 + 1),
                carried: false,
            }
        };
        let (start, end) = (on(self, from), on(self, to));
        self.push_link(start, end, link);
    }

    fn push_link(&mut self, start: ArrowEnd, end: ArrowEnd, link: Link) {
        let bends = link
            .bends
            .iter()
            .flat_map(|&(x, y)| [self.origin.0 + x, self.origin.1 + y])
            .collect();
        self.arrows.push(ArrowFields {
            start,
            end,
            width: link.width,
            dashed: link.dashed,
            start_head: link.start_head,
            end_head: link.end_head,
            route: link.route,
            bends,
            text: link.text.to_owned(),
            text_size: link.text_size,
            label_at: link.label_at,
            color: link.color,
            groups: Vec::new(),
            locked: false,
            line_width: 0,
            text_px: 0,
            line_height: 0,
            dotted: false,
            order: None,
            hidden: false,
            name: String::new(),
        });
    }

    // Where a link meets a brick's side, as the front places it (arrow-route.ts): on a
    // rectangle with an outline, the side's anchor moved onto it (docs/specs/shape-settings.md)
    fn end_of(&self, (brick, side, at): Port) -> ArrowEnd {
        let left = self.bricks.x[brick];
        let top = self.bricks.y[brick];
        let width = f64::from(self.bricks.width[brick]);
        let height = f64::from(self.bricks.height[brick]);
        let look = self.bricks.look[brick];
        let (x, y) = if self.bricks.shape[brick] == SHAPE_RECTANGLE && has_outline(look) {
            let point = anchor_on(
                LookBox {
                    x: left,
                    y: top,
                    width,
                    height,
                },
                look,
                side,
                at,
            );
            (point.x, point.y)
        } else {
            (
                match side {
                    SIDE_E => left + width,
                    SIDE_W => left,
                    _ => left + at * width,
                },
                match side {
                    SIDE_S => top + height,
                    SIDE_N => top,
                    _ => top + at * height,
                },
            )
        };

        ArrowEnd {
            brick: Some(brick as u64 + 1),
            side,
            at,
            x,
            y,
            arrow: None,
            carried: false,
        }
    }
}

// A customer's way from the cart to the confirmation, its two decisions diamonds branching, the
// error path in red: a frame set to Layers (docs/specs/auto-layout.md) puts each step a layer
// after the steps before it, the two ways of a decision side by side, the retry drawn back up. The
// notes and the caption lie beside it. As a flowchart draws them (docs/specs/shape-settings.md):
// the start and the end are terminals (pills), the payment details an input (a parallelogram), and
// the saved address, set up before the delivery is chosen, a preparation (a hexagon).
fn checkout_flow(sheet: &mut Sheet) {
    let step = |text: &'static str, look: Look| (260.0, 72.0, text, look);
    // A decision: a diamond, taller, its text in the middle half
    let decide = |text: &'static str| {
        let look = BOX.fill(YELLOW).diamond().color(colour::AMBER);
        (340.0, 130.0, text, look)
    };
    const START: usize = 0;
    const REVIEW: usize = 1;
    const SIGNED_IN: usize = 2;
    const SAVED: usize = 3;
    const SIGN_IN: usize = 4;
    const DELIVERY: usize = 5;
    const PAYMENT: usize = 6;
    const ACCEPTED: usize = 7;
    const ERROR: usize = 8;
    const ORDER: usize = 9;
    const EMAIL: usize = 10;
    const DONE: usize = 11;
    let items = [
        step("Customer opens the cart", BOX.fill(GREEN).pill()),
        step("Review cart", BOX),
        decide("Signed in?"),
        step("Use the saved address", BOX.pointed()),
        (280.0, 72.0, "Sign in or create an account", BOX.fill(BLUE)),
        step("Choose a delivery slot", BOX),
        step("Enter payment details", BOX.slanted()),
        decide("Payment accepted?"),
        (
            280.0,
            72.0,
            "Show the payment error",
            BOX.fill(PINK).color(colour::RED),
        ),
        step("Create the order", BOX.fill(BLUE)),
        step("Send the confirmation email", BOX),
        step("Order confirmed", BOX.fill(GREEN).pill().border(THICK)),
    ];
    let failed = arrow().color(colour::RED);
    let links = vec![
        (START, REVIEW, arrow()),
        (REVIEW, SIGNED_IN, arrow()),
        (SIGNED_IN, SIGN_IN, arrow().label("no")),
        (SIGNED_IN, SAVED, arrow().label("yes")),
        (SAVED, DELIVERY, arrow()),
        (SIGN_IN, DELIVERY, arrow()),
        (DELIVERY, PAYMENT, arrow()),
        (PAYMENT, ACCEPTED, arrow()),
        (ACCEPTED, ERROR, failed.clone().label("no")),
        (ERROR, PAYMENT, failed.label("retry")),
        (ACCEPTED, ORDER, arrow().label("yes")),
        (ORDER, EMAIL, arrow()),
        (EMAIL, DONE, arrow().thick()),
    ];
    // The layers 36 apart, so the nine of them fit the panel's height
    let layout = graph_layout(LAYOUT_LAYERS, DIRECTION_DOWN, 1, 2);
    let (frame, ids) = sheet.graph(520.0, 124.0, "", GRAPH_FRAME, layout, &items, links);

    // The notes beside the frame, each level with the step it is about
    let (left, top) = sheet.origin;
    let frame_left = sheet.bricks.x[frame] - left;
    let frame_right = frame_left + f64::from(sheet.bricks.width[frame]);
    let middle_of = |sheet: &Sheet, i: usize| {
        sheet.bricks.y[ids[i]] - top + f64::from(sheet.bricks.height[ids[i]]) / 2.0
    };
    let guest = sheet.add(
        frame_left - 380.0,
        middle_of(sheet, SIGNED_IN) - 55.0,
        300.0,
        110.0,
        "Guest checkout is planned for Q3: it will skip this step.",
        BOX.note().size(S),
    );
    sheet.link(e(guest), w(ids[SIGNED_IN]), line().dashed());
    sheet.aside(
        frame_left - 460.0,
        middle_of(sheet, PAYMENT) - 24.0,
        420.0,
        2.0,
        "Card details never reach our servers: the payment provider keeps them.",
        TEXT.size(S).color(colour::GREY),
    );
    // The cap on retries, on the side of the frame nearer the error
    let error = ids[ERROR];
    let error_x = sheet.bricks.x[error] - left;
    let on_the_left = error_x + 140.0 < (frame_left + frame_right) / 2.0;
    let retries = sheet.add(
        if on_the_left {
            frame_left - 360.0
        } else {
            frame_right + 80.0
        },
        middle_of(sheet, ERROR) - 55.0,
        280.0,
        110.0,
        "Retries are capped at three attempts, then the cart is saved.",
        BOX.note().size(S),
    );

    if on_the_left {
        sheet.link(w(error), e(retries), line().dashed());
    } else {
        sheet.link(e(error), w(retries), line().dashed());
    }
}

// Clients through a gateway to the services, each on its stores, events on a bus; the groups
// frames (docs/specs/frames.md) bordered in grey, their titles above them, the external systems
// in violet.
fn architecture(sheet: &mut Sheet) {
    let group = BOX.frame().color(colour::GREY).size(L);
    let external = BOX.dashed().color(colour::VIOLET);
    sheet.container(60.0, 200.0, 340.0, 1030.0, "Clients", group);
    sheet.container(440.0, 200.0, 320.0, 1030.0, "Edge", group);
    sheet.container(800.0, 200.0, 380.0, 1030.0, "Services", group);
    sheet.container(1220.0, 200.0, 320.0, 1030.0, "Data", group);

    let client = BOX.fill(BLUE);
    let web = sheet.add(110.0, 440.0, 240.0, 72.0, "Web app", client);
    let mobile = sheet.add(110.0, 610.0, 240.0, 72.0, "Mobile app", client);
    let partner = sheet.add(
        110.0,
        800.0,
        240.0,
        72.0,
        "Partner integrations",
        external.fill(BLUE),
    );

    let cdn = sheet.add(490.0, 300.0, 220.0, 72.0, "CDN", BOX.fill(GREY));
    let gateway = sheet.add(
        490.0,
        576.0,
        220.0,
        140.0,
        "API gateway",
        BOX.border(THICK).size(L),
    );

    // Each service on the row of the store it uses, so every link runs straight
    let service = BOX.fill(GREEN);
    let auth = sheet.add(860.0, 330.0, 260.0, 72.0, "Auth service", service);
    let catalog = sheet.add(860.0, 480.0, 260.0, 72.0, "Catalog service", service);
    let payments = sheet.add(860.0, 630.0, 260.0, 72.0, "Payment service", service);
    let orders = sheet.add(860.0, 780.0, 260.0, 72.0, "Order service", service);
    let bus = sheet.add(860.0, 930.0, 260.0, 72.0, "Event bus", BOX.fill(VIOLET));
    let notify = sheet.add(860.0, 1080.0, 260.0, 72.0, "Notification service", service);

    let store = BOX.fill(ORANGE).ellipse();
    let redis = sheet.add(1260.0, 318.0, 240.0, 96.0, "Redis cache", store);
    let search = sheet.add(1260.0, 468.0, 240.0, 96.0, "Search index", store);
    let stripe = sheet.add(1260.0, 630.0, 240.0, 72.0, "Stripe (external)", external);
    let postgres = sheet.add(1260.0, 768.0, 240.0, 96.0, "PostgreSQL", store);

    sheet.link(
        e(web),
        (gateway, SIDE_W, 0.25),
        arrow().thick().label("HTTPS"),
    );
    sheet.link(e(mobile), (gateway, SIDE_W, 0.5), arrow().thick());
    sheet.link(
        e(partner),
        (gateway, SIDE_W, 0.75),
        arrow().dashed().color(colour::VIOLET),
    );
    sheet.link(n(web), w(cdn), arrow().dashed().label("static files"));

    for target in [auth, catalog, payments, orders, notify] {
        sheet.link(e(gateway), w(target), arrow());
    }

    sheet.link(e(auth), w(redis), arrow().both().label("sessions"));
    sheet.link(e(catalog), w(search), arrow().label("indexes"));
    sheet.link(
        e(payments),
        w(stripe),
        arrow().dashed().color(colour::VIOLET).label("charges"),
    );
    sheet.link(e(orders), w(postgres), arrow().label("writes"));
    sheet.link(s(orders), n(bus), arrow().label("order placed"));
    sheet.link(s(bus), n(notify), arrow().dashed().label("events"));
}

// The checkout as a sequence diagram (docs/specs/free-anchors.md): four participants, their
// lifelines hanging from them, the messages between the lifelines (the answers dashed), each end
// on its lifeline, so moving a participant takes its lifeline and the messages' ends with it.
fn checkout_sequence(sheet: &mut Sheet) {
    const TOP: f64 = 150.0;
    const LENGTH: f64 = 1000.0;
    let head = BOX.fill(BLUE).size(L);
    let names = ["Customer", "Web app", "Payments", "Stock"];
    let lifelines: Vec<usize> = names
        .iter()
        .enumerate()
        .map(|(i, name)| {
            let brick = sheet.add(120.0 + i as f64 * 360.0, TOP, 280.0, 72.0, name, head);
            sheet.lifeline(brick, LENGTH)
        })
        .collect();
    let [customer, web, payments, stock] = [lifelines[0], lifelines[1], lifelines[2], lifelines[3]];
    let call = arrow().straight();
    let answer = arrow().straight().dashed();
    let messages = [
        (customer, web, "place order", &call),
        (web, stock, "reserve items", &call),
        (stock, web, "reserved", &answer),
        (web, payments, "charge card", &call),
        (payments, web, "paid", &answer),
        (web, stock, "commit", &call),
        (web, customer, "confirmation", &answer),
    ];

    for (k, (from, to, text, link)) in messages.into_iter().enumerate() {
        let y = TOP + 72.0 + 110.0 + k as f64 * 120.0;
        sheet.message(from, to, y, (*link).clone().label(text));
    }

    sheet.add(
        120.0,
        TOP + 72.0 + LENGTH + 40.0,
        640.0,
        80.0,
        "Drag a participant: its lifeline and the messages follow.",
        BOX.note(),
    );
}

// An order's states, from the draft to its delivery, straight along the main row, the ways out
// below curved. It starts on a dot and its ways end on a ring around a dot, as a state machine
// draws them (docs/specs/shape-settings.md): no fill is dark, so a dot is a small circle whose
// thick border fills most of it.
fn order_lifecycle(sheet: &mut Sheet) {
    let state = BOX.ellipse().size(L);
    let dot = BOX.fill(GREY).ellipse().border(THICK);
    let begin = sheet.add(76.0, 516.0, 16.0, 16.0, "", dot);
    let draft = sheet.add(170.0, 484.0, 200.0, 80.0, "Draft", state);
    let placed = sheet.add(450.0, 484.0, 200.0, 80.0, "Placed", state.fill(BLUE));
    let paid = sheet.add(730.0, 484.0, 200.0, 80.0, "Paid", state.fill(BLUE));
    let shipped = sheet.add(1010.0, 484.0, 200.0, 80.0, "Shipped", state.fill(BLUE));
    let delivered = sheet.add(
        1290.0,
        484.0,
        220.0,
        80.0,
        "Delivered",
        state.fill(GREEN).border(THICK),
    );
    let cancelled = sheet.add(450.0, 820.0, 200.0, 80.0, "Cancelled", state.fill(PINK));
    let refunded = sheet.add(1010.0, 820.0, 200.0, 80.0, "Refunded", state.fill(ORANGE));
    sheet.add(
        170.0,
        1040.0,
        480.0,
        120.0,
        "Only draft and placed orders can be cancelled. A refund closes the order.",
        BOX.note(),
    );

    let step = arrow().straight();
    sheet.link(e(begin), w(draft), step.clone());
    sheet.link(e(draft), w(placed), step.clone().label("submit"));
    sheet.link(e(placed), w(paid), step.clone().label("pay"));
    sheet.link(e(paid), w(shipped), step.clone().label("ship"));
    sheet.link(e(shipped), w(delivered), step.label("deliver"));
    sheet.link(
        (placed, SIDE_N, 0.25),
        (placed, SIDE_N, 0.75),
        arrow()
            .curved()
            .label("payment failed")
            .through(&[(550.0, 380.0)]),
    );
    let way_out = arrow().curved();
    sheet.link(
        s(draft),
        w(cancelled),
        way_out.clone().dashed().label("discard"),
    );
    sheet.link(s(placed), n(cancelled), way_out.clone().label("cancel"));
    sheet.link(s(paid), w(refunded), way_out.clone().label("refund"));
    sheet.link(s(delivered), e(refunded), way_out.label("return"));

    // The ends: a ring with a dot in it below each state that closes the order; the ring lies
    // under the dot, which the way in reaches
    for closing in [cancelled, refunded] {
        let middle = sheet.bricks.x[closing] - sheet.origin.0 + 100.0;
        sheet.container(
            middle - 14.0,
            956.0,
            28.0,
            28.0,
            "",
            BOX.ellipse().border(THIN),
        );
        let end = sheet.add(middle - 8.0, 962.0, 16.0, 16.0, "", dot);
        sheet.link(s(closing), n(end), arrow().straight());
    }
}

// Three skills a product team draws on, as a Venn diagram (docs/specs/shape-settings.md): three
// circles at half their fill's opacity, so where they overlap every fill shows; each named in the
// part that is its own, the product where all three meet.
fn venn(sheet: &mut Sheet) {
    let circle = |fill: u8, color: u8| BOX.ellipse().fill(fill).color(color).half_seen();
    let side = 560.0;
    sheet.add(340.0, 260.0, side, side, "", circle(BLUE, colour::BLUE));
    sheet.add(700.0, 260.0, side, side, "", circle(GREEN, colour::GREEN));
    sheet.add(520.0, 570.0, side, side, "", circle(PINK, colour::RED));

    let label = TEXT.centred().size(XL);
    sheet.aside(
        400.0,
        470.0,
        220.0,
        1.0,
        "Design",
        label.color(colour::BLUE),
    );
    sheet.aside(
        980.0,
        470.0,
        220.0,
        1.0,
        "Engineering",
        label.color(colour::GREEN),
    );
    sheet.aside(
        690.0,
        960.0,
        220.0,
        1.0,
        "Business",
        label.color(colour::RED),
    );
    sheet.aside(720.0, 640.0, 160.0, 1.0, "Product", TEXT.centred().size(L));
    sheet.aside(
        340.0,
        1220.0,
        920.0,
        2.0,
        "Each circle's fill is at 50 % opacity: where two or three overlap, their fills show through one another.",
        TEXT.size(S).color(colour::GREY),
    );
}

// A frame that arranges a graph (docs/specs/auto-layout.md): no title, the panel's own says what
// it holds, its ground the panel's and its border thin and grey, so the graph reads as drawn on
// the panel
const GRAPH_FRAME: Look = BOX.frame().fill(GREY).border(THIN).color(colour::GREY);

// A graph layout of the mode and direction given, its gap and padding by their indexes
fn graph_layout(mode: u32, direction: u32, gap: u32, padding: u32) -> Layout {
    Layout {
        mode,
        gap,
        padding,
        direction,
        ..DEFAULT_LAYOUT
    }
}

// Who reports to whom, by lines from each manager down to their teams: a frame set to Tree
// (docs/specs/auto-layout.md) places each under its manager
fn organisation(sheet: &mut Sheet) {
    let lead = BOX.fill(BLUE).size(L);
    let team = BOX.size(M);
    let mut items = vec![
        (240.0, 80.0, "CEO", BOX.fill(VIOLET).size(L).border(THICK)),
        (220.0, 80.0, "CTO", lead),
        (220.0, 80.0, "CPO", lead),
        (220.0, 80.0, "Head of Design", lead),
    ];
    let mut links = Vec::new();

    for lead in 1..4 {
        links.push((0, lead, line()));
    }

    let teams: [(&str, usize); 7] = [
        ("Platform\n6 engineers", 1),
        ("Mobile\n4 engineers", 1),
        ("Data\n3 engineers", 1),
        ("Growth\n2 PMs", 2),
        ("Core product\n3 PMs", 2),
        ("Brand\n2 designers", 3),
        ("Product design\n4 designers", 3),
    ];

    for (text, manager) in teams {
        links.push((manager, items.len(), line()));
        items.push((180.0, 96.0, text, team));
    }

    // A role still open, under the team it will join
    links.push((4, items.len(), line().dashed()));
    items.push((180.0, 96.0, "SRE\nhiring", team.dashed()));

    // Seven teams side by side, 32 apart, the chart in the middle of the panel
    let layout = graph_layout(LAYOUT_TREE, DIRECTION_DOWN, 2, 2);
    let (frame, _) = sheet.graph(58.0, 280.0, "", GRAPH_FRAME, layout, &items, links);
    let bottom = sheet.bricks.y[frame] - sheet.origin.1 + f64::from(sheet.bricks.height[frame]);
    sheet.add(
        1110.0,
        bottom + 80.0,
        390.0,
        120.0,
        "Design reports to the CEO until the CPO's team doubles.",
        BOX.note(),
    );
}

// A branch of the mind map: its text, fill, colour and leaves
type Branch = (&'static str, u8, u8, [&'static str; 3]);

// A launch's work, in four branches out of its centre, each in its own colour: a frame set to
// Radial (docs/specs/auto-layout.md) puts the centre in the middle and the branches and their
// leaves on rings around it
fn launch_mind_map(sheet: &mut Sheet) {
    let branches: [Branch; 4] = [
        (
            "Marketing",
            PINK,
            colour::RED,
            ["Launch blog post", "Newsletter", "Social campaign"],
        ),
        (
            "Engineering",
            BLUE,
            colour::BLUE,
            ["Feature freeze", "Load testing", "Rollback plan"],
        ),
        (
            "Support",
            GREEN,
            colour::GREEN,
            ["Help centre articles", "Replies for agents", "On-call rota"],
        ),
        (
            "Sales",
            VIOLET,
            colour::VIOLET,
            ["Pricing page", "Demo script", "Partner briefing"],
        ),
    ];
    let mut items = vec![(
        280.0,
        120.0,
        "Product launch",
        BOX.fill(ORANGE).ellipse().size(XL).border(THICK),
    )];
    let mut links = Vec::new();

    // The branches first, then the leaves, so each ring is read in the order given
    for (text, fill, ink, _) in branches {
        links.push((0, items.len(), line().thick().color(ink)));
        items.push((
            220.0,
            72.0,
            text,
            BOX.fill(fill).size(L).border(THICK).color(ink),
        ));
    }

    for (branch, (_, _, ink, leaves)) in branches.into_iter().enumerate() {
        for leaf in leaves {
            links.push((1 + branch, items.len(), line().color(ink)));
            items.push((240.0, 56.0, leaf, BOX.color(ink)));
        }
    }

    let layout = graph_layout(LAYOUT_RADIAL, DIRECTION_DOWN, 2, 2);
    sheet.graph(138.0, 150.0, "", GRAPH_FRAME, layout, &items, links);
}

// Three services as compact frames (docs/specs/insides.md): zoomed into, each shows how it is
// built, at its own scale; the order service holds a table, itself a compact frame whose inside
// lists its columns, blocks in a block. Each inside is drawn in its own region, the sheet's corner
// moved there and back.
fn insides(sheet: &mut Sheet) {
    let panel = sheet.origin;
    let service = BOX.frame().fill(BLUE).color(colour::BLUE).size(L);
    // Each frame 360 × 240 on the panel, its inside 1 440 × 960: a quarter
    let scale = 0.25_f32;
    let frames = [
        (120.0, 260.0, "Order service", ORDER_INSIDE),
        (620.0, 260.0, "Payment service", PAYMENT_INSIDE),
        (1120.0, 260.0, "Catalogue", CATALOGUE_INSIDE),
    ];
    let mut placed = Vec::new();

    for &(x, y, title, id) in &frames {
        let i = sheet.add(x, y, 360.0, 240.0, title, service);
        sheet.bricks.inside[i] = id;
        sheet.bricks.inside_scale[i] = scale;
        placed.push(i);
    }

    sheet.link(e(placed[0]), w(placed[1]), arrow().label("pays with"));
    sheet.link(s(placed[2]), s(placed[0]), arrow().curved().label("prices"));
    sheet.aside(
        120.0,
        620.0,
        1360.0,
        2.0,
        "Each service is a frame holding a diagram of its own. Zoom into one to read it, or \
         double click it; Escape goes back up.",
        TEXT.size(L),
    );

    // The order service: its API, handler, store and events, and the orders' table
    sheet.origin = inside_origin(ORDER_INSIDE);
    let api = sheet.add(80.0, 120.0, 280.0, 120.0, "REST API", BOX.fill(GREEN));
    let handler = sheet.add(520.0, 120.0, 280.0, 120.0, "Order handler", BOX);
    let events = sheet.add(960.0, 120.0, 280.0, 120.0, "Order events", BOX.ellipse());
    let rule = sheet.add(
        520.0,
        420.0,
        280.0,
        180.0,
        "In stock?",
        BOX.diamond().fill(YELLOW),
    );
    let table = sheet.add(
        960.0,
        420.0,
        320.0,
        192.0,
        "orders table",
        BOX.frame().fill(WHITE).color(colour::GREY).size(M),
    );
    sheet.bricks.inside[table] = TABLE_INSIDE;
    sheet.bricks.inside_scale[table] = 0.5;
    sheet.link(e(api), w(handler), arrow().label("POST /orders"));
    sheet.link(e(handler), w(events), arrow().dashed().label("publishes"));
    sheet.link(s(handler), n(rule), arrow());
    sheet.link(e(rule), w(table), arrow().label("yes: saves"));

    // The orders' table: its name, then a block a column, in a block
    sheet.origin = inside_origin(TABLE_INSIDE);
    sheet.container(0.0, 0.0, 640.0, 384.0, "", BOX.fill(WHITE).border(THICK));
    sheet.add(
        0.0,
        0.0,
        640.0,
        64.0,
        "orders",
        BOX.fill(BLUE).border(THICK).size(L),
    );
    let columns = [
        "id · uuid · key",
        "customer_id · uuid",
        "placed_at · timestamp",
        "status · text",
        "total · decimal",
    ];

    for (k, column) in columns.into_iter().enumerate() {
        sheet.add(
            0.0,
            64.0 + k as f64 * 64.0,
            640.0,
            64.0,
            column,
            BOX.left().fill(WHITE),
        );
    }

    // The payment service: a provider called, its answer waited for
    sheet.origin = inside_origin(PAYMENT_INSIDE);
    let gateway = sheet.add(
        80.0,
        200.0,
        300.0,
        140.0,
        "Payment gateway",
        BOX.fill(GREEN),
    );
    let provider = sheet.add(
        580.0,
        200.0,
        300.0,
        140.0,
        "Card provider",
        BOX.fill(VIOLET),
    );
    let ledger = sheet.add(1080.0, 200.0, 280.0, 140.0, "Ledger", BOX.fill(WHITE));
    sheet.link(e(gateway), w(provider), arrow().label("authorise"));
    sheet.link(e(provider), w(ledger), arrow().label("settled"));
    sheet.add(
        580.0,
        560.0,
        300.0,
        140.0,
        "Retries three times, then gives up.",
        BOX.note(),
    );

    // The catalogue: products in categories, read by the shop
    sheet.origin = inside_origin(CATALOGUE_INSIDE);
    let products = sheet.add(120.0, 200.0, 300.0, 140.0, "Products", BOX.fill(YELLOW));
    let categories = sheet.add(620.0, 200.0, 300.0, 140.0, "Categories", BOX.fill(YELLOW));
    let search = sheet.add(620.0, 560.0, 300.0, 140.0, "Search index", BOX.ellipse());
    sheet.link(
        e(products),
        w(categories),
        line().heads(HEAD_MANY, HEAD_ONE),
    );
    sheet.link(s(products), n(search), arrow().dashed().label("indexed"));

    sheet.origin = panel;
}

// One system drawn at four levels, each a compact frame inside the one above
// (docs/specs/insides.md): who uses the shop, then its parts, then the API's components, then how
// a price is worked out. Plain bricks and links at every level: no kind of diagram is needed. The
// people, systems, containers and components are C4's cards, one brick each of styled lines
// (docs/specs/rich-text.md): the name a title, the kind and technology in italic, then what it does.
fn system_levels(sheet: &mut Sheet) {
    let panel = sheet.origin;

    // The context: the people and systems around the shop, the shop one compact frame
    let customer = sheet.card(
        80.0,
        300.0,
        260.0,
        &["# Customer", "_[Person]_", "Buys from the shop on the web."],
        BOX.ellipse().fill(YELLOW),
    );
    let shop = sheet.add(
        520.0,
        220.0,
        600.0,
        400.0,
        "Shop platform",
        BOX.frame().fill(BLUE).color(colour::BLUE).size(L),
    );
    sheet.bricks.inside[shop] = SYSTEM_INSIDE;
    sheet.bricks.inside_scale[shop] = 0.25;
    let provider = sheet.card(
        1240.0,
        300.0,
        280.0,
        &[
            "# Payment provider",
            "_[External system]_",
            "Charges the customer's card.",
        ],
        BOX.fill(GREY).dashed(),
    );
    sheet.link(e(customer), w(shop), arrow().label("buys"));
    sheet.link(e(shop), w(provider), arrow().label("charges"));
    sheet.aside(
        80.0,
        760.0,
        1440.0,
        2.0,
        "Four levels in one frame: zoom into the platform, then the API, then Pricing.",
        TEXT.size(L),
    );

    // The platform's parts; the API a compact frame of its own
    sheet.origin = inside_origin(SYSTEM_INSIDE);
    let web = sheet.card(
        120.0,
        200.0,
        420.0,
        &[
            "# Web app",
            "_[Container: React]_",
            "The shop's pages, in the customer's browser.",
        ],
        BOX.fill(GREEN),
    );
    let api = sheet.add(
        800.0,
        120.0,
        500.0,
        300.0,
        "API",
        BOX.frame().fill(WHITE).color(colour::GREY).size(L),
    );
    sheet.bricks.inside[api] = API_INSIDE;
    sheet.bricks.inside_scale[api] = 0.25;
    let database = sheet.card(
        860.0,
        900.0,
        380.0,
        &[
            "# Database",
            "_[Container: SQLite]_",
            "Orders, customers and the catalogue.",
        ],
        BOX.fill(VIOLET),
    );
    let worker = sheet.card(
        1700.0,
        200.0,
        420.0,
        &[
            "# Mailer",
            "_[Container: queue worker]_",
            "Sends the order's e-mails.",
        ],
        BOX,
    );
    sheet.link(e(web), w(api), arrow().label("JSON over HTTPS"));
    sheet.link(s(api), n(database), arrow().label("reads and writes"));
    sheet.link(e(api), w(worker), arrow().dashed().label("order placed"));

    // The API's components; Pricing a compact frame again
    sheet.origin = inside_origin(API_INSIDE);
    let router = sheet.card(
        120.0,
        500.0,
        360.0,
        &[
            "# Router",
            "_[Component: axum]_",
            "Sends each request to its controller.",
        ],
        BOX.fill(GREEN),
    );
    let auth = sheet.card(
        720.0,
        140.0,
        360.0,
        &["# Auth", "_[Component]_", "Checks the session's token."],
        BOX.fill(ORANGE),
    );
    let orders = sheet.card(
        720.0,
        500.0,
        360.0,
        &[
            "# Orders controller",
            "_[Component]_",
            "Places, reads and cancels orders.",
        ],
        BOX,
    );
    let pricing = sheet.add(
        1320.0,
        440.0,
        400.0,
        260.0,
        "Pricing",
        BOX.frame().fill(YELLOW).color(colour::AMBER).size(M),
    );
    sheet.bricks.inside[pricing] = PRICING_INSIDE;
    sheet.bricks.inside_scale[pricing] = 0.5;
    let repository = sheet.card(
        720.0,
        880.0,
        360.0,
        &[
            "# Order repository",
            "_[Component: rusqlite]_",
            "Reads and writes the orders.",
        ],
        BOX,
    );
    sheet.link(e(router), w(orders), arrow());
    sheet.link(n(orders), s(auth), arrow().label("checks"));
    sheet.link(e(orders), w(pricing), arrow().label("prices"));
    sheet.link(s(orders), n(repository), arrow().label("saves"));

    // How a price is worked out: a small flowchart
    sheet.origin = inside_origin(PRICING_INSIDE);
    let start = sheet.add(40.0, 200.0, 140.0, 80.0, "Order lines", BOX.ellipse());
    let coupon = sheet.add(
        260.0,
        170.0,
        200.0,
        140.0,
        "Coupon?",
        BOX.diamond().fill(YELLOW),
    );
    let discount = sheet.add(540.0, 60.0, 200.0, 90.0, "Apply discount", BOX);
    let tax = sheet.add(540.0, 330.0, 200.0, 90.0, "Add tax", BOX.fill(GREEN));
    sheet.link(e(start), w(coupon), arrow());
    sheet.link(n(coupon), w(discount), arrow().label("yes"));
    sheet.link(s(coupon), w(tax), arrow().label("no"));
    sheet.link(s(discount), n(tax), arrow());

    sheet.origin = panel;
}

const SYSTEM_INSIDE: u32 = 5;
const API_INSIDE: u32 = 6;
const PRICING_INSIDE: u32 = 7;

// The insides of the gallery's services (docs/specs/insides.md): their ids, past the groups'
/// The notebook's own pages (docs/specs/notebook.md): their regions, after the panels' insides.
pub const WELCOME_INSIDE: u32 = 8;
pub const MEETING_INSIDE: u32 = 9;
pub const SKETCH_INSIDE: u32 = 10;

const ORDER_INSIDE: u32 = 1;
const PAYMENT_INSIDE: u32 = 2;
const CATALOGUE_INSIDE: u32 = 3;
const TABLE_INSIDE: u32 = 4;

// The shop's classes, one brick each of styled lines (docs/specs/rich-text.md): the class's name
// a title, a divider, its fields in mono, then the methods of those that have some, an abstract
// one in italic. The links join the lines that hold the keys, and say how many of each the others
// hold with the crow's feet at their ends (docs/specs/arrow-heads-and-curves.md).
// The notebook's own pages, each in its region (docs/specs/notebook.md): a welcome page saying
// how the notebook works in rich text, its cards opening the two pages under it and a page of the
// gallery; a meeting's notes, an agenda kept locked, decisions on linked notes and the actions;
// a sketchbook of strokes drawn by hand, turned shapes and a group
fn notebook_pages(sheet: &mut Sheet) {
    // A page card: a frame showing a page's region, at the scale a 1 600-wide page fits it
    let card = |sheet: &mut Sheet, x: f64, title: &str, region: u32| {
        let i = sheet.add(
            x,
            820.0,
            320.0,
            200.0,
            title,
            BOX.frame().fill(WHITE).color(colour::GREY).size(M),
        );
        sheet.bricks.inside[i] = region;
        sheet.bricks.inside_scale[i] = 0.2;
        sheet.bricks.fill[i] = NOTES_COLOUR;
    };

    // Welcome: what the notebook is and how to move in it, under the page's own header, which
    // titles it
    sheet.origin = inside_origin(WELCOME_INSIDE);
    welcome(sheet, Some("`discount · orders · pricing`"));
    sheet.aside(
        80.0,
        760.0,
        1240.0,
        1.0,
        "Pages under this one, and one of the gallery's:",
        TEXT.size(L).color(colour::GREY),
    );
    card(sheet, 80.0, "Meeting notes", MEETING_INSIDE);
    card(sheet, 500.0, "Sketchbook", SKETCH_INSIDE);
    card(sheet, 920.0, "Order service", ORDER_INSIDE);

    // Meeting notes: the agenda, locked, the decisions linked in order, the actions
    sheet.origin = inside_origin(MEETING_INSIDE);
    sheet.title(80.0, 60.0, "Kick-off, 11 December", H1);
    let agenda = sheet.card(
        80.0,
        200.0,
        560.0,
        &[
            "# Agenda",
            "- The first release's scope",
            "- Who does what",
            "- The dates",
            "---",
            "_Locked: it stays where it is._",
        ],
        BOX.fill(GREY).left(),
    );
    sheet.lock(agenda);
    let decisions = [
        ("Ship the notebook first", YELLOW),
        ("Then the desktop app", GREEN),
        ("Search comes last", PINK),
    ];
    let mut notes = Vec::new();

    for (k, (text, fill)) in decisions.into_iter().enumerate() {
        notes.push(sheet.add(
            760.0 + k as f64 * 300.0,
            200.0,
            240.0,
            200.0,
            text,
            BOX.note().fill(fill),
        ));
    }

    sheet.link(e(notes[0]), w(notes[1]), arrow());
    sheet.link(e(notes[1]), w(notes[2]), arrow());
    sheet.card(
        760.0,
        520.0,
        800.0,
        &[
            "# Actions",
            "- Draft the spec",
            "- Build the shell",
            "- **Review on Friday**",
        ],
        BOX.fill(BLUE).left(),
    );

    // Sketchbook: strokes by hand, a highlighter over a word, turned shapes, a group
    sheet.origin = inside_origin(SKETCH_INSIDE);
    let wave: Vec<(f64, f64)> = (0..=48)
        .map(|k| {
            let t = f64::from(k) / 48.0;
            (
                80.0 + t * 640.0,
                300.0 + 50.0 * (t * 4.0 * std::f64::consts::PI).sin(),
            )
        })
        .collect();
    sheet.stroke(&wave, colour::BLUE, 1, STROKE_PEN);
    sheet.aside(840.0, 270.0, 300.0, 1.0, "A good idea", TEXT.size(XL));
    // Across the middle of its line
    let under = 300.0;
    sheet.stroke(
        &[(836.0, under), (1000.0, under + 2.0), (1140.0, under)],
        colour::AMBER,
        2,
        STROKE_HIGHLIGHTER,
    );
    let turned = sheet.add(
        120.0,
        520.0,
        240.0,
        160.0,
        "Turned",
        BOX.diamond().fill(VIOLET),
    );
    sheet.turn(turned, 15.0);
    let tilted = sheet.add(480.0, 520.0, 240.0, 140.0, "Tilted", BOX.fill(ORANGE));
    sheet.turn(tilted, -8.0);
    let step = sheet.add(
        840.0,
        520.0,
        260.0,
        120.0,
        "Prepare",
        BOX.pointed().fill(GREEN),
    );
    let input = sheet.add(
        1180.0,
        520.0,
        260.0,
        120.0,
        "Input",
        BOX.slanted().fill(BLUE),
    );
    sheet.link(e(step), w(input), arrow().curved());
    let lights: Vec<usize> = [PINK, YELLOW, GREEN]
        .into_iter()
        .enumerate()
        .map(|(k, fill)| {
            sheet.add(
                120.0 + k as f64 * 140.0,
                820.0,
                100.0,
                100.0,
                "",
                BOX.ellipse().fill(fill),
            )
        })
        .collect();
    sheet.group(&lights, 301);
    sheet.aside(
        560.0,
        850.0,
        700.0,
        1.0,
        "The three circles are a group: they move as one.",
        TEXT.size(L).color(colour::GREY),
    );
}

// The welcome text and its two notes at the sheet's origin (docs/specs/notebook.md): how the
// notebook works in rich text, then how to search, with words to try when given
fn welcome(sheet: &mut Sheet, examples: Option<&str>) {
    let mut lines = vec![
        "# How it works",
        "- Sections on the left, their pages beside them",
        "- Drag a page under another to make it a subpage",
        "- A page card shows a page: zoom into it to open it",
        "- Back, or Alt+Left, returns to the page you left",
        "---",
        "**Search from the title bar**",
        "_It finds the pages' titles and every brick's text._",
    ];
    lines.extend(examples);
    sheet.card(80.0, 200.0, 820.0, &lines, TEXT.size(L));
    let tip = sheet.add(
        1040.0,
        220.0,
        280.0,
        220.0,
        "Click a page's title to rename it.",
        BOX.note(),
    );
    sheet.turn(tip, 3.0);
    let file = sheet.add(
        1040.0,
        500.0,
        280.0,
        220.0,
        "One file a project: File, then Save a copy.",
        BOX.note().fill(GREEN),
    );
    sheet.turn(file, -2.0);
}

/// welcome_board
///
/// Returns: a new project's first page: the welcome text and its notes, on the board's own region
/// Purpose: a new project opens on how the notebook works rather than on an empty page
pub fn welcome_board() -> Diagrams {
    let mut sheet = Sheet::new();
    welcome(&mut sheet, None);

    Diagrams {
        bricks: sheet.bricks,
        arrows: sheet.arrows,
        containers: sheet.containers,
        pictures: sheet.pictures,
    }
}

fn data_model(sheet: &mut Sheet) {
    let mut add = |x: f64, y: f64, lines: &[&str], fill: u8| {
        sheet.card(
            x,
            y,
            300.0,
            lines,
            BOX.fill(fill).border(THICK).left().size(M),
        )
    };
    let customer = add(
        120.0,
        180.0,
        &["# Customer", "---", "`id`", "`name`", "`email`"],
        BLUE,
    );
    let order = add(
        650.0,
        180.0,
        &[
            "# Order",
            "---",
            "`id`",
            "`customer_id`",
            "`placed_at`",
            "`status`",
            "---",
            "`place()`",
            "_cancel()_",
        ],
        BLUE,
    );
    let line_item = add(
        1180.0,
        180.0,
        &[
            "# Order line",
            "---",
            "`order_id`",
            "`product_id`",
            "`quantity`",
            "`unit_price`",
        ],
        GREY,
    );
    let address = add(
        120.0,
        600.0,
        &[
            "# Address",
            "---",
            "`id`",
            "`customer_id`",
            "`street`",
            "`city`",
            "`country`",
        ],
        GREY,
    );
    let payment = add(
        650.0,
        600.0,
        &[
            "# Payment",
            "---",
            "`id`",
            "`order_id`",
            "`amount`",
            "`method`",
            "`state`",
            "---",
            "`refund(amount)`",
        ],
        GREEN,
    );
    let product = add(
        1180.0,
        600.0,
        &[
            "# Product",
            "---",
            "`id`",
            "`category_id`",
            "`sku`",
            "`name`",
            "`price`",
        ],
        YELLOW,
    );
    let shipment = add(
        650.0,
        1000.0,
        &[
            "# Shipment",
            "---",
            "`id`",
            "`address_id`",
            "`carrier`",
            "`tracking`",
            "`sent_at`",
        ],
        GREY,
    );
    let category = add(
        1180.0,
        1000.0,
        &["# Category", "---", "`id`", "`parent_id`", "`name`"],
        YELLOW,
    );
    sheet.add(
        120.0,
        1020.0,
        300.0,
        120.0,
        "Prices are copied onto the order line when the order is placed.",
        BOX.note(),
    );

    // A class's side at one of its lines (its first field is line 2, under the title and divider)
    let at = |sheet: &Sheet, brick: usize, side: u8, line: usize| -> Port {
        (brick, side, sheet.line_at(brick, line))
    };
    let one_to = |many: u8| line().heads(HEAD_ONE, many);
    let to_one = line().heads(HEAD_MANY, HEAD_ONE);
    let links = [
        (
            at(sheet, customer, SIDE_E, 2),
            at(sheet, order, SIDE_W, 3),
            one_to(HEAD_ZERO_OR_MANY).label("places"),
        ),
        (
            at(sheet, order, SIDE_E, 2),
            at(sheet, line_item, SIDE_W, 2),
            one_to(HEAD_ONE_OR_MANY).label("holds"),
        ),
        (
            at(sheet, line_item, SIDE_E, 3),
            at(sheet, product, SIDE_E, 2),
            to_one.clone().label("is"),
        ),
        (
            at(sheet, order, SIDE_W, 2),
            at(sheet, payment, SIDE_W, 3),
            one_to(HEAD_ZERO_OR_MANY).label("paid by"),
        ),
        (
            at(sheet, customer, SIDE_W, 2),
            at(sheet, address, SIDE_W, 3),
            one_to(HEAD_ONE_OR_MANY).label("ships to"),
        ),
        (
            at(sheet, address, SIDE_E, 2),
            at(sheet, shipment, SIDE_W, 3),
            one_to(HEAD_ZERO_OR_MANY).label("receives"),
        ),
        (
            at(sheet, product, SIDE_E, 3),
            at(sheet, category, SIDE_E, 2),
            to_one.label("filed in"),
        ),
    ];

    for (from, to, link) in links {
        sheet.link(from, to, link);
    }
}

// A sprint's tickets in three columns, frames filled in grey (docs/specs/frames.md) titled above
// them, each stacking its tickets (docs/specs/container-layout.md), one ticket blocking another,
// its link in red.
fn sprint_board(sheet: &mut Sheet) {
    let column = BOX.frame().fill(GREY).color(colour::GREY).size(XL);
    let columns: [(&str, &[&str]); 3] = [
        (
            "To do",
            &[
                "Export the board as PNG",
                "Keyboard shortcuts sheet",
                "Snap arrows to the grid",
                "Comments on bricks",
                "Share a read-only link",
                "Templates gallery",
            ],
        ),
        (
            "In progress",
            &[
                "Text on arrows",
                "Arrow heads and curves",
                "Free text",
                "Quick connect",
            ],
        ),
        (
            "Done",
            &[
                "Diamonds and colours",
                "Ellipses",
                "Notes that fit their text",
                "Copy, cut and paste",
                "Undo and redo",
                "Snap guides",
                "A million bricks at 60 fps",
            ],
        ),
    ];
    // The tickets a little apart, as wide as the column within its padding
    let stack = Layout {
        mode: LAYOUT_COLUMN,
        gap: 1,
        padding: 2,
        columns: 2,
        children: CHILDREN_FILL,
        direction: DIRECTION_DOWN,
        free: false,
    };
    let mut tickets = Vec::new();

    for (i, (title, notes)) in columns.into_iter().enumerate() {
        let x = 80.0 + i as f64 * 500.0;
        let look = if i == 2 {
            BOX.note().fill(GREEN)
        } else {
            BOX.note()
        };
        let items: Vec<(f64, &str, Look)> = notes
            .iter()
            .map(|&text| (120.0, text, look.size(L)))
            .collect();
        tickets.extend(
            sheet
                .laid_out(x, 210.0, 440.0, title, column, stack, &items)
                .1,
        );
    }

    // "Snap arrows to the grid" waits on "Arrow heads and curves"
    sheet.link(
        w(tickets[7]),
        e(tickets[2]),
        arrow().dashed().color(colour::RED).label("blocks"),
    );
}

// Every shape, fill, colour, border, text size, link, route and head the tools draw today, named.
// Later: a row for each look a feature adds.
fn legend(sheet: &mut Sheet) {
    let caption = BOX.border(NO_BORDER).fill(GREY);

    sheet.title(60.0, 150.0, "Shapes", L);
    sheet.add(60.0, 220.0, 170.0, 90.0, "Rectangle", BOX);
    sheet.add(260.0, 220.0, 170.0, 90.0, "Ellipse", BOX.ellipse());
    sheet.add(460.0, 220.0, 170.0, 90.0, "Diamond", BOX.diamond());
    sheet.add(660.0, 220.0, 170.0, 90.0, "Note", BOX.note());

    sheet.title(860.0, 150.0, "Borders", L);
    sheet.add(860.0, 220.0, 150.0, 90.0, "None", BOX.border(NO_BORDER));
    sheet.add(1040.0, 220.0, 150.0, 90.0, "Thin", BOX);
    sheet.add(1220.0, 220.0, 150.0, 90.0, "Thick", BOX.border(THICK));
    sheet.add(1400.0, 220.0, 150.0, 90.0, "Dashed", BOX.dashed());

    sheet.title(60.0, 350.0, "Fills", L);
    let fills = [
        "White", "Grey", "Blue", "Green", "Yellow", "Orange", "Pink", "Violet",
    ];

    for (i, name) in fills.into_iter().enumerate() {
        sheet.add(
            60.0 + i as f64 * 186.0,
            410.0,
            160.0,
            70.0,
            name,
            BOX.fill(i as u8),
        );
    }

    sheet.title(60.0, 520.0, "Colours", L);
    let colours = [
        "Ink", "Grey", "Blue", "Green", "Amber", "Orange", "Red", "Violet",
    ];

    for (i, name) in colours.into_iter().enumerate() {
        sheet.add(
            60.0 + i as f64 * 186.0,
            580.0,
            160.0,
            70.0,
            name,
            BOX.border(THICK).color(i as u8),
        );
    }

    sheet.title(60.0, 690.0, "Text sizes, alignments and free text", L);
    let aligned = [BOX.left(), BOX, BOX.left(), BOX];

    for (i, name) in ["Small, left", "Medium", "Large, left", "Extra large"]
        .into_iter()
        .enumerate()
    {
        sheet.add(
            60.0 + i as f64 * 200.0,
            756.0,
            180.0,
            72.0,
            name,
            aligned[i].size(i as u8),
        );
    }

    sheet.title(860.0, 770.0, "H3", H3);
    sheet.title(980.0, 760.0, "H2", H2);
    sheet.title(1130.0, 748.0, "H1", H1);

    // The links and their routes, five a row
    sheet.title(60.0, 860.0, "Links and routes", L);
    let links: [(&str, Link); 10] = [
        ("Arrow", arrow()),
        ("Line", line()),
        ("Both heads", arrow().both()),
        ("Thick", arrow().thick()),
        ("Dashed", arrow().dashed()),
        (
            "Labelled, in blue",
            arrow().color(colour::BLUE).label("label"),
        ),
        ("Shaped by hand", arrow()),
        ("Free ends", line().dashed()),
        ("Straight", arrow().straight()),
        ("Curved", arrow().curved()),
    ];

    for (i, (name, link)) in links.into_iter().enumerate() {
        let x = 60.0 + (i % 5) as f64 * 300.0;
        let y = 915.0 + (i / 5) as f64 * 130.0;
        let link = if name == "Shaped by hand" {
            link.through(&[(x + 100.0, y + 10.0), (x + 100.0, y + 50.0)])
        } else {
            link
        };
        let (from, to) = match name {
            "Shaped by hand" => ((x, y + 10.0), (x + 250.0, y + 50.0)),
            "Straight" | "Curved" => ((x, y + 50.0), (x + 250.0, y + 10.0)),
            _ => ((x, y + 30.0), (x + 250.0, y + 30.0)),
        };
        sheet.free(from, to, link);
        sheet.add(x, y + 70.0, 250.0, 40.0, name, caption);
    }

    // Every head, seven a row, each at the end of a short line
    sheet.title(60.0, 1150.0, "Heads", L);
    let heads = [
        "None",
        "Arrow",
        "Open arrow",
        "Triangle",
        "Diamond",
        "Open diamond",
        "Dot",
        "Circle",
        "Bar",
        "Many",
        "One",
        "Zero or one",
        "One or many",
        "Zero or many",
    ];

    for (head, name) in (0..HEAD_KINDS).zip(heads) {
        let k = usize::from(head);
        let x = 60.0 + (k % 7) as f64 * 212.0;
        let y = 1205.0 + (k / 7) as f64 * 85.0;
        sheet.free(
            (x, y + 16.0),
            (x + 170.0, y + 16.0),
            line().heads(HEAD_NONE, head),
        );
        sheet.add(x, y + 36.0, 190.0, 40.0, name, caption);
    }
}

// A web shop's deployment drawn with icons (docs/specs/icon-library.md): each icon grouped with
// its name, the cluster and the private network as frames, the traffic from left to right.
fn deployment(sheet: &mut Sheet) {
    const SIDE: f64 = 96.0;
    let group = BOX.frame().color(colour::GREY).size(L);
    sheet.container(
        300.0,
        180.0,
        1260.0,
        1140.0,
        "Private network · eu-west-1",
        group,
    );
    sheet.container(600.0, 260.0, 420.0, 900.0, "Kubernetes cluster", group);

    let users = sheet.icon(110.0, 560.0, SIDE, "users", "Customers", colour::BLUE, 101);
    let phone = sheet.icon(
        110.0,
        860.0,
        SIDE,
        "smartphone",
        "Mobile app",
        colour::BLUE,
        102,
    );
    let balancer = sheet.icon(
        400.0,
        560.0,
        SIDE,
        "network",
        "Load balancer",
        colour::VIOLET,
        103,
    );
    let api = sheet.icon(762.0, 340.0, SIDE, "server", "API", colour::GREEN, 104);
    let web = sheet.icon(
        762.0,
        600.0,
        SIDE,
        "container",
        "Web front",
        colour::GREEN,
        105,
    );
    let worker = sheet.icon(762.0, 900.0, SIDE, "cpu", "Workers", colour::GREEN, 106);
    let postgres = sheet.icon(
        1250.0,
        340.0,
        SIDE,
        "database",
        "PostgreSQL",
        colour::ORANGE,
        107,
    );
    let redis = sheet.icon(
        1250.0,
        600.0,
        SIDE,
        "database-zap",
        "Redis",
        colour::ORANGE,
        108,
    );
    let storage = sheet.icon(
        1250.0,
        900.0,
        SIDE,
        "hard-drive",
        "Object storage",
        colour::ORANGE,
        109,
    );
    let monitor = sheet.icon(
        400.0,
        1100.0,
        SIDE,
        "activity",
        "Monitoring",
        colour::RED,
        110,
    );
    let mail = sheet.icon(
        1250.0,
        1160.0,
        SIDE,
        "mail",
        "Email service",
        colour::GREY,
        111,
    );

    sheet.link(e(users), w(balancer), arrow().thick().label("HTTPS"));
    sheet.link(e(phone), s(balancer), arrow().thick());
    sheet.link(e(balancer), w(api), arrow());
    sheet.link(e(balancer), w(web), arrow());
    sheet.link(e(api), w(postgres), arrow().label("SQL"));
    sheet.link(e(web), w(redis), arrow().both().label("sessions"));
    sheet.link(e(worker), w(storage), arrow().label("uploads"));
    sheet.link(s(worker), w(mail), arrow().dashed());
    sheet.link(
        n(monitor),
        (balancer, SIDE_S, 0.75),
        line().dashed().color(colour::RED),
    );
}

// A home page reviewed by hand: its mock-up a picture in a locked frame, the comments on notes
// turned a little, the pencil circling and highlighting on top, and the versions stacked one over
// the other, the latest at the front.
fn design_review(sheet: &mut Sheet) {
    let frame = sheet.push(
        60.0,
        190.0,
        980.0,
        680.0,
        "Home page · v3 (locked)",
        BOX.frame().color(colour::GREY).size(L),
        true,
    );
    sheet.lock(frame);
    let picture = sheet.picture(102.0, 240.0, 896.0, home_page_mockup(), "home-page-v3.png");
    sheet.lock(picture);

    // The pencil over it: the call to action circled in red, the headline highlighted, a line
    // from the first comment to the circle
    let scale = 896.0 / 960.0;
    let at = |x: f64, y: f64| (102.0 + x * scale, 240.0 + y * scale);
    let (cx, cy) = at(190.0, 275.0);
    let circle: Vec<(f64, f64)> = (0..=44)
        .map(|k| {
            let turn = -0.6 + f64::from(k) / 40.0 * std::f64::consts::TAU;
            let wobble = 1.0 + 0.04 * (f64::from(k) * 1.7).sin();
            (
                cx + 150.0 * wobble * turn.cos(),
                cy + 52.0 * wobble * turn.sin(),
            )
        })
        .collect();
    sheet.stroke(&circle, colour::RED, 1, STROKE_PEN);
    let (hx, hy) = at(80.0, 133.0);
    let highlight: Vec<(f64, f64)> = (0..=12)
        .map(|k| {
            (
                hx + f64::from(k) * 36.0,
                hy + 3.0 * (f64::from(k) * 0.9).sin(),
            )
        })
        .collect();
    sheet.stroke(&highlight, colour::AMBER, 2, STROKE_HIGHLIGHTER);
    sheet.stroke(
        &[
            (1100.0, 330.0),
            (960.0, 360.0),
            (760.0, 420.0),
            (cx + 168.0, cy - 14.0),
            (cx + 192.0, cy - 42.0),
            (cx + 168.0, cy - 14.0),
            (cx + 204.0, cy - 6.0),
        ],
        colour::RED,
        1,
        STROKE_PEN,
    );

    // The comments, each turned a little, as a note stuck by hand
    let comments = [
        (
            "Move the call to action above the fold",
            250.0,
            -3.0,
            YELLOW,
        ),
        ("Love the new cards!", 500.0, 4.0, GREEN),
        ("Headline: one line on mobile", 730.0, -2.0, PINK),
    ];

    for (text, y, degrees, fill) in comments {
        let note = sheet.add(1130.0, y, 380.0, 170.0, text, BOX.note().fill(fill).size(L));
        sheet.turn(note, degrees);
    }

    // The versions, stacked: each later one over the one before, the three a group
    sheet.title(60.0, 930.0, "Iterations", L);
    // Each 70 units below the one before, so every version's name shows over the next
    let v1 = sheet.push(
        80.0,
        1000.0,
        300.0,
        110.0,
        "v1 · first sketch",
        BOX.fill(GREY),
        true,
    );
    let v2 = sheet.push(
        130.0,
        1070.0,
        300.0,
        110.0,
        "v2 · new cards",
        BOX.fill(BLUE),
        true,
    );
    let v3 = sheet.add(
        180.0,
        1140.0,
        300.0,
        110.0,
        "v3 · in review",
        BOX.fill(GREEN).border(THICK),
    );
    sheet.group(&[v1, v2, v3], 201);
    sheet.aside(
        580.0,
        1040.0,
        520.0,
        4.0,
        "The versions are a group (Ctrl+G), the latest brought to the front (Ctrl+Shift+]). The frame and its picture are locked (Ctrl+Shift+L): a marquee passes over them.",
        TEXT.color(colour::GREY),
    );
}

// The mock-up the review is about: a home page's header, its hero with the headline and the call
// to action, and three cards, in flat colours, the same every time
fn home_page_mockup() -> Vec<u8> {
    let blocks: [(u32, u32, u32, u32, [u8; 3]); 14] = [
        (0, 0, 960, 64, [29, 33, 40]),
        (32, 20, 120, 24, [255, 255, 255]),
        (560, 24, 70, 16, [134, 142, 156]),
        (650, 24, 70, 16, [134, 142, 156]),
        (740, 24, 70, 16, [134, 142, 156]),
        (840, 16, 90, 32, [51, 102, 214]),
        (0, 64, 960, 300, [232, 240, 254]),
        (80, 116, 470, 34, [29, 33, 40]),
        (80, 166, 380, 18, [92, 99, 112]),
        (80, 196, 330, 18, [92, 99, 112]),
        (80, 250, 220, 50, [51, 102, 214]),
        (40, 400, 270, 170, [241, 243, 245]),
        (345, 400, 270, 170, [241, 243, 245]),
        (650, 400, 270, 170, [241, 243, 245]),
    ];
    let picture = image::RgbImage::from_fn(960, 600, |x, y| {
        let card_photo = (400..480).contains(&y)
            && [40, 345, 650]
                .iter()
                .any(|&left| (left..left + 270).contains(&x));

        if card_photo {
            return image::Rgb([206, 212, 222]);
        }

        if (600..880).contains(&x) && (100..330).contains(&y) {
            let (dx, dy) = (f64::from(x) - 740.0, f64::from(y) - 215.0);
            return image::Rgb(if dx.hypot(dy) < 95.0 {
                [112, 72, 232]
            } else {
                [196, 214, 250]
            });
        }

        blocks
            .iter()
            .rev()
            .find(|&&(left, top, width, height, _)| {
                (left..left + width).contains(&x) && (top..top + height).contains(&y)
            })
            .map_or(image::Rgb([255, 255, 255]), |&(.., colour)| {
                image::Rgb(colour)
            })
    });
    let mut file = std::io::Cursor::new(Vec::new());
    picture
        .write_to(&mut file, image::ImageFormat::Png)
        .expect("a picture in memory encodes");
    file.into_inner()
}

#[cfg(test)]
mod tests {
    use super::*;
    use applied_contracts::brick::{MAX_BRICK_SIDE, MAX_TEXT_LENGTH, MIN_STROKE_SIDE};
    use applied_contracts::look::{is_look, look_rule, min_side_of, opacity_of};

    #[test]
    fn draws_the_same_gallery_every_time() {
        let a = diagram_board();
        let b = diagram_board();
        assert_eq!(a.bricks, b.bricks);
        assert_eq!(a.arrows, b.arrows);
        assert!(a.bricks.len() > 100, "{} bricks", a.bricks.len());
        assert!(a.arrows.len() > 60, "{} arrows", a.arrows.len());
    }

    #[test]
    fn keeps_every_brick_within_the_limits_and_every_link_on_its_brick() {
        let board = diagram_board();
        let bricks = &board.bricks;

        for i in 0..bricks.len() {
            let least = if bricks.shape[i] == SHAPE_STROKE {
                MIN_STROKE_SIDE
            } else {
                min_side_of(bricks.shape[i])
            };

            for side in [bricks.width[i], bricks.height[i]] {
                assert!(
                    (least as f32..=MAX_BRICK_SIDE as f32).contains(&side),
                    "brick {i}: {side}"
                );
            }
            assert!(bricks.text[i].chars().count() <= MAX_TEXT_LENGTH);
            // A free text has no fill and no border; a box of the gallery is 8 units a side at
            // least; a stroke is as small as its line; each brick's look is one its shape may have
            if bricks.shape[i] == SHAPE_STROKE {
                assert!(!bricks.points[i].is_empty(), "brick {i}");
            } else if bricks.shape[i] == SHAPE_TEXT {
                assert_eq!((bricks.fill[i], bricks.border[i]), (0, 0), "brick {i}");
            } else {
                assert!(
                    bricks.width[i] >= 8.0 && bricks.height[i] >= 8.0,
                    "brick {i}"
                );
            }
            assert!(is_look(i64::from(bricks.look[i])), "brick {i}");
            assert_eq!(
                look_rule(bricks.shape[i], bricks.look[i]),
                None,
                "brick {i}"
            );
        }

        for (k, arrow) in board.arrows.iter().enumerate() {
            for end in [&arrow.start, &arrow.end] {
                // An end on another arrow: one drawn before it, on its line
                if let Some(host) = end.arrow {
                    assert!((host as usize) <= k, "arrow {k} on a later arrow");
                    assert!(end.brick.is_none());
                }

                if let Some(id) = end.brick {
                    let i = id as usize - 1;
                    assert!(i < bricks.len());
                    assert!(!board.containers[i], "a link on a container");
                    let (left, top) = (bricks.x[i], bricks.y[i]);
                    let right = left + f64::from(bricks.width[i]);
                    let bottom = top + f64::from(bricks.height[i]);
                    assert!(end.x >= left - 0.01 && end.x <= right + 0.01);
                    assert!(end.y >= top - 0.01 && end.y <= bottom + 0.01);
                }
            }
        }
    }

    #[test]
    fn leaves_each_graph_as_the_front_would_arrange_it_again() {
        use applied_contracts::graph::{GraphLink, arrange_graph};
        use applied_contracts::layout::{Flow, is_graph_mode, read_order, unpack_layout};

        let board = diagram_board();
        let bricks = &board.bricks;
        let box_of = |i: usize| LayoutBox {
            x: bricks.x[i],
            y: bricks.y[i],
            width: f64::from(bricks.width[i]),
            height: f64::from(bricks.height[i]),
        };
        let mut graphs = 0;

        for frame in 0..bricks.len() {
            let layout = unpack_layout(bricks.layout[frame]);

            if !is_graph_mode(layout.mode) {
                continue;
            }

            graphs += 1;

            // Its children: the bricks within it, as the front finds them
            let f = box_of(frame);
            let children: Vec<usize> = (0..bricks.len())
                .filter(|&i| {
                    let b = box_of(i);
                    i != frame
                        && !board.containers[i]
                        && b.x >= f.x
                        && b.y >= f.y
                        && b.x + b.width <= f.x + f.width
                        && b.y + b.height <= f.y + f.height
                })
                .collect();
            let order = read_order(
                layout.mode,
                &children
                    .iter()
                    .map(|&i| (box_of(i), i as u32 + 1))
                    .collect::<Vec<_>>(),
                Flow::default(),
            );
            let ordered: Vec<usize> = order.iter().map(|&k| children[k]).collect();
            let index = |brick: Option<u64>| {
                brick.and_then(|id| ordered.iter().position(|&i| i as u64 + 1 == id))
            };
            let links: Vec<GraphLink> = board
                .arrows
                .iter()
                .filter_map(|arrow| {
                    Some(GraphLink {
                        from: index(arrow.start.brick)?,
                        to: index(arrow.end.brick)?,
                    })
                })
                .collect();
            let boxes: Vec<LayoutBox> = ordered.iter().map(|&i| box_of(i)).collect();
            let placed = arrange_graph(f, layout, &boxes, &links, &LayoutMore::default());

            assert_eq!(placed.frame, f, "frame {frame}");
            assert_eq!(placed.children, boxes, "frame {frame}");
            // The links' bends, through their lanes, stored as the layout gives them
            let bends: Vec<Vec<f64>> = board
                .arrows
                .iter()
                .filter(|arrow| {
                    index(arrow.start.brick).is_some() && index(arrow.end.brick).is_some()
                })
                .map(|arrow| arrow.bends.clone())
                .collect();
            assert_eq!(placed.bends, bends, "frame {frame}");
        }

        assert_eq!(graphs, 3);
    }

    #[test]
    fn draws_the_shapes_a_flowchart_a_state_machine_and_a_venn_diagram_need() {
        use applied_contracts::look::{CORNERS_PILL, unpack_look};

        let board = diagram_board();
        let bricks = &board.bricks;
        let find = |text: &str| {
            (0..bricks.len())
                .find(|&i| bricks.text[i] == text)
                .unwrap_or_else(|| panic!("no {text}"))
        };
        let look_of = |text: &str| unpack_look(bricks.look[find(text)] as u16);

        // The checkout's terminals, input and preparation
        assert_eq!(look_of("Customer opens the cart").corners, CORNERS_PILL);
        assert_eq!(look_of("Order confirmed").corners, CORNERS_PILL);
        assert_eq!(look_of("Enter payment details").slant, 1);
        assert_eq!(look_of("Use the saved address").points, 2);

        // The lifecycle's dots of 16, no longer a comment
        let dots = (0..bricks.len())
            .filter(|&i| {
                bricks.shape[i] == SHAPE_ELLIPSE
                    && bricks.width[i] == 16.0
                    && bricks.height[i] == 16.0
            })
            .count();
        assert_eq!(dots, 3);

        // The Venn diagram's three circles, seen through at 50 %
        let seen: Vec<usize> = (0..bricks.len())
            .filter(|&i| bricks.shape[i] == SHAPE_ELLIPSE && opacity_of(bricks.look[i]) == 0.5)
            .collect();
        assert_eq!(seen.len(), 3);
    }

    #[test]
    fn draws_the_classes_and_the_c4_cards_as_rich_bricks_whose_lines_fit() {
        use applied_contracts::rich_text::{LINE_DIVIDER, LINE_TITLE, parse_lines};

        let board = diagram_board();
        let bricks = &board.bricks;
        let rich: Vec<usize> = (0..bricks.len()).filter(|&i| bricks.rich[i] == 1).collect();
        // The data model's eight classes, the system's two context cards, three containers and
        // four components, and the notebook's welcome text, agenda and actions
        assert_eq!(rich.len(), 20);

        for &i in &rich {
            let lines = parse_lines(&bricks.text[i]);
            assert_eq!(lines[0].kind, LINE_TITLE, "brick {i}");
            // Every row written, none cut: as many as in a box as tall as a brick may be, and a
            // class's lines (the links meet them) not wrapped
            let layout = |height: f64| {
                layout_rich(
                    &bricks.text[i],
                    bricks.text_size[i],
                    f64::from(bricks.width[i]),
                    height,
                    bricks.shape[i],
                    bricks.align[i],
                    TextFont::default(),
                )
                .expect("the fonts are built in")
            };
            let rows = layout(f64::from(bricks.height[i])).rows;
            assert_eq!(rows, layout(MAX_BRICK_SIDE).rows, "brick {i}");

            if lines.iter().any(|line| line.mono) {
                assert_eq!(rows.len(), lines.len(), "brick {i}");
            }
        }

        // A class's fields in mono under a divider; the links on the lines of their keys
        let order = rich
            .iter()
            .copied()
            .find(|&i| bricks.text[i].starts_with("# Order\n"))
            .expect("the order class");
        let lines = parse_lines(&bricks.text[order]);
        assert_eq!(lines[1].kind, LINE_DIVIDER);
        assert!(lines[2].mono && lines[2].text == "id");
        assert!(
            lines
                .iter()
                .any(|line| line.italic && line.text == "cancel()")
        );
        let on_order: Vec<f64> = board
            .arrows
            .iter()
            .flat_map(|arrow| [&arrow.start, &arrow.end])
            .filter(|end| end.brick == Some(order as u64 + 1))
            .map(|end| end.at)
            .collect();
        assert_eq!(on_order.len(), 3);
        assert!(
            on_order.iter().all(|&at| at > 0.2 && at < 0.6),
            "{on_order:?}"
        );
    }

    #[test]
    fn lays_out_the_bricks_without_overlaps() {
        let board = diagram_board();
        let bricks = &board.bricks;
        // A stroke is drawn over what it marks, so it may overlap it; so may a shape seen
        // through, as a Venn diagram's circles are (docs/specs/shape-settings.md)
        let boxes: Vec<(usize, [f64; 4])> = (0..bricks.len())
            .filter(|&i| {
                !board.containers[i]
                    && bricks.shape[i] != SHAPE_STROKE
                    && opacity_of(bricks.look[i]) == 1.0
            })
            .map(|i| {
                let (x, y) = (bricks.x[i], bricks.y[i]);
                let (width, height) = (f64::from(bricks.width[i]), f64::from(bricks.height[i]));
                (i, [x, y, x + width, y + height])
            })
            .collect();

        for (k, (i, a)) in boxes.iter().enumerate() {
            for (j, b) in &boxes[k + 1..] {
                // Two bricks may share their borders, as a table's rows do at gap 0
                // (docs/specs/container-layout.md): by the thinner of the two at most
                let shared = BORDER_WIDTHS[usize::from(bricks.border[*i])]
                    .min(BORDER_WIDTHS[usize::from(bricks.border[*j])]);
                let apart = a[2] - shared <= b[0]
                    || b[2] - shared <= a[0]
                    || a[3] - shared <= b[1]
                    || b[3] - shared <= a[1];
                assert!(
                    apart,
                    "{:?} and {:?} overlap",
                    bricks.text[*i], bricks.text[*j]
                );
            }
        }
    }
}
