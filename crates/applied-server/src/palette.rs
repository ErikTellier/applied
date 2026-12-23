// An image reduced to a palette, as apps/api's board.palette.ts reduced it: its colours reduced to
// at most 256 (kept exactly when they are fewer, else fitted by k-means on a sample), so it is
// stored as an indexed PNG, a byte a pixel. A thumbnail is painted on its background and opaque. The
// preview atlas is seen through where nothing lies (docs/specs/page-settings.md), so that the page's
// background shows under it: each of its colours is held as it looks on the board's own background,
// with its opacity. The looks on that background are kept first, the opacity rounded before any of
// them is lost: a page without a background of its own looks as when the atlas was opaque.

use std::collections::HashMap;

use applied_contracts::chunk::BOARD_BACKGROUND;
use applied_contracts::numbers::js_round;

/// PaletteImage
///
/// Usage:  an image of at most 256 colours: its palette (red, green, blue a colour, not
/// premultiplied), each colour's opacity (0 to 255; empty for an opaque image), and a colour's index
/// a pixel, row after row.
#[derive(Clone, Debug, PartialEq)]
pub struct PaletteImage {
    pub palette: Vec<u8>,
    pub alphas: Vec<u8>,
    pub indices: Vec<u8>,
}

impl PaletteImage {
    /// over
    ///
    /// Args:    background: the colour under the image (0xRRGGBB)
    /// Returns: its palette's colours as they look on it, red, green and blue a colour
    pub fn over(&self, background: u32) -> Vec<u8> {
        let count = self.palette.len() / RGB;
        let mut pixels = Vec::with_capacity(count * CHANNELS);

        for k in 0..count {
            pixels.extend_from_slice(&self.palette[k * RGB..(k + 1) * RGB]);
            pixels.push(self.alphas.get(k).copied().unwrap_or(255));
        }

        on_background(&pixels, background)
            .as_chunks::<CHANNELS>()
            .0
            .iter()
            .flat_map(|look| [look[0], look[1], look[2]])
            .collect()
    }
}

/// The colours a palette holds at most.
pub const MAX_COLORS: usize = 256;

const CHANNELS: usize = 4;
const RGB: usize = 3;
const SAMPLE_PIXELS: usize = 32_768;
const ITERATIONS: usize = 10;

// What a difference of opacity counts against one of a colour's look, squared: the looks on the
// board's own background come first
const ALPHA_WEIGHT: f64 = 0.0625;

// The steps a preview's opacities are rounded up to, in turn, until its colours fit a palette (one
// opacity a look when none does); and the step of those added to a palette by a patch, so that it
// fills slowly, a look held already with an opacity this near taken instead
const ALPHA_STEPS: [u8; 5] = [1, 5, 15, 17, 51];
const PATCH_ALPHA_STEP: u8 = 17;
const NEAR_ALPHA: u8 = 64;

// A preview's colour where nothing lies: the board's own background, wholly seen through
const CLEAR: [u8; CHANNELS] = [
    (BOARD_BACKGROUND >> 16) as u8,
    (BOARD_BACKGROUND >> 8) as u8,
    BOARD_BACKGROUND as u8,
    0,
];

/// to_palette_image
///
/// Args:    pixels: RGBA, not premultiplied; background: the colour under them (0xRRGGBB)
/// Returns: the image painted on the background, opaque, its colours reduced to at most 256; the
/// same input always gives the same output
pub fn to_palette_image(pixels: &[u8], background: u32) -> PaletteImage {
    let mut looks = on_background(pixels, background);

    for look in looks.as_chunks_mut::<CHANNELS>().0 {
        look[RGB] = 255;
    }

    let (palette, indices) =
        exact_palette(&looks, &[]).unwrap_or_else(|| reduced_palette(&looks, &[]));

    PaletteImage {
        palette: palette
            .as_chunks::<CHANNELS>()
            .0
            .iter()
            .flat_map(|look| [look[0], look[1], look[2]])
            .collect(),
        alphas: Vec::new(),
        indices,
    }
}

