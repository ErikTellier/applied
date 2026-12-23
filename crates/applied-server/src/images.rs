// The pictures the board shows (docs/specs/images.md): a file pasted or dropped on the page is
// sent to POST /v1/images, decoded here (PNG, JPEG, WebP, GIF's first frame, SVG drawn at 2 048
// pixels), kept once by the SHA-256 of its bytes with its size and average colour, and made into
// its levels: the picture 64, 256, 1 024 and 2 048 pixels on its long side, those under its own
// size, then the picture itself at 2 048 at most. The page loads the level its zoom needs from
// GET /v1/images/{hash}/{level}, immutable since the hash names the content.

use std::io::Cursor;
use std::sync::Arc;

use applied_contracts::brick::is_image_hash;
use axum::body::Bytes;
use axum::extract::{Path as UrlPath, State};
use axum::http::{HeaderMap, HeaderValue, StatusCode, header};
use axum::response::{IntoResponse, Response};
use image::{DynamicImage, ImageFormat, RgbaImage};
use rusqlite::{Connection, OptionalExtension, params};
use serde_json::json;
use sha2::{Digest, Sha256};

use crate::db::DbError;
use crate::http::{Answer, App, HttpError, blocking, json_response};
use crate::trace::{reading, spawn_working, writing};

/// The largest picture a page may send, in bytes (docs/specs/images.md).
pub const MAX_IMAGE_BYTES: usize = 20 * 1024 * 1024;

/// The long side of each level, in pixels; the last level is the picture itself, at most the
/// largest of them.
pub const LEVEL_SIDES: [u32; 4] = [64, 256, 1024, 2048];

/// The long side an SVG is drawn at: its largest sharp size.
const SVG_SIDE: f32 = 2048.0;

/// The quality of a level kept as JPEG (a picture without transparency).
const JPEG_QUALITY: u8 = 85;

const IMMUTABLE: &str = "public, max-age=31536000, immutable";

/// level_count
///
/// Args:    width, height: a picture's size in pixels
/// Returns: how many levels it has: one a side of LEVEL_SIDES under its long side, then the
///          picture itself, four at most
pub fn level_count(width: u32, height: u32) -> usize {
    let long = width.max(height);

    (LEVEL_SIDES.iter().filter(|&&side| side < long).count() + 1).min(LEVEL_SIDES.len())
}

