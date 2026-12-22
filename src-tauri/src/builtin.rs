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

// The built-in model: llama.cpp's llama-server and a small model, both downloaded only when the
// user turns Built-in on (not shipped in the installer). Every download is a pinned file checked
// against a SHA-256 written here, so a changed or damaged file is refused. Downloads go on from
// where they stopped. The server listens on 127.0.0.1 only, starts on the first explanation and
// stops after 5 minutes without use, or when Margin quits.

use serde::Serialize;
use sha2::{Digest, Sha256};
use std::fs;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, MutexGuard, Once, PoisonError};
use std::time::{Duration, Instant};

/// The llama.cpp build: release v1.1.1 is build b12977 (2026-12-04).
pub const LLAMA_BUILD: &str = "b12977";

struct Pinned {
    url: &'static str,
    sha256: &'static str,
    bytes: u64,
}

/// The llama.cpp archive for this computer. CPU builds on Windows and Linux run everywhere; the
/// macOS builds use the GPU (Metal).
fn llama_archive() -> Option<Pinned> {
    let p = |url: &'static str, sha256, bytes| Pinned { url, sha256, bytes };
    #[cfg(all(target_os = "macos", target_arch = "aarch64"))]
    return Some(p("https://github.com/ggml-org/llama.cpp/releases/download/b12977/llama-b12977-bin-macos-arm64.tar.gz", "3eca6041c3a4e1a42c56136c34b88c55f5dc52028b8947f3e688548de1d7b1c9", 17066377));
    #[cfg(all(target_os = "windows", target_arch = "x86_64"))]
    return Some(p("https://github.com/ggml-org/llama.cpp/releases/download/b12977/llama-b12977-bin-win-cpu-x64.zip", "1c61e1b217253870cd32b1f8b066c8d9873776b30a3f26720f33468361dd78f8", 25598865));
    #[cfg(all(target_os = "windows", target_arch = "aarch64"))]
    return Some(p("https://github.com/ggml-org/llama.cpp/releases/download/b12977/llama-b12977-bin-win-cpu-arm64.zip", "623c2062368a14660c16d837c6b9c71e36981f21ed0bb80e226ac631552f0782", 13533655));
    #[cfg(all(target_os = "linux", target_arch = "x86_64"))]
    return Some(p("https://github.com/ggml-org/llama.cpp/releases/download/b12977/llama-b12977-bin-ubuntu-x64.tar.gz", "59087e9af2e630a53bc41949c297b69a34d8c2b5aa6b60e1aa1fe11804d0a76b", 23770604));
    #[cfg(all(target_os = "linux", target_arch = "aarch64"))]
    return Some(p("https://github.com/ggml-org/llama.cpp/releases/download/b12977/llama-b12977-bin-ubuntu-arm64.tar.gz", "529eec8ca95e3efda5bfe0adc5d9b14ea034dfeb43d6916028f75e74aa071b8d", 19314037));
    #[allow(unreachable_code)]
    None
}

/// The two models (Qwen3.5, Apache 2.0), pinned to a commit of the repository.
struct ModelFile {
    id: &'static str,
    file: &'static str,
    file_url: &'static str,
    sha256: &'static str,
    bytes: u64,
}

const MODELS: [ModelFile; 2] = [
    ModelFile {
        id: "small",
        file: "Qwen3.5-4B-Q4_K_M.gguf",
        file_url: "https://huggingface.co/lmstudio-community/Qwen3.5-4B-GGUF/resolve/f9f88ac3e234be915e23811a6d28ea287bdb927e/Qwen3.5-4B-Q4_K_M.gguf",
        sha256: "25082a7dd3776cc3c741c6347d3bd04523f05796607b3fbc32fa3a25dfa1418c",
        bytes: 2707513696,
    },
    ModelFile {
        id: "large",
        file: "Qwen3.5-9B-Q4_K_M.gguf",
        file_url: "https://huggingface.co/lmstudio-community/Qwen3.5-9B-GGUF/resolve/1379f25c6b505a3fc737bd7818cb09389cf807c1/Qwen3.5-9B-Q4_K_M.gguf",
        sha256: "cd76ec205963b3b33350093e6904d9de16c4e666fd104e1f632d25c7f15f2a13",
        bytes: 5627044256,
    },
];

