// The bricks' texts as the portals' thumbnails paint them (docs/specs/text-sharpness.md): Inter,
// the board's font, read from the TTF built into the server (fonts/, under the SIL Open Font
// Licence), laid out by the front's rules (apps/web/src/board/text-layout.ts) so a thumbnail
// shows the words the board shows, wrapped and cut at the same places. A glyph's advance alone
// spaces the characters, as the board's GPU texts are spaced; a character the font lacks is left
// out, as there.
//
// A rich text (docs/specs/rich-text.md) is laid out a line at a time, each line in its face (Inter
// regular, bold, italic or bold italic, or JetBrains Mono in the same four), at its size and line
// height: a title one size up, bold and centred; a bullet a "•" and a hanging indent; a divider a
// rule across the text box, half a line tall. The faces besides Inter Regular are fontsource
// 5.3.1's latin subsets (@fontsource/inter, @fontsource/jetbrains-mono), turned from WOFF into TTF
// by scripts/woff-to-ttf.mjs; Inter's licence is fonts/OFL.txt, JetBrains Mono's
// fonts/OFL-JetBrainsMono.txt. A plain text takes the path it always took, in Inter Regular.

use std::sync::OnceLock;

use ab_glyph::{Font, FontRef, GlyphId, PxScale, ScaleFont, point};
use applied_contracts::brick::{
    ALIGN_CENTER, ALIGN_LEFT, ALIGN_RIGHT, FRAME_TITLE_GAP, SHAPE_DIAMOND, SHAPE_ELLIPSE,
    SHAPE_FRAME, SHAPE_TEXT, text_size_up, text_units,
};
use applied_contracts::rich_text::{LINE_BULLET, LINE_DIVIDER, LINE_TITLE, RichLine, parse_lines};

// The eight faces, by face_of's index: Inter regular, bold, italic, bold italic, then JetBrains
// Mono in the same order (Inter Regular is the board's font, the others a rich text's)
const FACES: [&[u8]; 8] = [
    include_bytes!("../fonts/Inter-Regular.ttf"),
    include_bytes!("../fonts/Inter-Bold.ttf"),
    include_bytes!("../fonts/Inter-Italic.ttf"),
    include_bytes!("../fonts/Inter-BoldItalic.ttf"),
    include_bytes!("../fonts/JetBrainsMono-Regular.ttf"),
    include_bytes!("../fonts/JetBrainsMono-Bold.ttf"),
    include_bytes!("../fonts/JetBrainsMono-Italic.ttf"),
    include_bytes!("../fonts/JetBrainsMono-BoldItalic.ttf"),
];

/// The face of a plain text: Inter Regular.
pub const REGULAR: usize = 0;

/// The bullet drawn before a bullet line's text, and the space after it.
pub const BULLET: &str = "• ";

/// A divider rule's thickness, in board units.
pub const RULE_WIDTH: f64 = 1.5;

/// The space between a brick's edge and its text, in board units.
pub const TEXT_PADDING: f64 = 12.0;

/// The space between a free text's edge and its text, in board units.
pub const FREE_TEXT_PADDING: f64 = 4.0;

/// A line's height, as a share of the text's size.
pub const LINE_HEIGHT_RATIO: f64 = 20.0 / 14.0;

const ELLIPSIS: &str = "…";

// A face, read once, and its measures at a size of 1
struct Lettering {
    font: FontRef<'static>,
    // Board units of height a unit of em takes in ab_glyph's scale (its ascent to descent)
    height_per_em: f32,
    // The capitals' height, as a share of the em
    cap_height: f64,
}

// A face by its index, each read the first time it is asked for
fn lettering(face: usize) -> Option<&'static Lettering> {
    static LETTERINGS: [OnceLock<Option<Lettering>>; 8] = [const { OnceLock::new() }; 8];

    LETTERINGS
        .get(face)?
        .get_or_init(|| {
            let font = FontRef::try_from_slice(FACES[face]).ok()?;
            let em = font.units_per_em()?;
            let cap = font
                .outline(font.glyph_id('H'))
                .map_or(0.727, |outline| f64::from(outline.bounds.max.y / em));

            Some(Lettering {
                height_per_em: font.height_unscaled() / em,
                cap_height: cap,
                font,
            })
        })
        .as_ref()
}

