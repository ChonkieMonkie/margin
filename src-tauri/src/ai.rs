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

// Requests to the AI provider the user picked, for the optional explanations. The checker decides
// what is right; a model only explains. Every request is built here, so the webview never sees an
// API key and can only reach these places:
// - Claude: https://api.anthropic.com, with the user's key from the system keychain;
// - ChatGPT: https://api.openai.com, with the user's key from the system keychain;
// - a local server (LM Studio, Ollama) or the built-in llama.cpp: http on localhost only.
// Redirects are never followed, so a request cannot be sent on to another host.

use serde::Deserialize;
use serde_json::{json, Value};
use std::io::{BufRead, BufReader, Read};
use std::time::Duration;

const ANTHROPIC: &str = "https://api.anthropic.com";
const OPENAI: &str = "https://api.openai.com";
const KEYCHAIN_SERVICE: &str = "app.margin.desktop";

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Provider {
    Claude,
    OpenAi,
    Local,
    Builtin,
}

impl Provider {
    pub fn parse(name: &str) -> Result<Provider, String> {
        match name {
            "claude" => Ok(Provider::Claude),
            "openai" => Ok(Provider::OpenAi),
            "local" => Ok(Provider::Local),
            "builtin" => Ok(Provider::Builtin),
            _ => Err(format!("Unknown AI provider “{name}”.")),
        }
    }
    fn who(self) -> &'static str {
        match self {
            Provider::Claude => "Anthropic",
            Provider::OpenAi => "OpenAI",
            Provider::Local => "The local model",
            Provider::Builtin => "The built-in model",
        }
    }
    fn cloud(self) -> bool {
        matches!(self, Provider::Claude | Provider::OpenAi)
    }
}

// ---------- keys, in the system keychain ----------

fn entry(p: Provider) -> Result<keyring::Entry, String> {
    let user = match p {
        Provider::Claude => "anthropic-api-key",
        Provider::OpenAi => "openai-api-key",
        _ => return Err("This provider has no key.".into()),
    };
    keyring::Entry::new(KEYCHAIN_SERVICE, user).map_err(keychain_error)
}

fn keychain_error(e: keyring::Error) -> String {
    format!("The system keychain could not be used: {e}")
}

pub fn key_get(p: Provider) -> Result<Option<String>, String> {
    match entry(p)?.get_password() {
        Ok(k) => Ok(Some(k)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(keychain_error(e)),
    }
}

pub fn key_set(p: Provider, key: &str) -> Result<(), String> {
    entry(p)?.set_password(key).map_err(keychain_error)
}

pub fn key_delete(p: Provider) -> Result<(), String> {
    match entry(p)?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(keychain_error(e)),
    }
}

/// The last four characters of a saved key, the only part ever shown again.
pub fn key_hint(p: Provider) -> Result<Option<String>, String> {
    Ok(key_get(p)?.map(|k| last_four(&k)))
}

pub fn last_four(key: &str) -> String {
    let chars: Vec<char> = key.trim().chars().collect();
    chars[chars.len().saturating_sub(4)..].iter().collect()
}

/// A pasted key, trimmed; rejects what cannot be a key before any request is made.
pub fn clean_key(key: &str) -> Result<String, String> {
    let k = key.trim();
    if k.len() < 20 || k.len() > 400 || k.chars().any(|c| c.is_whitespace() || c.is_control()) {
        return Err("That does not look like an API key.".into());
    }
    Ok(k.to_string())
}

// ---------- addresses ----------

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

fn client(p: Provider, timeout_secs: u64) -> Result<reqwest::blocking::Client, String> {
    let mut b = reqwest::blocking::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .connect_timeout(Duration::from_secs(if p.cloud() { 15 } else { 3 }))
        .timeout(Duration::from_secs(timeout_secs))
        .user_agent(concat!("Margin/", env!("CARGO_PKG_VERSION")));
    if !p.cloud() {
        b = b.no_proxy();
    }
    b.build().map_err(|e| e.to_string())
}

