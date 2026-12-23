// The frames that clip what they hold (docs/specs/layouts-without-limits.md, step 3), for what the
// server paints and tells: the preview's tiles (raster.rs), the thumbnails (thumbs.rs) and the
// agents' reading (agents/board.rs). A brick is seen within the outline, rounded corners included,
// of every frame above it that clips, the innermost MAX_CLIPS alone, as the board's shader
// (clips.ts) has it. A frame's own body and title are cut by the frames above it, never by it.
// A hidden frame hides all it holds, at any depth: what is in it is seen through NOTHING. A frame that
// is seen through (docs/specs/inspector-looks.md, item 8) fades all it holds: one more clip, which
// cuts nothing, carries the product of the opacities above a brick.
//
// Few frames clip: a board where none does is told by one look at an index and costs nothing more;
// elsewhere a frame is read once, when a brick it holds asks for it.

use std::collections::HashMap;

use applied_contracts::brick::{Bricks, SHAPE_FRAME};
use applied_contracts::corners::{Corners, corners_distance, corners_in};
use applied_contracts::look::{LookBox, drawn_look, outline};
use applied_contracts::style_more::parse_style;
use rusqlite::{Connection, OptionalExtension};

use crate::changes::MAX_FRAME_DEPTH;
use crate::db::DbError;
use crate::looks::opacity_in;

/// The nested clips a brick is cut by at most, the innermost ones.
pub const MAX_CLIPS: usize = 4;

/// ClipBox
///
/// Usage:  a clipping frame's outline: its box and its corners' radii, in the units of what is
///         painted (board units, or a picture's pixels once through `on`); or a fade, which holds
///         every point and has an opacity.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct ClipBox {
    pub left: f64,
    pub top: f64,
    pub right: f64,
    pub bottom: f64,
    pub corners: Corners,
    pub opacity: f64,
}

impl ClipBox {
    /// of
    ///
    /// Args:    place: a frame's x, y, width and height; look: its packed look; style: what its look
    ///          says past its columns (style_more.rs)
    /// Returns: its outline, with its corners one by one when it has them
    pub fn of((x, y, width, height): (f64, f64, f64, f64), look: u32, style: &str) -> Self {
        let look_box = LookBox {
            x,
            y,
            width,
            height,
        };

        Self {
            left: x,
            top: y,
            right: x + width,
            bottom: y + height,
            corners: parse_style(style).corners.map_or_else(
                || {
                    [drawn_look(SHAPE_FRAME, look)
                        .map_or(0.0, |look| outline(look_box, look).radius); 4]
                },
                |corners| corners_in(width, height, corners.map(f64::from)),
            ),
            opacity: 1.0,
        }
    }

    // What fades a brick and cuts none of it
    fn fade(opacity: f64) -> Self {
        Self {
            left: f64::NEG_INFINITY,
            top: f64::NEG_INFINITY,
            right: f64::INFINITY,
            bottom: f64::INFINITY,
            corners: [0.0; 4],
            opacity,
        }
    }

    /// on
    ///
    /// Args:    origin: the board point at a picture's corner; scale: its pixels a board unit
    /// Returns: the outline in that picture's pixels
    pub fn on(&self, origin: (f64, f64), scale: f64) -> Self {
        Self {
            left: (self.left - origin.0) * scale,
            top: (self.top - origin.1) * scale,
            right: (self.right - origin.0) * scale,
            bottom: (self.bottom - origin.1) * scale,
            corners: self.corners.map(|radius| radius * scale),
            opacity: self.opacity,
        }
    }

    /// holds
    ///
    /// Args:    x, y: a point
    /// Returns: whether it lies in the outline, its edge included
    pub fn holds(&self, x: f64, y: f64) -> bool {
        corners_distance(
            [x - self.left, y - self.top, self.right - x, self.bottom - y],
            self.corners,
        ) <= 0.0
    }
}

/// What a hidden brick is seen through, with all a hidden frame holds
/// (docs/specs/layers-and-modes.md, item 27): an outline that holds no point.
pub const NOTHING: ClipBox = ClipBox {
    left: 1.0,
    top: 1.0,
    right: 0.0,
    bottom: 0.0,
    corners: [0.0; 4],
    opacity: 1.0,
};

