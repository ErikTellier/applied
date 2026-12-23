// upload_image (docs/specs/mcp-visual-settings.md, Key functionality 5): a picture an agent has, a
// file of the person's computer or its bytes, kept in the project as one a person drops is
// (docs/specs/images.md), under its hash, which a picture's brick or a box's fill then names.
//
// A picture is kept, not placed: nothing shows until a brick names it, so it is no step of the
// agents' journal. A file is named by its whole path, as the server's own folder means nothing to
// an agent, and only one on this computer is read: a path to another machine would send it the
// person's credentials.

use std::path::{Component, Path, Prefix};

use base64::Engine;
use base64::engine::general_purpose::{STANDARD, STANDARD_NO_PAD};
use serde_json::{Value, json};

use super::{ToolError, ToolResult, refuse, text_arg};
use crate::http::App;
use crate::images::{MAX_IMAGE_BYTES, decode_picture, keep_picture};
use crate::trace::writing;

/// The largest body a call may have: a picture at its most, in base64 (four bytes for three), and
/// what is around it.
pub const MAX_MCP_BODY: usize = MAX_IMAGE_BYTES / 3 * 4 + 64 * 1024;

// The longest name kept with a picture, in characters
const MAX_NAME: usize = 200;

/// upload_image
///
/// Args:    app: the project's; args: `{ path? | data?, name? }`: a file's whole path, or its
///          bytes in base64 (a data: URL is taken too)
/// Returns: the picture's hash and size in pixels; a refusal saying why one is not a picture. It is
///          decoded before the writer is taken, so a large one holds nobody's changes up
pub fn upload_image(app: &App, args: &Value) -> ToolResult {
    let path = text_arg(args, "path")?;
    let (bytes, name) = match (&path, text_arg(args, "data")?) {
        (Some(path), None) => {
            let path = Path::new(path);
            let name = path
                .file_name()
                .map(|name| name.to_string_lossy().into_owned());
            (read_file(path)?, name.unwrap_or_default())
        }
        (None, Some(data)) => (bytes_of(&data)?, "picture".to_owned()),
        _ => return refuse("path or data: give one of them"),
    };
    let name: String = text_arg(args, "name")?
        .unwrap_or(name)
        .chars()
        .take(MAX_NAME)
        .collect();

    if bytes.len() > MAX_IMAGE_BYTES {
        return refuse(too_large());
    }

    let picture = decode_picture(&bytes, "").map_err(ToolError)?;
    keep_picture(&*writing(&app.writer)?, &picture, &bytes, &name)?;

    Ok(json!({
        "image": picture.hash,
        "width": picture.width,
        "height": picture.height,
    }))
}

fn too_large() -> String {
    format!("A picture is {} MB at most.", MAX_IMAGE_BYTES / 1024 / 1024)
}

// A file of this computer, its size checked before it is read
fn read_file(path: &Path) -> Result<Vec<u8>, ToolError> {
    // A path of another machine (\\server\share) or of a device (\\.\) is none of them
    let local = match path.components().next() {
        Some(Component::Prefix(prefix)) => {
            matches!(prefix.kind(), Prefix::Disk(_) | Prefix::VerbatimDisk(_))
        }
        _ => true,
    };

    if !path.is_absolute() || !local {
        return refuse("path: a whole path of a file on this computer");
    }

    let shown = path.display();
    let found = std::fs::metadata(path)
        .map_err(|error| ToolError(format!("path: {shown} cannot be read: {error}")))?;

    if !found.is_file() {
        return refuse(format!("path: {shown} is not a file"));
    }

    if found.len() > MAX_IMAGE_BYTES as u64 {
        return refuse(too_large());
    }

    std::fs::read(path).map_err(|error| ToolError(format!("path: {shown} cannot be read: {error}")))
}

// A picture's bytes from their base64, alone or in a data: URL
fn bytes_of(data: &str) -> Result<Vec<u8>, ToolError> {
    let encoded = match data.strip_prefix("data:") {
        Some(url) => url
            .split_once(";base64,")
            .map_or("", |(_, encoded)| encoded),
        None => data,
    };
    let encoded: String = encoded.split_ascii_whitespace().collect();

    if encoded.is_empty() {
        return refuse("data: no bytes in base64");
    }

    STANDARD
        .decode(&encoded)
        .or_else(|_| STANDARD_NO_PAD.decode(&encoded))
        .map_err(|_| ToolError("data: not base64".into()))
}