fn base(p: Provider, endpoint: &str) -> Result<String, String> {
    match p {
        Provider::Claude => Ok(ANTHROPIC.into()),
        Provider::OpenAi => Ok(OPENAI.into()),
        Provider::Local | Provider::Builtin => {
            let b = endpoint.trim().trim_end_matches('/').to_string();
            local_target(&b)?;
            Ok(b)
        }
    }
}

fn with_auth(
    p: Provider,
    req: reqwest::blocking::RequestBuilder,
    key: Option<&str>,
) -> Result<reqwest::blocking::RequestBuilder, String> {
    let missing = || format!("Add your {} API key in Settings.", p.who());
    Ok(match p {
        Provider::Claude => req
            .header("x-api-key", key.ok_or_else(missing)?)
            .header("anthropic-version", "2026-10-21"),
        Provider::OpenAi => req.bearer_auth(key.ok_or_else(missing)?),
        _ => req,
    })
}

fn stored_key(p: Provider) -> Result<Option<String>, String> {
    if p.cloud() {
        key_get(p)
    } else {
        Ok(None)
    }
}

// ---------- errors in plain words ----------

fn network_error(p: Provider, endpoint: &str, e: &reqwest::Error) -> String {
    if e.is_timeout() {
        return format!("{} took too long to answer. Try again.", p.who());
    }
    match p {
        Provider::Claude | Provider::OpenAi => format!(
            "No internet connection, or {} could not be reached. Try again, or use the built-in model.",
            p.who()
        ),
        Provider::Local => format!(
            "No local model answered at {endpoint}. Start LM Studio or Ollama, or pick another provider in Settings."
        ),
        Provider::Builtin => "The built-in model stopped answering. Try again.".into(),
    }
}

/// A short English message for an error answer from a provider.
pub fn api_error(p: Provider, status: u16, body: &str, model: &str) -> String {
    let who = p.who();
    let low = body.to_lowercase();
    let detail = serde_json::from_str::<Value>(body)
        .ok()
        .and_then(|v| {
            v.pointer("/error/message")
                .and_then(|m| m.as_str())
                .map(str::to_string)
        })
        .unwrap_or_default();
    if p.cloud() && (status == 401 || status == 403) {
        return format!("{who} did not accept the key. Check it in Settings.");
    }
    if status == 402 || low.contains("credit balance") || low.contains("insufficient_quota") {
        return format!("Your {who} account is out of credit.");
    }
    if status == 429 {
        return format!("{who} says there are too many requests right now. Try again in a minute.");
    }
    if status == 404 || low.contains("model_not_found") || low.contains("not_found_error") {
        return format!("{who} does not offer the model “{model}”. Pick another one in Settings.");
    }
    if status >= 500 {
        return format!("{who} is busy or having trouble right now. Try again soon.");
    }
    let mut d: String = detail.chars().take(200).collect();
    if !d.is_empty() {
        d = format!(": {d}");
    }
    format!("{who} answered with an error ({status}){d}")
}

fn check(
    p: Provider,
    resp: reqwest::blocking::Response,
    model: &str,
) -> Result<reqwest::blocking::Response, String> {
    let status = resp.status().as_u16();
    if (200..300).contains(&status) {
        return Ok(resp);
    }
    let mut body = String::new();
    resp.take(64 * 1024).read_to_string(&mut body).ok();
    Err(api_error(p, status, &body, model))
}

// ---------- models ----------

/// The models a provider offers. `key` overrides the stored key (checking a key before saving it).
pub fn list_models(p: Provider, endpoint: &str, key: Option<&str>) -> Result<Vec<String>, String> {
    let stored = if key.is_none() { stored_key(p)? } else { None };
    let key = key.or(stored.as_deref());
    let base = base(p, endpoint)?;
    let url = match p {
        Provider::Claude => format!("{base}/v1/models?limit=1000"),
        Provider::OpenAi => format!("{base}/v1/models"),
        _ => format!("{base}/models"),
    };
    let req = with_auth(p, client(p, 20)?.get(&url), key)?;
    let resp = req.send().map_err(|e| network_error(p, endpoint, &e))?;
    let text = check(p, resp, "")?.text().map_err(|e| e.to_string())?;
    let v: Value = serde_json::from_str(&text)
        .map_err(|_| format!("{} sent a list of models that could not be read.", p.who()))?;
    Ok(v["data"]
        .as_array()
        .map(|a| {
            a.iter()
                .filter_map(|m| m["id"].as_str().map(str::to_string))
                .collect()
        })
        .unwrap_or_default())
}