/// to_preview_image
///
/// Args:    pixels: RGBA, not premultiplied, transparent where nothing lies
/// Returns: the image seen through as they are, its colour 0 the transparent one, its colours
///          reduced to at most 256: their opacities rounded first, then one kept for each look on
///          the board's own background, the looks fitted only when they are still too many; the same input always gives the
///          same output
pub fn to_preview_image(pixels: &[u8]) -> PaletteImage {
    let looks = on_background(pixels, BOARD_BACKGROUND);
    let (palette, indices) = ALPHA_STEPS
        .iter()
        .find_map(|&step| {
            if step == 1 {
                exact_palette(&looks, &CLEAR)
            } else {
                exact_palette(&stepped(&looks, step), &CLEAR)
            }
        })
        .or_else(|| exact_palette(&one_alpha_a_look(&looks), &CLEAR))
        .unwrap_or_else(|| reduced_palette(&looks, &CLEAR));

    preview_image(&palette, indices)
}

/// to_given_palette
///
/// Args:    pixels: RGBA; given: a preview's palette and opacities (its indices not read)
/// Returns: the pixels as indices into that palette, a colour it lacks added while it holds fewer
/// than 256 (its opacity rounded), the nearest standing for it once full; and the palette so grown
pub fn to_given_palette(pixels: &[u8], given: &PaletteImage) -> PaletteImage {
    let looks = on_background(pixels, BOARD_BACKGROUND);
    let rounded = stepped(&looks, PATCH_ALPHA_STEP);
    let count = looks.len() / CHANNELS;
    let mut indices = vec![0u8; count];
    let mut known: HashMap<u32, usize> = HashMap::new();
    // The palette's colours as they look on the board's own background, its opacities after each
    let mut grown: Vec<u8> = Vec::with_capacity(MAX_COLORS * CHANNELS);
    let over = given.over(BOARD_BACKGROUND);

    for k in 0..over.len() / RGB {
        grown.extend_from_slice(&over[k * RGB..(k + 1) * RGB]);
        grown.push(given.alphas.get(k).copied().unwrap_or(255));
        known.entry(key(&grown, k)).or_insert(k);
    }

    let held = grown.len() / CHANNELS;

    for (i, index) in indices.iter_mut().enumerate() {
        let look = key(&looks, i);
        let found = match known.get(&look) {
            Some(&found) => found,
            None => {
                let colour = &looks[i * CHANNELS..(i + 1) * CHANNELS];
                let found = if grown.len() / CHANNELS == MAX_COLORS {
                    // Full: as a whole bake reduced to this palette gives it
                    let centres: Vec<f64> = grown.iter().map(|&v| f64::from(v)).collect();
                    nearest(&centres, &looks, i)
                } else if let Some(&found) = known.get(&key(&rounded, i)) {
                    found
                } else if let Some(found) = same_look(&grown, colour, NEAR_ALPHA) {
                    found
                } else {
                    grown.extend_from_slice(&rounded[i * CHANNELS..(i + 1) * CHANNELS]);
                    let added = grown.len() / CHANNELS - 1;
                    known.insert(key(&rounded, i), added);
                    added
                };
                known.insert(look, found);
                found
            }
        };
        *index = found as u8;
    }

    // The colours it held are kept as they were given: read back from their looks, they could move
    let added = preview_image(&grown[held * CHANNELS..], Vec::new());
    let mut palette = given.palette.clone();
    let mut alphas = given.alphas.clone();
    alphas.resize(held, 255);
    palette.extend_from_slice(&added.palette);
    alphas.extend_from_slice(&added.alphas);

    PaletteImage {
        palette,
        alphas,
        indices,
    }
}

// Looks on the board's own background, with their opacities, as the colours that give them, not
// premultiplied
fn preview_image(looks: &[u8], indices: Vec<u8>) -> PaletteImage {
    let mut palette = Vec::with_capacity(looks.len() / CHANNELS * RGB);
    let mut alphas = Vec::with_capacity(looks.len() / CHANNELS);

    for look in looks.as_chunks::<CHANNELS>().0 {
        let alpha = f64::from(look[RGB]) / 255.0;

        for c in 0..RGB {
            let under = f64::from(CLEAR[c]);
            let colour = if look[RGB] == 0 {
                under
            } else {
                under + (f64::from(look[c]) - under) / alpha
            };
            palette.push(js_round(colour.clamp(0.0, 255.0)) as u8);
        }

        alphas.push(look[RGB]);
    }

    PaletteImage {
        palette,
        alphas,
        indices,
    }
}