/// face_of
///
/// Args:    bold, italic, mono: a line's faces
/// Returns: the index of the face that draws it (REGULAR for none)
pub fn face_of(bold: bool, italic: bool, mono: bool) -> usize {
    usize::from(bold) | (usize::from(italic) << 1) | (usize::from(mono) << 2)
}

/// measure
///
/// Args:    text: a line
/// Returns: its width in Inter Regular at a font size of 1 (the sum of its characters' advances),
///          or None when the font cannot be read
pub fn measure(text: &str) -> Option<f64> {
    measure_in(REGULAR, text)
}

/// measure_in
///
/// Args:    face: a face's index (face_of); text: a line
/// Returns: its width in that face at a font size of 1, or None when the face cannot be read
pub fn measure_in(face: usize, text: &str) -> Option<f64> {
    let lettering = lettering(face)?;
    let scaled = lettering
        .font
        .as_scaled(PxScale::from(lettering.height_per_em));

    Some(
        text.chars()
            .map(|c| f64::from(scaled.h_advance(scaled.glyph_id(c))))
            .sum(),
    )
}

/// TextLayout
///
/// Usage:  a text ready to paint, in board units: its lines, font size and line height, its
/// alignment in the room's width, and how far below its box's centre the lines' centre lies
/// (a frame's title lies above its frame).
#[derive(Clone, Debug, PartialEq)]
pub struct TextLayout {
    pub lines: Vec<String>,
    pub font_size: f64,
    pub line_height: f64,
    pub align: u8,
    pub room: f64,
    pub offset_y: f64,
}

/// layout_text
///
/// Args:    text, text_size: the brick's text and its size code (text_size_code: a preset's
///          index, or a size of its own); width, height: its box; shape; align: its alignment
/// Returns: its lines as the board lays them out (text-layout.ts, layoutText), or None when the
///          font cannot be read
pub fn layout_text(
    text: &str,
    text_size: u8,
    width: f64,
    height: f64,
    shape: u8,
    align: u8,
) -> Option<TextLayout> {
    // A size code: a preset's index or a size of its own (docs/specs/free-values.md)
    let font_size = text_units(text_size);
    let line_height = font_size * LINE_HEIGHT_RATIO;

    if shape == SHAPE_FRAME {
        let line = text.split('\n').collect::<Vec<_>>().join(" ");
        let line = line.trim();
        let room = width / font_size;
        let lines = if line.is_empty() {
            Vec::new()
        } else if measure(line)? <= room {
            vec![line.to_owned()]
        } else {
            vec![fit(REGULAR, line, room)?]
        };

        return Some(TextLayout {
            lines,
            font_size,
            line_height,
            align: ALIGN_LEFT,
            room: width,
            offset_y: -(height / 2.0 + FRAME_TITLE_GAP + line_height / 2.0),
        });
    }

    let share = match shape {
        SHAPE_ELLIPSE => std::f64::consts::FRAC_1_SQRT_2,
        SHAPE_DIAMOND => 0.5,
        _ => 1.0,
    };
    let padding = if shape == SHAPE_TEXT {
        FREE_TEXT_PADDING
    } else {
        TEXT_PADDING
    };
    let room_width = (width * share - 2.0 * padding).max(0.0);
    let room = room_width / font_size;
    let most = (((height * share - 2.0 * padding) / line_height + 0.001).floor() as usize).max(1);
    let mut lines = wrap(REGULAR, text, room, most + 1)?;

    if lines.len() > most {
        lines.truncate(most);
        let last = lines.pop().unwrap_or_default();
        lines.push(fit(REGULAR, &last, room)?);
    }

    Some(TextLayout {
        lines,
        font_size,
        line_height,
        align,
        room: room_width,
        offset_y: 0.0,
    })
}