/// Picture
///
/// Usage:  a picture decoded and made into its levels, ready to be kept.
pub struct Picture {
    pub hash: String,
    pub mime: String,
    pub width: u32,
    pub height: u32,
    pub average: u32,
    /// Each level's type and bytes, from the smallest.
    pub levels: Vec<(&'static str, Vec<u8>)>,
}

/// decode_picture
///
/// Args:    bytes: a file as sent; mime: the type the page gave it
/// Returns: the picture, its hash, size, average colour and levels; an error saying why a file
///          is not one ("Only images can be added")
pub fn decode_picture(bytes: &[u8], mime: &str) -> Result<Picture, String> {
    let hash = Sha256::digest(bytes)
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect::<String>();
    let (pixels, mime) = match image::guess_format(bytes) {
        Ok(
            format @ (ImageFormat::Png | ImageFormat::Jpeg | ImageFormat::WebP | ImageFormat::Gif),
        ) => (
            image::load_from_memory_with_format(bytes, format)
                .map_err(|error| format!("This image cannot be read: {error}."))?
                .to_rgba8(),
            format.to_mime_type().to_owned(),
        ),
        _ if mime == "image/svg+xml" || looks_like_svg(bytes) => {
            (svg_pixels(bytes)?, "image/svg+xml".to_owned())
        }
        _ => return Err("Only images can be added.".into()),
    };
    let (width, height) = pixels.dimensions();

    if width == 0 || height == 0 {
        return Err("This image is empty.".into());
    }

    let transparent = pixels.pixels().any(|pixel| pixel[3] < 255);
    let count = level_count(width, height);
    let long = width.max(height);
    let mut levels = Vec::with_capacity(count);

    for (level, &below) in LEVEL_SIDES.iter().enumerate().take(count) {
        let side = if level + 1 < count {
            below
        } else {
            long.min(LEVEL_SIDES[LEVEL_SIDES.len() - 1])
        };
        let sized = if side == long {
            pixels.clone()
        } else {
            let scale = f64::from(side) / f64::from(long);
            let w = ((f64::from(width) * scale).round() as u32).max(1);
            let h = ((f64::from(height) * scale).round() as u32).max(1);
            image::imageops::thumbnail(&pixels, w, h)
        };
        levels.push(encode_level(sized, transparent)?);
    }

    Ok(Picture {
        hash,
        mime,
        width,
        height,
        average: average_of(&pixels),
        levels,
    })
}

// Whether a file's first bytes read as an SVG document
fn looks_like_svg(bytes: &[u8]) -> bool {
    let head = String::from_utf8_lossy(&bytes[..bytes.len().min(1024)]).to_ascii_lowercase();
    head.contains("<svg")
}

// An SVG drawn into pixels at SVG_SIDE on its long side; its links to other files are not
// followed, so a document sent never reads the server's files
fn svg_pixels(bytes: &[u8]) -> Result<RgbaImage, String> {
    let resolvers = resvg::usvg::Resolvers {
        image_href: resvg::usvg::ImageHrefResolver {
            resolve_data: resvg::usvg::ImageHrefResolver::default_data_resolver(),
            resolve_string: Box::new(|_, _, _| None),
        },
    };
    let tree = resvg::usvg::Tree::from_data(bytes, &resvg::usvg::Options::default(), &resolvers)
        .map_err(|error| format!("This SVG cannot be read: {error}."))?;
    let size = tree.size();
    let scale = SVG_SIDE / size.width().max(size.height());
    let width = (size.width() * scale).round().max(1.0) as u32;
    let height = (size.height() * scale).round().max(1.0) as u32;
    let mut pixmap = resvg::tiny_skia::Pixmap::new(width, height)
        .ok_or_else(|| "This SVG has no size.".to_owned())?;
    resvg::render(
        &tree,
        resvg::tiny_skia::Transform::from_scale(scale, scale),
        &mut pixmap.as_mut(),
    );
    let mut pixels = RgbaImage::new(width, height);

    for (pixel, drawn) in pixels.pixels_mut().zip(pixmap.pixels()) {
        let color = drawn.demultiply();
        *pixel = image::Rgba([color.red(), color.green(), color.blue(), color.alpha()]);
    }

    Ok(pixels)
}

// A level's bytes: PNG for a picture with transparency, else JPEG
fn encode_level(pixels: RgbaImage, transparent: bool) -> Result<(&'static str, Vec<u8>), String> {
    let mut bytes = Vec::new();

    if transparent {
        DynamicImage::ImageRgba8(pixels)
            .write_to(&mut Cursor::new(&mut bytes), ImageFormat::Png)
            .map_err(|error| error.to_string())?;
        Ok(("image/png", bytes))
    } else {
        let rgb = DynamicImage::ImageRgba8(pixels).to_rgb8();
        image::codecs::jpeg::JpegEncoder::new_with_quality(&mut bytes, JPEG_QUALITY)
            .encode_image(&rgb)
            .map_err(|error| error.to_string())?;
        Ok(("image/jpeg", bytes))
    }
}

// The picture's average colour, 0xRRGGBB, each pixel weighed by its opacity, over a small copy;
// white for a picture wholly transparent
fn average_of(pixels: &RgbaImage) -> u32 {
    let (width, height) = pixels.dimensions();
    let small = image::imageops::thumbnail(pixels, width.min(32), height.min(32));
    let mut sums = [0u64; 3];
    let mut weight = 0u64;

    for pixel in small.pixels() {
        let alpha = u64::from(pixel[3]);
        weight += alpha;

        for (sum, &channel) in sums.iter_mut().zip(&pixel.0[..3]) {
            *sum += u64::from(channel) * alpha;
        }
    }

    if weight == 0 {
        return 0xff_ffff;
    }

    let [r, g, b] = sums.map(|sum| ((sum + weight / 2) / weight) as u32);
    (r << 16) | (g << 8) | b
}

/// keep_picture
///
/// Args:    connection: the writer; picture: decoded; original: the file sent; name: its name
/// Returns: nothing; the picture and its levels kept, once whatever the times it is sent
pub fn keep_picture(
    connection: &Connection,
    picture: &Picture,
    original: &[u8],
    name: &str,
) -> Result<(), DbError> {
    let transaction = connection.unchecked_transaction()?;
    let added = transaction.execute(
        "INSERT OR IGNORE INTO image (hash, mime, width, height, average, original, name)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        params![
            picture.hash,
            picture.mime,
            picture.width,
            picture.height,
            picture.average,
            original,
            name,
        ],
    )?;

