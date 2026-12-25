// The stdio relay (docs/specs/mcp.md, Key functionality 2): `applied.exe mcp`, started by an MCP
// client that runs a command (Claude Desktop among them), reads JSON-RPC messages from its input,
// one per line, and writes the answers to its output. It answers alone what needs no app
// (initialize, ping, tools/list), so a client started while applied is closed still knows the
// tools, and hands each tool's call to the running app's /mcp, at the address and with the token
// the desktop app wrote to agents.json while agents are in. With applied closed or agents off, a
// call answers so, as a tool's error the agent reads.
//
// The app's server is on 127.0.0.1, so a few lines of HTTP/1.1 over a socket are enough: no
// HTTP client is added for it.

use std::io::{self, BufRead, Read, Write};
use std::net::TcpStream;
use std::path::Path;
use std::time::Duration;

use serde_json::{Value, json};

use super::mcp::{AGENTS_OFF, Local, NOT_OPEN, local_answer, tool_answer};
use super::{AgentLink, AgentMode, ToolError};

// How long a call may take: a large diagram is laid out in well under a second, but the app may
// be busy
const CALL_TIMEOUT: Duration = Duration::from_secs(120);

/// run
///
/// Args:    input, output: the client's pipes; link_file: agents.json
/// Returns: once the input ends; each line answered as `relay_one` says
pub fn run(input: impl BufRead, mut output: impl Write, link_file: &Path) -> io::Result<()> {
    for line in input.lines() {
        let line = line?;

        if line.trim().is_empty() {
            continue;
        }

        let answer = match serde_json::from_str::<Value>(&line) {
            Ok(Value::Array(messages)) => {
                let answers: Vec<Value> = messages
                    .iter()
                    .filter_map(|message| relay_one(message, link_file))
                    .collect();
                (!answers.is_empty()).then(|| json!(answers))
            }
            Ok(message) => relay_one(&message, link_file),
            Err(_) => Some(json!({
                "jsonrpc": "2.0",
                "id": null,
                "error": { "code": -32700, "message": "Not JSON." },
            })),
        };

        if let Some(answer) = answer {
            writeln!(output, "{answer}")?;
            output.flush()?;
        }
    }

    Ok(())
}

/// relay_one
///
/// Args:    message: a JSON-RPC message; link_file: agents.json
/// Returns: its answer: given here when it needs no app, the app's for a tool's call, or the
///          call's error when the app cannot be reached; None for a notification
pub fn relay_one(message: &Value, link_file: &Path) -> Option<Value> {
    match local_answer(message) {
        Local::Answer(answer) => answer,
        Local::NeedsApp => {
            let id = message.get("id").cloned().unwrap_or(Value::Null);
            let link = std::fs::read(link_file)
                .ok()
                .and_then(|bytes| serde_json::from_slice::<Value>(&bytes).ok())
                .and_then(|value| AgentLink::from_json(&value));
            let failed = |message: &str| {
                Some(json!({
                    "jsonrpc": "2.0",
                    "id": id,
                    "result": tool_answer(Err(ToolError(message.to_owned()))),
                }))
            };

            let Some(link) = link else {
                return failed(NOT_OPEN);
            };

            if link.mode == AgentMode::Off {
                return failed(AGENTS_OFF);
            }

            match post(&link, message) {
                Ok((200, body)) => match serde_json::from_slice::<Value>(&body) {
                    Ok(answer) => Some(answer),
                    Err(_) => failed(NOT_OPEN),
                },
                Ok((403, _)) => failed(AGENTS_OFF),
                _ => failed(NOT_OPEN),
            }
        }
    }
}

// A message posted to the app's /mcp: the answer's status and body
fn post(link: &AgentLink, message: &Value) -> io::Result<(u16, Vec<u8>)> {
    let address = link
        .address
        .parse()
        .map_err(|_| io::Error::other("not an address"))?;
    let mut stream = TcpStream::connect_timeout(&address, Duration::from_secs(3))?;
    stream.set_read_timeout(Some(CALL_TIMEOUT))?;
    stream.set_write_timeout(Some(CALL_TIMEOUT))?;
    let body = message.to_string();
    let request = format!(
        "POST /mcp HTTP/1.1\r\nHost: {}\r\nAuthorization: Bearer {}\r\nContent-Type: application/json\r\n\
         Accept: application/json, text/event-stream\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
        link.address,
        link.token,
        body.len()
    );
    stream.write_all(request.as_bytes())?;
    let mut answer = Vec::new();
    stream.read_to_end(&mut answer)?;

    parse_response(&answer).ok_or_else(|| io::Error::other("not an HTTP answer"))
}