/// hides
///
/// Args:    clips: a brick's clips
/// Returns: whether a hidden frame holds it: nothing of it is seen
pub fn hides(clips: &[ClipBox]) -> bool {
    clips.iter().any(|clip| clip.left > clip.right)
}

/// fade_of
///
/// Args:    clips: a brick's clips
/// Returns: the opacity that the frames it is in give it, 0 to 1
pub fn fade_of(clips: &[ClipBox]) -> f64 {
    clips.iter().map(|clip| clip.opacity).product()
}

/// shown
///
/// Args:    clips: a brick's clips; x, y: a point
/// Returns: whether the brick is seen there
/// Purpose: the test of every pixel painted; a brick that nothing clips pays an empty loop
pub fn shown(clips: &[ClipBox], x: f64, y: f64) -> bool {
    clips.iter().all(|clip| clip.holds(x, y))
}

/// cuts
///
/// Args:    clips: a brick's clips; place: its x, y, width, height and angle, in turns
/// Returns: whether a part of its box is hidden: one of its corners lies outside a clip, whose
///          outline is convex
/// Purpose: what an agent reads as `clipped: true`
pub fn cuts(clips: &[ClipBox], (x, y, width, height, angle): (f64, f64, f64, f64, f64)) -> bool {
    if clips.is_empty() {
        return false;
    }

    let (sin, cos) = (angle * std::f64::consts::TAU).sin_cos();
    let centre = (x + width / 2.0, y + height / 2.0);
    // A corner on the very edge, as a brick that fills its frame has, is not hidden: the corners
    // are drawn in by a hundredth of a unit
    let half = (
        (width / 2.0 - 0.01).max(0.0),
        (height / 2.0 - 0.01).max(0.0),
    );

    [(-1.0, -1.0), (1.0, -1.0), (1.0, 1.0), (-1.0, 1.0)]
        .into_iter()
        .any(|(side_x, side_y)| {
            let (dx, dy) = (side_x * half.0, side_y * half.1);
            !shown(
                clips,
                centre.0 + dx * cos - dy * sin,
                centre.1 + dx * sin + dy * cos,
            )
        })
}

/// seen_box
///
/// Args:    clips: a brick's clips; bounds: its left, top, right and bottom
/// Returns: the part of them within every clip's box; None when nothing is left
/// Purpose: a thumbnail's bounds, which hold what is seen alone
pub fn seen_box(clips: &[ClipBox], bounds: [f64; 4]) -> Option<[f64; 4]> {
    let held = clips.iter().fold(bounds, |held, clip| {
        [
            held[0].max(clip.left),
            held[1].max(clip.top),
            held[2].min(clip.right),
            held[3].min(clip.bottom),
        ]
    });

    (clips.is_empty() || (held[0] < held[2] && held[1] < held[3])).then_some(held)
}

// A frame as the clips need it: the frame it is in (0 for none), its outline when it clips,
// whether it is hidden, and its opacity
#[derive(Clone, Copy)]
struct Holder {
    parent: u32,
    clip: Option<ClipBox>,
    hidden: bool,
    opacity: f64,
}

// The clips above a brick of the parent given, the innermost first, then the fade of the frames that
// are seen through, all of them however many clip; NOTHING alone under a hidden
// frame, however far above
fn chain(parent: u32, mut holder_of: impl FnMut(u32) -> Option<Holder>) -> Vec<ClipBox> {
    let mut clips = Vec::new();
    let mut at = parent;
    let mut opacity = 1.0;

    for _ in 0..MAX_FRAME_DEPTH {
        if at == 0 {
            break;
        }

        let Some(holder) = holder_of(at) else {
            break;
        };

        if holder.hidden {
            return vec![NOTHING];
        }

        if clips.len() < MAX_CLIPS {
            clips.extend(holder.clip);
        }

        opacity *= holder.opacity;
        at = holder.parent;
    }

    if opacity < 1.0 {
        clips.push(ClipBox::fade(opacity));
    }

    clips
}

/// Frames
///
/// Usage:  the frames of a stored board, read as they are asked for: Frames::new, then clips_of.
pub struct Frames<'a> {
    connection: &'a Connection,
    any: bool,
    read: HashMap<u32, Option<Holder>>,
}

