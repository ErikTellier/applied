// The bricks and arrows of a test board (docs/specs/brick.md, docs/specs/arrows.md, `pnpm seed`), the
// same for the same count and seed as apps/api's board.seed.ts generated them: the bricks spread
// at random over a square sized so the density stays the same (one brick every 240 × 240 units),
// rectangles of 80 to 240 by 40 to 120 units, a fill, a border, a dash and a text size drawn at
// random, a text of 1 to 4 words; the arrows between neighbours, a tenth of them shaped by hand,
// a quarter of them lines (no head) and a tenth with a head at both ends; a tenth carry a short
// label (docs/specs/arrow-text.md). A tenth of the bricks are diamonds, and a fifth of the bricks
// and of the arrows are in a colour other than Ink (docs/specs/diamond-and-colours.md). A twentieth
// of the bricks are free texts, one in fifty has a title's size and one in ten is aligned left or
// right (docs/specs/free-text.md); a tenth of the arrows are curved, a tenth straight, and a fifth
// of those with a head take another kind (docs/specs/arrow-heads-and-curves.md), each read from a
// draw made already, so a seed gives the same
// board as before but for these. Strokes (docs/specs/pencil.md), when asked for, come after the
// bricks: scribbles of 20 to 200 points over the same square, so the bricks and arrows of a seed
// stay the same. Turned bricks (docs/specs/rotation.md), when asked for, are drawn last too: a
// share of the bricks given an angle at random. Pictures (docs/specs/images.md), when asked for,
// are some bricks made images of a few generated pictures, spread over the board.

use applied_contracts::arrow::{
    ARROW_TEXT_SIZE, ARROW_THICK, ARROW_THIN, ArrowEnd, ArrowFields, HEAD_ARROW, HEAD_KINDS,
    HEAD_NONE, HEAD_OPEN_ARROW, LABEL_MIDDLE, ROUTE_CURVED, ROUTE_ELBOW, ROUTE_STRAIGHT, SIDE_E,
    SIDE_N, SIDE_S, SIDE_W,
};
use applied_contracts::brick::{
    ALIGN_CENTER, ALIGN_LEFT, ALIGN_RIGHT, BORDER_WIDTHS, BRICK_COLORS, BRICK_FILLS, Bricks,
    MAX_BRICK_SIDE, MIN_BRICK_SIDE, SHAPE_DIAMOND, SHAPE_ELLIPSE, SHAPE_FRAME, SHAPE_ICON,
    SHAPE_IMAGE, SHAPE_NOTE, SHAPE_RECTANGLE, SHAPE_STROKE, SHAPE_TEXT, Shadow, angle_step,
    numbered_order, pack_shadow,
};
use applied_contracts::look::{CORNERS_PILL, DEFAULT_LOOK, Look, pack_look};
use applied_contracts::stroke::{STROKE_FORMAT, STROKE_HIGHLIGHTER, STROKE_PEN, STROKE_WIDTHS};

/// The range of a generated brick's width and height, in board units.
pub const MIN_WIDTH: f64 = 80.0;
pub const MAX_WIDTH: f64 = 240.0;
pub const MIN_HEIGHT: f64 = 40.0;
pub const MAX_HEIGHT: f64 = 120.0;

const SPACING: f64 = 240.0;
const DASHED_SHARE: f64 = 0.2;

// The share of the bricks drawn as ellipses (docs/specs/ellipse.md) and as notes
// (docs/specs/note.md), so the bench measures every shape
const ELLIPSE_SHARE: f64 = 0.2;
const NOTE_SHARE: f64 = 0.1;
const DIAMOND_SHARE: f64 = 0.1;

// The share of the bricks and of the arrows in a colour other than Ink
const COLORED_SHARE: f64 = 0.2;
// The text sizes drawn as before the titles' (S to XL), and the share of the bricks given one of
// the four titles' sizes, of free texts (taken from the rectangles) and of left and right texts
const BODY_SIZES: usize = 4;
const TITLE_SHARE: f64 = 0.02;
const FREE_TEXT_SHARE: f64 = 0.05;
const ALIGNED_SHARE: f64 = 0.05;
const MAX_WORDS: usize = 4;
const NEIGHBOUR_CELL: f64 = 1.5 * SPACING;
const NEIGHBOUR_TRIES: usize = 8;
const THICK_ARROW_SHARE: f64 = 0.2;
const DASHED_ARROW_SHARE: f64 = 0.1;
const SHAPED_ARROW_SHARE: f64 = 0.1;

// The arrows drawn as lines (no head, the L tool's) and with a head at both ends, so a board mixes
// what the tools draw
const LINE_SHARE: f64 = 0.25;
const BOTH_HEADS_SHARE: f64 = 0.1;

// The arrows curved and straight, and those whose heads are of another kind than the Arrow
// (docs/specs/arrow-heads-and-curves.md)
const CURVED_ARROW_SHARE: f64 = 0.1;
const STRAIGHT_ARROW_SHARE: f64 = 0.1;
const OTHER_HEADS_SHARE: f64 = 0.2;
const ARROWS_SEED_MASK: u32 = 0x5eed_a770;