// A text's paragraphs wrapped at their words in the room (at a size of 1, in the face given), a
// word wider than it cut with "…"; no more than limit lines
fn wrap(face: usize, text: &str, room: f64, limit: usize) -> Option<Vec<String>> {
    let mut lines = Vec::new();

    if text.trim().is_empty() {
        return Some(lines);
    }

    for paragraph in text.split('\n') {
        let mut line = String::new();

        for word in paragraph.split_whitespace() {
            let joined = if line.is_empty() {
                word.to_owned()
            } else {
                format!("{line} {word}")
            };

            if measure_in(face, &joined)? <= room {
                line = joined;
                continue;
            }

            if !line.is_empty() {
                lines.push(line);
            }

            line = if measure_in(face, word)? <= room {
                word.to_owned()
            } else {
                fit(face, word, room)?
            };

            if lines.len() >= limit {
                return Some(lines);
            }
        }

        lines.push(line);

        if lines.len() >= limit {
            return Some(lines);
        }
    }

    Some(lines)
}

// A line cut, a character at a time, until it and "…" fit the room (in the face given)
fn fit(face: usize, text: &str, room: f64) -> Option<String> {
    let mut characters: Vec<char> = text.chars().collect();

    while characters.len() > 1 {
        let cut: String = characters.iter().collect();

        if measure_in(face, &format!("{cut}{ELLIPSIS}"))? <= room {
            break;
        }

        characters.pop();
    }

    let cut: String = characters.iter().collect();

    Some(format!("{}{ELLIPSIS}", cut.trim_end()))
}

/// paint_text
///
/// Args:    layout: a brick's text laid out; centre: its box's centre, in pixels; scale: pixels a
///          board unit; plot: called with a pixel's column, row and coverage, from 0 to 1
/// Purpose: a text's glyphs rasterised where the board draws them: its lines centred on the box,
///          each aligned in the room, its capitals centred in each line's height (text-glyphs.ts)
pub fn paint_text(
    layout: &TextLayout,
    centre: (f64, f64),
    scale: f64,
    mut plot: impl FnMut(i64, i64, f32),
) {
    let Some(lettering) = lettering(REGULAR) else {
        return;
    };
    let size = layout.font_size * scale;
    let line_height = layout.line_height * scale;
    let room = layout.room * scale;
    let scaled = lettering
        .font
        .as_scaled(PxScale::from(size as f32 * lettering.height_per_em));
    let (centre_x, centre_y) = centre;
    let mut baseline = centre_y + layout.offset_y * scale
        - layout.lines.len() as f64 * line_height / 2.0
        + (line_height + lettering.cap_height * size) / 2.0;

    for line in &layout.lines {
        let ids: Vec<GlyphId> = line.chars().map(|c| scaled.glyph_id(c)).collect();
        let width: f64 = ids.iter().map(|&id| f64::from(scaled.h_advance(id))).sum();
        let mut pen = match layout.align {
            ALIGN_LEFT => centre_x - room / 2.0,
            ALIGN_RIGHT => centre_x + room / 2.0 - width,
            _ => centre_x - width / 2.0,
        };

        for id in ids {
            let glyph =
                id.with_scale_and_position(scaled.scale(), point(pen as f32, baseline as f32));

            if let Some(outlined) = lettering.font.outline_glyph(glyph) {
                let bounds = outlined.px_bounds();
                outlined.draw(|x, y, coverage| {
                    plot(
                        i64::from(bounds.min.x as i32) + i64::from(x),
                        i64::from(bounds.min.y as i32) + i64::from(y),
                        coverage,
                    );
                });
            }

            pen += f64::from(scaled.h_advance(id));
        }

        baseline += line_height;
    }
}