impl<'a> Frames<'a> {
    /// new
    ///
    /// Args:    connection: a reader
    /// Returns: its frames, none read yet
    pub fn new(connection: &'a Connection) -> Result<Self, DbError> {
        let any = connection
            .prepare_cached(
                "SELECT EXISTS (SELECT 1 FROM brick WHERE clip = 1)
                     OR EXISTS (SELECT 1 FROM brick WHERE hidden = 1 AND shape = 5)
                     OR EXISTS (SELECT 1 FROM brick WHERE shape = 5 AND style_more <> ''
                                AND style_more LIKE '%opacity:%')",
            )?
            .query_row([], |row| row.get(0))?;

        Ok(Self {
            connection,
            any,
            read: HashMap::new(),
        })
    }

    /// any
    ///
    /// Returns: whether a frame of the board clips, is hidden or is seen through
    pub fn any(&self) -> bool {
        self.any
    }

    fn holder(&mut self, id: u32) -> Result<Option<Holder>, DbError> {
        if let Some(holder) = self.read.get(&id) {
            return Ok(*holder);
        }

        let holder = self
            .connection
            .prepare_cached(
                "SELECT parent, clip, x, y, width, height, look, hidden, style_more FROM brick WHERE id = ?1 AND shape = 5",
            )?
            .query_row([id], |row| {
                let clips = row.get::<_, i64>(1)? != 0;
                let place = (row.get(2)?, row.get(3)?, row.get(4)?, row.get(5)?);
                let look = row.get::<_, u32>(6)?;
                let style = row.get::<_, String>(8)?;

                Ok(Holder {
                    parent: row.get::<_, Option<u32>>(0)?.unwrap_or(0),
                    clip: clips.then(|| ClipBox::of(place, look, &style)),
                    hidden: row.get(7)?,
                    opacity: opacity_in(&style),
                })
            })
            .optional()?;
        self.read.insert(id, holder);

        Ok(holder)
    }

    /// clips_of
    ///
    /// Args:    parent: the frame a brick is in, 0 for none
    /// Returns: the clips the brick is seen through, the innermost first
    pub fn clips_of(&mut self, parent: u32) -> Result<Vec<ClipBox>, DbError> {
        if !self.any || parent == 0 {
            return Ok(Vec::new());
        }

        let mut failed = None;
        let clips = chain(parent, |id| match self.holder(id) {
            Ok(holder) => holder,
            Err(error) => {
                failed = Some(error);
                None
            }
        });

        failed.map_or(Ok(clips), Err)
    }

    /// shared
    ///
    /// Args:    a, b: the frames an arrow's two ends' bricks are in, 0 for none
    /// Returns: the innermost frame holding both, 0 for none
    /// Purpose: the frame that holds an arrow (docs/specs/layouts-without-limits.md, item 13)
    pub fn shared(&mut self, a: u32, b: u32) -> Result<u32, DbError> {
        if !self.any || a == 0 || b == 0 {
            return Ok(0);
        }

        let mut above = Vec::new();
        let mut at = a;

        while at != 0 && above.len() < MAX_FRAME_DEPTH {
            above.push(at);
            at = self.holder(at)?.map_or(0, |holder| holder.parent);
        }

        let mut at = b;

        for _ in 0..MAX_FRAME_DEPTH {
            if at == 0 || above.contains(&at) {
                return Ok(at);
            }

            at = self.holder(at)?.map_or(0, |holder| holder.parent);
        }

        Ok(0)
    }
}

// Whether a brick is a frame seen through
fn is_faded(bricks: &Bricks, i: usize) -> bool {
    bricks.shape[i] == SHAPE_FRAME
        && bricks
            .style_more
            .get(i)
            .is_some_and(|style| opacity_in(style) < 1.0)
}

/// Clips
///
/// Usage:  the clips of a list of bricks, by their place in it. Default: nothing is clipped.
#[derive(Debug, Default)]
pub struct Clips {
    // Each different frame's clips, the first none
    chains: Vec<Vec<ClipBox>>,
    // Each brick's, empty when nothing is clipped
    of: Vec<u32>,
}