// The share of the arrows with a label, so the bench measures them, and the labels drawn from
const LABEL_SHARE: f64 = 0.1;
const LABELS: [&str; 8] = [
    "HTTPS",
    "yes",
    "no",
    "1..n",
    "reads",
    "writes",
    "events",
    "on failure",
];

/// The words the texts are drawn from: 200 of them.
pub const WORDS: &str = concat!(
    "service paiement commande client compte facture livraison stock produit catalogue panier ",
    "remise tarif devis contrat avenant échéance relance litige avoir api passerelle base cache ",
    "file message événement journal index requête serveur réseau domaine certificat clé jeton ",
    "session profil rôle droit utilisateur équipe projet tâche jalon sprint ticket incident ",
    "alerte rapport tableau brique flèche cadre note texte icône figure schéma plan entrée ",
    "sortie validation contrôle règle calcul import export synchro sauvegarde fraude risque ",
    "score seuil limite quota plafond solde virement prélèvement banque carte terminal caisse ",
    "boutique magasin entrepôt transport colis retour fournisseur achat vente marge budget ",
    "prévision bilan clôture audit trace bail locataire patrimoine lot immeuble logement loyer ",
    "charge quittance dépôt agence secteur région site bureau salle poste accueil support ",
    "assistance lecture écriture mise jour création suppression archive historique version ",
    "brouillon nouveau ancien principal secondaire interne externe public privé partagé local ",
    "rapide lent prioritaire urgent planifié manuel automatique mensuel annuel quotidien web ",
    "mobile ordinateur tablette email sms courrier appel chat notification moteur rendu ",
    "affichage zoom vue écran fenêtre panneau menu bouton modèle donnée table colonne ligne ",
    "champ type format valeur défaut début fin étape phase cycle boucle état transition erreur ",
    "succès test recette production préprod migration déploiement hébergement cloud cluster ",
    "nœud ",
);

/// board_side
///
/// Args:    count: the number of bricks
/// Returns: the side of the square they are spread over, in board units
pub fn board_side(count: usize) -> f64 {
    (count as f64).sqrt() * SPACING
}

/// Mulberry32
///
/// Usage:  a small seeded generator, giving numbers in [0, 1) as the TypeScript one did.
pub struct Mulberry32(u32);

impl Mulberry32 {
    /// new
    ///
    /// Args:    seed: an integer (its low 32 bits taken, as `>>> 0` did)
    /// Returns: the generator
    pub fn new(seed: i64) -> Self {
        Self(seed as u32)
    }

    /// draw
    ///
    /// Returns: the next number of the sequence, in [0, 1)
    pub fn draw(&mut self) -> f64 {
        self.0 = self.0.wrapping_add(0x6d2b_79f5);
        let mut t = self.0;
        t = (t ^ (t >> 15)).wrapping_mul(t | 1);
        t ^= t.wrapping_add((t ^ (t >> 7)).wrapping_mul(t | 61));

        f64::from(t ^ (t >> 14)) / 4_294_967_296.0
    }

    fn pick(&mut self, length: usize) -> usize {
        (self.draw() * length as f64).floor() as usize
    }
}

/// generate_bricks
///
/// Args:    count: the number of bricks; seed: the generator's seed
/// Returns: the bricks, the same for the same arguments
pub fn generate_bricks(count: usize, seed: i64) -> Bricks {
    let words: Vec<&str> = WORDS.split_whitespace().collect();
    let mut bricks = Bricks::with_capacity(count);
    let mut random = Mulberry32::new(seed);
    let side = board_side(count);

    for _ in 0..count {
        // A float32's place, as the seed always drew
        bricks.x.push(f64::from((random.draw() * side) as f32));
        bricks.y.push(f64::from((random.draw() * side) as f32));
        bricks
            .width
            .push((MIN_WIDTH + random.draw() * (MAX_WIDTH - MIN_WIDTH)) as f32);
        let height = random.draw();
        bricks
            .height
            .push((MIN_HEIGHT + height * (MAX_HEIGHT - MIN_HEIGHT)) as f32);
        bricks.fill.push(random.pick(BRICK_FILLS.len()) as u8);
        bricks.border.push(random.pick(BORDER_WIDTHS.len()) as u8);
        bricks.dashed.push(u8::from(random.draw() < DASHED_SHARE));
        // The size's draw picks one of S to XL as before; its remainder, one in fifty a title's
        let size = random.draw() * BODY_SIZES as f64;
        let title = size.fract() / TITLE_SHARE;
        bricks.text_size.push(if title < 1.0 {
            (BODY_SIZES as f64 + title * BODY_SIZES as f64) as u8
        } else {
            size as u8
        });
        // The height's draw, far past the digits the height keeps, aligns one in ten
        let aligned = (height * 1e6).fract();
        bricks.align.push(if aligned < ALIGNED_SHARE {
            ALIGN_LEFT
        } else if aligned < 2.0 * ALIGNED_SHARE {
            ALIGN_RIGHT
        } else {
            ALIGN_CENTER
        });
        // One draw for the shape, as before the notes, so a seed gives the same board but some
        // rectangles made notes
        let shape = random.draw();
        bricks.shape.push(if shape < ELLIPSE_SHARE {
            SHAPE_ELLIPSE
        } else if shape < ELLIPSE_SHARE + NOTE_SHARE {
            SHAPE_NOTE
        } else if shape < ELLIPSE_SHARE + NOTE_SHARE + DIAMOND_SHARE {
            SHAPE_DIAMOND
        } else if shape >= 1.0 - FREE_TEXT_SHARE {
            SHAPE_TEXT
        } else {
            SHAPE_RECTANGLE
        });

        // A free text has no fill and no border, and keeps the width drawn, as one sized by hand
        let free = shape >= 1.0 - FREE_TEXT_SHARE;

        if free {
            let last = bricks.len() - 1;
            bricks.fill[last] = 0;
            bricks.border[last] = 0;
            bricks.dashed[last] = 0;
        }

        bricks.hand_sized.push(u8::from(free));
        bricks.color.push(color_of(shape));
        let length = 1 + random.pick(MAX_WORDS);
        let text = (0..length)
            .map(|_| words[random.pick(words.len())])
            .collect::<Vec<_>>()
            .join(" ");
        let mut chars = text.chars();
        bricks.text.push(match chars.next() {
            Some(first) => first.to_uppercase().chain(chars).collect(),
            None => text,
        });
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
        bricks.look.push(0);
        bricks.rich.push(0);
        bricks.border_width.push(0);
        bricks.text_px.push(0);
        bricks.push_extras(0, 0, 0, 0, 0, None);
        bricks.push_parent(0, 0, 0, "");
        bricks.push_layer(0, "");
        bricks.push_style("");
    }

    bricks
}