/// RichRow
///
/// Usage:  one row of a rich text laid out, in board units: its words (empty for a divider and an
/// empty line), its face (face_of), font size and height, its alignment in its column, how far its
/// column starts from the room's left (a bullet's hanging indent), whether a "•" goes before it (a
/// bullet's first row) and whether it is a divider's rule.
#[derive(Clone, Debug, PartialEq)]
pub struct RichRow {
    pub text: String,
    pub face: usize,
    pub font_size: f64,
    pub height: f64,
    pub align: u8,
    pub indent: f64,
    pub bullet: bool,
    pub divider: bool,
}

/// RichLayout
///
/// Usage:  a rich text ready to paint, in board units: its rows from the top, the room's width,
/// and how far below its box's centre the rows' centre lies (a frame's title lies above it).
#[derive(Clone, Debug, PartialEq)]
pub struct RichLayout {
    pub rows: Vec<RichRow>,
    pub room: f64,
    pub offset_y: f64,
}

/// rich_line_size
///
/// Args:    kind: a line's (LINE_*); text_size: its brick's size code (text_size_code)
/// Returns: the line's font size and the height of each of its rows, in board units: a title's
///          size a size up (text_size_up), a row LINE_HEIGHT_RATIO
///          of its size, as a plain text's; a divider half the brick's line height
pub fn rich_line_size(kind: u8, text_size: u8) -> (f64, f64) {
    let size = text_units(text_size);

    match kind {
        LINE_TITLE => {
            let up = text_units(text_size_up(text_size));
            (up, up * LINE_HEIGHT_RATIO)
        }
        LINE_DIVIDER => (size, size * LINE_HEIGHT_RATIO / 2.0),
        _ => (size, size * LINE_HEIGHT_RATIO),
    }
}

/// line_face
///
/// Args:    line: a rich text's
/// Returns: the face that draws it: a title bold, whatever its own flag
pub fn line_face(line: &RichLine) -> usize {
    face_of(line.bold || line.kind == LINE_TITLE, line.italic, line.mono)
}

/// layout_rich
///
/// Args:    text, text_size: a rich brick's text and its size code (text_size_code: a preset's
///          index, or a size of its own); width, height: its box; shape; align: its alignment
/// Returns: its rows (docs/specs/rich-text.md): each line in its face, at its size, wrapped at its
///          words in the room as a plain text is (a bullet's under its text, past the "• "); the
///          rows the box cannot hold cut, the last one kept ending in "…"; a frame's title one
///          row above it, on the left. None when a face cannot be read.
pub fn layout_rich(
    text: &str,
    text_size: u8,
    width: f64,
    height: f64,
    shape: u8,
    align: u8,
) -> Option<RichLayout> {
    let lines = parse_lines(text);

    if shape == SHAPE_FRAME {
        let line = &lines[0];
        let mut rows = Vec::new();

        if line.kind != LINE_DIVIDER && !line.text.trim().is_empty() {
            // On the left, as a frame's title always is, a title too
            let mut row = RichRow {
                align: ALIGN_LEFT,
                ..rich_row(line, text_size, width, ALIGN_LEFT)?
            };
            let column = (width - row.indent) / row.font_size;
            let words = line.text.trim();
            row.text = if measure_in(row.face, words)? <= column {
                words.to_owned()
            } else {
                fit(row.face, words, column)?
            };
            rows.push(row);
        }

        let line_height = rows
            .first()
            .map_or(rich_line_size(line.kind, text_size).1, |row| row.height);

        return Some(RichLayout {
            rows,
            room: width,
            offset_y: -(height / 2.0 + FRAME_TITLE_GAP + line_height / 2.0),
        });
    }

    let share = match shape {
        SHAPE_ELLIPSE => std::f64::consts::FRAC_1_SQRT_2,
        SHAPE_DIAMOND => 0.5,
        _ => 1.0,
    };
    let padding = if shape == SHAPE_TEXT {
        FREE_TEXT_PADDING
    } else {
        TEXT_PADDING
    };
    let room = (width * share - 2.0 * padding).max(0.0);
    let available = height * share - 2.0 * padding;
    let mut rows: Vec<RichRow> = Vec::new();

    if text.trim().is_empty() {
        return Some(RichLayout {
            rows,
            room,
            offset_y: 0.0,
        });
    }

    let mut used = 0.0;
    let mut cut = false;

    'lines: for line in &lines {
        let first = rich_row(line, text_size, room, align)?;
        let column = ((room - first.indent) / first.font_size).max(0.0);
        let words = if line.kind == LINE_DIVIDER || line.text.trim().is_empty() {
            vec![String::new()]
        } else {
            wrap(first.face, &line.text, column, usize::MAX)?
        };

        for (k, words) in words.into_iter().enumerate() {
            // The rows the box holds, one at least
            if !rows.is_empty() && used + first.height > available + 0.001 {
                cut = true;
                break 'lines;
            }

            used += first.height;
            rows.push(RichRow {
                text: words,
                bullet: first.bullet && k == 0,
                ..first.clone()
            });
        }
    }

    if cut && let Some(last) = rows.last_mut().filter(|row| !row.text.is_empty()) {
        last.text = fit(
            last.face,
            &last.text,
            ((room - last.indent) / last.font_size).max(0.0),
        )?;
    }

    Some(RichLayout {
        rows,
        room,
        offset_y: 0.0,
    })
}