fn model(id: &str) -> Result<&'static ModelFile, String> {
    MODELS
        .iter()
        .find(|m| m.id == id)
        .ok_or_else(|| format!("Unknown model “{id}”."))
}

// ---------- where things are ----------

fn ai_dir(data: &Path) -> PathBuf {
    data.join("ai")
}
fn llama_dir(data: &Path) -> PathBuf {
    ai_dir(data).join(format!("llama-{LLAMA_BUILD}"))
}
fn models_dir(data: &Path) -> PathBuf {
    ai_dir(data).join("models")
}
fn server_name() -> &'static str {
    if cfg!(windows) {
        "llama-server.exe"
    } else {
        "llama-server"
    }
}

/// The llama-server binary, once downloaded and unpacked.
fn server_binary(data: &Path) -> Option<PathBuf> {
    find_file(&llama_dir(data), server_name(), 3)
}

fn find_file(dir: &Path, name: &str, depth: u32) -> Option<PathBuf> {
    let entries = fs::read_dir(dir).ok()?;
    let mut dirs = Vec::new();
    for e in entries.flatten() {
        let path = e.path();
        if path.file_name().is_some_and(|n| n == name) && path.is_file() {
            return Some(path);
        }
        if path.is_dir() {
            dirs.push(path);
        }
    }
    if depth == 0 {
        return None;
    }
    dirs.iter().find_map(|d| find_file(d, name, depth - 1))
}

fn part_len(path: &Path) -> u64 {
    fs::metadata(part_path(path)).map(|m| m.len()).unwrap_or(0)
}
fn part_path(path: &Path) -> PathBuf {
    let mut p = path.as_os_str().to_owned();
    p.push(".part");
    PathBuf::from(p)
}

// ---------- status ----------

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelStatus {
    id: &'static str,
    bytes: u64,
    ready: bool,
    /// Bytes of an unfinished download.
    partial: u64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    /// llama.cpp is available for this computer.
    supported: bool,
    llama: bool,
    llama_bytes: u64,
    models: Vec<ModelStatus>,
    /// The model the server runs now, if it runs.
    running: Option<String>,
    /// A download is going on (it may have been started from another window state).
    downloading: bool,
}

pub fn status(data: &Path) -> Status {
    let models = MODELS
        .iter()
        .map(|m| {
            let path = models_dir(data).join(m.file);
            ModelStatus {
                id: m.id,
                bytes: m.bytes,
                ready: path.is_file(),
                partial: part_len(&path),
            }
        })
        .collect();
    let running = server()
        .as_ref()
        .filter(|r| r.ready)
        .map(|r| r.model.clone());
    Status {
        supported: llama_archive().is_some(),
        llama: server_binary(data).is_some(),
        llama_bytes: llama_archive().map(|a| a.bytes).unwrap_or(0),
        models,
        running,
        downloading: DOWNLOADING.load(Ordering::SeqCst),
    }
}

// ---------- downloads ----------

static CANCEL: AtomicBool = AtomicBool::new(false);