// A generated stroke's box's side, its points, and the share drawn with the highlighter
const MIN_STROKE_BOX: f64 = 40.0;
const MAX_STROKE_BOX: f64 = 400.0;
const MIN_STROKE_POINTS: usize = 20;
const MAX_STROKE_POINTS: usize = 200;
const HIGHLIGHTER_SHARE: f64 = 0.1;

/// add_strokes
///
/// Args:    bricks: the board's, the strokes added after them; spread: the bricks the board's
///          square is sized for; count: the strokes; seed
/// Purpose: `count` scribbles spread over the board's square, each a wandering line of 20 to 200
/// points in a box of 40 to 400 units a side, a colour and a width drawn at random, a tenth with
/// the highlighter; the same for the same arguments
pub fn add_strokes(bricks: &mut Bricks, spread: usize, count: usize, seed: i64) {
    let mut random = Mulberry32::new(seed.wrapping_add(7_919));
    let side = board_side(spread.max(1));

    for _ in 0..count {
        let width = MIN_STROKE_BOX + random.draw() * (MAX_STROKE_BOX - MIN_STROKE_BOX);
        let height = MIN_STROKE_BOX + random.draw() * (MAX_STROKE_BOX - MIN_STROKE_BOX);
        let points = MIN_STROKE_POINTS + random.pick(MAX_STROKE_POINTS - MIN_STROKE_POINTS);
        let kind = if random.draw() < HIGHLIGHTER_SHARE {
            STROKE_HIGHLIGHTER
        } else {
            STROKE_PEN
        };
        let mut bytes = vec![
            STROKE_FORMAT,
            random.pick(STROKE_WIDTHS.len()) as u8,
            kind,
            0,
        ];
        // A wandering line: its heading turns a little at each point, its place kept in its box
        let (mut x, mut y) = (random.draw(), random.draw());
        let mut heading = random.draw() * std::f64::consts::TAU;

        for _ in 0..points {
            heading += (random.draw() - 0.5) * 0.9;
            x = (x + heading.cos() * 0.06).clamp(0.0, 1.0);
            y = (y + heading.sin() * 0.06).clamp(0.0, 1.0);
            bytes.extend_from_slice(&((x * 65_535.0).round() as u16).to_le_bytes());
            bytes.extend_from_slice(&((y * 65_535.0).round() as u16).to_le_bytes());
            bytes.push((150.0 + random.draw() * 105.0) as u8);
        }

        // A float32's place, as the seed always drew
        bricks.x.push(f64::from((random.draw() * side) as f32));
        bricks.y.push(f64::from((random.draw() * side) as f32));
        bricks.width.push(width.round() as f32);
        bricks.height.push(height.round() as f32);
        bricks.fill.push(0);
        bricks.border.push(0);
        bricks.dashed.push(0);
        bricks.text_size.push(0);
        bricks.align.push(ALIGN_CENTER);
        bricks.shape.push(SHAPE_STROKE);
        bricks.hand_sized.push(0);
        bricks.color.push(random.pick(BRICK_COLORS.len()) as u8);
        bricks.text.push(String::new());
        bricks.points.push(bytes);
        bricks.order.push(numbered_order(bricks.order.len()));
        bricks.groups.push(Vec::new());
        bricks.angle.push(0);
        bricks.locked.push(0);
        bricks.image.push(String::new());
        bricks.image_average.push(0);
        bricks.inside.push(0);
        bricks.inside_scale.push(1.0);
        bricks.layout.push(0);
        bricks.look.push(0);
        bricks.rich.push(0);
        bricks.border_width.push(0);
        bricks.text_px.push(0);
        bricks.push_extras(0, 0, 0, 0, 0, None);
        bricks.push_parent(0, 0, 0, "");
        bricks.push_layer(0, "");
        bricks.push_style("");
    }
}

