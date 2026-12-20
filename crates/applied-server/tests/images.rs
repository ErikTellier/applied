// The pictures (docs/specs/images.md): each type a page may send is kept, with its size, its
// average colour and its levels; the same picture twice is kept once; a file that is not a picture
// and one past the body limit are refused; the levels and the original are cached for good; a
// brick names a picture the server keeps, or its change is refused, and its chunk carries it.

use crate::common;

use std::io::Cursor;
use std::sync::Arc;

use applied_contracts::brick::SHAPE_IMAGE;
use applied_contracts::chunk::decode_chunk;
use applied_server::http::App;
use applied_server::images::MAX_IMAGE_BYTES;
use axum::http::StatusCode;
use common::{Alone, Answer, TempBoard, get, gunzip, post_changes, request, serve, stored_chunk};
use image::{DynamicImage, ImageFormat, Rgba, RgbaImage};
use serde_json::{Value, json};

// A picture of width × height: red rising to the right, blue downward, opaque or half seen
// through on its right half
fn picture(width: u32, height: u32, see_through: bool) -> RgbaImage {
    RgbaImage::from_fn(width, height, |x, y| {
        let alpha = if see_through && x >= width / 2 {
            128
        } else {
            255
        };
        Rgba([
            (x * 255 / width.max(2)) as u8,
            80,
            (y * 255 / height.max(2)) as u8,
            alpha,
        ])
    })
}

fn encoded(pixels: RgbaImage, format: ImageFormat) -> Vec<u8> {
    let mut bytes = Vec::new();
    let image = if format == ImageFormat::Jpeg {
        DynamicImage::ImageRgb8(DynamicImage::ImageRgba8(pixels).to_rgb8())
    } else {
        DynamicImage::ImageRgba8(pixels)
    };
    image
        .write_to(&mut Cursor::new(&mut bytes), format)
        .expect("encoded");
    bytes
}

async fn upload(app: &Arc<App>, bytes: Vec<u8>, mime: &str) -> Answer {
    request(
        app,
        "POST",
        "/v1/images",
        &[
            ("content-type", mime),
            ("x-image-name", "Capture%20d%E2%80%99%C3%A9cran.png"),
        ],
        bytes,
    )
    .await
}

fn version_of(board: &TempBoard) -> i64 {
    board
        .connect()
        .query_row("SELECT version FROM board", [], |row| row.get(0))
        .expect("a version")
}

#[test]
fn keeps_a_picture_its_size_average_and_levels_once_cached_for_good() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let png = encoded(picture(800, 600, false), ImageFormat::Png);
        let answer = upload(&app, png.clone(), "image/png").await;
        assert_eq!(answer.status, StatusCode::OK);
        let body = answer.json();
        let hash = body["hash"].as_str().expect("a hash").to_owned();
        assert_eq!(hash.len(), 64);
        assert_eq!(
            [&body["width"], &body["height"]],
            [&json!(800), &json!(600)]
        );
        // Red about half, green 80, blue about half
        let average = body["average"].as_u64().expect("an average");
        assert!(((average >> 16) as i64 - 127).abs() < 8, "{average:06x}");
        assert_eq!((average >> 8) & 0xff, 80);

        // 64 and 256 pixels, then the picture itself; opaque, so JPEG
        for (level, width) in [(0, 64), (1, 256), (2, 800)] {
            let file = get(&app, &format!("/v1/images/{hash}/{level}"), &[]).await;
            assert_eq!(file.status, StatusCode::OK);
            assert_eq!(file.header("content-type"), Some("image/jpeg"));
            assert_eq!(
                file.header("cache-control"),
                Some("public, max-age=31536000, immutable")
            );
            let level = image::load_from_memory(&file.body).expect("a level");
            assert_eq!(level.width(), width);
        }

        // A level past its own: its largest
        let past = get(&app, &format!("/v1/images/{hash}/3"), &[]).await;
        assert_eq!(
            image::load_from_memory(&past.body)
                .expect("a level")
                .width(),
            800
        );
        let original = get(&app, &format!("/v1/images/{hash}/original"), &[]).await;
        assert_eq!(original.body, png);
        assert_eq!(original.header("content-type"), Some("image/png"));
        assert_eq!(
            original.header("content-disposition"),
            Some("attachment; filename*=UTF-8''Capture%20d%E2%80%99%C3%A9cran.png")
        );

        // Its name and size, for the inspector
        let info = get(&app, &format!("/v1/images/{hash}"), &[]).await.json();
        assert_eq!(info["name"], json!("Capture d’écran.png"));
        assert_eq!(
            [&info["width"], &info["height"]],
            [&json!(800), &json!(600)]
        );

        // Sent again: the same answer, kept once, its name as sent
        let again = upload(&app, png, "image/png").await;
        assert_eq!(again.json(), body);
        let (count, name): (i64, String) = board
            .connect()
            .query_row("SELECT count(*), max(name) FROM image", [], |row| {
                Ok((row.get(0)?, row.get(1)?))
            })
            .expect("images");
        assert_eq!((count, name.as_str()), (1, "Capture d’écran.png"));
    });
}

