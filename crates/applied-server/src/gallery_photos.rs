// The gallery's photos (gallery.rs): landscapes painted by the code, from the sky to the nearest ridge, and
// what its drone sees, a blade, the map of a park, itself, so it needs no file nor anyone's picture. The same bytes
// every time, as a picture is named by its hash.

use std::f64::consts::TAU;
use std::io::Cursor;
use std::sync::OnceLock;

type Colour = [f64; 3];

const WIDTH: u32 = 1200;
const HEIGHT: u32 = 800;

// A line of hills: its height on the picture, how far it rises, its longest wave, how broken it is (0 for
// dunes, 1 for rock), its colours at its crest and at its foot
struct Ridge {
    top: f64,
    rise: f64,
    wave: f64,
    broken: f64,
    crest: Colour,
    foot: Colour,
}

// A landscape: its sky from the top to the horizon, its sun or moon, its ridges from the farthest, the
// row its water starts at, and what it has besides
struct Scene {
    sky: [Colour; 3],
    disc: Option<(f64, f64, f64, Colour)>,
    ridges: &'static [Ridge],
    water: Option<f64>,
    extra: Extra,
}

#[derive(PartialEq)]
enum Extra {
    None,
    Snow,
    Turbines,
}

/// The photos' names, as the gallery's calls give them between braces.
pub const PHOTOS: [&str; 6] = ["turbines", "blade", "map", "drone", "coast", "peaks"];

/// photo
///
/// Args:    name: one of PHOTOS
/// Returns: the photo, a PNG's bytes
/// Purpose: painted at its first use and kept: a third of a second each, and the tests seed several
///          galleries.
pub fn photo(name: &str) -> &'static [u8] {
    static PAINTED: [OnceLock<Vec<u8>>; PHOTOS.len()] = [const { OnceLock::new() }; PHOTOS.len()];
    let index = PHOTOS
        .iter()
        .position(|&one| one == name)
        .expect("one of the gallery's photos");

    PAINTED[index].get_or_init(|| paint(name))
}

fn paint(name: &str) -> Vec<u8> {
    let scene = scene_of(name);
    let picture = image::RgbImage::from_fn(WIDTH, HEIGHT, |column, row| {
        let (x, y) = (f64::from(column), f64::from(row));
        let colour = match name {
            "blade" => blade(x, y),
            "map" => map(x, y),
            "drone" => drone(colour_at(&scene, x, y), x, y),
            _ => colour_at(&scene, x, y),
        };
        image::Rgb(colour.map(|value| value.round().clamp(0.0, 255.0) as u8))
    });
    let mut file = Cursor::new(Vec::new());
    picture
        .write_to(&mut file, image::ImageFormat::Png)
        .expect("a picture in memory encodes");
    file.into_inner()
}

fn mix(from: Colour, to: Colour, share: f64) -> Colour {
    let share = share.clamp(0.0, 1.0);
    [0, 1, 2].map(|c| from[c] + (to[c] - from[c]) * share)
}

// A number from 0 to 1 that looks drawn at random, the same for the same two
fn noise(x: f64, y: f64) -> f64 {
    let value = (x * 12.9898 + y * 78.233).sin() * 43_758.545_3;
    value - value.floor()
}

// A hill's height at a column, from -1 to 1: waves one in another, pointed when it is broken
fn relief(x: f64, ridge: &Ridge) -> f64 {
    let mut height = 0.0;
    let mut size = 1.0;
    let mut wave = ridge.wave;

    for octave in 0..6 {
        let turn = x / wave + ridge.top * 0.37 + f64::from(octave) * 1.7;
        let smooth = (turn * TAU).sin();
        let pointed = 1.0 - 4.0 * (turn - turn.floor() - 0.5).abs();
        height += size * (smooth + (pointed - smooth) * ridge.broken);
        size *= 0.2 + 0.28 * ridge.broken;
        wave *= 0.43;
    }

    height / 1.6
}