/// The pictures a seed shows its images with: a few, generated, so the board needs no files.
pub const SEED_PICTURES: usize = 8;

/// seed_pictures
///
/// Returns: SEED_PICTURES pictures of 640 × 480 pixels, each its file (PNG) and its name: a sky
///          and hills in other colours, so their textures and averages differ
/// Purpose: what `--images` shows; kept by the seed like an upload (images::keep_picture)
pub fn seed_pictures() -> Vec<(Vec<u8>, String)> {
    (0..SEED_PICTURES)
        .map(|n| {
            let hue = n as f64 / SEED_PICTURES as f64;
            let sky = rgb_of(hue, 0.35, 0.92);
            let near = rgb_of((hue + 0.33) % 1.0, 0.55, 0.45);
            let far = rgb_of((hue + 0.33) % 1.0, 0.35, 0.7);
            let picture = image::RgbImage::from_fn(640, 480, |x, y| {
                let (x, y) = (f64::from(x), f64::from(y));
                let hill_far = 300.0 - 80.0 * (x / 90.0 + n as f64).sin();
                let hill_near = 380.0 - 50.0 * (x / 140.0 + 2.0 * n as f64).cos();
                let sun = (x - 480.0).hypot(y - 110.0) < 50.0;
                image::Rgb(if y > hill_near {
                    near
                } else if y > hill_far {
                    far
                } else if sun {
                    [255, 214, 102]
                } else {
                    sky
                })
            });
            let mut file = std::io::Cursor::new(Vec::new());
            picture
                .write_to(&mut file, image::ImageFormat::Png)
                .expect("a picture in memory encodes");
            (file.into_inner(), format!("seed-{}.png", n + 1))
        })
        .collect()
}

// A colour from its hue, saturation and lightness, each 0 to 1
fn rgb_of(hue: f64, saturation: f64, lightness: f64) -> [u8; 3] {
    let chroma = (1.0 - (2.0 * lightness - 1.0).abs()) * saturation;
    let h = hue * 6.0;
    let x = chroma * (1.0 - (h % 2.0 - 1.0).abs());
    let (r, g, b) = match h as u32 {
        0 => (chroma, x, 0.0),
        1 => (x, chroma, 0.0),
        2 => (0.0, chroma, x),
        3 => (0.0, x, chroma),
        4 => (x, 0.0, chroma),
        _ => (chroma, 0.0, x),
    };
    let m = lightness - chroma / 2.0;
    [r, g, b].map(|c| ((c + m) * 255.0).round().clamp(0.0, 255.0) as u8)
}

/// add_images
///
/// Args:    bricks: the board's; count: the images; pictures: the hashes and averages they show
/// Purpose: `count` of the bricks that are boxes (rectangles, ellipses, diamonds; not notes,
/// texts, frames or strokes), spread evenly over them, made images: no text, no fill, no border,
/// 4:3 at their width, each one of the pictures in turn (docs/specs/images.md, the bench's board)
pub fn add_images(bricks: &mut Bricks, count: usize, pictures: &[(String, u32)]) {
    if count == 0 || pictures.is_empty() {
        return;
    }

    let boxes: Vec<usize> = (0..bricks.len())
        .filter(|&i| {
            matches!(
                bricks.shape[i],
                SHAPE_RECTANGLE | SHAPE_ELLIPSE | SHAPE_DIAMOND
            )
        })
        .collect();
    let count = count.min(boxes.len());

    for n in 0..count {
        let i = boxes[n * boxes.len() / count];
        let (hash, average) = &pictures[n % pictures.len()];
        bricks.shape[i] = SHAPE_IMAGE;
        bricks.text[i] = String::new();
        bricks.fill[i] = 0;
        bricks.border[i] = 0;
        bricks.dashed[i] = 0;
        bricks.height[i] = (bricks.width[i] * 0.75).round().max(MIN_BRICK_SIDE as f32);
        bricks.image[i] = hash.clone();
        bricks.image_average[i] = *average;
    }
}

/// The icons the seed draws, names of the library (docs/specs/icon-library.md).
pub const SEED_ICONS: [&str; 12] = [
    "database",
    "server",
    "user",
    "cloud",
    "file",
    "mail",
    "lock",
    "settings",
    "globe",
    "cpu",
    "users",
    "hard-drive",
];

/// add_icons
///
/// Args:    bricks: the board's; count: the icons
/// Purpose: `count` of the bricks that are still boxes (rectangles, ellipses, diamonds; images
/// aside), spread evenly over them, made icons: square at their width, no fill, no border, one of
/// SEED_ICONS and one of the colours in turn (docs/specs/icon-library.md, the bench's board)
pub fn add_icons(bricks: &mut Bricks, count: usize) {
    if count == 0 {
        return;
    }

    let boxes: Vec<usize> = (0..bricks.len())
        .filter(|&i| {
            matches!(
                bricks.shape[i],
                SHAPE_RECTANGLE | SHAPE_ELLIPSE | SHAPE_DIAMOND
            )
        })
        .collect();
    let count = count.min(boxes.len());

    for n in 0..count {
        let i = boxes[n * boxes.len() / count];
        bricks.shape[i] = SHAPE_ICON;
        bricks.text[i] = SEED_ICONS[n % SEED_ICONS.len()].to_string();
        bricks.fill[i] = 0;
        bricks.border[i] = 0;
        bricks.dashed[i] = 0;
        bricks.color[i] = (n % 8) as u8;
        bricks.width[i] = bricks.width[i].round().max(MIN_BRICK_SIDE as f32);
        bricks.height[i] = bricks.width[i];
    }
}

