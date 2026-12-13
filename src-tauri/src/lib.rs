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

// The Rust core: opens the window, keeps the exercise library (SQLite) and talks to a local AI
// server for the optional explanations. The checker runs in the webview.

mod ai;
mod library;

use library::{Draft, Event, Legacy, Library, Loaded, Version};
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::{AppHandle, Manager, State};

struct Store {
    lib: Mutex<Library>,
    path: PathBuf,
}

type Res<T> = Result<T, String>;
fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

#[tauri::command]
fn library_load(store: State<Store>) -> Res<Loaded> {
    store.lib.lock().map_err(err)?.load().map_err(err)
}

#[tauri::command]
fn library_append(
    store: State<Store>,
    at: i64,
    kind: String,
    subject: String,
    data: String,
) -> Res<Event> {
    store
        .lib
        .lock()
        .map_err(err)?
        .append(at, &kind, &subject, &data)
        .map_err(err)
}

#[tauri::command]
fn library_put_draft(store: State<Store>, draft: Draft) -> Res<()> {
    store
        .lib
        .lock()
        .map_err(err)?
        .put_draft(&draft)
        .map_err(err)
}

#[tauri::command]
fn library_add_version(store: State<Store>, version: Version) -> Res<()> {
    store
        .lib
        .lock()
        .map_err(err)?
        .add_version(&version)
        .map_err(err)
}

#[tauri::command]
fn library_purge(store: State<Store>, subjects: Vec<String>) -> Res<()> {
    store.lib.lock().map_err(err)?.purge(&subjects).map_err(err)
}

/// Shows the library file in Finder (or the file manager).
#[tauri::command]
fn library_reveal(store: State<Store>) -> Res<()> {
    let path = &store.path;
    #[cfg(target_os = "macos")]
    let r = std::process::Command::new("open")
        .arg("-R")
        .arg(path)
        .spawn();
    #[cfg(target_os = "windows")]
    let r = std::process::Command::new("explorer")
        .arg(format!("/select,{}", path.display()))
        .spawn();
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    let r = std::process::Command::new("xdg-open")
        .arg(path.parent().unwrap_or(path))
        .spawn();
    r.map(|_| ()).map_err(err)
}

/// A request to a local AI server (localhost only), off the main thread.
#[tauri::command]
async fn ai_request(method: String, url: String, body: Option<String>) -> Res<String> {
    tauri::async_runtime::spawn_blocking(move || ai::request(&method, &url, body.as_deref(), 120))
        .await
        .map_err(err)?
}

/// The draft and settings the app kept under its old identifier, read once to carry them over.
#[tauri::command]
fn legacy_storage(app: AppHandle) -> Legacy {
    let (Ok(home), Ok(cache)) = (app.path().home_dir(), app.path().app_cache_dir()) else {
        return Legacy::default();
    };
    library::read_legacy(
        &home.join("Library/WebKit/app.mathnotes.desktop"),
        &cache.join("legacy-copy"),
    )
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .setup(|app| {
            let dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&dir)?;
            // Debug builds use their own file, so testing never touches the real library.
            let name = if cfg!(debug_assertions) {
                "library-debug.sqlite3"
            } else {
                "library.sqlite3"
            };
            let path = dir.join(name);
            let lib = Library::open(&path)?;
            app.manage(Store {
                lib: Mutex::new(lib),
                path,
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            library_load,
            library_append,
            library_put_draft,
            library_add_version,
            library_purge,
            library_reveal,
            legacy_storage,
            ai_request
        ])
        .run(tauri::generate_context!())
        .expect("error while running the Margin app");
}