// ---------- one explanation, streamed ----------

#[derive(Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Ask {
    pub provider: String,
    /// The model id; for the built-in provider "small", "large" or a .gguf path.
    pub model: String,
    /// Local server base address (ignored for the cloud providers).
    #[serde(default)]
    pub endpoint: String,
    pub system: String,
    pub user: String,
    pub max_tokens: u32,
}

/// The version of a Claude model id: "claude-haiku-5-5" is (5, 5), "claude-sonnet-4-20250514" (4, 0).
pub fn claude_version(model: &str) -> Option<(u32, u32)> {
    let mut nums = model.split('-').filter_map(|t| t.parse::<u32>().ok());
    let major = nums.next()?;
    let minor = nums.next().filter(|m| *m < 100).unwrap_or(0);
    Some((major, minor))
}

/// Claude models that take `output_config.effort`: Claude 4.6 and later, and Opus 4.5.
fn claude_takes_effort(model: &str) -> bool {
    match claude_version(model) {
        Some(v) => v >= (4, 6) || (v == (4, 5) && model.contains("opus")),
        None => true,
    }
}

/// Claude models that take the server-side refusal fallback, by family (no Haiku does). Newer
/// versions than those known here are taken to be like the last one.
fn claude_takes_fallbacks(model: &str) -> bool {
    let first = if model.contains("opus") {
        (5, 0)
    } else if model.contains("fable") {
        (5, 1)
    } else if model.contains("sonnet") {
        (5, 5)
    } else {
        return false;
    };
    claude_version(model).is_some_and(|v| v >= first)
}

/// OpenAI reasoning models (gpt-5 family, o-series): `max_completion_tokens` and `reasoning_effort`.
fn openai_reasons(model: &str) -> bool {
    model.starts_with("gpt-5")
        || model.starts_with("gpt-6")
        || (model.starts_with('o') && model.chars().nth(1).is_some_and(|c| c.is_ascii_digit()))
}

pub fn request_body(p: Provider, a: &Ask) -> Value {
    match p {
        Provider::Claude => {
            let mut b = json!({
                "model": a.model,
                "max_tokens": a.max_tokens,
                "stream": true,
                "system": a.system,
                "messages": [{ "role": "user", "content": a.user }],
            });
            if claude_takes_effort(&a.model) {
                // one short explanation: little thinking is needed, and it keeps the answer quick
                b["output_config"] = json!({ "effort": "low" });
            }
            if claude_takes_fallbacks(&a.model) {
                b["fallbacks"] = json!("default");
            }
            b
        }
        Provider::OpenAi => {
            let mut b = json!({
                "model": a.model,
                "stream": true,
                "messages": [
                    { "role": "system", "content": a.system },
                    { "role": "user", "content": a.user },
                ],
            });
            if openai_reasons(&a.model) {
                b["max_completion_tokens"] = json!(a.max_tokens);
                b["reasoning_effort"] = json!("low");
            } else {
                b["max_tokens"] = json!(a.max_tokens);
            }
            b
        }
        Provider::Local | Provider::Builtin => {
            let mut b = json!({
                "stream": true,
                "temperature": 0.3,
                "max_tokens": a.max_tokens,
                "messages": [
                    { "role": "system", "content": a.system },
                    { "role": "user", "content": a.user },
                ],
            });
            if p == Provider::Local {
                if !a.model.is_empty() {
                    b["model"] = json!(a.model);
                }
                // Qwen in LM Studio always thinks first, which is too slow here: an empty
                // thought skips it (the built-in server is started with reasoning off instead)
                b["messages"]
                    .as_array_mut()
                    .expect("messages")
                    .push(json!({ "role": "assistant", "content": "<think>\n\n</think>\n\n" }));
            }
            b
        }
    }
}

/// What one server-sent event adds: text, a stop reason, or an error.
#[derive(Debug, PartialEq)]
pub enum Piece {
    Text(String),
    Stop(String),
    /// The status the same error has as an answer of its own, and the provider's message.
    Error(u16, String),
    Nothing,
}