/// parse_response
///
/// Args:    bytes: an HTTP/1.1 answer, whole
/// Returns: its status and body (a chunked body put back together), None when it is not one
pub fn parse_response(bytes: &[u8]) -> Option<(u16, Vec<u8>)> {
    let split = bytes.windows(4).position(|window| window == b"\r\n\r\n")?;
    let head = std::str::from_utf8(&bytes[..split]).ok()?;
    let mut lines = head.split("\r\n");
    let status: u16 = lines.next()?.split(' ').nth(1)?.parse().ok()?;
    let chunked = lines.any(|line| {
        let line = line.to_ascii_lowercase();
        line.starts_with("transfer-encoding:") && line.contains("chunked")
    });
    let body = &bytes[split + 4..];

    if !chunked {
        return Some((status, body.to_vec()));
    }

    let mut whole = Vec::new();
    let mut rest = body;

    loop {
        let end = rest.windows(2).position(|window| window == b"\r\n")?;
        let size_text = std::str::from_utf8(&rest[..end]).ok()?;
        let size = usize::from_str_radix(size_text.split(';').next()?.trim(), 16).ok()?;
        rest = &rest[end + 2..];

        if size == 0 {
            return Some((status, whole));
        }

        whole.extend_from_slice(rest.get(..size)?);
        rest = rest.get(size + 2..)?;
    }
}

#[cfg(test)]
mod tests {
    use super::super::mcp::READ_ONLY;
    use super::*;

    #[test]
    fn a_chunked_answer_is_put_back_together() {
        let answer = b"HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n3\r\nabc\r\n2\r\nde\r\n0\r\n\r\n";
        assert_eq!(parse_response(answer), Some((200, b"abcde".to_vec())));
    }

    #[test]
    fn a_plain_answer_keeps_its_body() {
        let answer = b"HTTP/1.1 403 Forbidden\r\nContent-Length: 2\r\n\r\n{}";
        assert_eq!(parse_response(answer), Some((403, b"{}".to_vec())));
    }

    #[test]
    fn a_call_with_applied_closed_says_so() {
        let call = json!({ "jsonrpc": "2.0", "id": 7, "method": "tools/call",
            "params": { "name": "outline", "arguments": {} } });
        let answer = relay_one(&call, Path::new("no-such-folder/agents.json")).unwrap_or_default();

        assert_eq!(answer["id"], json!(7));
        assert_eq!(answer["result"]["isError"], json!(true));
        assert_eq!(answer["result"]["content"][0]["text"], json!(NOT_OPEN));
    }

    #[test]
    fn what_agents_are_told_reads_well_and_says_where_agents_are_let_in() {
        for told in [NOT_OPEN, AGENTS_OFF, READ_ONLY] {
            assert!(
                told.contains("the menu under the project's name, Agents"),
                "{told}"
            );
        }

        // A file saved once in the wrong encoding: "\u{203a}" had become "\u{e2}\u{20ac}\u{ba}"
        let tools = json!({ "jsonrpc": "2.0", "id": 1, "method": "tools/list" });
        let begun = json!({ "jsonrpc": "2.0", "id": 2, "method": "initialize", "params": {} });
        let link = Path::new("no-such-folder/agents.json");
        let answers = [tools, begun].map(|asked| relay_one(&asked, link).unwrap_or_default());

        for told in [NOT_OPEN, AGENTS_OFF, READ_ONLY]
            .map(str::to_owned)
            .into_iter()
            .chain(answers.map(|answer| answer.to_string()))
        {
            assert!(!told.contains("\u{e2}\u{20ac}") && !told.contains('\u{c3}'));
        }
    }

    #[test]
    fn the_tools_are_listed_without_the_app() {
        let list = json!({ "jsonrpc": "2.0", "id": 1, "method": "tools/list" });
        let answer = relay_one(&list, Path::new("no-such-folder/agents.json")).unwrap_or_default();

        assert!(
            answer["result"]["tools"]
                .as_array()
                .is_some_and(|tools| tools.len() == crate::agents::mcp::TOOLS.len())
        );
    }
}