// The palette's colour of the same look whose opacity is the nearest, within `near` of it; never the
// transparent one for a colour that is not
fn same_look(palette: &[u8], colour: &[u8], near: u8) -> Option<usize> {
    palette
        .as_chunks::<CHANNELS>()
        .0
        .iter()
        .enumerate()
        .filter(|(_, held)| {
            held[..RGB] == colour[..RGB]
                && (held[RGB] == 0) == (colour[RGB] == 0)
                && held[RGB].abs_diff(colour[RGB]) <= near
        })
        .min_by_key(|(_, held)| held[RGB].abs_diff(colour[RGB]))
        .map(|(k, _)| k)
}

// Each look given the opacity most of its pixels have (the higher of equals), the transparent
// pixels left so
fn one_alpha_a_look(looks: &[u8]) -> Vec<u8> {
    let mut counts: HashMap<[u8; CHANNELS], usize> = HashMap::new();

    for look in looks
        .as_chunks::<CHANNELS>()
        .0
        .iter()
        .filter(|look| look[RGB] > 0)
    {
        *counts
            .entry([look[0], look[1], look[2], look[RGB]])
            .or_default() += 1;
    }

    let mut most: HashMap<[u8; RGB], (usize, u8)> = HashMap::new();

    for (look, count) in counts {
        let held = most.entry([look[0], look[1], look[2]]).or_default();
        *held = (*held).max((count, look[RGB]));
    }

    let mut alike = looks.to_vec();

    for look in alike.as_chunks_mut::<CHANNELS>().0 {
        if look[RGB] > 0 {
            look[RGB] = most[&[look[0], look[1], look[2]]].1;
        }
    }

    alike
}

// Opacities rounded up to a step (a divisor of 255), the looks kept: a colour seen through less
// that gives the same look lies nearer the background, so there always is one
fn stepped(looks: &[u8], step: u8) -> Vec<u8> {
    let mut rounded = looks.to_vec();

    for look in rounded.as_chunks_mut::<CHANNELS>().0 {
        look[RGB] = look[RGB].div_ceil(step) * step;
    }

    rounded
}

// Pixels as they look on a background: each RGBA pixel blended over it by its alpha, the alpha kept
// after it; a pixel wholly seen through is the background itself
fn on_background(pixels: &[u8], background: u32) -> Vec<u8> {
    let under = [
        f64::from((background >> 16) & 0xff),
        f64::from((background >> 8) & 0xff),
        f64::from(background & 0xff),
    ];
    let count = pixels.len() / CHANNELS;
    let mut looks = vec![0u8; count * CHANNELS];

    for i in 0..count {
        let alpha = f64::from(pixels[i * CHANNELS + RGB]) / 255.0;

        for c in 0..RGB {
            looks[i * CHANNELS + c] =
                js_round(f64::from(pixels[i * CHANNELS + c]) * alpha + under[c] * (1.0 - alpha))
                    as u8;
        }

        looks[i * CHANNELS + RGB] = pixels[i * CHANNELS + RGB];
    }

    looks
}

fn key(looks: &[u8], i: usize) -> u32 {
    let at = i * CHANNELS;
    u32::from_be_bytes([looks[at], looks[at + 1], looks[at + 2], looks[at + 3]])
}

// The image's own colours after the first ones given, when they are 256 or fewer, in the order they
// are met: the palette and a colour's index a pixel
fn exact_palette(looks: &[u8], first: &[u8]) -> Option<(Vec<u8>, Vec<u8>)> {
    let count = looks.len() / CHANNELS;
    let mut index_of: HashMap<u32, u8> = HashMap::new();
    let mut palette = first.to_vec();
    let mut indices = vec![0u8; count];

    for k in 0..first.len() / CHANNELS {
        index_of.insert(key(first, k), k as u8);
    }

    for (i, index) in indices.iter_mut().enumerate() {
        let look = key(looks, i);
        *index = match index_of.get(&look) {
            Some(&found) => found,
            None => {
                if index_of.len() == MAX_COLORS {
                    return None;
                }

                let found = index_of.len() as u8;
                index_of.insert(look, found);
                palette.extend_from_slice(&looks[i * CHANNELS..(i + 1) * CHANNELS]);
                found
            }
        };
    }

    Some((palette, indices))
}