fn colour_at(scene: &Scene, x: f64, y: f64) -> Colour {
    let Some(shore) = scene.water.filter(|shore| y > *shore) else {
        return land_at(scene, x, y);
    };

    // What is above the water, upside down, shaken more the nearer it is, and darker
    let near = (y - shore) / (f64::from(HEIGHT) - shore);
    let shake = ((y * 0.9 + (x / 70.0).sin() * 3.0).sin() * 6.0 + (y * 0.31).sin() * 4.0) * near;
    let mirrored = land_at(scene, x + shake, shore - (y - shore) * 0.9);
    let glint = ((y * 1.3 + (x / 34.0).sin() * 2.2).sin() * 0.5 + 0.5).powi(6) * 26.0 * near;
    mix(mirrored, [12.0, 30.0, 48.0], 0.18 + 0.34 * near).map(|value| value + glint)
}

fn land_at(scene: &Scene, x: f64, y: f64) -> Colour {
    let horizon = scene.water.unwrap_or(f64::from(HEIGHT) * 0.62);
    let down = (y / horizon).clamp(0.0, 1.0);
    let mut colour = if down < 0.5 {
        mix(scene.sky[0], scene.sky[1], down * 2.0)
    } else {
        mix(scene.sky[1], scene.sky[2], down * 2.0 - 1.0)
    };

    if let Some((cx, cy, radius, light)) = scene.disc {
        let away = (x - cx).hypot(y - cy);
        colour = mix(
            colour,
            light,
            0.55 * (-(away - radius).max(0.0) / (radius * 2.2)).exp(),
        );
        colour = mix(colour, light, (radius - away + 0.5).clamp(0.0, 1.0));
    }

    for (index, ridge) in scene.ridges.iter().enumerate() {
        // Behind the nearest hills
        if scene.extra == Extra::Turbines && index + 2 == scene.ridges.len() {
            colour = turbines(colour, x, y);
        }

        let top = ridge.top - ridge.rise * relief(x, ridge);
        let covered = (y - top + 0.5).clamp(0.0, 1.0);

        if covered <= 0.0 {
            continue;
        }

        let depth = y - top;
        let mut ground = mix(ridge.crest, ridge.foot, depth / (ridge.rise * 1.6 + 60.0));

        if ridge.broken > 0.6 {
            // The side of the rock the light does not reach, its folds running down aslant
            let fold = x + depth * 0.55 + 9.0 * (depth / 23.0).sin();
            let slope = relief(fold + 5.0, ridge) - relief(fold - 5.0, ridge);
            ground = mix(ground, [20.0, 30.0, 56.0], (slope * 3.4).clamp(0.0, 0.42));

            if scene.extra == Extra::Snow {
                let line = ridge.rise * (0.62 + 0.3 * relief(x * 2.3 + 90.0, ridge));
                let snow = ((line - depth) / 10.0).clamp(0.0, 1.0);
                let lit = mix(
                    [255.0, 246.0, 240.0],
                    [142.0, 160.0, 204.0],
                    (slope * 9.0).clamp(0.0, 1.0),
                );
                ground = mix(ground, lit, snow * 0.94);
            }
        }

        colour = mix(colour, ground, covered);
    }

    colour
}

// Wind turbines on the far hills, the nearest the tallest: a mast, a hub and three blades
fn turbines(behind: Colour, x: f64, y: f64) -> Colour {
    let mut colour = behind;

    for (foot, hub, height, turned) in [
        (150.0, 356.0, 190.0, 0.5),
        (330.0, 330.0, 220.0, 1.3),
        (905.0, 300.0, 260.0, 0.2),
        (1090.0, 340.0, 200.0, 0.9),
        (640.0, 190.0, 420.0, 0.35),
    ] {
        let thick = height / 60.0;
        let down = (y - hub) / height;
        let mast = thick * (0.6 + 0.8 * down.clamp(0.0, 1.2));
        let mut cover = if down > 0.0 {
            mast - (x - foot).abs() + 0.5
        } else {
            0.0
        };

        for blade in 0..3 {
            let angle = turned + f64::from(blade) * TAU / 3.0;
            let (along, aside) = (
                (x - foot) * angle.sin() - (y - hub) * angle.cos(),
                (x - foot) * angle.cos() + (y - hub) * angle.sin(),
            );
            let reach = along / (height * 0.52);

            if (0.0..1.0).contains(&reach) {
                // Wide near the hub, to a point at its end
                let wide =
                    thick * 1.15 * (1.0 - reach) * (0.5 + (reach * 9.0).min(1.0) * 0.6) + 0.5;
                cover = cover.max(wide - aside.abs() + 0.5);
            }
        }

        cover = cover.max(thick * 1.3 - (x - foot).hypot(y - hub) + 0.5);
        let light = mix([255.0, 250.0, 244.0], [196.0, 190.0, 206.0], down.max(0.0));
        colour = mix(colour, light, cover.clamp(0.0, 1.0));
    }

    colour
}

