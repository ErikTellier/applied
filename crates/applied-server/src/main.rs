// The server's command line (docs/specs/tauri-rust-sqlite.md):
//   applied-server serve --db <file> [--port <n>] [--static <dir>]
//   applied-server seed --db <file> --count <n> [--arrows <n>] [--strokes <n>] [--turned <percent>] [--styles <n>] [--blurs <n>] [--seed <n>]
//   applied-server seed --db <file> --kind diagrams
//   applied-server gallery --db <file>
// `serve` answers the board's API on 127.0.0.1, on API_PORT when no port is given (from the
// environment, else the nearest .env, as the front's proxy reads it), and the built front in
// <dir> at every other path when given; `seed` replaces the board
// with a generated one, as `pnpm seed` did on PostgreSQL, with one arrow or line for ten bricks
// unless `--arrows` says how many, or with the diagrams' gallery (diagrams.rs) when `--kind
// diagrams` is given; `gallery` seeds the gallery again on a board that holds an older one
// (gallery.rs), and leaves any other board alone: `pnpm dev` runs it before each start.

use std::collections::HashMap;
use std::path::PathBuf;
use std::process::ExitCode;

use applied_contracts::arrow::ArrowFields;
use applied_contracts::brick::Bricks;
use applied_server::colours::colour_id;
use applied_server::db::{DbError, migrate, open};
use applied_server::gallery::{Gallery, forget_gallery, keep_gallery_current, seed_gallery};
use applied_server::images::{decode_picture, keep_picture};
use applied_server::seed::{
    SEED_SHADOW_COLOR, add_blurs, add_border_colours, add_fills, add_icons, add_images, add_large,
    add_looks, add_shadows, add_strokes, add_styles, generate_arrows, generate_bricks,
    seed_pictures, turn_bricks,
};
use applied_server::site::{ServerOptions, start};
use applied_server::store::{BoardSummary, replace_bricks};
use rusqlite::Connection;

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let result = match args.first().map(String::as_str) {
        Some("serve") => options(&args[1..]).and_then(serve),
        Some("seed") => options(&args[1..]).and_then(seed),
        Some("gallery") => options(&args[1..]).and_then(gallery),
        _ => Err("Usage: applied-server serve --db <file> [--port <n>] [--static <dir>] | seed --db <file> (--count <n> [--arrows <n>] [--strokes <n>] [--turned <percent>] [--styles <n>] [--blurs <n>] [--seed <n>] | --kind diagrams) | gallery --db <file>".into()),
    };

    match result {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            eprintln!("applied-server: {error}");
            ExitCode::FAILURE
        }
    }
}

// The options as --name value pairs
fn options(args: &[String]) -> Result<HashMap<String, String>, DbError> {
    let mut found = HashMap::new();

    for pair in args.chunks(2) {
        let [name, value] = pair else {
            return Err(format!("{} has no value.", pair[0]).into());
        };
        let Some(name) = name.strip_prefix("--") else {
            return Err(format!("Not an option: {name}").into());
        };
        found.insert(name.to_owned(), value.clone());
    }

    Ok(found)
}

fn required(options: &HashMap<String, String>, name: &str) -> Result<String, DbError> {
    options
        .get(name)
        .cloned()
        .ok_or_else(|| format!("--{name} is required.").into())
}

fn number(
    options: &HashMap<String, String>,
    name: &str,
    default: Option<i64>,
) -> Result<i64, DbError> {
    match options.get(name) {
        Some(value) => value
            .parse()
            .map_err(|_| format!("--{name} must be an integer.").into()),
        None => default.ok_or_else(|| format!("--{name} is required.").into()),
    }
}

fn serve(options: HashMap<String, String>) -> Result<(), DbError> {
    let path = PathBuf::from(required(&options, "db")?);
    let port = match options.get("port") {
        Some(_) => u16::try_from(number(&options, "port", None)?)?,
        None => api_port()?,
    };
    let runtime = tokio::runtime::Builder::new_multi_thread()
        .enable_all()
        .build()?;

    let front = options.get("static").map(PathBuf::from);

    runtime.block_on(async move {
        let server = start(ServerOptions {
            db: path.clone(),
            port,
            front,
            token: None,
            desktop: None,
        })
        .await?;
        println!(
            "applied-server: listening on http://{}, board {}",
            server.address,
            path.display()
        );
        let _ = tokio::signal::ctrl_c().await;
        server.stop().await;

        Ok(())
    })
}

// API_PORT from the environment, else from the nearest .env up from here, else 4310
fn api_port() -> Result<u16, DbError> {
    let from_file = || {
        let mut folder = std::env::current_dir().ok()?;

        loop {
            if let Ok(text) = std::fs::read_to_string(folder.join(".env")) {
                return text.lines().find_map(|line| {
                    line.trim()
                        .strip_prefix("API_PORT=")
                        .map(|v| v.trim().to_owned())
                });
            }

            folder = folder.parent()?.to_path_buf();
        }
    };
    let port = std::env::var("API_PORT")
        .ok()
        .or_else(from_file)
        .unwrap_or_else(|| "4310".into());

    port.parse()
        .map_err(|_| format!("API_PORT must be a port: {port}").into())
}

// The bricks for one arrow, when the seed is not given a count of arrows
const ARROWS_PER_BRICKS: usize = 10;

