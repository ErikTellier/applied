// A box's corners one by one as they are drawn (docs/specs/inspector-looks.md, item 4), as
// packages/contracts/src/board.corners.ts has them: the four radii asked for, shrunk together when
// two of them do not fit along a side. The clips (applied-server's clips.rs) and the server's
// pictures (looks.rs) test their points against them.

use crate::brick::{SHAPE_FRAME, SHAPE_RECTANGLE};
use crate::look::{FIGURE_NONE, figure_of, look_values};

/// The top left, top right, bottom right and bottom left radii.
pub type Corners = [f64; 4];

/// corners_in
///
/// Args:    width, height: a box's; corners: the radii asked for
/// Returns: the radii drawn: the same, or all shrunk by one factor when two along a side are longer
///          than it
pub fn corners_in(width: f64, height: f64, corners: Corners) -> Corners {
    let [tl, tr, br, bl] = corners;
    let share = [
        (width, tl + tr),
        (width, bl + br),
        (height, tl + bl),
        (height, tr + br),
    ]
    .into_iter()
    .map(|(side, along)| side / along.max(1e-9))
    .fold(1.0, f64::min);

    corners.map(|radius| radius * share)
}

/// is_plain_box
///
/// Args:    shape: a brick's; look: its packed look
/// Returns: whether it is a box of four sides, a frame or a rectangle neither leaned, pointed nor of
///          another figure: the bricks whose corners and sides are set one by one
pub fn is_plain_box(shape: u8, look: u32) -> bool {
    if shape == SHAPE_FRAME {
        return true;
    }

    let values = look_values(look);
    shape == SHAPE_RECTANGLE
        && values.slant == 0.0
        && values.points == 0.0
        && figure_of(look) == FIGURE_NONE
}

/// corners_distance
///
/// Args:    sides: how far a point lies in from a box's left, top, right and bottom; corners: its
///          radii as drawn (corners_in)
/// Returns: the signed distance from the point to the box so rounded, negative inside
pub fn corners_distance([left, top, right, bottom]: [f64; 4], corners: Corners) -> f64 {
    let flat = -left.min(top).min(right).min(bottom);

    // Each corner is round over its own square, which may reach past the middle of a side
    [(left, top), (right, top), (right, bottom), (left, bottom)]
        .into_iter()
        .zip(corners)
        .filter(|&((x, y), radius)| x < radius && y < radius)
        .map(|((x, y), radius)| (radius - x).hypot(radius - y) - radius)
        .fold(flat, f64::max)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::look::{Look, pack_look};

    fn holds(width: f64, height: f64, corners: Corners, x: f64, y: f64) -> bool {
        corners_distance([x, y, width - x, height - y], corners) <= 1e-9
    }

    #[test]
    fn shrinks_the_corners_together_when_two_do_not_fit_along_a_side() {
        assert_eq!(
            corners_in(100.0, 50.0, [8.0, 0.0, 20.0, 4.0]),
            [8.0, 0.0, 20.0, 4.0]
        );
        assert_eq!(
            corners_in(100.0, 50.0, [40.0, 0.0, 0.0, 60.0]),
            [20.0, 0.0, 0.0, 30.0]
        );
    }

    #[test]
    fn rounds_each_corner_by_its_own_radius() {
        let corners = [20.0, 0.0, 10.0, 0.0];

        assert!(!holds(100.0, 50.0, corners, 3.0, 3.0));
        assert!(holds(100.0, 50.0, corners, 99.0, 1.0));
        assert!(!holds(100.0, 50.0, corners, 99.0, 49.0));
        assert!(holds(100.0, 50.0, corners, 0.0, 50.0));
        // One past the middle of a side is round over its whole square
        assert!(!holds(100.0, 50.0, [50.0, 0.0, 0.0, 0.0], 10.0, 10.0));
        assert!(!holds(100.0, 50.0, [0.0; 4], 101.0, 10.0));
    }

    #[test]
    fn sets_the_corners_of_boxes_of_four_sides_alone() {
        let leaned = pack_look(Look {
            corners: 0,
            slant: 2,
            points: 0,
            opacity: 0,
        });

        assert!(is_plain_box(SHAPE_RECTANGLE, 0) && is_plain_box(SHAPE_FRAME, leaned));
        assert!(!is_plain_box(SHAPE_RECTANGLE, leaned) && !is_plain_box(1, 0));
    }
}