// How far a point is from a segment, and how far along it is, from 0 to 1
fn beside(
    (x, y): (f64, f64),
    (from_x, from_y): (f64, f64),
    (to_x, to_y): (f64, f64),
) -> (f64, f64) {
    let (dx, dy) = (to_x - from_x, to_y - from_y);
    let along = (((x - from_x) * dx + (y - from_y) * dy) / (dx * dx + dy * dy)).clamp(0.0, 1.0);

    (
        (x - from_x - dx * along).hypot(y - from_y - dy * along),
        along,
    )
}

// A blade seen from near, its edge worn by the rain and a crack across it
fn blade(x: f64, y: f64) -> Colour {
    let sky = mix([88.0, 142.0, 200.0], [206.0, 224.0, 236.0], y / 800.0);
    let middle = 560.0 - 0.34 * (x - 100.0) + 0.000_08 * (x - 100.0).powi(2);
    let half = 190.0 - 0.085 * x;
    // From -1, its upper edge, to 1, its lower one
    let across = (y - middle) / half;

    if across.abs() > 1.0 + 1.0 / half {
        return sky;
    }

    let light = (1.0 - (across + 0.35).powi(2) * 0.55).clamp(0.0, 1.0);
    let mut colour = mix([128.0, 140.0, 158.0], [250.0, 250.0, 247.0], light);

    // Two joints of its shell
    for joint in [250.0, 980.0] {
        let aside = (x - joint - across * 30.0).abs();
        colour = mix(
            colour,
            [150.0, 160.0, 174.0],
            (1.6 - aside).clamp(0.0, 1.0) * 0.6,
        );
    }

    // The worn edge: the more so the nearer the edge
    let (column, row) = ((x / 5.0).floor(), (y / 5.0).floor());
    let worn =
        (-(across + 0.86) * 9.0).exp().min(1.0) * (1.0 - ((x - 600.0) / 330.0).powi(2)).max(0.0);

    if noise(column, row) < worn * 0.8 {
        colour = mix(colour, [98.0, 92.0, 92.0], 0.5 + 0.4 * noise(row, column));
    }

    // The crack
    let mut at = (640.0, 372.0);

    for (index, to) in [
        (668.0, 404.0),
        (660.0, 440.0),
        (694.0, 474.0),
        (690.0, 512.0),
    ]
    .into_iter()
    .enumerate()
    {
        let (away, _) = beside((x, y), at, to);
        colour = mix(
            colour,
            [44.0, 40.0, 48.0],
            (3.4 - 0.6 * index as f64 - away).clamp(0.0, 1.0),
        );
        at = to;
    }

    mix(
        sky,
        colour,
        ((1.0 - across.abs()) * half + 0.5).clamp(0.0, 1.0),
    )
}