/// An error in the middle of a stream has a type instead of a status.
fn error_status(kind: &str) -> u16 {
    match kind {
        "authentication_error" | "invalid_api_key" => 401,
        "billing_error" | "insufficient_quota" => 402,
        "permission_error" => 403,
        "not_found_error" | "model_not_found" => 404,
        "rate_limit_error" | "rate_limit_exceeded" => 429,
        "overloaded_error" => 529,
        "api_error" | "server_error" | "timeout_error" => 500,
        // anything else is shown with the provider's own message
        _ => 400,
    }
}

/// Reads one `data:` payload of a stream.
pub fn read_event(p: Provider, data: &str) -> Piece {
    if data == "[DONE]" {
        return Piece::Nothing;
    }
    let Ok(v) = serde_json::from_str::<Value>(data) else {
        return Piece::Nothing;
    };
    if let Some(m) = v.pointer("/error/message").and_then(|m| m.as_str()) {
        // OpenAI says more in "code" than in "type", when it is there
        let status = ["/error/code", "/error/type"]
            .iter()
            .filter_map(|at| v.pointer(at).and_then(|k| k.as_str()))
            .map(error_status)
            .find(|s| *s != 400)
            .unwrap_or(400);
        return Piece::Error(status, m.to_string());
    }
    match p {
        Provider::Claude => match v["type"].as_str() {
            Some("content_block_delta") if v["delta"]["type"] == "text_delta" => {
                Piece::Text(v["delta"]["text"].as_str().unwrap_or("").to_string())
            }
            Some("message_delta") => match v["delta"]["stop_reason"].as_str() {
                Some(r) => Piece::Stop(r.to_string()),
                None => Piece::Nothing,
            },
            _ => Piece::Nothing,
        },
        _ => {
            let c = &v["choices"][0];
            if let Some(t) = c["delta"]["content"].as_str() {
                if !t.is_empty() {
                    return Piece::Text(t.to_string());
                }
            }
            match c["finish_reason"].as_str() {
                Some(r) => Piece::Stop(r.to_string()),
                None => Piece::Nothing,
            }
        }
    }
}

/// One explanation. `base_override` is the built-in server's address. Each piece of text is
/// passed to `on_text` as it arrives; the whole text is returned.
pub fn ask(
    a: &Ask,
    base_override: Option<&str>,
    mut on_text: impl FnMut(&str),
) -> Result<String, String> {
    let p = Provider::parse(&a.provider)?;
    let endpoint = base_override.unwrap_or(&a.endpoint);
    let base = base(p, endpoint)?;
    let url = match p {
        Provider::Claude => format!("{base}/v1/messages"),
        Provider::OpenAi => format!("{base}/v1/chat/completions"),
        _ => format!("{base}/chat/completions"),
    };
    let key = stored_key(p)?;
    let mut req = with_auth(p, client(p, 180)?.post(&url), key.as_deref())?
        .header("content-type", "application/json")
        .header("accept", "text/event-stream");
    if p == Provider::Claude && claude_takes_fallbacks(&a.model) {
        req = req.header("anthropic-beta", "server-side-fallback-2026-07-01");
    }
    let resp = req
        .body(request_body(p, a).to_string())
        .send()
        .map_err(|e| network_error(p, endpoint, &e))?;
    let resp = check(p, resp, &a.model)?;
    let mut text = String::new();
    let mut stop = String::new();
    for line in BufReader::new(resp).lines() {
        let line = line.map_err(|_| {
            format!(
                "{} stopped in the middle of the answer. Try again.",
                p.who()
            )
        })?;
        let Some(data) = line.strip_prefix("data:") else {
            continue;
        };
        match read_event(p, data.trim()) {
            Piece::Text(t) => {
                text.push_str(&t);
                on_text(&t);
            }
            Piece::Stop(r) => stop = r,
            Piece::Error(status, m) => {
                return Err(api_error(
                    p,
                    status,
                    &json!({ "error": { "message": m } }).to_string(),
                    &a.model,
                ))
            }
            Piece::Nothing => {}
        }
    }
    if stop == "refusal" {
        return Err(format!("{} declined to explain this step.", p.who()));
    }
    finish(p, text, &stop)
}