// The looks the bench's board gives its rectangles in turn (docs/specs/shape-settings.md): a pill,
// a parallelogram each way, a hexagon, and a slanted hexagon seen through
const SEED_OUTLINES: [Look; 5] = [
    Look {
        corners: CORNERS_PILL,
        ..DEFAULT_LOOK
    },
    Look {
        slant: 1,
        ..DEFAULT_LOOK
    },
    Look {
        slant: 3,
        ..DEFAULT_LOOK
    },
    Look {
        points: 2,
        ..DEFAULT_LOOK
    },
    Look {
        slant: 1,
        points: 1,
        opacity: 2,
        ..DEFAULT_LOOK
    },
];

// The look the bench's board gives its ellipses and diamonds: a fill at 50 %
const SEED_SEE_THROUGH: Look = Look {
    opacity: 2,
    ..DEFAULT_LOOK
};

/// add_looks
///
/// Args:    bricks: the board's; count: the bricks given a look
/// Purpose: `count` of the bricks that are still boxes (rectangles, ellipses, diamonds), spread
/// evenly over them, given a look: a rectangle one of SEED_OUTLINES in turn, an ellipse or a
/// diamond a fill at 50 % (docs/specs/shape-settings.md, the bench's board)
pub fn add_looks(bricks: &mut Bricks, count: usize) {
    if count == 0 {
        return;
    }

    let boxes: Vec<usize> = (0..bricks.len())
        .filter(|&i| {
            matches!(
                bricks.shape[i],
                SHAPE_RECTANGLE | SHAPE_ELLIPSE | SHAPE_DIAMOND
            )
        })
        .collect();
    let count = count.min(boxes.len());

    for n in 0..count {
        let i = boxes[n * boxes.len() / count];
        bricks.look[i] = pack_look(if bricks.shape[i] == SHAPE_RECTANGLE {
            SEED_OUTLINES[n % SEED_OUTLINES.len()]
        } else {
            SEED_SEE_THROUGH
        });
    }
}

/// The shadow the seed gives: the inspector's Medium one, its colour 0xRRGGBBAA
pub const SEED_SHADOW_COLOR: u32 = 0x1d21_2626;
const SEED_SHADOW_Y: i8 = 4;
const SEED_SHADOW_BLUR: u8 = 12;

/// add_shadows
///
/// Args:    bricks: the board's; count: the bricks to give a shadow; color: the board's id of
///          SEED_SHADOW_COLOR
/// Purpose: `count` of the boxes (rectangles, ellipses, diamonds), spread evenly over them, given
/// a drop shadow (docs/specs/shadow-and-image-fill.md, the bench's board)
pub fn add_shadows(bricks: &mut Bricks, count: usize, color: u8) {
    let shadow = pack_shadow(Shadow {
        x: 0,
        y: SEED_SHADOW_Y,
        blur: SEED_SHADOW_BLUR,
        color,
    });

    for i in spread_boxes(bricks, count) {
        bricks.shadow[i] = shadow;
    }
}

/// add_border_colours
///
/// Args:    bricks: the board's; count: the bricks to give one
/// Purpose: `count` of the boxes, spread evenly over them, given a thin border of a colour of its
/// own, the theme's next after their text's (docs/specs/stroke-colour.md, the bench's board)
pub fn add_border_colours(bricks: &mut Bricks, count: usize) {
    for i in spread_boxes(bricks, count) {
        bricks.border[i] = 1;
        bricks.stroke_color[i] = Some((bricks.color[i] + 1) % BRICK_COLORS.len() as u8);
    }
}

/// add_large
///
/// Args:    bricks: the board's; count: the boxes to make large
/// Purpose: `count` of the boxes, spread evenly over them, made frames without a title of 5 000 to
/// 32 000 units by a tenth of that, a column then a row in turn, under the bricks they span
/// (docs/specs/layouts-without-limits.md, the bench's board)
pub fn add_large(bricks: &mut Bricks, count: usize) {
    for (n, i) in spread_boxes(bricks, count).into_iter().enumerate() {
        // The lengths in turn, 27 steps of 1 000
        let length = 5_000.0 + (n * 7 % 28) as f32 * 1_000.0;
        let length = length.min(MAX_BRICK_SIDE as f32);
        let (width, height) = if n % 2 == 0 {
            (length / 10.0, length)
        } else {
            (length, length / 10.0)
        };
        bricks.shape[i] = SHAPE_FRAME;
        bricks.text[i] = String::new();
        bricks.align[i] = ALIGN_LEFT;
        bricks.angle[i] = 0;
        bricks.width[i] = width;
        bricks.height[i] = height;
    }
}

