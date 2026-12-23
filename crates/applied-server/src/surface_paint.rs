// A surface painted without a GPU (docs/specs/plots-and-algebra.md, item 15c), for the thumbnails: the look of the
// board's own (apps/web/src/board/surfaces.ts and board-surfaces.ts), the same place in the block, its colour by height,
// its dull light, its lines and its edge, without any number. Each triangle is filled pixel by pixel, the nearest kept.

use applied_contracts::surface::{Form, PartShown, SurfaceShown};

/// A pixel painted, and nothing where the block shows.
pub type Pixels = Vec<Option<[u8; 3]>>;

const INK: [f64; 3] = [29.0, 33.0, 40.0];
const FLOOR: [f64; 3] = [240.0, 242.0, 244.0];
const FLOOR_EDGE: [f64; 3] = [213.0, 217.0, 223.0];
// Each surface's colours from its lowest place to its highest: blue, orange, green, violet (surfaces.ts, RAMPS)
const RAMPS: [[[f64; 3]; 4]; 4] = [
    [
        [222.0, 233.0, 252.0],
        [143.0, 175.0, 238.0],
        [51.0, 102.0, 214.0],
        [24.0, 52.0, 130.0],
    ],
    [
        [253.0, 229.0, 214.0],
        [246.0, 172.0, 122.0],
        [232.0, 89.0, 12.0],
        [134.0, 46.0, 4.0],
    ],
    [
        [219.0, 242.0, 227.0],
        [134.0, 203.0, 161.0],
        [47.0, 158.0, 91.0],
        [20.0, 88.0, 48.0],
    ],
    [
        [234.0, 228.0, 253.0],
        [176.0, 154.0, 241.0],
        [112.0, 72.0, 232.0],
        [62.0, 34.0, 142.0],
    ],
];
// Under this side, in the thumbnail's pixels, there are no lines nor floor
const LEAST_LINED: f64 = 44.0;
// The least sides of a block, in board units, that has numbers and so room for them
const NUMBERED: (f64, f64) = (200.0, 150.0);
// The most parts between two numbers of the floor (surfaces.ts, FLOOR_NUMBERS)
const FLOOR_NUMBERS: f64 = 7.0;

// A corner of a triangle: where it is painted and how far it is, which way it faces, its place in the box, its shares of
// the grid, and how far each other surface is under it
#[derive(Clone, Copy)]
struct Corner {
    at: [f64; 3],
    faces: [f64; 3],
    spot: [f64; 3],
    shares: [f64; 2],
    over: [f64; 3],
}

// Where a place of the box is painted, as surfaces.ts's frameOf says
struct Frame {
    turn: (f64, f64),
    tilt: (f64, f64),
    middle: (f64, f64),
    size: f64,
    sides: [f64; 3],
}

impl Frame {
    fn new(shown: &SurfaceShown, width: f64, height: f64, scale: f64) -> Frame {
        let [x, y, z] = shown.ends.map(|(from, to)| to - from);
        let wide = x.max(y);
        let sides = if shown.equal {
            [x / wide, y / wide, z / wide]
        } else {
            [1.0, 1.0, 0.5]
        };
        let (sin, cos) = shown.turn.1.sin_cos();
        let numbered = width >= NUMBERED.0 * scale && height >= NUMBERED.1 * scale;
        let (beside, over) = if numbered { (36.0, 27.0) } else { (4.0, 4.0) };
        let round = 1.42 * sides[0].hypot(sides[1]) / std::f64::consts::SQRT_2;
        let size = ((width / 2.0 - beside * scale) / round)
            .min((height / 2.0 - over * scale) / (round * sin + sides[2] * cos));
        Frame {
            turn: shown.turn.0.sin_cos(),
            tilt: (sin, cos),
            middle: (
                width / 2.0,
                height / 2.0 + if numbered { 3.0 * scale } else { 0.0 },
            ),
            size,
            sides,
        }
    }