impl Clips {
    /// read
    ///
    /// Args:    connection: a reader; parents: the frame each brick of a list is in, 0 for none
    /// Returns: their clips, from the stored board's frames
    pub fn read(connection: &Connection, parents: &[u32]) -> Result<Self, DbError> {
        let mut frames = Frames::new(connection)?;

        if !frames.any {
            return Ok(Self::default());
        }

        Self::gather(parents, |parent| frames.clips_of(parent))
    }

    /// of_board
    ///
    /// Args:    bricks: a whole board in id order, the ids 1, 2, 3… (the seed's)
    /// Returns: their clips, a hidden brick's own NOTHING
    pub fn of_board(bricks: &Bricks) -> Self {
        if bricks
            .clip
            .iter()
            .chain(&bricks.hidden)
            .all(|&set| set == 0)
            && !(0..bricks.len()).any(|i| is_faded(bricks, i))
        {
            return Self::default();
        }

        let holder = |id: u32| {
            let i = id as usize - 1;

            (bricks.shape.get(i) == Some(&SHAPE_FRAME)).then(|| Holder {
                parent: bricks.parent[i],
                clip: (bricks.clip[i] != 0).then(|| {
                    ClipBox::of(
                        (
                            bricks.x[i],
                            bricks.y[i],
                            f64::from(bricks.width[i]),
                            f64::from(bricks.height[i]),
                        ),
                        bricks.look[i],
                        &bricks.style_more[i],
                    )
                }),
                hidden: bricks.hidden[i] != 0,
                opacity: opacity_in(&bricks.style_more[i]),
            })
        };

        let mut clips = Self::gather(&bricks.parent, |parent| {
            Ok::<_, DbError>(chain(parent, holder))
        })
        .unwrap_or_default();
        let nothing = clips.chains.len() as u32;
        clips.chains.push(vec![NOTHING]);

        for (of, _) in clips
            .of
            .iter_mut()
            .zip(&bricks.hidden)
            .filter(|(_, hidden)| **hidden != 0)
        {
            *of = nothing;
        }

        clips
    }

    fn gather<E>(
        parents: &[u32],
        mut clips_of: impl FnMut(u32) -> Result<Vec<ClipBox>, E>,
    ) -> Result<Self, E> {
        let mut chains = vec![Vec::new()];
        let mut places: HashMap<u32, u32> = HashMap::from([(0, 0)]);
        let mut of = Vec::with_capacity(parents.len());

        for &parent in parents {
            let at = match places.get(&parent) {
                Some(&at) => at,
                None => {
                    let clips = clips_of(parent)?;
                    let at = if clips.is_empty() {
                        0
                    } else {
                        chains.push(clips);
                        chains.len() as u32 - 1
                    };
                    places.insert(parent, at);
                    at
                }
            };
            of.push(at);
        }

        Ok(Self { chains, of })
    }

    /// at
    ///
    /// Args:    i: a brick's place in the list
    /// Returns: its clips, the innermost first; none for most
    pub fn at(&self, i: usize) -> &[ClipBox] {
        self.of
            .get(i)
            .map_or(&[][..], |&chain| &self.chains[chain as usize])
    }