// A line's first row, its words left out: its face, size, height, alignment (a title centred) and
// a bullet's indent, the advance of "• " in its face
fn rich_row(line: &RichLine, text_size: u8, room: f64, align: u8) -> Option<RichRow> {
    let (font_size, height) = rich_line_size(line.kind, text_size);
    let face = line_face(line);
    let bullet = line.kind == LINE_BULLET;
    let indent = if bullet {
        (measure_in(face, BULLET)? * font_size).min(room)
    } else {
        0.0
    };

    Some(RichRow {
        text: String::new(),
        face,
        font_size,
        height,
        align: if line.kind == LINE_TITLE {
            ALIGN_CENTER
        } else {
            align
        },
        indent,
        bullet,
        divider: line.kind == LINE_DIVIDER,
    })
}

/// paint_rich
///
/// Args:    layout: a rich brick's text laid out; centre: its box's centre, in pixels; scale:
///          pixels a board unit; plot: called with a pixel's column, row and coverage, from 0 to 1
/// Purpose: a rich text's rows painted where the board draws them: centred on the box as a whole,
///          each in its face, aligned in its column, its capitals centred in its height; a bullet's
///          "•" in the indent before its first row; a divider's rule RULE_WIDTH thick (a pixel at
///          least) across the room, in the middle of its row
pub fn paint_rich(
    layout: &RichLayout,
    centre: (f64, f64),
    scale: f64,
    mut plot: impl FnMut(i64, i64, f32),
) {
    let (centre_x, centre_y) = centre;
    let room = layout.room * scale;
    let left = centre_x - room / 2.0;
    let total: f64 = layout.rows.iter().map(|row| row.height).sum::<f64>() * scale;
    let mut top = centre_y + layout.offset_y * scale - total / 2.0;

    for row in &layout.rows {
        let height = row.height * scale;

        if row.divider {
            let thick = (RULE_WIDTH * scale).max(1.0);
            let (from, to) = (top + (height - thick) / 2.0, top + (height + thick) / 2.0);

            for y in from.floor() as i64..to.ceil() as i64 {
                // The share of the pixel's height the rule covers
                let coverage = (to.min(y as f64 + 1.0) - from.max(y as f64)).clamp(0.0, 1.0);

                for x in left.round() as i64..(left + room).round() as i64 {
                    plot(x, y, coverage as f32);
                }
            }
        } else if let Some(lettering) = lettering(row.face) {
            let size = row.font_size * scale;
            let scaled = lettering
                .font
                .as_scaled(PxScale::from(size as f32 * lettering.height_per_em));
            let baseline = top + (height + lettering.cap_height * size) / 2.0;
            let indent = row.indent * scale;
            let column = room - indent;
            let ids: Vec<GlyphId> = row.text.chars().map(|c| scaled.glyph_id(c)).collect();
            let width: f64 = ids.iter().map(|&id| f64::from(scaled.h_advance(id))).sum();
            let pen = left
                + indent
                + match row.align {
                    ALIGN_LEFT => 0.0,
                    ALIGN_RIGHT => column - width,
                    _ => (column - width) / 2.0,
                };

            if row.bullet {
                let bullet: Vec<GlyphId> = BULLET.chars().map(|c| scaled.glyph_id(c)).collect();
                draw_glyphs(
                    lettering,
                    &scaled,
                    &bullet,
                    pen - indent,
                    baseline,
                    &mut plot,
                );
            }

            draw_glyphs(lettering, &scaled, &ids, pen, baseline, &mut plot);
        }

        top += height;
    }
}