pub fn cancel() {
    CANCEL.store(true, Ordering::SeqCst);
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Progress {
    /// "llama", "small" or "large".
    pub what: String,
    pub done: u64,
    pub total: u64,
}

/// Only these hosts may serve a download, also after a redirect (GitHub and Hugging Face send
/// the file from their own storage hosts).
pub fn download_host_allowed(url: &reqwest::Url) -> bool {
    if url.scheme() != "https" {
        return false;
    }
    let host = url.host_str().unwrap_or("");
    [
        "github.com",
        "githubusercontent.com",
        "huggingface.co",
        "hf.co",
    ]
    .iter()
    .any(|h| host == *h || host.ends_with(&format!(".{h}")))
}

fn download_client() -> Result<reqwest::blocking::Client, String> {
    reqwest::blocking::Client::builder()
        .redirect(reqwest::redirect::Policy::custom(|attempt| {
            if attempt.previous().len() > 8 || !download_host_allowed(attempt.url()) {
                attempt.stop()
            } else {
                attempt.follow()
            }
        }))
        .connect_timeout(Duration::from_secs(15))
        .user_agent(concat!("Margin/", env!("CARGO_PKG_VERSION")))
        .build()
        .map_err(|e| e.to_string())
}

const CANCELLED: &str = "Cancelled.";

/// Downloads `url` to `dest`, going on from an unfinished `.part` file, and checks the SHA-256.
/// `dest` appears only when the whole file is there and correct.
fn fetch(
    url: &str,
    sha256: &str,
    bytes: u64,
    dest: &Path,
    progress: &dyn Fn(u64, u64),
) -> Result<(), String> {
    if dest.is_file() {
        return Ok(());
    }
    if let Some(dir) = dest.parent() {
        fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    let part = part_path(dest);
    let mut hasher = Sha256::new();
    let mut have = fs::metadata(&part).map(|m| m.len()).unwrap_or(0);
    if have > bytes {
        fs::remove_file(&part).ok();
        have = 0;
    }
    if have > 0 {
        // what is already there counts towards the checksum
        let mut f = fs::File::open(&part).map_err(|e| e.to_string())?;
        let mut buf = vec![0u8; 1 << 20];
        loop {
            let n = f.read(&mut buf).map_err(|e| e.to_string())?;
            if n == 0 {
                break;
            }
            hasher.update(&buf[..n]);
        }
    }
    if have == bytes {
        // all of it was there already (Margin was closed just before the check)
        return keep(&part, dest, have, bytes, &hex(&hasher.finalize()), sha256);
    }
    let url_parsed = reqwest::Url::parse(url).map_err(|e| e.to_string())?;
    if !download_host_allowed(&url_parsed) {
        return Err("This download address is not allowed.".into());
    }
    let mut req = download_client()?.get(url);
    if have > 0 {
        req = req.header("Range", format!("bytes={have}-"));
    }
    let mut resp = req.send().map_err(|_| {
        "No internet connection, or the download could not start. Try again.".to_string()
    })?;
    let status = resp.status().as_u16();
    let mut file = if status == 206 && have > 0 {
        fs::OpenOptions::new()
            .append(true)
            .open(&part)
            .map_err(|e| e.to_string())?
    } else if status == 200 {
        hasher = Sha256::new();
        have = 0;
        fs::File::create(&part).map_err(|e| e.to_string())?
    } else {
        return Err(format!("The download failed ({status}). Try again later."));
    };
    let mut buf = vec![0u8; 256 * 1024];
    let mut last = Instant::now();
    progress(have, bytes);
    loop {
        if CANCEL.load(Ordering::SeqCst) {
            return Err(CANCELLED.into());
        }
        let n = resp.read(&mut buf).map_err(|_| {
            "The download stopped. Try again: it goes on from where it was.".to_string()
        })?;
        if n == 0 {
            break;
        }
        file.write_all(&buf[..n])
            .map_err(|e| format!("The file could not be saved ({e}). Is the disk full?"))?;
        hasher.update(&buf[..n]);
        have += n as u64;
        if last.elapsed() > Duration::from_millis(200) {
            progress(have, bytes);
            last = Instant::now();
        }
    }
    file.sync_all().map_err(|e| e.to_string())?;
    drop(file);
    progress(have, bytes);
    keep(&part, dest, have, bytes, &hex(&hasher.finalize()), sha256)
}

/// Gives a downloaded `.part` its real name if it is whole and correct. One that is too short is
/// left to go on from; a wrong one is deleted.
fn keep(
    part: &Path,
    dest: &Path,
    have: u64,
    bytes: u64,
    got: &str,
    sha256: &str,
) -> Result<(), String> {
    if have < bytes {
        return Err("The download stopped. Try again: it goes on from where it was.".into());
    }
    if have > bytes || got != sha256 {
        fs::remove_file(part).ok();
        return Err(
            "The downloaded file was not the expected one, so it was deleted. Try again.".into(),
        );
    }
    fs::rename(part, dest).map_err(|e| e.to_string())
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// Unpacks the llama.cpp archive into its folder.
fn unpack(archive: &Path, into: &Path) -> Result<(), String> {
    let tmp = into.with_extension("unpacking");
    fs::remove_dir_all(&tmp).ok();
    fs::create_dir_all(&tmp).map_err(|e| e.to_string())?;
    let name = archive.to_string_lossy();
    let f = fs::File::open(archive).map_err(|e| e.to_string())?;
    if name.ends_with(".zip") {
        let mut zip = zip::ZipArchive::new(f).map_err(|e| e.to_string())?;
        for i in 0..zip.len() {
            let mut entry = zip.by_index(i).map_err(|e| e.to_string())?;
            let Some(rel) = entry.enclosed_name() else {
                continue;
            };
            let out = tmp.join(rel);
            if entry.is_dir() {
                fs::create_dir_all(&out).map_err(|e| e.to_string())?;
                continue;
            }
            if let Some(d) = out.parent() {
                fs::create_dir_all(d).map_err(|e| e.to_string())?;
            }
            let mut w = fs::File::create(&out).map_err(|e| e.to_string())?;
            std::io::copy(&mut entry, &mut w).map_err(|e| e.to_string())?;
        }
    } else {
        let mut tar = tar::Archive::new(flate2::read::GzDecoder::new(f));
        for entry in tar.entries().map_err(|e| e.to_string())? {
            let mut entry = entry.map_err(|e| e.to_string())?;
            // unpack_in refuses paths that would land outside the folder
            entry.unpack_in(&tmp).map_err(|e| e.to_string())?;
        }
    }
    let server =
        find_file(&tmp, server_name(), 3).ok_or("The llama.cpp download has no llama-server.")?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(&server, fs::Permissions::from_mode(0o755))
            .map_err(|e| e.to_string())?;
    }
    let _ = server;
    fs::remove_dir_all(into).ok();
    fs::rename(&tmp, into).map_err(|e| e.to_string())
}

/// Downloads llama.cpp (if needed) and the chosen model, reporting progress.
pub fn download(data: &Path, id: &str, progress: &dyn Fn(Progress)) -> Result<(), String> {
    if DOWNLOADING.swap(true, Ordering::SeqCst) {
        return Err("A download is already running.".into());
    }
    // (also if the download panics: otherwise none could start until Margin is restarted)
    struct Done;
    impl Drop for Done {
        fn drop(&mut self) {
            DOWNLOADING.store(false, Ordering::SeqCst);
        }
    }
    let _done = Done;
    CANCEL.store(false, Ordering::SeqCst);
    download_inner(data, id, progress)
}

static DOWNLOADING: AtomicBool = AtomicBool::new(false);

/// `id` is "small", "large", or "llama" for llama.cpp alone (for the user's own model file).
fn download_inner(data: &Path, id: &str, progress: &dyn Fn(Progress)) -> Result<(), String> {
    let m = if id == "llama" {
        None
    } else {
        Some(model(id)?)
    };
    if server_binary(data).is_none() {
        let a = llama_archive().ok_or("The built-in model is not available for this computer.")?;
        let file = a.url.rsplit('/').next().unwrap_or("llama.tar.gz");
        let archive = ai_dir(data).join("downloads").join(file);
        fetch(a.url, a.sha256, a.bytes, &archive, &|done, total| {
            progress(Progress {
                what: "llama".into(),
                done,
                total,
            })
        })?;
        unpack(&archive, &llama_dir(data))?;
        fs::remove_file(&archive).ok();
        // older llama.cpp folders from earlier Margin versions
        if let Ok(entries) = fs::read_dir(ai_dir(data)) {
            for e in entries.flatten() {
                let n = e.file_name().to_string_lossy().to_string();
                if n.starts_with("llama-") && e.path() != llama_dir(data) {
                    fs::remove_dir_all(e.path()).ok();
                }
            }
        }
    }
    let Some(m) = m else {
        return Ok(());
    };
    fetch(
        m.file_url,
        m.sha256,
        m.bytes,
        &models_dir(data).join(m.file),
        &|done, total| {
            progress(Progress {
                what: id.into(),
                done,
                total,
            })
        },
    )
}

/// Deletes one model ("small", "large", or its unfinished download), or everything Built-in
/// downloaded (`None`): llama.cpp and both models. A model file the user picked is never touched.
pub fn delete(data: &Path, id: Option<&str>) -> Result<(), String> {
    stop();
    match id {
        Some(id) => {
            let path = models_dir(data).join(model(id)?.file);
            fs::remove_file(part_path(&path)).ok();
            if path.exists() {
                fs::remove_file(&path).map_err(|e| e.to_string())?;
            }
            Ok(())
        }
        None => {
            let dir = ai_dir(data);
            if dir.exists() {
                fs::remove_dir_all(&dir).map_err(|e| e.to_string())?;
            }
            Ok(())
        }
    }
}

// ---------- the server ----------

struct Running {
    child: Child,
    port: u16,
    /// "small", "large" or the path of the user's own file.
    model: String,
    /// False while the model loads.
    ready: bool,
    last_used: Instant,
}

impl Running {
    fn kill(mut self) {
        self.child.kill().ok();
        self.child.wait().ok();
    }
}

static SERVER: Mutex<Option<Running>> = Mutex::new(None);
/// Held while a server starts, so two are never started at once. SERVER itself is only held for
/// a moment at a time: Settings and quitting must not wait for a model to load.
static STARTING: Mutex<()> = Mutex::new(());
static WATCH: Once = Once::new();
const IDLE: Duration = Duration::from_secs(5 * 60);

fn server() -> MutexGuard<'static, Option<Running>> {
    SERVER.lock().unwrap_or_else(PoisonError::into_inner)
}

/// The model file for "small", "large" or a .gguf path the user picked.
fn model_path(data: &Path, choice: &str) -> Result<PathBuf, String> {
    if choice == "small" || choice == "large" {
        let path = models_dir(data).join(model(choice)?.file);
        return if path.is_file() {
            Ok(path)
        } else {
            Err("The built-in model is not downloaded yet. Download it in Settings.".into())
        };
    }
    let path = PathBuf::from(choice);
    let is_gguf = path
        .extension()
        .is_some_and(|e| e.eq_ignore_ascii_case("gguf"));
    if !is_gguf || !path.is_file() {
        return Err("The model file could not be found. Pick it again in Settings.".into());
    }
    Ok(path)
}

fn free_port() -> Result<u16, String> {
    let l = std::net::TcpListener::bind("127.0.0.1:0").map_err(|e| e.to_string())?;
    Ok(l.local_addr().map_err(|e| e.to_string())?.port())
}

fn healthy(port: u16) -> bool {
    let Ok(c) = reqwest::blocking::Client::builder()
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(2))
        .build()
    else {
        return false;
    };
    c.get(format!("http://127.0.0.1:{port}/health"))
        .send()
        .map(|r| r.status().is_success())
        .unwrap_or(false)
}