    // A place of the box, from -1 to 1 along each side, in pixels, then how far it is
    fn at(&self, spot: [f64; 3]) -> [f64; 3] {
        let [x, y, z] = [0, 1, 2].map(|axis| (spot[axis] * 2.0 - 1.0) * self.sides[axis]);
        let ((sa, ca), (sp, cp)) = (self.turn, self.tilt);
        let (across, deep) = (x * ca - y * sa, x * sa + y * ca);
        [
            self.middle.0 + self.size * across,
            self.middle.1 - self.size * (z * cp + deep * sp),
            deep * cp - z * sp,
        ]
    }

    fn faced(&self, [x, y, z]: [f64; 3]) -> [f64; 3] {
        let ((sa, ca), (sp, cp)) = (self.turn, self.tilt);
        let deep = x * sa + y * ca;
        [x * ca - y * sa, z * cp + deep * sp, z * sp - deep * cp]
    }
}

/// surface_pixels
///
/// Args:    shown: the surfaces; width, height: their room, in pixels; scale: a board unit's pixels; pixel: how many of
///          them make one of the thumbnail's
/// Returns: each pixel's colour, row by row, None where nothing is painted
pub fn surface_pixels(
    shown: &SurfaceShown,
    (width, height): (usize, usize),
    scale: f64,
    pixel: f64,
) -> Pixels {
    let mut painter = Painter {
        width,
        height,
        pixels: vec![None; width * height],
        far: vec![f64::INFINITY; width * height],
        pixel,
        lined: width.min(height) as f64 >= LEAST_LINED * pixel,
    };
    let frame = Frame::new(shown, width as f64, height as f64, scale);

    if painter.lined {
        painter.floor(&frame);
    }

    for (nth, part) in shown.parts.iter().enumerate() {
        // Where two surfaces of heights meet is a line
        let others: Vec<&PartShown> = shown
            .parts
            .iter()
            .enumerate()
            .filter(|(own, other)| {
                *own != nth
                    && other.side == part.side
                    && (other.form, part.form) == (Form::Heights, Form::Heights)
            })
            .map(|(_, other)| other)
            .collect();
        painter.part(&frame, part, &others, nets(shown, part));
    }

    painter.pixels
}

// Where a surface's lines are along each letter, the first and the step, as shares of its grid: a surface of heights has
// them at its axes' numbers
fn nets(shown: &SurfaceShown, part: &PartShown) -> [(f64, f64); 2] {
    if part.form == Form::Placed {
        return part.net;
    }

    [shown.ends[0], shown.ends[1]].map(|(from, to)| {
        let rough = (to - from) / FLOOR_NUMBERS;
        let power = 10.0_f64.powf(rough.log10().floor());
        let step = [1.0, 2.0, 5.0, 10.0]
            .into_iter()
            .map(|times| times * power)
            .find(|step| *step >= rough * (1.0 - 1e-9))
            .unwrap_or(10.0 * power);
        let first = (from / step - 1e-9).ceil() * step;
        ((first - from) / (to - from), step / (to - from))
    })
}

struct Painter {
    width: usize,
    height: usize,
    pixels: Pixels,
    far: Vec<f64>,
    pixel: f64,
    lined: bool,
}

impl Painter {
    fn floor(&mut self, frame: &Frame) {
        let corners =
            [(0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0)].map(|(x, y)| frame.at([x, y, 0.0]));
        let pixel = self.pixel;

        for row in 0..self.height {
            for column in 0..self.width {
                let (x, y) = (column as f64 + 0.5, row as f64 + 0.5);
                // How far inside each side: the least of the four tells
                let mut inside = f64::INFINITY;
                let mut outside = f64::INFINITY;

                for (nth, a) in corners.iter().enumerate() {
                    let b = corners[(nth + 1) % 4];
                    let (dx, dy) = (b[0] - a[0], b[1] - a[1]);
                    let side = (dx * (y - a[1]) - dy * (x - a[0])) / dx.hypot(dy).max(1e-9);
                    inside = inside.min(side);
                    outside = outside.min(-side);
                }

                let depth = inside.max(outside);

                if depth > 0.0 {
                    let color = if depth < pixel { FLOOR_EDGE } else { FLOOR };
                    self.pixels[row * self.width + column] = Some(color.map(|one| one as u8));
                }
            }
        }
    }