    if added > 0 {
        for (level, (mime, bytes)) in picture.levels.iter().enumerate() {
            transaction.execute(
                "INSERT INTO image_level (hash, level, mime, bytes) VALUES (?1, ?2, ?3, ?4)",
                params![picture.hash, level as i64, mime, bytes],
            )?;
        }
    }

    transaction.commit()?;
    Ok(())
}

// A picture already kept: its size and average colour
fn known(connection: &Connection, hash: &str) -> Result<Option<(u32, u32, u32)>, DbError> {
    Ok(connection
        .query_row(
            "SELECT width, height, average FROM image WHERE hash = ?1",
            [hash],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
        )
        .optional()?)
}

// The name the page sent, percent-encoded (encodeURIComponent), in the X-Image-Name header
fn name_of(headers: &HeaderMap) -> String {
    let raw = headers
        .get("x-image-name")
        .and_then(|value| value.to_str().ok())
        .unwrap_or_default()
        .as_bytes();
    let mut bytes = Vec::with_capacity(raw.len());
    let mut i = 0;

    while i < raw.len() {
        let hex = raw
            .get(i + 1..i + 3)
            .and_then(|pair| std::str::from_utf8(pair).ok())
            .and_then(|pair| u8::from_str_radix(pair, 16).ok());

        match (raw[i], hex) {
            (b'%', Some(byte)) => {
                bytes.push(byte);
                i += 3;
            }
            (byte, _) => {
                bytes.push(byte);
                i += 1;
            }
        }
    }

    String::from_utf8_lossy(&bytes).chars().take(200).collect()
}