// A park seen from above: fields, a river, a road, its turbines and the way between them
fn map(x: f64, y: f64) -> Colour {
    const PLACES: [(f64, f64); 6] = [
        (220.0, 560.0),
        (390.0, 400.0),
        (560.0, 250.0),
        (760.0, 330.0),
        (930.0, 480.0),
        (1040.0, 250.0),
    ];
    let (mut nearest, mut field) = (f64::MAX, 0.0);
    let mut second = f64::MAX;

    for row in -1..8 {
        for column in -1..11 {
            let (row, column) = (f64::from(row), f64::from(column));
            let cx = (column + 0.2 + 0.7 * noise(column, row)) * 125.0;
            let cy = (row + 0.2 + 0.7 * noise(row + 9.0, column)) * 125.0;
            let away = (x - cx).abs() * 0.8 + (y - cy).abs();

            if away < nearest {
                (second, nearest, field) = (nearest, away, noise(cx, cy));
            } else {
                second = second.min(away);
            }
        }
    }

    let mut colour = mix([224.0, 234.0, 208.0], [196.0, 218.0, 180.0], field);

    if field > 0.82 {
        colour = [168.0, 200.0, 158.0];
    } else if field < 0.14 {
        colour = [240.0, 230.0, 200.0];
    }

    colour = mix(
        colour,
        [246.0, 248.0, 240.0],
        (1.0 - (second - nearest) / 6.0).clamp(0.0, 0.8),
    );

    let river = (y - 640.0 - 60.0 * (x / 190.0).sin() - 24.0 * (x / 71.0).sin()).abs();
    colour = mix(
        colour,
        [150.0, 196.0, 226.0],
        (24.0 - river).clamp(0.0, 1.0),
    );
    let road = (y - 130.0 - 0.28 * x - 34.0 * (x / 230.0).cos()).abs();
    colour = mix(colour, [196.0, 190.0, 180.0], (10.0 - road).clamp(0.0, 1.0));
    colour = mix(colour, [255.0, 252.0, 244.0], (7.0 - road).clamp(0.0, 1.0));

    for pair in PLACES.windows(2) {
        let (away, along) = beside((x, y), pair[0], pair[1]);
        let dash = (along * 9.0).fract() < 0.6;
        colour = mix(
            colour,
            [14.0, 116.0, 144.0],
            if dash {
                (3.5 - away).clamp(0.0, 1.0)
            } else {
                0.0
            },
        );
    }

    for (cx, cy) in PLACES {
        let away = (x - cx).hypot(y - cy);
        colour = mix(colour, [255.0, 255.0, 255.0], (21.0 - away).clamp(0.0, 1.0));
        colour = mix(colour, [14.0, 116.0, 144.0], (16.0 - away).clamp(0.0, 1.0));
        colour = mix(colour, [255.0, 255.0, 255.0], (5.0 - away).clamp(0.0, 1.0));
    }

    colour
}

// The drone before the turbines, from the side and a little above: its arms, its propellers turning, its
// camera
fn drone(behind: Colour, x: f64, y: f64) -> Colour {
    const DARK: Colour = [28.0, 36.0, 48.0];
    let mut colour = mix(behind, [236.0, 236.0, 240.0], 0.22);
    let body = (560.0, 420.0);

    for (end_x, end_y, near) in [
        (300.0, 352.0, 0.82),
        (820.0, 352.0, 0.82),
        (196.0, 462.0, 1.0),
        (924.0, 462.0, 1.0),
    ] {
        let (away, _) = beside((x, y), body, (end_x, end_y));
        colour = mix(colour, DARK, (11.0 * near - away).clamp(0.0, 1.0));
        let (motor, _) = beside((x, y), (end_x, end_y - 34.0 * near), (end_x, end_y + 14.0));
        colour = mix(
            colour,
            [52.0, 62.0, 78.0],
            (17.0 * near - motor).clamp(0.0, 1.0),
        );
        // Turning: a disc seen nearly from its side
        let disc = ((x - end_x) / (168.0 * near)).hypot((y - end_y + 42.0 * near) / (17.0 * near));
        colour = mix(
            colour,
            [40.0, 50.0, 66.0],
            (1.0 - disc).clamp(0.0, 0.05) * 6.4,
        );
    }

    // Its feet
    for side in [-1.0, 1.0] {
        let (leg, _) = beside(
            (x, y),
            (560.0 + side * 70.0, 450.0),
            (560.0 + side * 118.0, 590.0),
        );
        let (foot, _) = beside(
            (x, y),
            (560.0 + side * 70.0, 592.0),
            (560.0 + side * 170.0, 592.0),
        );
        colour = mix(colour, DARK, (7.0 - leg.min(foot)).clamp(0.0, 1.0));
    }

    // Its body, lighter above, an orange line around it
    let shell = ((x - body.0) / 168.0).abs().powi(3) + ((y - body.1) / 62.0).abs().powi(3);
    let inside = ((1.0 - shell) * 60.0).clamp(0.0, 1.0);
    let mut paint = mix(
        [246.0, 247.0, 249.0],
        [150.0, 160.0, 176.0],
        (y - 358.0) / 124.0,
    );
    paint = mix(
        paint,
        [234.0, 88.0, 12.0],
        (6.0 - (y - 436.0).abs()).clamp(0.0, 1.0),
    );
    colour = mix(colour, paint, inside);

    // Its camera, looking at us
    let eye = (x - 560.0).hypot(y - 508.0);
    colour = mix(colour, DARK, (44.0 - eye).clamp(0.0, 1.0));
    colour = mix(colour, [14.0, 116.0, 144.0], (27.0 - eye).clamp(0.0, 1.0));
    let glint = (x - 550.0).hypot(y - 498.0);

    mix(colour, [214.0, 244.0, 252.0], (8.0 - glint).clamp(0.0, 1.0))
}

