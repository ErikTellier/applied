// The surfaces of a plot3d as a rich text's line holds them (docs/specs/plots-and-algebra.md, items 15c and
// "Sending"), in characters of Unicode's private use, as a plot's curves are (plot.rs): so that they go wherever
// their block's text goes. packages/contracts/src/board.surface.ts reads them alike; the shared fixture
// (fixtures/surfaces.json) holds both sides to the same places.
//
// A number from 0 to 4 095 is one character of the first plane; one from 0 to 65 532, a height or a place, one of the
// fifteenth, so that a grid fits in a text of 5 000 characters. The text starts with a sign; then how the surface
// is turned, a share of a turn, and tilted, a share of a right angle, and whether it is entered, which the page alone
// says: these three are rewritten by the page as it is turned, and what follows them never is. Then the ends of
// x, y and z, six characters each as a plot's; whether a step is as long on the three axes; and their titles, parted
// by a sign.
//
// Each surface follows after a sign: its colour in the plots' palette, how it is given (Form), which of its letters
// go round, its nodes a side, and, for one placed by two letters, the first line and the step of each letter's
// lines, six characters each. Then its nodes, row by row: a height and where it faces, or its three places and where
// it faces. A place is a share of the box and goes past it by a box on each side. Then its cuts after a sign: the
// edge, how far along it, and the surface's end on each side. Then its name after a sign.

use crate::plot::{NAME, UNIT, ends_of, number, whole, words};

/// What a surface's text starts with, no plot's own first character.
pub const SURFACE: char = '\u{E038}';
const PART: char = '\u{E030}';
const CUTS: char = '\u{E039}';
/// The characters of how a surface is turned, the sign before them included.
pub const HEAD: usize = 4;

const FINE: u32 = 0xF0000;
// The last one says there is nothing there
const FINES: u32 = 65_533;
const NOTHING: u32 = FINES;
// How many ways a surface may face, a side of the square they are laid on: an odd one, so that up is one of them
const WAYS: u32 = 255;
/// How far past the box a place goes, in boxes.
const PAST: f64 = 1.0;

/// How a surface is turned as long as nobody turned it: round, then tilted, in radians.
pub const TURN: (f64, f64) = (0.52, 0.52);

/// How a surface is given.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub enum Form {
    /// Heights over a floor evenly parted.
    #[default]
    Heights,
    /// Places given by two letters.
    Placed,
}

/// A node: its place in the box, as shares of its sides, and which way the surface faces there.
pub type Node = ([f64; 3], [f64; 3]);

/// Where a surface stops or breaks between two nodes: the edge, how far along it, its end on each side.
pub type Cut = (usize, f64, [Option<[f64; 3]>; 2]);

/// PartShown
///
/// Usage:  one surface to draw: its colour in the plots' palette, how it is given, whether each letter goes round, its
///         nodes a side and row by row, None for none, its cuts, its lines' first place and step for each letter,
///         and its name.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct PartShown {
    pub color: u8,
    pub form: Form,
    pub joined: [bool; 2],
    pub side: usize,
    pub net: [(f64, f64); 2],
    pub nodes: Vec<Option<Node>>,
    pub cuts: Vec<Cut>,
    pub name: String,
}

/// SurfaceShown
///
/// Usage:  a plot3d to draw: how it is turned and tilted, in radians, its axes' ends and titles, whether a step is as
///         long on each, and its surfaces.
#[derive(Debug, Clone, PartialEq)]
pub struct SurfaceShown {
    pub turn: (f64, f64),
    pub ends: [(f64, f64); 3],
    pub equal: bool,
    pub titles: [String; 3],
    pub parts: Vec<PartShown>,
}

fn fine(value: u32) -> char {
    char::from_u32(FINE + value.min(NOTHING)).unwrap_or('\u{F0000}')
}

fn place(share: f64) -> char {
    let kept = (share.clamp(-PAST, 1.0 + PAST) + PAST) / (1.0 + 2.0 * PAST);
    fine((kept * f64::from(FINES - 1)).round() as u32)
}