/// add_styles
///
/// Args:    bricks: the board's; count: the boxes to give a style
/// Purpose: `count` of the rectangles, spread evenly over them, given in turn a gradient from their
/// fill to the next, corners and sides of their own, or two shadows
/// (docs/specs/inspector-looks.md, the bench's board)
pub fn add_styles(bricks: &mut Bricks, count: usize) {
    let boxes: Vec<usize> = (0..bricks.len())
        .filter(|&i| bricks.shape[i] == SHAPE_RECTANGLE)
        .collect();
    let count = count.min(boxes.len());

    for n in 0..count {
        let i = boxes[n * boxes.len() / count];
        let (from, to) = (
            bricks.fill[i],
            (bricks.fill[i] + 1) % BRICK_FILLS.len() as u8,
        );
        bricks.style_more[i] = match n % 3 {
            0 => format!("fills:l,{},0,{from},100,100,{to},100", n % 4 * 45),
            1 => "corners:24,24,4,4 sides:tb".to_owned(),
            _ => format!("effects:d,0,2,4,0,{SEED_SHADE},20;d,0,12,28,-4,{SEED_SHADE},25"),
        };
    }
}

// The theme's colour of those shadows: Ink
const SEED_SHADE: u8 = 0;

/// add_blurs
///
/// Args:    bricks: the board's; count: the boxes to make blurred panes
/// Purpose: `count` of the boxes, spread evenly over them, made panes of 1 600 × 800 units, their
/// fill at 50 %, that blur what lies behind them (docs/specs/inspector-looks.md, the bench's board)
pub fn add_blurs(bricks: &mut Bricks, count: usize) {
    for i in spread_boxes(bricks, count) {
        bricks.shape[i] = SHAPE_RECTANGLE;
        bricks.angle[i] = 0;
        bricks.width[i] = SEED_PANE.0;
        bricks.height[i] = SEED_PANE.1;
        bricks.look[i] = pack_look(SEED_SEE_THROUGH);
        bricks.style_more[i] = "effects:b,48".to_owned();
    }
}

const SEED_PANE: (f32, f32) = (1_600.0, 800.0);

/// add_fills
///
/// Args:    bricks: the board's; count: the boxes to fill; pictures: (hash, average colour)
/// Purpose: `count` of the boxes, spread evenly over them, filled with the pictures in turn, their
/// shape, size and text kept (docs/specs/shadow-and-image-fill.md, the bench's board)
pub fn add_fills(bricks: &mut Bricks, count: usize, pictures: &[(String, u32)]) {
    if pictures.is_empty() {
        return;
    }

    for (n, i) in spread_boxes(bricks, count).into_iter().enumerate() {
        let (hash, average) = &pictures[n % pictures.len()];
        bricks.image[i] = hash.clone();
        bricks.image_average[i] = *average;
    }
}

// `count` of the bricks that are boxes (rectangles, ellipses, diamonds), spread evenly over them
fn spread_boxes(bricks: &Bricks, count: usize) -> Vec<usize> {
    let boxes: Vec<usize> = (0..bricks.len())
        .filter(|&i| {
            matches!(
                bricks.shape[i],
                SHAPE_RECTANGLE | SHAPE_ELLIPSE | SHAPE_DIAMOND
            )
        })
        .collect();
    let count = count.min(boxes.len());

    (0..count).map(|n| boxes[n * boxes.len() / count]).collect()
}

/// turn_bricks
///
/// Args:    bricks: the board's, strokes included; percent: the share of them turned, 0 to 100;
///          seed
/// Purpose: that share of the bricks, frames aside, each given an angle drawn at random, its other
/// values kept; the same for the same arguments (docs/specs/rotation.md, the bench's turned board)
pub fn turn_bricks(bricks: &mut Bricks, percent: usize, seed: i64) {
    let mut random = Mulberry32::new(seed.wrapping_add(104_729));
    let share = percent.min(100) as f64 / 100.0;

    for i in 0..bricks.len() {
        let turned = random.draw() < share;
        let angle = random.draw();

        if turned && bricks.shape[i] != SHAPE_FRAME {
            bricks.angle[i] = angle_step(angle);
        }
    }
}