// Glyphs drawn one after the other from the pen, on the baseline
fn draw_glyphs(
    lettering: &Lettering,
    scaled: &ab_glyph::PxScaleFont<&FontRef<'static>>,
    ids: &[GlyphId],
    mut pen: f64,
    baseline: f64,
    plot: &mut impl FnMut(i64, i64, f32),
) {
    for &id in ids {
        let glyph = id.with_scale_and_position(scaled.scale(), point(pen as f32, baseline as f32));

        if let Some(outlined) = lettering.font.outline_glyph(glyph) {
            let bounds = outlined.px_bounds();
            outlined.draw(|x, y, coverage| {
                plot(
                    i64::from(bounds.min.x as i32) + i64::from(x),
                    i64::from(bounds.min.y as i32) + i64::from(y),
                    coverage,
                );
            });
        }

        pen += f64::from(scaled.h_advance(id));
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use applied_contracts::brick::SHAPE_RECTANGLE;

    #[test]
    fn the_font_measures_its_characters() {
        let wide = measure("Order service").expect("Inter is built in");
        // About half an em a character
        assert!(wide > 5.0 && wide < 8.0, "{wide}");
        assert!(measure("W").unwrap_or(0.0) > measure("i").unwrap_or(1.0));
    }

    #[test]
    fn a_text_wraps_at_its_words_in_its_room() {
        let layout = layout_text(
            "Zoom into a service to read it",
            1,
            120.0,
            200.0,
            SHAPE_RECTANGLE,
            0,
        )
        .expect("Inter is built in");
        assert!(layout.lines.len() >= 2, "{:?}", layout.lines);
        assert!(
            layout
                .lines
                .iter()
                .all(|line| measure(line).unwrap_or(99.0) * 14.0 <= 96.0)
        );
        assert_eq!(layout.lines.join(" "), "Zoom into a service to read it");
    }

    #[test]
    fn a_text_taller_than_its_box_is_cut_with_an_ellipsis() {
        let layout = layout_text(
            "one two three four five six",
            1,
            60.0,
            44.0,
            SHAPE_RECTANGLE,
            0,
        )
        .expect("Inter is built in");
        assert_eq!(layout.lines.len(), 1);
        assert!(layout.lines[0].ends_with('…'), "{:?}", layout.lines);
    }

    #[test]
    fn a_frames_title_is_one_line_above_it() {
        let layout = layout_text("Order\nservice", 1, 400.0, 300.0, SHAPE_FRAME, 0)
            .expect("Inter is built in");
        assert_eq!(layout.lines, vec!["Order service".to_owned()]);
        assert!(layout.offset_y < -150.0);
    }

    #[test]
    fn a_text_is_painted_in_its_box() {
        let layout =
            layout_text("Hi", 3, 100.0, 60.0, SHAPE_RECTANGLE, 0).expect("Inter is built in");
        let mut covered = 0.0;
        let mut inside = true;
        paint_text(&layout, (50.0, 30.0), 1.0, |x, y, coverage| {
            covered += coverage;
            inside &= (30..70).contains(&x) && (10..50).contains(&y);
        });
        assert!(covered > 20.0, "{covered}");
        assert!(inside);
    }

    #[test]
    fn every_face_loads_and_measures_its_characters() {
        for face in 0..8 {
            let wide = measure_in(face, "Order").expect("the face is built in");
            assert!(wide > 2.0 && wide < 5.0, "face {face}: {wide}");
        }

        // Mono: every character as wide; bold wider than regular
        let mono = face_of(false, false, true);
        assert_eq!(measure_in(mono, "iiii"), measure_in(mono, "WWWW"));
        assert!(measure_in(face_of(true, false, false), "Order") > measure("Order"));
    }

    #[test]
    fn a_rich_text_lays_each_line_out_in_its_face_size_and_height() {
        let text = "# Order\n---\n`id: UUID`\n- a bullet that wraps under its own text\n_pay()_";
        let layout =
            layout_rich(text, 1, 200.0, 400.0, SHAPE_RECTANGLE, ALIGN_LEFT).expect("built in");
        let rows = &layout.rows;

        // A title one size up (M to L), bold and centred
        assert_eq!((rows[0].font_size, rows[0].face), (18.0, 1));
        assert_eq!(rows[0].height, 18.0 * LINE_HEIGHT_RATIO);
        assert_eq!(rows[0].align, ALIGN_CENTER);
        // A divider half the brick's line, no words
        assert!(rows[1].divider && rows[1].text.is_empty());
        assert_eq!(rows[1].height, 14.0 * LINE_HEIGHT_RATIO / 2.0);
        // Mono, at the brick's size and alignment
        assert_eq!(rows[2].face, face_of(false, false, true));
        assert_eq!((rows[2].font_size, rows[2].align), (14.0, ALIGN_LEFT));
        // A bullet wrapped under its text: the "•" before its first row alone, each row indented
        let bullet: Vec<&RichRow> = rows.iter().filter(|row| row.indent > 0.0).collect();
        assert!(bullet.len() >= 2, "{rows:?}");
        assert!(bullet[0].bullet && !bullet[1].bullet);
        assert_eq!(
            bullet[0].indent,
            measure_in(REGULAR, BULLET).unwrap_or(0.0) * 14.0
        );
        // Italic last
        let last = rows.last().expect("rows");
        assert_eq!((last.text.as_str(), last.face), ("pay()", 2));
    }

    #[test]
    fn a_title_of_the_largest_size_stays_the_largest() {
        let layout = layout_rich("# Big", 7, 2000.0, 400.0, SHAPE_RECTANGLE, 0).expect("built in");
        assert_eq!(layout.rows[0].font_size, 96.0);
        assert_eq!(rich_line_size(LINE_TITLE, 7).0, 96.0);
    }

    #[test]
    fn a_rich_text_taller_than_its_box_is_cut_with_an_ellipsis() {
        let layout = layout_rich(
            "# Title\none\ntwo\nthree",
            1,
            200.0,
            80.0,
            SHAPE_RECTANGLE,
            0,
        )
        .expect("built in");
        // 80 less 24 of padding holds the title and one line
        assert_eq!(layout.rows.len(), 2);
        assert!(layout.rows[1].text.ends_with('…'));
    }

    #[test]
    fn a_rich_frames_title_is_one_row_above_it_in_its_face() {
        let layout = layout_rich("# Services", 1, 400.0, 300.0, SHAPE_FRAME, 0).expect("built in");
        assert_eq!(layout.rows.len(), 1);
        assert_eq!(layout.rows[0].font_size, 18.0);
        assert_eq!(layout.rows[0].align, ALIGN_LEFT);
        assert!(layout.offset_y < -150.0);
    }

    #[test]
    fn a_divider_is_painted_as_a_rule_across_the_room() {
        let layout =
            layout_rich("a\n---\nb", 1, 200.0, 100.0, SHAPE_RECTANGLE, 0).expect("built in");
        let mut rule = std::collections::HashSet::new();
        paint_rich(&layout, (100.0, 50.0), 1.0, |x, y, coverage| {
            if coverage > 0.0 && y == 50 {
                rule.insert(x);
            }
        });
        // The middle row, from the room's left (12) to its right (188)
        assert_eq!(rule.len(), 176, "{}", rule.len());
    }
}
