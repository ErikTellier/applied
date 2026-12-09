// A preview image reduced to a palette, as apps/api's board.palette.ts reduced it: painted on the
// board's background, then its colours reduced to at most 256 (kept exactly when they are fewer,
// else fitted by k-means on a sample), so it is stored as an indexed PNG, a byte a pixel.

use std::collections::HashMap;

use applied_contracts::numbers::js_round;

/// PaletteImage
///
/// Usage:  an image of at most 256 colours: its palette (red, green, blue a colour) and a
/// colour's index a pixel, row after row.
#[derive(Clone, Debug, PartialEq)]
pub struct PaletteImage {
    pub palette: Vec<u8>,
    pub indices: Vec<u8>,
}

/// The colours a palette holds at most.
pub const MAX_COLORS: usize = 256;

const CHANNELS: usize = 4;
const RGB: usize = 3;
const SAMPLE_PIXELS: usize = 32_768;
const ITERATIONS: usize = 10;

/// to_palette_image
///
/// Args:    pixels: RGBA, not premultiplied; background: the colour under them (0xRRGGBB)
/// Returns: the image painted on the background, its colours reduced to at most 256; the same
/// input always gives the same output
pub fn to_palette_image(pixels: &[u8], background: u32) -> PaletteImage {
    let colors = on_background(pixels, background);

    exact_palette(&colors).unwrap_or_else(|| reduced_palette(&colors))
}

/// to_given_palette
///
/// Args:    pixels: RGBA; background: the colour under them; palette: the image's colours
/// Returns: the pixels as indices into that palette, a colour it lacks added while it holds fewer
/// than 256, the nearest standing for it once full; and the palette so grown
pub fn to_given_palette(pixels: &[u8], background: u32, palette: &[u8]) -> PaletteImage {
    let colors = on_background(pixels, background);
    let count = colors.len() / RGB;
    let mut indices = vec![0u8; count];
    let mut known: HashMap<u32, usize> = HashMap::new();
    let mut grown: Vec<u8> = palette.to_vec();

    for k in 0..palette.len() / RGB {
        known.entry(key(palette, k)).or_insert(k);
    }

    for (i, index) in indices.iter_mut().enumerate() {
        let color = key(&colors, i);
        let found = match known.get(&color) {
            Some(&found) => found,
            None => {
                let found = if grown.len() / RGB < MAX_COLORS {
                    grown.extend_from_slice(&[
                        (color >> 16) as u8,
                        (color >> 8) as u8,
                        color as u8,
                    ]);
                    grown.len() / RGB - 1
                } else {
                    let centres: Vec<f64> = grown.iter().map(|&v| f64::from(v)).collect();
                    nearest(&centres, &colors, i)
                };
                known.insert(color, found);
                found
            }
        };
        *index = found as u8;
    }

    PaletteImage {
        palette: grown,
        indices,
    }
}

// RGB pixels: each RGBA pixel blended over the background by its alpha
fn on_background(pixels: &[u8], background: u32) -> Vec<u8> {
    let under = [
        f64::from((background >> 16) & 0xff),
        f64::from((background >> 8) & 0xff),
        f64::from(background & 0xff),
    ];
    let count = pixels.len() / CHANNELS;
    let mut colors = vec![0u8; count * RGB];

    for i in 0..count {
        let alpha = f64::from(pixels[i * CHANNELS + RGB]) / 255.0;

        for c in 0..RGB {
            colors[i * RGB + c] =
                js_round(f64::from(pixels[i * CHANNELS + c]) * alpha + under[c] * (1.0 - alpha))
                    as u8;
        }
    }

    colors
}

fn key(colors: &[u8], i: usize) -> u32 {
    (u32::from(colors[i * RGB]) << 16)
        | (u32::from(colors[i * RGB + 1]) << 8)
        | u32::from(colors[i * RGB + 2])
}

// The image's own colours, when they are 256 or fewer, in the order they are met
fn exact_palette(colors: &[u8]) -> Option<PaletteImage> {
    let count = colors.len() / RGB;
    let mut index_of: HashMap<u32, u8> = HashMap::new();
    let mut palette = Vec::new();
    let mut indices = vec![0u8; count];

    for (i, index) in indices.iter_mut().enumerate() {
        let color = key(colors, i);
        *index = match index_of.get(&color) {
            Some(&found) => found,
            None => {
                if index_of.len() == MAX_COLORS {
                    return None;
                }

                let found = index_of.len() as u8;
                index_of.insert(color, found);
                palette.extend_from_slice(&[(color >> 16) as u8, (color >> 8) as u8, color as u8]);
                found
            }
        };
    }

    Some(PaletteImage { palette, indices })
}

// 256 colours fitted by k-means on a sample, every pixel then given the nearest
fn reduced_palette(colors: &[u8]) -> PaletteImage {
    let count = colors.len() / RGB;
    let every = (count / SAMPLE_PIXELS).max(1);
    let sample: Vec<usize> = (0..count.div_ceil(every)).map(|i| i * every).collect();
    let mut centres = vec![0f64; MAX_COLORS * RGB];

    for k in 0..MAX_COLORS {
        let pixel =
            sample[(((k as f64 + 0.5) * sample.len() as f64) / MAX_COLORS as f64).floor() as usize];

        for c in 0..RGB {
            centres[k * RGB + c] = f64::from(colors[pixel * RGB + c]);
        }
    }

    for _ in 0..ITERATIONS {
        let mut sums = vec![0f64; MAX_COLORS * (RGB + 1)];

        for &pixel in &sample {
            let k = nearest(&centres, colors, pixel);

            for c in 0..RGB {
                sums[k * (RGB + 1) + c] += f64::from(colors[pixel * RGB + c]);
            }

            sums[k * (RGB + 1) + RGB] += 1.0;
        }

        for k in 0..MAX_COLORS {
            let members = sums[k * (RGB + 1) + RGB];

            if members > 0.0 {
                for c in 0..RGB {
                    centres[k * RGB + c] = sums[k * (RGB + 1) + c] / members;
                }
            }
        }
    }

    let palette: Vec<u8> = centres.iter().map(|&value| js_round(value) as u8).collect();
    let rounded: Vec<f64> = palette.iter().map(|&v| f64::from(v)).collect();
    let mut known: HashMap<u32, u8> = HashMap::new();
    let indices = (0..count)
        .map(|i| {
            *known
                .entry(key(colors, i))
                .or_insert_with(|| nearest(&rounded, colors, i) as u8)
        })
        .collect();

    PaletteImage { palette, indices }
}

// The index of the centre nearest the pixel's colour, the first of equals
fn nearest(centres: &[f64], colors: &[u8], pixel: usize) -> usize {
    let red = f64::from(colors[pixel * RGB]);
    let green = f64::from(colors[pixel * RGB + 1]);
    let blue = f64::from(colors[pixel * RGB + 2]);
    let mut best = 0;
    let mut best_distance = f64::INFINITY;

    for k in 0..centres.len() / RGB {
        let dr = centres[k * RGB] - red;
        let dg = centres[k * RGB + 1] - green;
        let db = centres[k * RGB + 2] - blue;
        let distance = dr * dr + dg * dg + db * db;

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
    fn adds_a_colour_to_a_given_palette() {
        let image = to_given_palette(&[1, 2, 3, 255], 0, &[9, 9, 9]);
        assert_eq!(image.palette, vec![9, 9, 9, 1, 2, 3]);
        assert_eq!(image.indices, vec![1]);
    }
}