/// upload
///
/// Usage:  POST /v1/images: the file's bytes as the body, its type as Content-Type, its name in
/// X-Image-Name; answers {hash, width, height, average}, the picture kept once.
pub async fn upload(State(app): State<Arc<App>>, headers: HeaderMap, body: Bytes) -> Answer {
    if body.is_empty() {
        return Err(HttpError::new(400, "No image was sent."));
    }

    let mime = headers
        .get(header::CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .unwrap_or_default()
        .to_owned();
    let name = name_of(&headers);
    let hash = Sha256::digest(&body)
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect::<String>();
    let writer = app.writer.clone();
    let seen = {
        let writer = writer.clone();
        let hash = hash.clone();
        blocking(move || known(&*writing(&writer)?, &hash)).await?
    };
    let (width, height, average) = match seen {
        Some(seen) => seen,
        None => {
            let decoded = spawn_working({
                let body = body.clone();
                move || decode_picture(&body, &mime)
            })
            .await
            .map_err(|error| HttpError::from(DbError::from(error.to_string())))?;
            let picture = decoded.map_err(|message| HttpError::new(400, message))?;
            let kept = (picture.width, picture.height, picture.average);
            blocking(move || keep_picture(&*writing(&writer)?, &picture, &body, &name)).await?;
            kept
        }
    };

    Ok(json_response(
        StatusCode::OK,
        serde_json::to_vec(&json!({
            "hash": hash,
            "width": width,
            "height": height,
            "average": average,
        }))
        .unwrap_or_default(),
    ))
}

/// picture_info
///
/// Usage:  GET /v1/images/{hash}: the picture's name, size in pixels and average colour, for the
/// inspector (docs/specs/images.md); 404 for a picture not kept.
pub async fn picture_info(State(app): State<Arc<App>>, UrlPath(hash): UrlPath<String>) -> Answer {
    let missing = || HttpError::new(404, "No such image.");

    if !is_image_hash(&hash) {
        return Err(missing());
    }

    let found: Option<(String, u32, u32, u32)> = blocking(move || {
        Ok(reading(&app.reader)?
            .query_row(
                "SELECT name, width, height, average FROM image WHERE hash = ?1",
                [&hash],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
            )
            .optional()?)
    })
    .await?;
    let Some((name, width, height, average)) = found else {
        return Err(missing());
    };

    Ok(json_response(
        StatusCode::OK,
        serde_json::to_vec(&json!({
            "name": name, "width": width, "height": height, "average": average,
        }))
        .unwrap_or_default(),
    ))
}

/// picture_file
///
/// Usage:  GET /v1/images/{hash}/{level}: a level's bytes (0 the smallest; one past the
/// picture's levels gives its largest), or the file sent for `original`, cached for good.
pub async fn picture_file(
    State(app): State<Arc<App>>,
    UrlPath((hash, level)): UrlPath<(String, String)>,
) -> Answer {
    let missing = || HttpError::new(404, "No such image.");

    if !is_image_hash(&hash) {
        return Err(missing());
    }

    let level = match level.as_str() {
        "original" => None,
        digits => Some(digits.parse::<i64>().map_err(|_| missing())?),
    };
    let found: Option<(String, Vec<u8>, Option<String>)> = blocking(move || {
        let connection = reading(&app.reader)?;
        let row = match level {
            None => connection
                .query_row(
                    "SELECT mime, original, name FROM image WHERE hash = ?1",
                    [&hash],
                    |row| Ok((row.get(0)?, row.get(1)?, Some(row.get(2)?))),
                )
                .optional()?,
            Some(level) => connection
                .query_row(
                    // A level past the picture's own size: its largest
                    "SELECT mime, bytes FROM image_level WHERE hash = ?1 AND level <= ?2
                     ORDER BY level DESC LIMIT 1",
                    params![hash, level],
                    |row| Ok((row.get(0)?, row.get(1)?, None)),
                )
                .optional()?,
        };
        Ok(row)
    })
    .await?;
    let Some((mime, bytes, name)) = found else {
        return Err(missing());
    };
    let mut response: Response = (StatusCode::OK, bytes).into_response();
    let headers = response.headers_mut();
    headers.insert(
        header::CONTENT_TYPE,
        HeaderValue::from_str(&mime).unwrap_or(HeaderValue::from_static("image/png")),
    );
    headers.insert(header::CACHE_CONTROL, HeaderValue::from_static(IMMUTABLE));

    // The original downloaded under the name it was added with (the inspector's Download)
    if let Some(name) = name.filter(|name| !name.is_empty())
        && let Ok(value) = HeaderValue::from_str(&format!(
            "attachment; filename*=UTF-8''{}",
            percent_encoded(&name)
        ))
    {
        headers.insert(header::CONTENT_DISPOSITION, value);
    }

    Ok(response)
}

// A text percent-encoded as RFC 5987 wants a header's file name: every byte but the letters,
// digits and -._~ as %XX
fn percent_encoded(text: &str) -> String {
    text.bytes()
        .map(|byte| {
            if byte.is_ascii_alphanumeric() || b"-._~".contains(&byte) {
                char::from(byte).to_string()
            } else {
                format!("%{byte:02X}")
            }
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn counts_the_levels_under_the_long_side_then_the_picture() {
        assert_eq!(level_count(40, 30), 1);
        assert_eq!(level_count(64, 10), 1);
        assert_eq!(level_count(800, 600), 3);
        assert_eq!(level_count(2048, 100), 4);
        assert_eq!(level_count(5000, 4000), 4);
    }
}