/// The address of a running server for `choice`, starting it if needed.
pub fn ensure_running(data: &Path, choice: &str) -> Result<String, String> {
    let path = model_path(data, choice)?;
    let binary = server_binary(data)
        .ok_or("llama.cpp is not downloaded yet. Download the built-in model in Settings.")?;
    let _one = STARTING.lock().unwrap_or_else(PoisonError::into_inner);
    let old = {
        let mut now = server();
        if let Some(r) = now.as_mut() {
            if r.model == choice && matches!(r.child.try_wait(), Ok(None)) {
                r.last_used = Instant::now();
                return Ok(format!("http://127.0.0.1:{}/v1", r.port));
            }
        }
        now.take()
    };
    if let Some(r) = old {
        r.kill();
    }
    let port = free_port()?;
    let log = fs::File::create(ai_dir(data).join("llama-server.log")).map_err(|e| e.to_string())?;
    let mut cmd = Command::new(&binary);
    cmd.arg("--model")
        .arg(&path)
        .args(["--host", "127.0.0.1", "--port", &port.to_string()])
        .args([
            "--ctx-size",
            "8192",
            "--parallel",
            "1",
            "--reasoning",
            "off",
        ])
        .args(["--no-webui", "--offline"])
        .current_dir(binary.parent().unwrap_or(Path::new(".")))
        .stdin(Stdio::null())
        .stdout(log.try_clone().map_err(|e| e.to_string())?)
        .stderr(log);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // no console window
    }
    let child = cmd
        .spawn()
        .map_err(|e| format!("The built-in model could not start ({e})."))?;
    let started = Instant::now();
    *server() = Some(Running {
        child,
        port,
        model: choice.to_string(),
        ready: false,
        last_used: started,
    });
    loop {
        let up = healthy(port);
        let mut now = server();
        // stopped meanwhile: Margin is quitting, or the model was deleted
        let Some(r) = now.as_mut() else {
            return Err("The built-in model was stopped.".into());
        };
        if up {
            r.ready = true;
            r.last_used = Instant::now();
            break;
        }
        if let Ok(Some(_)) = r.child.try_wait() {
            now.take();
            return Err("The built-in model could not start. The model file may not work with llama.cpp, or there is not enough memory.".into());
        }
        if started.elapsed() > Duration::from_secs(120) {
            if let Some(r) = now.take() {
                r.kill();
            }
            return Err("The built-in model took too long to start.".into());
        }
        drop(now);
        std::thread::sleep(Duration::from_millis(250));
    }
    WATCH.call_once(|| {
        std::thread::spawn(|| loop {
            std::thread::sleep(Duration::from_secs(30));
            let mut now = server();
            if now.as_ref().is_some_and(|r| r.last_used.elapsed() > IDLE) {
                if let Some(r) = now.take() {
                    r.kill();
                }
            }
        });
    });
    Ok(format!("http://127.0.0.1:{port}/v1"))
}