/// generate_arrows
///
/// Args:    bricks: the board's (ids from 1 in their order); count: the arrows; seed
/// Returns: `count` arrows, each from the middle of a brick's side to the facing side's middle of
/// a brick nearby, a fifth thick, a tenth dashed, a tenth shaped (a Z through the middle); a
/// quarter are lines (no head), a tenth have a head at both ends, the others at their end; none
/// when the board has fewer than two bricks
pub fn generate_arrows(bricks: &Bricks, count: usize, seed: i64) -> Vec<ArrowFields> {
    let total = bricks.len();

    if total < 2 || count == 0 {
        return Vec::new();
    }

    let columns = ((board_side(total) / NEIGHBOUR_CELL).ceil() as usize).max(1);
    let cell_of = |i: usize| {
        let clamp = |v: f64| ((v / NEIGHBOUR_CELL).floor().max(0.0) as usize).min(columns - 1);
        clamp(bricks.y[i]) * columns + clamp(bricks.x[i])
    };
    let mut cell_start = vec![0u32; columns * columns + 1];

    for i in 0..total {
        cell_start[cell_of(i) + 1] += 1;
    }

    for c in 0..columns * columns {
        cell_start[c + 1] += cell_start[c];
    }

    let mut filled = cell_start[..columns * columns].to_vec();
    let mut order = vec![0u32; total];

    for i in 0..total {
        let c = cell_of(i);
        order[filled[c] as usize] = i as u32;
        filled[c] += 1;
    }

    let mut random = Mulberry32::new(i64::from((seed as u32) ^ ARROWS_SEED_MASK));
    let mut arrows = Vec::with_capacity(count);

    while arrows.len() < count {
        let a = random.pick(total);
        let home = cell_of(a);

        for _ in 0..NEIGHBOUR_TRIES {
            let cx = (home % columns) as i64 + random.pick(3) as i64 - 1;
            let cy = (home / columns) as i64 + random.pick(3) as i64 - 1;

            if cx < 0 || cy < 0 || cx >= columns as i64 || cy >= columns as i64 {
                continue;
            }

            let c = cy as usize * columns + cx as usize;
            let from = cell_start[c] as usize;
            let size = cell_start[c + 1] as usize - from;
            let b = if size > 0 {
                order[from + random.pick(size)] as usize
            } else {
                a
            };

            if b != a {
                arrows.push(arrow_between(bricks, a, b, &mut random));
                break;
            }
        }
    }

    arrows
}

// An arrow from brick a's side facing b to b's side facing a, both at their middles
fn arrow_between(bricks: &Bricks, a: usize, b: usize, random: &mut Mulberry32) -> ArrowFields {
    let centre = |i: usize| {
        (
            bricks.x[i] + f64::from(bricks.width[i]) / 2.0,
            bricks.y[i] + f64::from(bricks.height[i]) / 2.0,
        )
    };
    let (ax, ay) = centre(a);
    let (bx, by) = centre(b);
    let across = (bx - ax).abs() >= (by - ay).abs();
    let side_a = if across {
        if bx >= ax { SIDE_E } else { SIDE_W }
    } else if by >= ay {
        SIDE_S
    } else {
        SIDE_N
    };
    let side_b = if across {
        if bx >= ax { SIDE_W } else { SIDE_E }
    } else if by >= ay {
        SIDE_N
    } else {
        SIDE_S
    };
    let end_of = |i: usize, side: u8| {
        let (x, y) = centre(i);
        let half_width = f64::from(bricks.width[i]) / 2.0;
        let half_height = f64::from(bricks.height[i]) / 2.0;

        ArrowEnd {
            brick: Some(i as u64 + 1),
            side,
            at: 0.5,
            x: if side == SIDE_E {
                x + half_width
            } else if side == SIDE_W {
                x - half_width
            } else {
                x
            },
            y: if side == SIDE_S {
                y + half_height
            } else if side == SIDE_N {
                y - half_height
            } else {
                y
            },
            arrow: None,
            carried: false,
        }
    };
    let start = end_of(a, side_a);
    let end = end_of(b, side_b);
    let width = if random.draw() < THICK_ARROW_SHARE {
        ARROW_THICK
    } else {
        ARROW_THIN
    };
    let dashed = random.draw() < DASHED_ARROW_SHARE;
    let middle = if across {
        (start.x + end.x) / 2.0
    } else {
        (start.y + end.y) / 2.0
    };
    let bends = if random.draw() < SHAPED_ARROW_SHARE {
        if across {
            vec![middle, start.y, middle, end.y]
        } else {
            vec![start.x, middle, end.x, middle]
        }
    } else {
        Vec::new()
    };
    // Drawn last, so the arrows' other fields stay those an earlier seed gave
    let kind = random.draw();
    let (start_head, end_head) = if kind < LINE_SHARE {
        (HEAD_NONE, HEAD_NONE)
    } else if kind < LINE_SHARE + BOTH_HEADS_SHARE {
        (HEAD_ARROW, HEAD_ARROW)
    } else {
        (HEAD_NONE, HEAD_ARROW)
    };
    // The route and the heads' kinds told from the same draw's later digits, as its colour is
    let route_draw = (kind * 1e6).fract();
    let route = if route_draw < CURVED_ARROW_SHARE {
        ROUTE_CURVED
    } else if route_draw < CURVED_ARROW_SHARE + STRAIGHT_ARROW_SHARE {
        ROUTE_STRAIGHT
    } else {
        ROUTE_ELBOW
    };
    let heads_draw = (kind * 1e9).fract();
    let other = |head: u8| {
        if head == HEAD_NONE || heads_draw >= OTHER_HEADS_SHARE {
            head
        } else {
            let kinds = f64::from(HEAD_KINDS - HEAD_OPEN_ARROW);
            HEAD_OPEN_ARROW + ((heads_draw / OTHER_HEADS_SHARE) * kinds) as u8
        }
    };
    // A straight arrow is never shaped
    let bends = if route == ROUTE_STRAIGHT {
        Vec::new()
    } else {
        bends
    };
    // Drawn after the heads, for the same reason
    let text = if random.draw() < LABEL_SHARE {
        LABELS[(random.draw() * LABELS.len() as f64) as usize % LABELS.len()].to_owned()
    } else {
        String::new()
    };

    ArrowFields {
        start,
        end,
        width,
        dashed,
        start_head: other(start_head),
        end_head: other(end_head),
        route,
        bends,
        text,
        text_size: ARROW_TEXT_SIZE,
        label_at: LABEL_MIDDLE,
        color: color_of(kind),
        groups: Vec::new(),
        locked: false,
        line_width: 0,
        text_px: 0,
        line_height: 0,
        dotted: false,
        order: None,
        hidden: false,
        name: String::new(),
        definition: String::new(),
    }
}