    /// picked
    ///
    /// Args:    indices: bricks of the list
    /// Returns: the clips of those bricks, in that order
    pub fn picked(&self, indices: &[u32]) -> Vec<&[ClipBox]> {
        if self.of.is_empty() {
            return Vec::new();
        }

        indices.iter().map(|&i| self.at(i as usize)).collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use applied_contracts::brick::Brick;

    fn boxed(left: f64, top: f64, right: f64, bottom: f64, radius: f64) -> ClipBox {
        ClipBox {
            left,
            top,
            right,
            bottom,
            corners: [radius; 4],
            opacity: 1.0,
        }
    }

    #[test]
    fn holds_what_lies_in_the_rounded_outline() {
        let clip = boxed(0.0, 0.0, 100.0, 50.0, 10.0);

        assert!(clip.holds(50.0, 0.0));
        assert!(clip.holds(3.0, 3.0));
        // In the box, outside its rounded corner
        assert!(!clip.holds(1.0, 1.0));
        assert!(!clip.holds(99.0, 49.0));
        assert!(!clip.holds(101.0, 25.0));
        assert!(boxed(0.0, 0.0, 100.0, 50.0, 0.0).holds(0.0, 0.0));
    }

    #[test]
    fn tells_a_cut_brick_from_one_that_fills_its_frame() {
        let clips = [boxed(0.0, 0.0, 100.0, 50.0, 0.0)];

        assert!(!cuts(&[], (500.0, 0.0, 10.0, 10.0, 0.0)));
        assert!(!cuts(&clips, (0.0, 0.0, 100.0, 50.0, 0.0)));
        assert!(cuts(&clips, (90.0, 0.0, 20.0, 20.0, 0.0)));
        // Within it until it turns by an eighth
        assert!(!cuts(&clips, (0.0, 0.0, 40.0, 40.0, 0.0)));
        assert!(cuts(&clips, (0.0, 0.0, 40.0, 40.0, 0.125)));
    }

    #[test]
    fn gathers_the_clips_above_a_brick_the_innermost_first_four_at_most() {
        let mut bricks = Bricks::default();

        // Six nested frames, all but the third clipping, then a brick in the innermost
        for k in 0..6u32 {
            bricks.push(&Brick {
                x: f64::from(k) * 10.0,
                width: 500.0,
                height: 500.0,
                shape: SHAPE_FRAME,
                parent: k,
                clip: u8::from(k != 2),
                ..Brick::default()
            });
        }

        bricks.push(&Brick {
            parent: 6,
            ..Brick::default()
        });
        bricks.push(&Brick::default());
        let clips = Clips::of_board(&bricks);
        let lefts: Vec<f64> = clips.at(6).iter().map(|clip| clip.left).collect();

        assert_eq!(lefts, [50.0, 40.0, 30.0, 10.0]);
        // The outermost is cut by none, its child by it alone, a brick in no frame by none
        assert!(clips.at(0).is_empty());
        assert_eq!(clips.at(1).len(), 1);
        assert!(clips.at(7).is_empty());
    }

    #[test]
    fn fades_what_a_frame_seen_through_holds_at_any_depth_and_cuts_along_its_corners() {
        let mut bricks = Bricks::default();

        // Six nested frames that clip, two of them seen through, then a brick in the innermost
        for k in 0..6u32 {
            bricks.push(&Brick {
                width: 500.0,
                height: 500.0,
                shape: SHAPE_FRAME,
                parent: k,
                clip: 1,
                style_more: match k {
                    0 => "opacity:50".into(),
                    5 => "corners:100,0,0,0 opacity:40".into(),
                    _ => String::new(),
                },
                ..Brick::default()
            });
        }

        bricks.push(&Brick {
            parent: 6,
            ..Brick::default()
        });
        let clips = Clips::of_board(&bricks);

        assert!((fade_of(clips.at(0)) - 1.0).abs() < 1e-9);
        assert!((fade_of(clips.at(1)) - 0.5).abs() < 1e-9);
        assert!((fade_of(clips.at(6)) - 0.2).abs() < 1e-9);
        assert!(!shown(clips.at(6), 10.0, 10.0) && shown(clips.at(6), 490.0, 10.0));
        assert!(!hides(clips.at(1)) && !cuts(clips.at(1), (9.0, 9.0, 9.0, 9.0, 0.0)));
    }

    #[test]
    fn hides_a_hidden_brick_and_all_a_hidden_frame_holds_at_any_depth() {
        let mut bricks = Bricks::default();

        // Seven nested frames that clip, the outermost hidden, a brick in the innermost; then one
        // hidden on its own and one shown
        for k in 0..7u32 {
            bricks.push(&Brick {
                width: 500.0,
                height: 500.0,
                shape: SHAPE_FRAME,
                parent: k,
                clip: 1,
                hidden: u8::from(k == 0),
                ..Brick::default()
            });
        }

        bricks.push(&Brick {
            parent: 7,
            ..Brick::default()
        });
        bricks.push(&Brick {
            hidden: 1,
            ..Brick::default()
        });
        bricks.push(&Brick::default());
        let clips = Clips::of_board(&bricks);

        for i in 0..9 {
            assert!(hides(clips.at(i)), "{i}");
            assert!(!shown(clips.at(i), 0.5, 0.5));
            assert_eq!(seen_box(clips.at(i), [-9.0, -9.0, 9.0, 9.0]), None);
        }

        assert!(!hides(clips.at(9)));
    }
}
