// The PNG of the preview atlas, as apps/api's board.png.ts wrote it: 8-bit indexed colour, not
// interlaced, rows unfiltered, compressed by zlib; and the reader of those files alone, for the
// atlas painted again tile by tile.

use std::io::{Read, Write};

use flate2::Compression;
use flate2::read::ZlibDecoder;
use flate2::write::ZlibEncoder;

use crate::db::DbError;
use crate::palette::PaletteImage;

const SIGNATURE: [u8; 8] = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const COLOR_TYPE_INDEXED: u8 = 3;

/// The smallest output: the seed encodes the atlas once.
pub const SMALLEST: u32 = 9;

/// Nearly as small, many times faster: the atlas encoded again at each bake of the preview.
pub const FAST: u32 = 3;

/// encode_png
///
/// Args:    image: its palette and a byte a pixel; width, height; level: zlib's
/// Returns: the PNG file; an error when the sizes do not agree
pub fn encode_png(
    image: &PaletteImage,
    width: usize,
    height: usize,
    level: u32,
) -> Result<Vec<u8>, DbError> {
    let colors = image.palette.len() / 3;

    if image.indices.len() != width * height
        || !image.palette.len().is_multiple_of(3)
        || colors == 0
        || colors > 256
        || image.alphas.len() > colors
    {
        return Err(format!(
            "encode_png: {} pixels and {} palette bytes for {width}×{height}",
            image.indices.len(),
            image.palette.len()
        )
        .into());
    }

    let mut header = Vec::with_capacity(13);
    header.extend_from_slice(&(width as u32).to_be_bytes());
    header.extend_from_slice(&(height as u32).to_be_bytes());
    header.extend_from_slice(&[8, COLOR_TYPE_INDEXED, 0, 0, 0]);
    let mut rows = Vec::with_capacity((width + 1) * height);

    for row in image.indices.chunks_exact(width.max(1)).take(height) {
        rows.push(0);
        rows.extend_from_slice(row);
    }

    let mut encoder = ZlibEncoder::new(Vec::new(), Compression::new(level));
    encoder.write_all(&rows)?;
    let data = encoder.finish()?;
    let mut png = SIGNATURE.to_vec();
    chunk(&mut png, b"IHDR", &header);
    chunk(&mut png, b"PLTE", &image.palette);

    if !image.alphas.is_empty() {
        chunk(&mut png, b"tRNS", &image.alphas);
    }

    chunk(&mut png, b"IDAT", &data);
    chunk(&mut png, b"IEND", &[]);

    Ok(png)
}

/// decode_png
///
/// Args:    png: a file encode_png wrote
/// Returns: its image, width and height; an error for any other PNG
pub fn decode_png(png: &[u8]) -> Result<(PaletteImage, usize, usize), DbError> {
    if png.get(0..8) != Some(&SIGNATURE[..]) {
        return Err("decode_png: not a PNG".into());
    }

    let mut header: Option<&[u8]> = None;
    let mut palette: Option<&[u8]> = None;
    // The colours' opacities, none for an opaque image
    let mut alphas: &[u8] = &[];
    let mut data = Vec::new();
    let mut at = 8;

    while at + 8 <= png.len() {
        let length = u32::from_be_bytes(png[at..at + 4].try_into()?) as usize;
        let kind = &png[at + 4..at + 8];
        let body = png
            .get(at + 8..at + 8 + length)
            .ok_or("decode_png: a chunk cut short")?;

        match kind {
            b"IHDR" => header = Some(body),
            b"PLTE" => palette = Some(body),
            b"tRNS" => alphas = body,
            b"IDAT" => data.extend_from_slice(body),
            _ => {}
        }

        at += 12 + length;
    }

    let (Some(header), Some(palette)) = (header, palette) else {
        return Err("decode_png: no header or palette".into());
    };

    if header.len() != 13 || header[8] != 8 || header[9] != COLOR_TYPE_INDEXED || header[12] != 0 {
        return Err("decode_png: not an 8-bit indexed PNG, not interlaced".into());
    }

    let width = u32::from_be_bytes(header[0..4].try_into()?) as usize;
    let height = u32::from_be_bytes(header[4..8].try_into()?) as usize;
    let mut rows = Vec::with_capacity((width + 1) * height);
    ZlibDecoder::new(&data[..]).read_to_end(&mut rows)?;

    if rows.len() != (width + 1) * height {
        return Err("decode_png: the pixels do not fill the image".into());
    }

    let mut indices = Vec::with_capacity(width * height);

    for (row, line) in rows.chunks_exact(width + 1).enumerate() {
        if line[0] != 0 {
            return Err(format!("decode_png: row {row} is filtered").into());
        }

        indices.extend_from_slice(&line[1..]);
    }

    Ok((
        PaletteImage {
            palette: palette.to_vec(),
            alphas: alphas.to_vec(),
            indices,
        },
        width,
        height,
    ))
}

// A chunk: its data's length, its type, its data, the CRC of type and data
fn chunk(png: &mut Vec<u8>, kind: &[u8; 4], data: &[u8]) {
    png.extend_from_slice(&(data.len() as u32).to_be_bytes());
    let mut crc = crc32fast::Hasher::new();
    crc.update(kind);
    crc.update(data);
    png.extend_from_slice(kind);
    png.extend_from_slice(data);
    png.extend_from_slice(&crc.finalize().to_be_bytes());
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn writes_and_reads_an_indexed_png() {
        let image = PaletteImage {
            palette: vec![1, 2, 3, 4, 5, 6],
            alphas: Vec::new(),
            indices: vec![0, 1, 1, 0, 1, 0],
        };
        let png = encode_png(&image, 3, 2, SMALLEST).unwrap();
        assert_eq!(&png[0..8], &SIGNATURE);
        assert_eq!(decode_png(&png).unwrap(), (image.clone(), 3, 2));

        // Seen through: the opacities written and read back
        let clear = PaletteImage {
            alphas: vec![0, 128],
            ..image
        };
        let png = encode_png(&clear, 3, 2, SMALLEST).unwrap();
        assert_eq!(decode_png(&png).unwrap(), (clear, 3, 2));
    }
}