    fn part(
        &mut self,
        frame: &Frame,
        part: &PartShown,
        others: &[&PartShown],
        net: [(f64, f64); 2],
    ) {
        let side = part.side;
        let last = side - 1;
        let shares = |node: usize| [node % side, node / side].map(|at| at as f64 / last as f64);
        let corner = |node: usize| -> Option<Corner> {
            let (spot, faces) = part.nodes[node]?;
            let mut over = [1.0; 3];

            for (own, other) in over.iter_mut().zip(others) {
                *own = other.nodes[node].map_or(1.0, |(under, _)| spot[2] - under[2]);
            }

            Some(Corner {
                at: frame.at(spot),
                faces: frame.faced(faces),
                spot,
                shares: shares(node),
                over,
            })
        };
        let corners: Vec<Option<Corner>> = (0..side * side).map(corner).collect();
        // The cuts by their edge, None for most: those along the first letter come first
        let across = side * last;
        let mut cuts = vec![None; 2 * across];

        for cut in &part.cuts {
            if let Some(own) = cuts.get_mut(cut.0) {
                *own = Some(cut);
            }
        }

        // The end of the surface at a cut, on one side of it: its first node's when `after` is false
        let end = |edge: usize, from: usize, to: usize, after: bool| -> Option<Corner> {
            let (_, share, ends) = cuts[edge]?;
            let own = corners[if after { to } else { from }]?;
            let (a, b) = (shares(from), shares(to));
            let shares = [0, 1].map(|letter| a[letter] + (b[letter] - a[letter]) * share);
            let mut spot = ends[usize::from(after)]?;

            if part.form == Form::Heights {
                (spot[0], spot[1]) = (shares[0], shares[1]);
            }

            Some(Corner {
                at: frame.at(spot),
                spot,
                shares,
                over: [1.0; 3],
                ..own
            })
        };
        let closed = part.joined == [true, true];
        let look = Look {
            ramp: &RAMPS[usize::from(part.color) % RAMPS.len()],
            net,
            closed,
            joined: part.joined,
            crosses: others.len(),
        };
        let mut shape: Vec<Corner> = Vec::with_capacity(8);

        for row in 0..last {
            for column in 0..last {
                let first = row * side + column;
                let nodes = [first, first + 1, first + side + 1, first + side];
                // Each side of the cell in turn: its edge, and whether it is gone along backwards
                let edges = [
                    (row * last + column, false),
                    (across + row * side + column + 1, false),
                    ((row + 1) * last + column, true),
                    (across + row * side + column, true),
                ];
                let whole = edges.iter().all(|(edge, _)| cuts[*edge].is_none());

                if whole {
                    if let [Some(a), Some(b), Some(c), Some(d)] = nodes.map(|node| corners[node]) {
                        self.triangle(&[a, b, c], &look);
                        self.triangle(&[a, c, d], &look);
                    }

                    continue;
                }

                // Each stretch of corners between two cuts is a shape of its own
                let start = (0..4)
                    .find(|nth| cuts[edges[(nth + 3) % 4].0].is_some())
                    .unwrap_or(0);
                shape.clear();

                for step in 0..4 {
                    let nth = (start + step) % 4;
                    let (edge, back) = edges[nth];
                    let (from, to) = (nodes[nth], nodes[(nth + 1) % 4]);
                    let (low, high) = if back { (to, from) } else { (from, to) };
                    shape.extend(corners[from]);

                    if cuts[edge].is_some() {
                        shape.extend(end(edge, low, high, back));
                        self.fan(&shape, &look);
                        shape.clear();
                        shape.extend(end(edge, low, high, !back));
                    }
                }

                self.fan(&shape, &look);
            }
        }
    }

    fn fan(&mut self, shape: &[Corner], look: &Look<'_>) {
        for nth in 1..shape.len().saturating_sub(1) {
            self.triangle(&[shape[0], shape[nth], shape[nth + 1]], look);
        }
    }