// A colour told from a draw already made, its digits past the third, so a seed gives the same
// board as before the colours but some bricks and arrows coloured: Ink for most, one of the seven
// others for COLORED_SHARE of them
fn color_of(draw: f64) -> u8 {
    let rest = (draw * 1000.0).fract();

    if rest < COLORED_SHARE {
        1 + ((rest / COLORED_SHARE) * (BRICK_COLORS.len() - 1) as f64) as u8
    } else {
        0
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn draws_the_same_numbers_as_the_typescript_generator() {
        let mut random = Mulberry32::new(1);
        // mulberry32(1)'s first draws, as the TypeScript generator gives them
        assert_eq!(random.draw(), 0.6270739405881613);
        assert_eq!(random.draw(), 0.002735721180215478);
    }

    #[test]
    fn generates_the_same_board_for_the_same_seed() {
        let bricks = generate_bricks(1000, 1);
        assert_eq!(bricks, generate_bricks(1000, 1));
        assert_ne!(bricks, generate_bricks(1000, 2));
        assert!(
            bricks
                .text
                .iter()
                .all(|text| text.chars().next().is_some_and(char::is_uppercase))
        );
        // Every shape is drawn, and every brick follows its text
        for shape in [
            SHAPE_RECTANGLE,
            SHAPE_ELLIPSE,
            SHAPE_NOTE,
            SHAPE_DIAMOND,
            SHAPE_TEXT,
        ] {
            assert!(bricks.shape.contains(&shape));
        }
        // Every size and alignment is drawn; titles, free texts and aligned texts are few
        for size in 0..8 {
            assert!(bricks.text_size.contains(&size), "size {size}");
        }
        let count = |column: &[u8], keep: &dyn Fn(u8) -> bool| {
            column.iter().filter(|&&value| keep(value)).count()
        };
        let titles = count(&bricks.text_size, &|size| size >= 4);
        let free = count(&bricks.shape, &|shape| shape == SHAPE_TEXT);
        let aligned = count(&bricks.align, &|align| align != ALIGN_CENTER);
        assert!((5..40).contains(&titles), "{titles} titles");
        assert!((20..90).contains(&free), "{free} free texts");
        assert!((60..150).contains(&aligned), "{aligned} aligned");
        assert!(
            bricks
                .shape
                .iter()
                .zip(&bricks.fill)
                .all(|(&shape, &fill)| shape != SHAPE_TEXT || fill == 0)
        );
        // Every colour is drawn, Ink for most
        for color in 0..BRICK_COLORS.len() as u8 {
            assert!(bricks.color.contains(&color));
        }
        let inked = bricks.color.iter().filter(|&&color| color == 0).count();
        assert!((700..900).contains(&inked), "{inked} bricks in Ink");
        // Only the free texts keep the width drawn
        assert!(
            bricks
                .hand_sized
                .iter()
                .zip(&bricks.shape)
                .all(|(&flag, &shape)| (flag == 1) == (shape == SHAPE_TEXT))
        );
        let arrows = generate_arrows(&bricks, 500, 1);
        assert_eq!(arrows.len(), 500);
        assert!(arrows.iter().any(|arrow| !arrow.bends.is_empty()));
        // Lines, arrows with a head at both ends and with one at their end, all three
        for heads in [
            (HEAD_NONE, HEAD_NONE),
            (HEAD_ARROW, HEAD_ARROW),
            (HEAD_NONE, HEAD_ARROW),
        ] {
            assert!(
                arrows
                    .iter()
                    .any(|arrow| (arrow.start_head, arrow.end_head) == heads)
            );
        }
        // Every route, and heads of other kinds
        for route in [ROUTE_ELBOW, ROUTE_STRAIGHT, ROUTE_CURVED] {
            let count = arrows.iter().filter(|arrow| arrow.route == route).count();
            assert!(count > 20, "{count} of route {route}");
        }
        assert!(arrows.iter().any(|arrow| arrow.end_head > HEAD_ARROW));
        assert!(
            arrows
                .iter()
                .filter(|arrow| arrow.route == ROUTE_STRAIGHT)
                .all(|arrow| arrow.bends.is_empty())
        );
        // Some arrows labelled, most not
        let labelled = arrows.iter().filter(|arrow| !arrow.text.is_empty()).count();
        assert!(labelled > 20 && labelled < 100, "{labelled} labelled");
        assert_eq!(WORDS.split_whitespace().count(), 200);
    }
}
