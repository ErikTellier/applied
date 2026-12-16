// The photos of the gallery's visual proofs of concept (gallery.rs): landscapes painted by the code, from
// the sky to the nearest ridge, so the gallery needs no file nor anyone's picture. The same bytes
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
    Ripples,
    Trees,
    Aurora,
    Snow,
}

/// The photos' names, as the gallery's calls give them between braces.
pub const PHOTOS: [&str; 6] = ["dunes", "fjord", "coast", "forest", "aurora", "peaks"];

/// photo
///
/// Args:    name: one of PHOTOS
/// Returns: the landscape, a PNG's bytes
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
        let colour = colour_at(&scene, f64::from(column), f64::from(row));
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

    if scene.extra == Extra::Aurora {
        colour = aurora(colour, x, y);
    }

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
        let mut top = ridge.top - ridge.rise * relief(x, ridge);
        let nearest = index + 2 >= scene.ridges.len();

        if scene.extra == Extra::Trees {
            top -= tree(x, 9.0 + 9.0 * index as f64, index as f64);
        }

        let covered = (y - top + 0.5).clamp(0.0, 1.0);

        if covered <= 0.0 {
            continue;
        }

        let depth = y - top;
        let mut ground = mix(ridge.crest, ridge.foot, depth / (ridge.rise * 1.6 + 60.0));

        if scene.extra == Extra::Ripples && nearest {
            let ripple = (depth / 8.0 + (x / 60.0).sin() * 2.0).sin() * 0.5 + 0.5;
            ground = mix(ground, [255.0, 196.0, 140.0], ripple * 0.22);
        }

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

// How far a line of firs rises over its hill at a column
fn tree(x: f64, width: f64, line: f64) -> f64 {
    let place = x / width + line * 0.5;
    let tall = 0.45 + 0.55 * noise(place.floor(), line);
    (1.0 - 2.0 * (place - place.floor() - 0.5).abs()) * width * 3.1 * tall
}

// Curtains of light over a night sky with its stars
fn aurora(sky: Colour, x: f64, y: f64) -> Colour {
    let mut colour = sky;
    let (column, row) = ((x / 3.0).floor(), (y / 3.0).floor());

    if noise(column, row) > 0.9975 {
        colour = mix(
            colour,
            [255.0, 255.0, 255.0],
            0.3 + 0.6 * noise(row, column),
        );
    }

    for (middle, sway, light) in [
        (300.0, 60.0, [64.0, 240.0, 170.0]),
        (210.0, 80.0, [96.0, 190.0, 255.0]),
        (380.0, 44.0, [190.0, 110.0, 250.0]),
    ] {
        let foot = middle + sway * ((x / 260.0 + middle).sin() + 0.5 * (x / 97.0 + middle).sin());
        let above = foot - y;
        let glow = if above > 0.0 {
            (-above / 130.0).exp()
        } else {
            (above / 14.0).exp()
        };
        let rays = 0.62 + 0.38 * (x / 9.0 + 3.0 * (x / 61.0).sin()).sin();
        colour = mix(colour, light, glow * rays * 0.62);
    }

    colour
}

fn scene_of(name: &str) -> Scene {
    match name {
        "fjord" => Scene {
            sky: [
                [58.0, 112.0, 168.0],
                [128.0, 178.0, 208.0],
                [236.0, 226.0, 206.0],
            ],
            disc: None,
            ridges: &[
                Ridge {
                    top: 330.0,
                    rise: 120.0,
                    wave: 620.0,
                    broken: 0.7,
                    crest: [142.0, 172.0, 196.0],
                    foot: [186.0, 204.0, 212.0],
                },
                Ridge {
                    top: 392.0,
                    rise: 150.0,
                    wave: 470.0,
                    broken: 0.85,
                    crest: [74.0, 112.0, 140.0],
                    foot: [120.0, 154.0, 168.0],
                },
                Ridge {
                    top: 478.0,
                    rise: 110.0,
                    wave: 820.0,
                    broken: 0.75,
                    crest: [28.0, 66.0, 78.0],
                    foot: [44.0, 92.0, 92.0],
                },
            ],
            water: Some(520.0),
            extra: Extra::None,
        },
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
        "forest" => Scene {
            sky: [
                [176.0, 204.0, 200.0],
                [214.0, 226.0, 214.0],
                [246.0, 238.0, 214.0],
            ],
            disc: Some((330.0, 190.0, 40.0, [255.0, 252.0, 236.0])),
            ridges: &[
                Ridge {
                    top: 330.0,
                    rise: 70.0,
                    wave: 900.0,
                    broken: 0.2,
                    crest: [146.0, 180.0, 172.0],
                    foot: [206.0, 220.0, 206.0],
                },
                Ridge {
                    top: 440.0,
                    rise: 70.0,
                    wave: 700.0,
                    broken: 0.2,
                    crest: [92.0, 138.0, 128.0],
                    foot: [172.0, 200.0, 184.0],
                },
                Ridge {
                    top: 560.0,
                    rise: 64.0,
                    wave: 820.0,
                    broken: 0.2,
                    crest: [44.0, 92.0, 84.0],
                    foot: [116.0, 156.0, 138.0],
                },
                Ridge {
                    top: 700.0,
                    rise: 50.0,
                    wave: 960.0,
                    broken: 0.2,
                    crest: [14.0, 48.0, 46.0],
                    foot: [26.0, 66.0, 58.0],
                },
            ],
            water: None,
            extra: Extra::Trees,
        },
        "aurora" => Scene {
            sky: [[8.0, 14.0, 44.0], [14.0, 34.0, 74.0], [30.0, 74.0, 104.0]],
            disc: None,
            ridges: &[
                Ridge {
                    top: 506.0,
                    rise: 80.0,
                    wave: 560.0,
                    broken: 0.8,
                    crest: [58.0, 92.0, 124.0],
                    foot: [40.0, 72.0, 104.0],
                },
                Ridge {
                    top: 556.0,
                    rise: 50.0,
                    wave: 900.0,
                    broken: 0.7,
                    crest: [12.0, 26.0, 48.0],
                    foot: [16.0, 34.0, 58.0],
                },
            ],
            water: Some(580.0),
            extra: Extra::Aurora,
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
        _ => Scene {
            sky: [
                [66.0, 88.0, 164.0],
                [196.0, 136.0, 160.0],
                [255.0, 192.0, 140.0],
            ],
            disc: Some((860.0, 250.0, 58.0, [255.0, 244.0, 214.0])),
            ridges: &[
                Ridge {
                    top: 450.0,
                    rise: 34.0,
                    wave: 1250.0,
                    broken: 0.0,
                    crest: [226.0, 138.0, 104.0],
                    foot: [206.0, 112.0, 92.0],
                },
                Ridge {
                    top: 530.0,
                    rise: 52.0,
                    wave: 1500.0,
                    broken: 0.0,
                    crest: [204.0, 104.0, 76.0],
                    foot: [150.0, 70.0, 70.0],
                },
                Ridge {
                    top: 640.0,
                    rise: 64.0,
                    wave: 1900.0,
                    broken: 0.0,
                    crest: [150.0, 70.0, 66.0],
                    foot: [78.0, 36.0, 58.0],
                },
            ],
            water: None,
            extra: Extra::Ripples,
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