    fn triangle(&mut self, corners: &[Corner; 3], look: &Look<'_>) {
        let [a, b, c] = corners;
        let (ux, uy) = (b.at[0] - a.at[0], b.at[1] - a.at[1]);
        let (vx, vy) = (c.at[0] - a.at[0], c.at[1] - a.at[1]);
        let size = ux * vy - uy * vx;

        if size.abs() < 1e-9 {
            return;
        }

        let ends = |axis: usize, most: usize| {
            let low = a.at[axis].min(b.at[axis]).min(c.at[axis]);
            let high = a.at[axis].max(b.at[axis]).max(c.at[axis]);
            let held = |value: f64| value.clamp(0.0, most as f64) as usize;
            held(low.floor())..held(high.ceil())
        };
        // How much a share changes from one pixel to the next: the same all over a triangle
        let slope = |of: &dyn Fn(&Corner) -> f64| {
            let (p, q) = (of(b) - of(a), of(c) - of(a));
            ((p * vy - q * uy) / size).abs() + ((q * ux - p * vx) / size).abs()
        };
        let slopes = [0, 1].map(|letter| slope(&|one| one.shares[letter]).max(1e-9));
        let falls = [0, 1, 2].map(|nth| slope(&|one| one.over[nth]).max(1e-9));

        for row in ends(1, self.height) {
            for column in ends(0, self.width) {
                let (x, y) = (column as f64 + 0.5 - a.at[0], row as f64 + 0.5 - a.at[1]);
                let (s, t) = ((x * vy - y * vx) / size, (ux * y - uy * x) / size);

                if s < -1e-6 || t < -1e-6 || s + t > 1.0 + 1e-6 {
                    continue;
                }

                let mix =
                    |of: &dyn Fn(&Corner) -> f64| of(a) * (1.0 - s - t) + of(b) * s + of(c) * t;
                let far = mix(&|one| one.at[2]);
                let at = row * self.width + column;
                let spot = [0, 1, 2].map(|axis| mix(&|one| one.spot[axis]));

                // Past the box it is cut at its side
                if far >= self.far[at] || spot.iter().any(|own| !(-1e-4..=1.0001).contains(own)) {
                    continue;
                }

                self.far[at] = far;
                let faces = [0, 1, 2].map(|axis| mix(&|one| one.faces[axis]));
                let shares = [0, 1].map(|letter| mix(&|one| one.shares[letter]));
                let over = [0, 1, 2].map(|nth| mix(&|one| one.over[nth]) / falls[nth]);
                let color = self.color(look, faces, spot[2], (shares, slopes), over);
                self.pixels[at] = Some(color.map(|one| one.round().clamp(0.0, 255.0) as u8));
            }
        }
    }

    // The board's own shader, at a pixel (board-surfaces.ts)
    fn color(
        &self,
        look: &Look<'_>,
        faces: [f64; 3],
        height: f64,
        (shares, slopes): ([f64; 2], [f64; 2]),
        over: [f64; 3],
    ) -> [f64; 3] {
        let long = faces
            .iter()
            .map(|one| one * one)
            .sum::<f64>()
            .sqrt()
            .max(1e-9);
        let under = faces[2] < 0.0;
        let faces = faces.map(|one| if under { -one } else { one } / long);
        let mixed = |a: [f64; 3], b: [f64; 3], share: f64| {
            [0, 1, 2].map(|nth| a[nth] + (b[nth] - a[nth]) * share)
        };
        let place = height.clamp(0.0, 1.0) * 3.0;
        let step = (place as usize).min(2);
        let own = mixed(look.ramp[step], look.ramp[step + 1], place - step as f64);
        // Towards (-0.5, 0.75, 0.6), of length one
        let light = (faces[0] * -0.462 + faces[1] * 0.693 + faces[2] * 0.554).max(0.0);
        let mut color = own.map(|one| (one * (0.8 + 0.26 * light)).min(255.0));
        let dark = look.ramp[3].map(|one| one * 0.75);

        if under && !look.closed {
            color = mixed(color, [140.0, 148.0, 163.0], 0.5);
        }

        if self.lined {
            let line = if height > 0.68 {
                mixed(color, [255.0; 3], 0.42)
            } else {
                mixed(color, dark, 0.55)
            };
            let seen = [0, 1]
                .map(|letter| {
                    let (first, step) = look.net[letter];
                    let place = (shares[letter] - first) / step;
                    let gap = slopes[letter] / step;
                    let away = (place - place.round()).abs() / gap;
                    // Lines too near to be told apart are none
                    let room =
                        ((1.0 / gap - 3.0 * self.pixel) / (4.0 * self.pixel)).clamp(0.0, 1.0);
                    within(away, 1.25 * self.pixel) * room
                })
                .into_iter()
                .fold(0.0, f64::max);
            color = mixed(color, line, seen * 0.95);

            for own in over.iter().take(look.crosses) {
                color = mixed(color, INK, within(own.abs(), 2.5 * self.pixel));
            }

            // Its own edge, where its sides do not meet
            let edge = [0, 1]
                .into_iter()
                .filter(|letter| !look.joined[*letter])
                .map(|letter| shares[letter].min(1.0 - shares[letter]) / slopes[letter])
                .fold(f64::INFINITY, f64::min);
            color = mixed(color, dark, within(edge, 2.0 * self.pixel) * 0.85);
        }

        color
    }
}