fn scene_of(name: &str) -> Scene {
    match name {
        "coast" => Scene {
            sky: [
                [62.0, 52.0, 122.0],
                [222.0, 98.0, 128.0],
                [255.0, 196.0, 138.0],
            ],
            disc: Some((780.0, 400.0, 46.0, [255.0, 240.0, 206.0])),
            ridges: &[
                Ridge {
                    top: 452.0,
                    rise: 34.0,
                    wave: 1500.0,
                    broken: 0.3,
                    crest: [132.0, 70.0, 116.0],
                    foot: [168.0, 92.0, 122.0],
                },
                Ridge {
                    top: 474.0,
                    rise: 74.0,
                    wave: 2300.0,
                    broken: 0.45,
                    crest: [56.0, 34.0, 78.0],
                    foot: [84.0, 46.0, 88.0],
                },
            ],
            water: Some(480.0),
            extra: Extra::None,
        },
        "peaks" => Scene {
            sky: [
                [70.0, 98.0, 178.0],
                [168.0, 160.0, 208.0],
                [255.0, 206.0, 184.0],
            ],
            disc: None,
            ridges: &[
                Ridge {
                    top: 400.0,
                    rise: 190.0,
                    wave: 760.0,
                    broken: 0.85,
                    crest: [124.0, 120.0, 164.0],
                    foot: [176.0, 160.0, 190.0],
                },
                Ridge {
                    top: 520.0,
                    rise: 210.0,
                    wave: 610.0,
                    broken: 0.92,
                    crest: [84.0, 86.0, 132.0],
                    foot: [104.0, 108.0, 150.0],
                },
                Ridge {
                    top: 720.0,
                    rise: 60.0,
                    wave: 1100.0,
                    broken: 0.4,
                    crest: [34.0, 46.0, 84.0],
                    foot: [24.0, 34.0, 64.0],
                },
            ],
            water: None,
            extra: Extra::Snow,
        },
        // The turbines, and the sky the drone flies in
        _ => Scene {
            sky: [
                [58.0, 96.0, 168.0],
                [150.0, 172.0, 210.0],
                [255.0, 214.0, 178.0],
            ],
            disc: Some((1010.0, 452.0, 40.0, [255.0, 246.0, 220.0])),
            ridges: &[
                Ridge {
                    top: 520.0,
                    rise: 34.0,
                    wave: 1300.0,
                    broken: 0.2,
                    crest: [150.0, 160.0, 190.0],
                    foot: [178.0, 178.0, 196.0],
                },
                Ridge {
                    top: 578.0,
                    rise: 30.0,
                    wave: 900.0,
                    broken: 0.1,
                    crest: [96.0, 126.0, 138.0],
                    foot: [128.0, 148.0, 146.0],
                },
                Ridge {
                    top: 640.0,
                    rise: 46.0,
                    wave: 1500.0,
                    broken: 0.0,
                    crest: [64.0, 106.0, 84.0],
                    foot: [34.0, 70.0, 58.0],
                },
                Ridge {
                    top: 724.0,
                    rise: 34.0,
                    wave: 1100.0,
                    broken: 0.0,
                    crest: [30.0, 66.0, 50.0],
                    foot: [16.0, 40.0, 34.0],
                },
            ],
            water: None,
            extra: Extra::Turbines,
        },
    }
}

#[cfg(test)]
mod tests {
    use super::{PHOTOS, paint};

    // Looked at by hand: APPLIED_PHOTOS=<folder> writes them there
    #[test]
    fn paints_the_same_photo_every_time_and_each_its_own() {
        let painted: Vec<Vec<u8>> = PHOTOS.iter().map(|name| paint(name)).collect();
        assert_eq!(paint(PHOTOS[1]), painted[1]);

        for (index, one) in painted.iter().enumerate() {
            assert!(painted[index + 1..].iter().all(|other| other != one));

            if let Ok(folder) = std::env::var("APPLIED_PHOTOS") {
                std::fs::write(format!("{folder}/{}.png", PHOTOS[index]), one).expect("written");
            }
        }
    }
}