fn placed(value: u32) -> f64 {
    f64::from(value) / f64::from(FINES - 1) * (1.0 + 2.0 * PAST) - PAST
}

// Which way it faces: the sphere's eight faces laid flat on a square
fn faces([x, y, z]: [f64; 3]) -> char {
    let all = x.abs() + y.abs() + z.abs();

    if all == 0.0 || !all.is_finite() {
        return faces([0.0, 0.0, 1.0]);
    }

    let sign = |value: f64| if value < 0.0 { -1.0 } else { 1.0 };
    let (mut u, mut v) = (x / all, y / all);

    if z < 0.0 {
        (u, v) = ((1.0 - v.abs()) * sign(u), (1.0 - u.abs()) * sign(v));
    }

    let way = |share: f64| ((share + 1.0) / 2.0 * f64::from(WAYS - 1)).round() as u32;
    fine(way(u) * WAYS + way(v))
}

fn faced(value: u32) -> [f64; 3] {
    let way = |at: u32| f64::from(at) / f64::from(WAYS - 1) * 2.0 - 1.0;
    let (mut x, mut y) = (way(value / WAYS), way(value % WAYS));
    let z = 1.0 - x.abs() - y.abs();

    if z < 0.0 {
        let sign = |value: f64| if value < 0.0 { -1.0 } else { 1.0 };
        (x, y) = ((1.0 - y.abs()) * sign(x), (1.0 - x.abs()) * sign(y));
    }

    let long = (x * x + y * y + z * z).sqrt();
    [x / long, y / long, z / long]
}

/// head_of
///
/// Args:    turn: how it is turned and tilted, in radians
/// Returns: the first characters of a surface's text, the sign among them
pub fn head_of((turn, tilt): (f64, f64)) -> String {
    let round = (turn / std::f64::consts::TAU).rem_euclid(1.0);
    let share = (tilt / std::f64::consts::FRAC_PI_2).clamp(0.0, 1.0);
    [
        SURFACE,
        number((round * 4096.0).round() as u32 % 4096),
        number((share * 4095.0).round() as u32),
        number(0),
    ]
    .iter()
    .collect()
}

/// write_surface
///
/// Args:    shown: surfaces to draw
/// Returns: the characters that hold them
pub fn write_surface(shown: &SurfaceShown) -> String {
    let mut out = head_of(shown.turn);

    for (from, to) in shown.ends {
        out.extend(whole(from));
        out.extend(whole(to));
    }

    out.push(number(u32::from(shown.equal)));

    for (at, title) in shown.titles.iter().enumerate() {
        if at > 0 {
            out.push(UNIT);
        }

        out.extend(words(title));
    }

    for part in &shown.parts {
        // Heights stand over a floor both sides know
        let axes = match part.form {
            Form::Heights => 2..3,
            Form::Placed => 0..3,
        };
        out.push(PART);
        out.push(number(u32::from(part.color)));
        out.push(number(part.form as u32));
        out.push(number(
            u32::from(part.joined[0]) + 2 * u32::from(part.joined[1]),
        ));
        out.push(number(part.side as u32));

        if part.form == Form::Placed {
            for (first, step) in part.net {
                out.extend(whole(first));
                out.extend(whole(step));
            }
        }

        for node in &part.nodes {
            match node {
                Some((spot, way)) => {
                    out.extend(axes.clone().map(|axis| place(spot[axis])));
                    out.push(faces(*way));
                }
                None => out.extend((0..=axes.len()).map(|_| fine(NOTHING))),
            }
        }

        if !part.cuts.is_empty() {
            out.push(CUTS);
        }

        for (edge, at, ends) in &part.cuts {
            out.push(fine(*edge as u32));
            out.push(place(*at));

            for end in ends {
                out.extend(
                    axes.clone()
                        .map(|axis| end.map_or(fine(NOTHING), |spot| place(spot[axis]))),
                );
            }
        }

        out.push(NAME);
        out.extend(words(&part.name));
    }

    out
}