// The first colours given, then the others fitted by k-means on a sample of the pixels that are not
// among them; every pixel then given the nearest
fn reduced_palette(looks: &[u8], first: &[u8]) -> (Vec<u8>, Vec<u8>) {
    let count = looks.len() / CHANNELS;
    let held = first.len() / CHANNELS;
    let given: Vec<u32> = (0..held).map(|k| key(first, k)).collect();
    // At a fixed stride over the whole image, so that a brick changed moves no other pixel sampled
    // and a preview patched keeps the palette a whole bake would give; every pixel of an image with
    // next to nothing on it
    let sampled = |every: usize| -> Vec<usize> {
        (0..count)
            .step_by(every)
            .filter(|&i| !given.contains(&key(looks, i)))
            .collect()
    };
    let mut sample = sampled((count / SAMPLE_PIXELS).max(1));

    if sample.len() < 4 * MAX_COLORS {
        sample = sampled(1);
    }

    let fitted = MAX_COLORS - held;
    let mut centres = vec![0f64; fitted * CHANNELS];

    for k in 0..fitted {
        let pixel =
            sample[(((k as f64 + 0.5) * sample.len() as f64) / fitted as f64).floor() as usize];

        for c in 0..CHANNELS {
            centres[k * CHANNELS + c] = f64::from(looks[pixel * CHANNELS + c]);
        }
    }

    // Each look once, by a pixel that has it, with how many of the sample do: a picture is mostly its
    // background and a few inks, a look in ten or twenty pixels, and the search of the nearest centre is
    // nearly all the time taken. The sums are of whole numbers, so they are the same to the last bit
    let mut met: HashMap<u32, usize> = HashMap::new();
    let mut alike: Vec<(usize, f64)> = Vec::new();

    for &pixel in &sample {
        let at = *met.entry(key(looks, pixel)).or_insert(alike.len());

        match alike.get_mut(at) {
            Some((_, times)) => *times += 1.0,
            None => alike.push((pixel, 1.0)),
        }
    }

    for _ in 0..ITERATIONS {
        let mut sums = vec![0f64; fitted * (CHANNELS + 1)];

        for &(pixel, times) in &alike {
            let k = nearest(&centres, looks, pixel);

            for c in 0..CHANNELS {
                sums[k * (CHANNELS + 1) + c] += f64::from(looks[pixel * CHANNELS + c]) * times;
            }

            sums[k * (CHANNELS + 1) + CHANNELS] += times;
        }

        for k in 0..fitted {
            let members = sums[k * (CHANNELS + 1) + CHANNELS];

            if members > 0.0 {
                for c in 0..CHANNELS {
                    centres[k * CHANNELS + c] = sums[k * (CHANNELS + 1) + c] / members;
                }
            }
        }
    }

    let mut palette = first.to_vec();
    palette.extend(centres.iter().map(|&value| js_round(value) as u8));

    // A look fitted is kept as it is: its opacity raised to the least a colour gives it with
    for look in palette.as_chunks_mut::<CHANNELS>().0 {
        let least = (0..RGB)
            .map(|c| {
                let (value, under) = (f64::from(look[c]), f64::from(CLEAR[c]));
                if value < under {
                    (under - value) / under
                } else {
                    (value - under) / (255.0 - under)
                }
            })
            .fold(0.0, f64::max);
        look[RGB] = look[RGB].max((least * 255.0).ceil() as u8);
    }

    let rounded: Vec<f64> = palette.iter().map(|&v| f64::from(v)).collect();
    let mut known: HashMap<u32, u8> = HashMap::new();
    let indices = (0..count)
        .map(|i| {
            *known
                .entry(key(looks, i))
                .or_insert_with(|| nearest(&rounded, looks, i) as u8)
        })
        .collect();

    (palette, indices)
}