// How much of a line as wide as `wide` a place at that distance from its middle has
fn within(away: f64, wide: f64) -> f64 {
    (wide / 2.0 + 0.5 - away).clamp(0.0, 1.0)
}

struct Look<'a> {
    ramp: &'a [[f64; 3]; 4],
    net: [(f64, f64); 2],
    closed: bool,
    joined: [bool; 2],
    crosses: usize,
}

#[cfg(test)]
mod tests {
    use applied_contracts::surface::Cut;

    use super::*;

    // Heights z = x over a floor, seen from above
    fn slope(missing: bool, cuts: Vec<Cut>) -> SurfaceShown {
        let side = 5;
        let nodes = (0..side * side)
            .map(|nth| {
                let (x, y) = ((nth % side) as f64 / 4.0, (nth / side) as f64 / 4.0);
                (!missing || x < 0.6).then_some(([x, y, x], [-0.447, 0.0, 0.894]))
            })
            .collect();
        SurfaceShown {
            turn: (0.0, std::f64::consts::FRAC_PI_2),
            ends: [(0.0, 1.0), (0.0, 1.0), (0.0, 1.0)],
            equal: false,
            titles: Default::default(),
            parts: vec![PartShown {
                side,
                nodes,
                cuts,
                ..PartShown::default()
            }],
        }
    }

    fn seen(shown: &SurfaceShown, x: usize, y: usize) -> Option<[u8; 3]> {
        surface_pixels(shown, (100, 100), 1.0, 1.0)[y * 100 + x]
    }

    #[test]
    fn it_goes_from_light_to_dark_as_it_rises() {
        let shown = slope(false, Vec::new());
        let (low, high) = (seen(&shown, 25, 45), seen(&shown, 75, 45));
        let (low, high) = (low.expect("painted"), high.expect("painted"));
        assert!(
            low[2] > low[0] && high[2] > high[0],
            "blue: {low:?} {high:?}"
        );
        assert!(low[0] > high[0] + 60, "{low:?} {high:?}");
        assert_eq!(seen(&shown, 2, 2), None);
    }

    #[test]
    fn a_hole_shows_the_floor_and_ends_at_its_cut() {
        // The surface stops at x = 0.6: 0.4 of the way from the node at 0.5 to the one at 0.75
        let cuts = (0..5)
            .map(|row| (row * 4 + 2, 0.4, [Some([0.0, 0.0, 0.6]), None]))
            .collect();
        let shown = slope(true, cuts);
        // Seen from above it goes from 17.6 to 82.4: 0.6 is at 56.5
        let floor = Some(FLOOR.map(|one| one as u8));
        assert_ne!(seen(&shown, 54, 45), floor);
        assert_eq!(seen(&shown, 60, 45), floor);
    }

    #[test]
    fn past_the_box_it_is_cut() {
        let mut shown = slope(false, Vec::new());

        for node in shown.parts[0].nodes.iter_mut().flatten() {
            node.0[2] = node.0[0] * 2.0;
        }

        assert_ne!(seen(&shown, 45, 45), Some(FLOOR.map(|one| one as u8)));
        assert_eq!(seen(&shown, 60, 45), Some(FLOOR.map(|one| one as u8)));
    }
}
