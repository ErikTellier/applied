// The bricks' texts as the portals' thumbnails paint them (docs/specs/text-sharpness.md): Inter,
// the board's font, read from the TTF built into the server (fonts/, under the SIL Open Font
// Licence), laid out by the front's rules (apps/web/src/board/text-layout.ts) so a thumbnail
// shows the words the board shows, wrapped and cut at the same places. A glyph's advance alone
// spaces the characters, as the board's GPU texts are spaced; a character the font lacks is left
// out, as there.

use std::sync::OnceLock;

use ab_glyph::{Font, FontRef, GlyphId, PxScale, ScaleFont, point};
use applied_contracts::brick::{
    ALIGN_LEFT, ALIGN_RIGHT, FRAME_TITLE_GAP, SHAPE_DIAMOND, SHAPE_ELLIPSE, SHAPE_FRAME,
    SHAPE_TEXT, TEXT_SIZES,
};

// Inter, regular, latin: the board's font
const INTER: &[u8] = include_bytes!("../fonts/Inter-Regular.ttf");

/// The space between a brick's edge and its text, in board units.
pub const TEXT_PADDING: f64 = 12.0;

/// The space between a free text's edge and its text, in board units.
pub const FREE_TEXT_PADDING: f64 = 4.0;

/// A line's height, as a share of the text's size.
pub const LINE_HEIGHT_RATIO: f64 = 20.0 / 14.0;

const ELLIPSIS: &str = "…";

// The font, read once, and its measures at a size of 1
struct Lettering {
    font: FontRef<'static>,
    // Board units of height a unit of em takes in ab_glyph's scale (its ascent to descent)
    height_per_em: f32,
    // The capitals' height, as a share of the em
    cap_height: f64,
}

fn lettering() -> Option<&'static Lettering> {
    static LETTERING: OnceLock<Option<Lettering>> = OnceLock::new();

    LETTERING
        .get_or_init(|| {
            let font = FontRef::try_from_slice(INTER).ok()?;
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

/// measure
///
/// Args:    text: a line
/// Returns: its width at a font size of 1 (the sum of its characters' advances), or None when the
///          font cannot be read
pub fn measure(text: &str) -> Option<f64> {
    let lettering = lettering()?;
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
/// Args:    text, text_size: the brick's text and its size, an index in TEXT_SIZES; width,
///          height: its box; shape; align: its alignment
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
    let font_size = TEXT_SIZES[usize::from(text_size).min(TEXT_SIZES.len() - 1)];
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
            vec![fit(line, room)?]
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
    let mut lines = wrap(text, room, most + 1)?;

    if lines.len() > most {
        lines.truncate(most);
        let last = lines.pop().unwrap_or_default();
        lines.push(fit(&last, room)?);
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

// A text's paragraphs wrapped at their words in the room (at a size of 1), a word wider than it
// cut with "…"; no more than limit lines
fn wrap(text: &str, room: f64, limit: usize) -> Option<Vec<String>> {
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

            if measure(&joined)? <= room {
                line = joined;
                continue;
            }

            if !line.is_empty() {
                lines.push(line);
            }

            line = if measure(word)? <= room {
                word.to_owned()
            } else {
                fit(word, room)?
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

// A line cut, a character at a time, until it and "…" fit the room
fn fit(text: &str, room: f64) -> Option<String> {
    let mut characters: Vec<char> = text.chars().collect();

    while characters.len() > 1 {
        let cut: String = characters.iter().collect();

        if measure(&format!("{cut}{ELLIPSIS}"))? <= room {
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
    let Some(lettering) = lettering() else {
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
}
