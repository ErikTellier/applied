// What a text draws that is no letter (docs/specs/one-simple-app.md, items 23 and 24): a checkbox's square, ticked or
// not, and the pale ground a link stands on, painted as the page draws them (apps/web/src/board/text-marks.ts, whose
// figures these are), and the space a link takes beside its words.

use applied_contracts::rich_text::{LinkKind, TextLink};

/// A checkbox's side, and where its line's text starts, as shares of its size (CHECK_SIDE, CHECK_INDENT).
pub const CHECK_SIDE: f64 = 1.1;
pub const CHECK_INDENT: f64 = 1.75;

/// The space on each side of a link's words, and its ground's height, as shares of their size (LINK_PAD, LINK_TALL).
pub const LINK_PAD: f64 = 0.3;
pub const LINK_TALL: f64 = 1.4;

/// The colours of the marks, indexes in BRICK_COLORS (MARK_GREY, MARK_BLUE).
pub const MARK_GREY: u8 = 1;
pub const MARK_BLUE: u8 = 2;

// GROUND_ALPHA, GROUND_ROUND, SQUARE_ROUND, SQUARE_LINE, TICK and TICK_LINE
const GROUND_ALPHA: f64 = 0.12;
const ROUND: f64 = 0.2;
const SQUARE_LINE: f64 = 0.09;
const TICK: [(f64, f64); 3] = [(0.25, 0.52), (0.43, 0.7), (0.76, 0.32)];
const TICK_LINE: f64 = 0.12;

/// Mark
///
/// Usage:  which one is painted.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Mark {
    Ground,
    Empty,
    Ticked,
}

/// link_pad
///
/// Args:    link: one among the words
/// Returns: the space on each side of its words, as a share of their size: none for a web address
pub fn link_pad(link: &TextLink<'_>) -> f64 {
    if link.kind == LinkKind::Web {
        0.0
    } else {
        LINK_PAD
    }
}

// How far a point is from a line between two others
fn from_line(at: (f64, f64), a: (f64, f64), b: (f64, f64)) -> f64 {
    let along = (b.0 - a.0, b.1 - a.1);
    let from = (at.0 - a.0, at.1 - a.1);
    let share = ((from.0 * along.0 + from.1 * along.1) / (along.0 * along.0 + along.1 * along.1))
        .clamp(0.0, 1.0);
    (from.0 - along.0 * share).hypot(from.1 - along.1 * share)
}

/// paint_mark
///
/// Args:    mark: which; left: its left, in pixels; middle: its middle down the image; width, height: its size;
///          plot: called with a pixel's column, row and coverage, from 0 to 1
/// Purpose: the shape the page's shader draws, worked out at each pixel's middle
pub fn paint_mark(
    mark: Mark,
    left: f64,
    middle: f64,
    (width, height): (f64, f64),
    plot: &mut impl FnMut(i64, i64, f32),
) {
    let top = middle - height / 2.0;
    let radius = height * ROUND;
    let covered = |distance: f64| (0.5 - distance).clamp(0.0, 1.0);

    for y in top.floor() as i64..(top + height).ceil() as i64 {
        for x in left.floor() as i64..(left + width).ceil() as i64 {
            let at = (x as f64 + 0.5 - left, y as f64 + 0.5 - top);
            let q = (
                (at.0 - width / 2.0).abs() - width / 2.0 + radius,
                (at.1 - height / 2.0).abs() - height / 2.0 + radius,
            );
            let edge = q.0.max(0.0).hypot(q.1.max(0.0)) + q.0.max(q.1).min(0.0) - radius;
            let inside = covered(edge);
            let share = match mark {
                Mark::Ground => inside * GROUND_ALPHA,
                Mark::Empty => inside - covered(edge + (height * SQUARE_LINE).max(1.0)),
                Mark::Ticked => {
                    let unit = (at.0 / height, at.1 / height);
                    let tick = from_line(unit, TICK[0], TICK[1])
                        .min(from_line(unit, TICK[1], TICK[2]))
                        - TICK_LINE / 2.0;
                    inside * (1.0 - covered(tick * height))
                }
            };

            if share > 0.0 {
                plot(x, y, share as f32);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    // What is painted at a pixel of a square of 100
    fn at(mark: Mark, x: i64, y: i64) -> f32 {
        let mut found = 0.0;
        paint_mark(
            mark,
            0.0,
            50.0,
            (100.0, 100.0),
            &mut |column, row, share| {
                if (column, row) == (x, y) {
                    found = share;
                }
            },
        );
        found
    }

    #[test]
    fn paints_each_mark_as_the_page_does() {
        // Its corners are round; an empty square is its line alone; the tick is a hole in the other
        for mark in [Mark::Ground, Mark::Empty, Mark::Ticked] {
            assert_eq!(at(mark, 1, 1), 0.0, "{mark:?}");
        }

        assert_eq!(at(Mark::Empty, 4, 50), 1.0);
        assert_eq!(at(Mark::Empty, 50, 50), 0.0);
        assert_eq!(at(Mark::Ticked, 20, 20), 1.0);
        assert_eq!(at(Mark::Ticked, 43, 70), 0.0);
        assert!((at(Mark::Ground, 50, 50) - 0.12).abs() < 1e-6);
    }
}