/// The whole answer, or why there is none. One that reached the length limit says so.
fn finish(p: Provider, text: String, stop: &str) -> Result<String, String> {
    let cut = matches!(stop, "max_tokens" | "length");
    if text.trim().is_empty() {
        return Err(if cut {
            format!(
                "{} used the whole length limit before it began to answer. Try again, or pick another model in Settings.",
                p.who()
            )
        } else {
            format!("{} gave no answer. Try again.", p.who())
        });
    }
    if cut {
        return Ok(format!(
            "{}…\n\n(The answer was cut off here: it reached the length limit.)",
            text.trim_end()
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

    #[test]
    fn cloud_providers_only_reach_their_own_host() {
        assert_eq!(
            base(Provider::Claude, "http://evil.example").unwrap(),
            ANTHROPIC
        );
        assert_eq!(
            base(Provider::OpenAi, "http://localhost:1").unwrap(),
            OPENAI
        );
        assert!(base(Provider::Local, "https://api.example.com/v1").is_err());
        assert!(base(Provider::Builtin, "http://10.0.0.2:9931").is_err());
    }

    #[test]
    fn shows_only_the_last_four_characters() {
        assert_eq!(last_four("test-key-abcdefgh3fA9"), "3fA9");
        assert_eq!(last_four("ab"), "ab");
        assert!(clean_key("  test-key-abcdefghijklmnop  ").is_ok());
        assert!(clean_key("short").is_err());
        assert!(clean_key("test-key abcdefghijklmnop").is_err());
    }

    fn ask(provider: &str, model: &str) -> Ask {
        Ask {
            provider: provider.into(),
            model: model.into(),
            endpoint: String::new(),
            system: "S".into(),
            user: "U".into(),
            max_tokens: 400,
        }
    }

    #[test]
    fn builds_a_claude_request() {
        let b = request_body(Provider::Claude, &ask("claude", "claude-haiku-5-5"));
        assert_eq!(b["system"], "S");
        assert_eq!(b["messages"][0]["content"], "U");
        assert_eq!(b["output_config"]["effort"], "low");
        assert!(b.get("temperature").is_none());
        assert!(b.get("fallbacks").is_none());
        let s = request_body(Provider::Claude, &ask("claude", "claude-sonnet-5-5"));
        assert_eq!(s["fallbacks"], "default");
        let old = request_body(Provider::Claude, &ask("claude", "claude-haiku-4-5"));
        assert!(old.get("output_config").is_none());
        assert_eq!(claude_version("claude-sonnet-4-20250514"), Some((4, 0)));
        assert_eq!(claude_version("claude-3-5-haiku-20241022"), Some((3, 5)));
        assert!(claude_takes_effort("claude-opus-4-6"));
        assert!(!claude_takes_effort("claude-3-7-sonnet-latest"));
    }

    #[test]
    fn builds_an_openai_request() {
        let b = request_body(Provider::OpenAi, &ask("openai", "gpt-5.4-mini"));
        assert_eq!(b["max_completion_tokens"], 400);
        assert_eq!(b["reasoning_effort"], "low");
        assert_eq!(b["messages"][0]["role"], "system");
        let old = request_body(Provider::OpenAi, &ask("openai", "gpt-4.1-mini"));
        assert_eq!(old["max_tokens"], 400);
        assert!(old.get("reasoning_effort").is_none());
    }

    #[test]
    fn reads_stream_events() {
        let c = Provider::Claude;
        assert_eq!(
            read_event(
                c,
                r#"{"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Hi"}}"#
            ),
            Piece::Text("Hi".into())
        );
        assert_eq!(
            read_event(
                c,
                r#"{"type":"content_block_delta","index":0,"delta":{"type":"thinking_delta","thinking":""}}"#
            ),
            Piece::Nothing
        );
        assert_eq!(
            read_event(
                c,
                r#"{"type":"message_delta","delta":{"stop_reason":"refusal"}}"#
            ),
            Piece::Stop("refusal".into())
        );
        assert_eq!(
            read_event(
                c,
                r#"{"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}"#
            ),
            Piece::Error(529, "Overloaded".into())
        );
        let o = Provider::OpenAi;
        assert_eq!(
            read_event(o, r#"{"choices":[{"delta":{"content":"x"}}]}"#),
            Piece::Text("x".into())
        );
        assert_eq!(
            read_event(o, r#"{"choices":[{"delta":{},"finish_reason":"stop"}]}"#),
            Piece::Stop("stop".into())
        );
        assert_eq!(read_event(o, "[DONE]"), Piece::Nothing);
    }

    #[test]
    fn asks_for_the_fallback_where_the_model_takes_it() {
        for m in [
            "claude-opus-5",
            "claude-opus-5-5",
            "claude-opus-5-6",
            "claude-sonnet-5-5",
            "claude-sonnet-5-6",
            "claude-fable-5-2",
        ] {
            assert!(claude_takes_fallbacks(m), "{m}");
        }
        for m in [
            "claude-haiku-5-5",
            "claude-opus-4-8",
            "claude-sonnet-5",
            "claude-sonnet-4-20250514",
            "claude-fable-5",
        ] {
            assert!(!claude_takes_fallbacks(m), "{m}");
        }
    }

    #[test]
    fn says_when_an_answer_was_cut_off() {
        let p = Provider::Claude;
        assert_eq!(finish(p, "All.".into(), "end_turn").unwrap(), "All.");
        assert!(finish(p, "Half a".into(), "max_tokens")
            .unwrap()
            .starts_with("Half a…"));
        assert!(finish(Provider::Local, "Half".into(), "length")
            .unwrap()
            .contains("cut off"));
        assert!(finish(p, " ".into(), "max_tokens")
            .unwrap_err()
            .contains("length limit"));
        assert!(finish(p, String::new(), "end_turn")
            .unwrap_err()
            .contains("no answer"));
    }

    #[test]
    fn explains_errors_in_a_stream() {
        let said = |p, data| match read_event(p, data) {
            Piece::Error(status, m) => api_error(
                p,
                status,
                &json!({ "error": { "message": m } }).to_string(),
                "m",
            ),
            other => panic!("{other:?}"),
        };
        assert!(said(
            Provider::Claude,
            r#"{"type":"error","error":{"type":"rate_limit_error","message":"Slow down"}}"#
        )
        .contains("too many requests"));
        assert!(said(
            Provider::OpenAi,
            r#"{"error":{"type":"invalid_request_error","code":"insufficient_quota","message":"x"}}"#
        )
        .contains("out of credit"));
        assert!(said(
            Provider::Local,
            r#"{"error":{"message":"the request exceeds the context size"}}"#
        )
        .contains("exceeds the context size"));
    }

    #[test]
    fn explains_errors_plainly() {
        assert_eq!(
            api_error(Provider::Claude, 401, "", "m"),
            "Anthropic did not accept the key. Check it in Settings."
        );
        assert_eq!(
            api_error(
                Provider::Claude,
                400,
                r#"{"type":"error","error":{"type":"invalid_request_error","message":"Your credit balance is too low to access the Anthropic API."}}"#,
                "m"
            ),
            "Your Anthropic account is out of credit."
        );
        assert_eq!(
            api_error(
                Provider::OpenAi,
                429,
                r#"{"error":{"code":"insufficient_quota"}}"#,
                "m"
            ),
            "Your OpenAI account is out of credit."
        );
        assert!(api_error(Provider::OpenAi, 404, "", "gpt-x").contains("gpt-x"));
        assert!(api_error(Provider::Claude, 529, "", "m").contains("busy"));
    }

    /// Needs LM Studio running on port 1234: `cargo test -- --ignored`.
    #[test]
    #[ignore]
    fn talks_to_a_running_local_server() {
        let models = list_models(Provider::Local, "http://localhost:1234/v1", None).unwrap();
        assert!(!models.is_empty());
        let mut a = ask("local", "");
        a.endpoint = "http://localhost:1234/v1".into();
        a.user = "Answer with the word OK.".into();
        a.max_tokens = 5;
        let mut pieces = 0;
        let text = super::ask(&a, None, |_| pieces += 1).unwrap();
        assert!(!text.is_empty() && pieces > 0);
    }
}