/// Marks the server as just used, so it is not stopped in the middle of a long answer.
pub fn touch() {
    if let Some(r) = server().as_mut() {
        r.last_used = Instant::now();
    }
}

/// Stops the server (idle, model deleted, or Margin quitting), also one that is still loading.
pub fn stop() {
    let old = server().take();
    if let Some(r) = old {
        r.kill();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn downloads_only_from_github_and_hugging_face() {
        let ok = |u: &str| download_host_allowed(&reqwest::Url::parse(u).unwrap());
        assert!(ok(
            "https://github.com/ggml-org/llama.cpp/releases/download/b1/x.zip"
        ));
        assert!(ok("https://release-assets.githubusercontent.com/x"));
        assert!(ok("https://huggingface.co/x"));
        assert!(ok("https://cas-bridge.xethub.hf.co/x"));
        assert!(!ok("http://huggingface.co/x"));
        assert!(!ok("https://huggingface.co.evil.example/x"));
        assert!(!ok("https://evilgithub.com/x"));
    }

    #[test]
    fn every_pinned_file_has_a_checksum() {
        for m in MODELS {
            assert_eq!(m.sha256.len(), 64);
            assert!(m.file_url.ends_with(m.file));
            assert!(m.file_url.contains("/resolve/") && !m.file_url.contains("/main/"));
        }
        let a = llama_archive().expect("this computer has a llama.cpp build");
        assert_eq!(a.sha256.len(), 64);
        assert!(a.url.contains(LLAMA_BUILD));
    }

    #[test]
    fn a_short_download_is_kept_and_a_wrong_one_deleted() {
        let dir = std::env::temp_dir().join(format!("margin-test-keep-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let dest = dir.join("model.gguf");
        let part = part_path(&dest);
        let sha = hex(&Sha256::digest(b"whole"));

        fs::write(&part, b"who").unwrap();
        assert!(keep(&part, &dest, 3, 5, "", &sha)
            .unwrap_err()
            .contains("goes on"));
        assert!(part.exists() && !dest.exists());

        fs::write(&part, b"wrong").unwrap();
        let bad = hex(&Sha256::digest(b"wrong"));
        assert!(keep(&part, &dest, 5, 5, &bad, &sha).is_err());
        assert!(!part.exists() && !dest.exists());

        // whole already: no request is made
        fs::write(&part, b"whole").unwrap();
        fetch("https://example.invalid/x", &sha, 5, &dest, &|_, _| {}).unwrap();
        assert!(dest.exists() && !part.exists());
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn picks_only_gguf_files() {
        let dir = std::env::temp_dir().join("margin-test-models");
        assert!(model_path(&dir, "small").is_err());
        assert!(model_path(&dir, "/etc/hosts").is_err());
        assert!(model_path(&dir, "medium").is_err());
    }
}