fn seed(options: HashMap<String, String>) -> Result<(), DbError> {
    let path = PathBuf::from(required(&options, "db")?);
    let kind = options.get("kind").map_or("random", String::as_str);

    if kind != "random" && kind != "diagrams" {
        return Err(format!("--kind must be random or diagrams: {kind}").into());
    }

    let mut connection = open(&path)?;
    migrate(&mut connection)?;

    // The gallery named and fingerprinted; the random board keeping the title it had, and no
    // longer the gallery
    if kind == "diagrams" {
        let summary = seed_gallery(&mut connection, &mut print_step)?;
        print_summary(&summary);
    } else {
        // Pictures when asked for (docs/specs/images.md): a few generated, kept as an upload
        // keeps them, then shown by that many bricks
        let images = usize::try_from(number(&options, "images", Some(0))?)?;
        // Boxes filled with them (docs/specs/shadow-and-image-fill.md), when asked for
        let fills = usize::try_from(number(&options, "fills", Some(0))?)?;
        let mut pictures = Vec::new();

        if images > 0 || fills > 0 {
            for (file, name) in seed_pictures() {
                let picture = decode_picture(&file, "image/png")?;
                keep_picture(&connection, &picture, &file, &name)?;
                pictures.push((picture.hash, picture.average));
            }
        }

        let (mut bricks, arrows) = random_board(&options)?;
        add_images(&mut bricks, images, &pictures);
        // Icons when asked for (docs/specs/icon-library.md), among the boxes left
        add_icons(
            &mut bricks,
            usize::try_from(number(&options, "icons", Some(0))?)?,
        );
        // Looks when asked for (docs/specs/shape-settings.md), among the boxes left
        add_looks(
            &mut bricks,
            usize::try_from(number(&options, "looks", Some(0))?)?,
        );
        add_fills(&mut bricks, fills, &pictures);
        // Shadows when asked for (docs/specs/shadow-and-image-fill.md), their colour the board's
        let shadows = usize::try_from(number(&options, "shadows", Some(0))?)?;

        if shadows > 0 {
            let color = colour_id(&connection, SEED_SHADOW_COLOR, &[])?;
            add_shadows(&mut bricks, shadows, color);
        }

        // Borders of a colour of their own when asked for (docs/specs/stroke-colour.md)
        add_border_colours(
            &mut bricks,
            usize::try_from(number(&options, "border-colours", Some(0))?)?,
        );
        // Long frames when asked for (docs/specs/layouts-without-limits.md)
        add_large(
            &mut bricks,
            usize::try_from(number(&options, "large", Some(0))?)?,
        );

        // Styles, and panes that blur what is behind them, when asked for
        // (docs/specs/inspector-looks.md)
        add_styles(
            &mut bricks,
            usize::try_from(number(&options, "styles", Some(0))?)?,
        );
        add_blurs(
            &mut bricks,
            usize::try_from(number(&options, "blurs", Some(0))?)?,
        );

        let summary = replace_bricks(&mut connection, &bricks, &arrows, &mut print_step)?;
        forget_gallery(&connection)?;
        print_summary(&summary);
    }

    checkpoint(&connection)
}

// The gallery seeded again on a board that holds an older one, said either way
fn gallery(options: HashMap<String, String>) -> Result<(), DbError> {
    let path = PathBuf::from(required(&options, "db")?);
    let mut connection = open(&path)?;
    migrate(&mut connection)?;

    match keep_gallery_current(&mut connection, &mut |_, _| {})? {
        Gallery::NotGallery => println!("gallery: the board is not the gallery, left as it is"),
        Gallery::Current => println!("gallery: the board shows the latest gallery"),
        Gallery::Refreshed(summary) => {
            print!("gallery: seeded again with the latest gallery, ");
            print_summary(&summary);
            checkpoint(&connection)?;
        }
    }

    Ok(())
}

// The random board: `count` bricks and their arrows, the same for the same seed
fn random_board(options: &HashMap<String, String>) -> Result<(Bricks, Vec<ArrowFields>), DbError> {
    let count = usize::try_from(number(options, "count", None)?)?;
    // One arrow or line for ten bricks unless told otherwise, so a board seeded by hand holds
    // every kind of object (the tests and the bench give theirs)
    let arrows = usize::try_from(number(
        options,
        "arrows",
        Some(i64::try_from(count / ARROWS_PER_BRICKS)?),
    )?)?;
    let seed = number(options, "seed", Some(1))?;
    // Strokes only when asked for (docs/specs/pencil.md), after the bricks, so a seed's bricks
    // and arrows stay the same
    let strokes = usize::try_from(number(options, "strokes", Some(0))?)?;
    // Turned bricks only when asked for, a share in percent (docs/specs/rotation.md), drawn last
    let turned = usize::try_from(number(options, "turned", Some(0))?)?;
    let started = std::time::Instant::now();
    let mut bricks = generate_bricks(count, seed);
    let arrows = generate_arrows(&bricks, arrows, seed);
    add_strokes(&mut bricks, count, strokes, seed);
    turn_bricks(&mut bricks, turned, seed);
    println!(
        "generated in {:.0} ms",
        started.elapsed().as_secs_f64() * 1000.0
    );

    Ok((bricks, arrows))
}

// A step of a seed said, with its time
fn print_step(step: &str, ms: f64) {
    println!("{step} in {ms:.0} ms");
}

// What a seed wrote
fn print_summary(summary: &BoardSummary) {
    println!(
        "board version {}: {} bricks, {} chunks ({} KB), preview {}×{} tiles ({} KB)",
        summary.version,
        summary.count,
        summary.chunks,
        summary.chunk_bytes / 1024,
        summary.columns,
        summary.rows,
        summary.preview_bytes / 1024,
    );
}

// The board's pages copied from the write-ahead log into the file and the log emptied: a seed
// writes the whole board in one transaction, and a log as large as the board, left for the
// server, slows its first reads (a cold open measured just after a seed)
fn checkpoint(connection: &Connection) -> Result<(), DbError> {
    connection.execute_batch("PRAGMA wal_checkpoint(TRUNCATE)")?;

    Ok(())
}