/// read_surface
///
/// Args:    text: what write_surface wrote
/// Returns: the surfaces; None for what is none, or cannot be read
/// Purpose: the thumbnails (applied-server's surface_paint.rs)
pub fn read_surface(text: &str) -> Option<SurfaceShown> {
    let digit = |one: char| (one as u32).checked_sub(0xE100).filter(|n| *n < 4096);
    let fine = |one: char| (one as u32).checked_sub(FINE).filter(|n| *n <= NOTHING);
    let mut parts = text.strip_prefix(SURFACE)?.split(PART);
    let mut head = parts.next()?.chars();
    let turn = (
        f64::from(digit(head.next()?)?) / 4096.0 * std::f64::consts::TAU,
        f64::from(digit(head.next()?)?) / 4095.0 * std::f64::consts::FRAC_PI_2,
    );
    head.next()?;
    let ends: [f64; 6] = ends_of(&mut head)?;
    let ends = [(ends[0], ends[1]), (ends[2], ends[3]), (ends[4], ends[5])];

    if ends
        .iter()
        .any(|(from, to)| !((to - from).is_finite() && to > from))
    {
        return None;
    }

    let equal = digit(head.next()?)? == 1;
    let mut titles = head.as_str().split(UNIT).map(str::to_owned);
    let titles = [0, 1, 2].map(|_| titles.next().unwrap_or_default());
    let mut read = Vec::new();

    for part in parts {
        let (drawn, name) = part.split_once(NAME).unwrap_or((part, ""));
        let (nodes, cuts) = drawn.split_once(CUTS).unwrap_or((drawn, ""));
        let mut nodes = nodes.chars();
        let color = digit(nodes.next()?)? as u8;
        let form = match digit(nodes.next()?)? {
            0 => Form::Heights,
            _ => Form::Placed,
        };
        let joined = digit(nodes.next()?)?;
        let side = digit(nodes.next()?)? as usize;
        let net = if form == Form::Placed {
            let own: [f64; 4] = ends_of(&mut nodes)?;
            [(own[0], own[1]), (own[2], own[3])]
        } else {
            [(0.0, 0.0); 2]
        };
        let places = if form == Form::Placed { 3 } else { 1 };
        let spot = |codes: &[u32]| -> Option<[f64; 3]> {
            if codes.contains(&NOTHING) {
                return None;
            }

            Some(match codes {
                [x, y, z] => [placed(*x), placed(*y), placed(*z)],
                codes => [0.0, 0.0, placed(codes.first().copied().unwrap_or(0))],
            })
        };
        let codes: Vec<u32> = nodes.map_while(fine).collect();

        if side < 2 || codes.len() != side * side * (places + 1) {
            return None;
        }

        let nodes = codes
            .chunks(places + 1)
            .enumerate()
            .map(|(nth, own)| {
                let mut spot = spot(&own[..places])?;

                if form == Form::Heights {
                    spot[0] = (nth % side) as f64 / (side - 1) as f64;
                    spot[1] = (nth / side) as f64 / (side - 1) as f64;
                }

                Some((spot, faced(own[places])))
            })
            .collect();
        let cuts = cuts
            .chars()
            .map_while(fine)
            .collect::<Vec<u32>>()
            .chunks_exact(2 + 2 * places)
            .map(|own| {
                (
                    own[0] as usize,
                    placed(own[1]),
                    [spot(&own[2..2 + places]), spot(&own[2 + places..])],
                )
            })
            .collect();
        read.push(PartShown {
            color,
            form,
            joined: [joined & 1 == 1, joined & 2 == 2],
            side,
            net,
            nodes,
            cuts,
            name: name.to_owned(),
        });
    }

    Some(SurfaceShown {
        turn,
        ends,
        equal,
        titles,
        parts: read,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    // One of heights that has a hole and a break, and one placed by two letters, a ring
    fn shown() -> SurfaceShown {
        let up = [0.0, 0.0, 1.0];
        let slope = [-0.6, 0.0, 0.8];
        let node = |z: f64, way: [f64; 3]| Some(([0.0, 0.0, z], way));
        SurfaceShown {
            turn: (0.52, 0.52),
            ends: [(-1.0, 3.0), (0.0, 0.25), (-2.5, 80.0)],
            equal: false,
            titles: ["U (V)".into(), String::new(), "P\n(W)".into()],
            parts: vec![
                PartShown {
                    color: 0,
                    form: Form::Heights,
                    side: 3,
                    nodes: vec![
                        node(0.0, up),
                        node(0.5, slope),
                        node(1.0, [0.0, -0.8, 0.6]),
                        node(-1.0, up),
                        None,
                        node(2.0, up),
                        node(0.25, up),
                        node(0.75, up),
                        node(0.125, up),
                    ],
                    cuts: vec![
                        (1, 0.25, [Some([0.0, 0.0, 0.5]), Some([0.0, 0.0, -1.0])]),
                        (2, 0.5, [Some([0.0, 0.0, 0.1]), None]),
                        (3, 0.5, [None, Some([0.0, 0.0, 0.2])]),
                    ],
                    name: "U²/R".into(),
                    ..PartShown::default()
                },
                PartShown {
                    color: 1,
                    form: Form::Placed,
                    joined: [true, false],
                    side: 2,
                    net: [(0.0, 1.0 / 12.0), (0.5, 0.25)],
                    nodes: vec![
                        Some(([0.0, 0.5, 1.0], [0.0, 0.0, -1.0])),
                        Some(([1.0, 0.25, 0.0], [1.0, 0.0, 0.0])),
                        None,
                        Some(([0.5, 0.5, 0.5], [0.0, 0.6, -0.8])),
                    ],
                    name: "ring".into(),
                    ..PartShown::default()
                },
            ],
        }
    }

    #[test]
    fn a_surface_is_written_as_the_page_reads_it() {
        let shown = shown();
        let written = write_surface(&shown);
        let fixture: serde_json::Value = serde_json::from_str(include_str!(
            "../../../packages/contracts/fixtures/surfaces.json"
        ))
        .unwrap();
        assert_eq!(fixture["text"], written);

        let read = read_surface(&written).unwrap();
        assert_eq!((read.ends, read.equal), (shown.ends, false));
        assert_eq!(read.titles[2], "P(W)");
        assert!((read.turn.0 - 0.52).abs() < 1e-3 && (read.turn.1 - 0.52).abs() < 1e-3);

        for (own, was) in read.parts.iter().zip(&shown.parts) {
            assert_eq!((own.side, own.form, own.net), (was.side, was.form, was.net));
            assert_eq!((own.joined, &own.name), (was.joined, &was.name));
            assert_eq!(own.cuts.len(), was.cuts.len());

            for (nth, (own, was)) in own.nodes.iter().zip(&was.nodes).enumerate() {
                assert_eq!(own.is_some(), was.is_some(), "{nth}");

                if let (Some((spot, way)), Some((_, meant))) = (own, was) {
                    assert!(spot[2] - was.unwrap().0[2] < 1e-4);
                    let apart: f64 = way.iter().zip(meant).map(|(a, b)| (a - b).abs()).sum();
                    assert!(apart < 2e-2, "{way:?} {meant:?}");
                }
            }
        }

        assert_eq!(read.parts[0].nodes[5].unwrap().0[..2], [1.0, 0.5]);
        assert_eq!(read.parts[0].cuts[1].0, 2);
        assert!(read.parts[0].cuts[1].2[1].is_none());
        assert!((read.parts[0].cuts[0].1 - 0.25).abs() < 1e-4);
    }

    #[test]
    fn what_is_no_surface_is_refused() {
        assert!(read_surface("").is_none());
        assert!(read_surface("a plot").is_none());
        let written = write_surface(&shown());
        let short: String = written.chars().take(70).collect();
        assert!(read_surface(&short).is_none());
        // Nor is it a plot of curves
        assert!(crate::plot::read_plot(&written).is_none());
    }
}
