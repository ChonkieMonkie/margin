// Margin, a math notebook that checks your solutions line by line.
// Copyright (C) 2026  ChonkieMonkie
//
// This program is free software: you can redistribute it and/or modify
// it under the terms of the GNU General Public License as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.
//
// This program is distributed in the hope that it will be useful,
// but WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
// GNU General Public License for more details.
//
// You should have received a copy of the GNU General Public License
// along with this program.  If not, see <https://www.gnu.org/licenses/>.

// Requests to a local AI server (LM Studio, Ollama), for the optional explanations. Only
// addresses on this computer are allowed, so nothing leaves it. A small HTTP/1.1 client over a
// plain TCP connection: the webview cannot call the server itself (content security policy, and
// local servers usually send no CORS headers).

use std::io::{Read, Write};
use std::net::{SocketAddr, TcpStream, ToSocketAddrs};
use std::time::Duration;

/// Host, port and path of a local http:// address, or an error for anything else.
pub fn local_target(url: &str) -> Result<(String, u16, String), String> {
    let rest = url
        .strip_prefix("http://")
        .ok_or("Only http:// addresses on this computer are allowed.")?;
    let (authority, path) = match rest.find('/') {
        Some(i) => (&rest[..i], rest[i..].to_string()),
        None => (rest, "/".to_string()),
    };
    let (host, port) = if let Some(h) = authority.strip_prefix("[::1]") {
        ("[::1]".to_string(), h.strip_prefix(':').unwrap_or("80"))
    } else {
        match authority.rsplit_once(':') {
            Some((h, p)) => (h.to_string(), p),
            None => (authority.to_string(), "80"),
        }
    };
    if !matches!(host.as_str(), "localhost" | "127.0.0.1" | "[::1]") {
        return Err("Only addresses on this computer (localhost) are allowed.".into());
    }
    let port: u16 = port.parse().map_err(|_| "The port is not a number.")?;
    Ok((host, port, path))
}

/// The body of a chunked HTTP response.
pub fn dechunk(body: &[u8]) -> Vec<u8> {
    let mut out = Vec::new();
    let mut i = 0;
    while i < body.len() {
        let Some(nl) = body[i..].windows(2).position(|w| w == b"\r\n") else {
            break;
        };
        let size_text = String::from_utf8_lossy(&body[i..i + nl]);
        let size = usize::from_str_radix(size_text.split(';').next().unwrap_or("").trim(), 16)
            .unwrap_or(0);
        i += nl + 2;
        if size == 0 || i + size > body.len() {
            break;
        }
        out.extend_from_slice(&body[i..i + size]);
        i += size + 2;
    }
    out
}

fn addresses(host: &str, port: u16) -> Vec<SocketAddr> {
    let name = if host == "[::1]" { "::1" } else { host };
    (name, port)
        .to_socket_addrs()
        .map(|a| a.filter(|s| s.ip().is_loopback()).collect())
        .unwrap_or_default()
}

/// One request; returns the response body. Errors carry a short English message.
pub fn request(
    method: &str,
    url: &str,
    body: Option<&str>,
    timeout_secs: u64,
) -> Result<String, String> {
    let (host, port, path) = local_target(url)?;
    let addrs = addresses(&host, port);
    let mut stream = addrs
        .iter()
        .find_map(|a| TcpStream::connect_timeout(a, Duration::from_secs(2)).ok())
        .ok_or_else(|| format!("No local model answered at {url}."))?;
    stream
        .set_read_timeout(Some(Duration::from_secs(timeout_secs)))
        .ok();
    let data = body.unwrap_or("");
    let head = format!(
        "{method} {path} HTTP/1.1\r\nHost: {host}:{port}\r\nContent-Type: application/json\r\nAccept: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
        data.len()
    );
    stream
        .write_all(head.as_bytes())
        .map_err(|e| e.to_string())?;
    stream
        .write_all(data.as_bytes())
        .map_err(|e| e.to_string())?;
    let mut raw = Vec::new();
    stream
        .read_to_end(&mut raw)
        .map_err(|_| "The local model took too long to answer.".to_string())?;
    let split = raw
        .windows(4)
        .position(|w| w == b"\r\n\r\n")
        .ok_or("The local model sent an answer that could not be read.")?;
    let headers = String::from_utf8_lossy(&raw[..split]).to_lowercase();
    let mut content = raw[split + 4..].to_vec();
    if headers.contains("transfer-encoding: chunked") {
        content = dechunk(&content);
    }
    let text = String::from_utf8_lossy(&content).to_string();
    let status: u16 = headers
        .split_whitespace()
        .nth(1)
        .and_then(|s| s.parse().ok())
        .unwrap_or(0);
    if !(200..300).contains(&status) {
        return Err(format!(
            "The local model answered with an error ({status})."
        ));
    }
    Ok(text)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn allows_only_local_addresses() {
        assert_eq!(
            local_target("http://localhost:1234/v1/models").unwrap(),
            ("localhost".into(), 1234, "/v1/models".into())
        );
        assert_eq!(local_target("http://127.0.0.1:11434/v1").unwrap().1, 11434);
        assert!(local_target("http://[::1]:8080/").is_ok());
        assert!(local_target("https://localhost:1234/v1").is_err());
        assert!(local_target("http://example.com:1234/v1").is_err());
        assert!(local_target("http://localhost.example.com/v1").is_err());
        assert!(local_target("http://192.168.1.5:1234/v1").is_err());
    }

    /// Needs LM Studio running on port 1234: `cargo test -- --ignored`.
    #[test]
    #[ignore]
    fn talks_to_a_running_local_server() {
        let models = request("GET", "http://localhost:1234/v1/models", None, 10).unwrap();
        assert!(models.contains("\"data\""));
        let body = r#"{"max_tokens":5,"messages":[{"role":"user","content":"Answer with the word OK."},{"role":"assistant","content":"<think>\n\n</think>\n\n"}]}"#;
        let answer = request(
            "POST",
            "http://localhost:1234/v1/chat/completions",
            Some(body),
            60,
        )
        .unwrap();
        assert!(answer.contains("choices"));
    }

    #[test]
    fn reads_a_chunked_body() {
        assert_eq!(
            dechunk(b"4\r\nWiki\r\n5\r\npedia\r\n0\r\n\r\n"),
            b"Wikipedia"
        );
    }
}