#[test]
fn reads_each_type_of_picture_and_refuses_another_file() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        // A picture seen through is kept as PNG at every level
        let png = encoded(picture(300, 100, true), ImageFormat::Png);
        let hash = upload(&app, png, "image/png").await.json()["hash"]
            .as_str()
            .expect("a hash")
            .to_owned();
        let level = get(&app, &format!("/v1/images/{hash}/1"), &[]).await;
        assert_eq!(level.header("content-type"), Some("image/png"));

        for (format, mime) in [
            (ImageFormat::Jpeg, "image/jpeg"),
            (ImageFormat::Gif, "image/gif"),
            (ImageFormat::WebP, "image/webp"),
        ] {
            let answer = upload(&app, encoded(picture(120, 90, false), format), mime).await;
            assert_eq!(answer.status, StatusCode::OK, "{mime}");
            assert_eq!(
                [&answer.json()["width"], &answer.json()["height"]],
                [&json!(120), &json!(90)],
                "{mime}"
            );
        }

        // An SVG drawn at 2 048 pixels on its long side; a link to a file of the server not read
        let svg = br##"<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="40" height="20"><rect width="40" height="20" fill="#3366d6"/><image xlink:href="C:/Windows/win.ini" width="10" height="10"/></svg>"##;
        let answer = upload(&app, svg.to_vec(), "image/svg+xml").await;
        assert_eq!(answer.status, StatusCode::OK);
        let body = answer.json();
        assert_eq!(
            [&body["width"], &body["height"]],
            [&json!(2048), &json!(1024)]
        );
        assert_eq!(body["average"], json!(0x3366d6));

        // Not a picture
        let refused = upload(&app, b"Hello".to_vec(), "text/plain").await;
        assert_eq!(refused.status, StatusCode::BAD_REQUEST);
        assert_eq!(
            refused.json()["message"],
            json!("Only images can be added.")
        );

        // Past the body limit
        let large = upload(&app, vec![0u8; MAX_IMAGE_BYTES + 1], "image/png").await;
        assert_eq!(large.status, StatusCode::PAYLOAD_TOO_LARGE);

        // No such picture, no such hash
        let unknown = "0".repeat(64);
        assert_eq!(
            get(&app, &format!("/v1/images/{unknown}/0"), &[])
                .await
                .status,
            StatusCode::NOT_FOUND
        );
        assert_eq!(
            get(&app, "/v1/images/abc/0", &[]).await.status,
            StatusCode::NOT_FOUND
        );
    });
}

#[test]
fn makes_an_image_brick_of_a_picture_kept_and_bakes_it_in_its_chunk() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        // The baker held: what the batches leave live is read before any bake
        let _held = app.baker.hold();
        let version = version_of(&board);
        let image_brick = |hash: &str| -> Value {
            json!({
                "x": 100, "y": 200, "width": 400, "height": 300, "fill": 0, "border": 0,
                "dashed": false, "text": "", "textSize": 1, "shape": SHAPE_IMAGE, "image": hash,
            })
        };

        // A picture the server does not keep
        let unknown = post_changes(
            &app,
            &version.to_string(),
            json!([{ "op": "create", "ref": "a", "brick": image_brick(&"ab".repeat(32)) }]),
        )
        .await;
        assert_eq!(unknown.status, StatusCode::BAD_REQUEST);

        let png = encoded(picture(400, 300, false), ImageFormat::Png);
        let body = upload(&app, png, "image/png").await.json();
        let hash = body["hash"].as_str().expect("a hash").to_owned();
        let created = post_changes(
            &app,
            &version.to_string(),
            json!([{ "op": "create", "ref": "a", "brick": image_brick(&hash) }]),
        )
        .await;
        assert_eq!(created.status, StatusCode::OK);
        let id = created.json()["ids"]["a"].as_i64().expect("an id");

        // It never becomes another shape, nor takes a text
        for fields in [
            json!({ "shape": 0 }),
            json!({ "text": "Hi" }),
            json!({ "image": "" }),
        ] {
            let refused = post_changes(
                &app,
                &version.to_string(),
                json!([{ "op": "update", "id": id, "fields": fields }]),
            )
            .await;
            assert_eq!(refused.status, StatusCode::BAD_REQUEST, "{fields}");
        }

        // Live, with its average, while the server's baker has not taken it yet (it may have:
        // the change told it); then baked in its chunk
        let described = get(&app, "/v1/board", &[]).await.json();

        if let Some(live) = described["live"].get(0) {
            assert_eq!(live["brick"]["image"], json!(hash));
            assert_eq!(live["imageAverage"], body["average"]);
        }

        let mut alone = Alone::new(&app, &board);
        alone.bake();
        let chunk = decode_chunk(&gunzip(
            &stored_chunk(&board.connect(), 0, 0).expect("a chunk"),
        ))
        .expect("decoded");
        assert_eq!(chunk.bricks.image, vec![hash]);
        assert_eq!(
            u64::from(chunk.bricks.image_average[0]),
            body["average"].as_u64().expect("an average")
        );
        assert_eq!(chunk.bricks.shape, vec![SHAPE_IMAGE]);
    });
}