// The index of the centre nearest the pixel's look and opacity, the first of equals
fn nearest(centres: &[f64], looks: &[u8], pixel: usize) -> usize {
    let at = pixel * CHANNELS;
    let red = f64::from(looks[at]);
    let green = f64::from(looks[at + 1]);
    let blue = f64::from(looks[at + 2]);
    let alpha = f64::from(looks[at + 3]);
    let mut best = 0;
    let mut best_distance = f64::INFINITY;

    for (k, centre) in centres.as_chunks::<CHANNELS>().0.iter().enumerate() {
        let dr = centre[0] - red;
        let dg = centre[1] - green;
        let db = centre[2] - blue;
        let da = centre[3] - alpha;
        let distance = dr * dr + dg * dg + db * db + da * da * ALPHA_WEIGHT;

        if distance < best_distance {
            best_distance = distance;
            best = k;
        }
    }

    best
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_few_colours_exactly_and_reduces_many() {
        let pixels = [255, 0, 0, 255, 0, 0, 0, 0, 255, 0, 0, 255];
        let image = to_palette_image(&pixels, 0x102030);
        assert_eq!(image.palette, vec![255, 0, 0, 0x10, 0x20, 0x30]);
        assert_eq!(image.indices, vec![0, 1, 0]);

        let many: Vec<u8> = (0..1000u32)
            .flat_map(|i| {
                [
                    (i % 256) as u8,
                    (i / 4 % 256) as u8,
                    (i * 7 % 256) as u8,
                    255,
                ]
            })
            .collect();
        let reduced = to_palette_image(&many, 0);
        assert_eq!(reduced.palette.len(), 256 * 3);
        assert_eq!(reduced.indices.len(), 1000);
    }

    #[test]
    fn a_picture_of_few_looks_costs_less_than_one_of_many() {
        // As many pixels each, one mostly background with 600 looks, one with a look a pixel
        let picture = |looks: u32| -> Vec<u8> {
            (0..60_000u32)
                .flat_map(|i| {
                    let look = i % looks * 251;
                    [look as u8, (look >> 8) as u8, (look >> 16) as u8, 255]
                })
                .collect()
        };
        let quickest = |pixels: &[u8]| {
            (0..3)
                .map(|_| {
                    let began = std::time::Instant::now();
                    assert_eq!(to_palette_image(pixels, 0).palette.len(), 256 * 3);
                    began.elapsed()
                })
                .min()
                .unwrap()
        };
        let (few, many) = (quickest(&picture(600)), quickest(&picture(60_000)));
        assert!(few * 4 < many, "{few:?} for few looks, {many:?} for many");
    }

    #[test]
    fn adds_a_colour_to_a_given_palette() {
        let given = to_preview_image(&[9, 9, 9, 255]);
        let image = to_given_palette(&[1, 2, 3, 255, 0, 0, 0, 0], &given);
        assert_eq!(image.palette, vec![0xf8, 0xf9, 0xfa, 9, 9, 9, 1, 2, 3]);
        assert_eq!(image.alphas, vec![0, 255, 255]);
        assert_eq!(image.indices, vec![2, 0]);
    }

    #[test]
    fn keeps_a_preview_seen_through_and_its_look_on_the_boards_background() {
        // Two colours at every opacity: more looks than a palette holds
        let pixels: Vec<u8> = [[0x25, 0x63, 0xeb], [0x0f, 0x17, 0x2a]]
            .iter()
            .flat_map(|&[r, g, b]| (0..=255u8).flat_map(move |alpha| [r, g, b, alpha]))
            .collect();
        let image = to_preview_image(&pixels);
        assert!(image.palette.len() <= 256 * 3);
        assert_eq!(&image.palette[0..3], &[0xf8, 0xf9, 0xfa]);
        assert_eq!((image.alphas[0], image.indices[0]), (0, 0));
        let looks = image.over(BOARD_BACKGROUND);
        let wanted = on_background(&pixels, BOARD_BACKGROUND);
        let dark = image.over(0x0f172a);
        let wanted_dark = on_background(&pixels, 0x0f172a);

        for (i, &index) in image.indices.iter().enumerate() {
            for c in 0..3 {
                let at = usize::from(index) * 3 + c;
                // Fitted: a few levels on the board's own background, more on a dark one
                assert!(looks[at].abs_diff(wanted[i * 4 + c]) <= 4, "pixel {i}");
                assert!(dark[at].abs_diff(wanted_dark[i * 4 + c]) <= 24, "pixel {i}");
            }
        }

        // Few colours: each look is kept exactly, whatever its opacity
        let few = to_preview_image(&pixels[..4 * 250]);
        let looks = few.over(BOARD_BACKGROUND);

        for (i, &index) in few.indices.iter().enumerate() {
            let at = usize::from(index) * 3;
            assert_eq!(looks[at..at + 3], wanted[i * 4..i * 4 + 3], "pixel {i}");
        }
    }
}
