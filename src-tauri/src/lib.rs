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
mod builtin;
mod library;

use library::{Draft, Event, Legacy, Library, Loaded, StoredVersion, Version};
use std::path::PathBuf;
use std::sync::{Arc, Mutex, PoisonError};
use tauri::ipc::Channel;
use tauri::{AppHandle, Manager, State};

/// The library, opened by the first command that needs it: if that fails, the page can say so
/// and try again. Commands run off the main thread, so a slow disk never freezes the window; the
/// page sends one write at a time, which keeps them in order.
struct Store {
    lib: Arc<Mutex<Option<Library>>>,
    path: PathBuf,
}

type Res<T> = Result<T, String>;
fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

async fn with_library<T: Send + 'static>(
    store: State<'_, Store>,
    f: impl FnOnce(&mut Library) -> rusqlite::Result<T> + Send + 'static,
) -> Res<T> {
    let (lib, path) = (store.lib.clone(), store.path.clone());
    blocking(move || {
        let mut guard = lib.lock().unwrap_or_else(PoisonError::into_inner);
        let lib = match guard.as_mut() {
            Some(open) => open,
            None => {
                if let Some(dir) = path.parent() {
                    std::fs::create_dir_all(dir).map_err(err)?;
                }
                guard.insert(Library::open(&path).map_err(err)?)
            }
        };
        f(lib).map_err(err)
    })
    .await
}

#[tauri::command]
async fn library_load(store: State<'_, Store>) -> Res<Loaded> {
    with_library(store, |l| l.load()).await
}

#[tauri::command]
async fn library_append(
    store: State<'_, Store>,
    at: i64,
    kind: String,
    subject: String,
    data: String,
) -> Res<Event> {
    with_library(store, move |l| l.append(at, &kind, &subject, &data)).await
}

#[tauri::command]
async fn library_put_draft(store: State<'_, Store>, draft: Draft) -> Res<()> {
    with_library(store, move |l| l.put_draft(&draft)).await
}

#[tauri::command]
async fn library_add_version(store: State<'_, Store>, version: Version) -> Res<()> {
    with_library(store, move |l| l.add_version(&version)).await
}

#[tauri::command]
async fn library_versions(
    store: State<'_, Store>,
    exercise: Option<String>,
) -> Res<Vec<StoredVersion>> {
    with_library(store, move |l| l.versions(exercise.as_deref())).await
}

#[tauri::command]
async fn library_purge(store: State<'_, Store>, subjects: Vec<String>) -> Res<()> {
    with_library(store, move |l| l.purge(&subjects)).await
}

/// Settings, "Clear history": deletes every version except the newest of each exercise.
#[tauri::command]
async fn library_clear_history(store: State<'_, Store>) -> Res<usize> {
    with_library(store, |l| l.clear_history()).await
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

fn data_dir(app: &AppHandle) -> Res<PathBuf> {
    app.path().app_data_dir().map_err(err)
}

/// Runs something slow (the disk, the keychain, a request) off the main thread.
async fn blocking<T: Send + 'static>(f: impl FnOnce() -> Res<T> + Send + 'static) -> Res<T> {
    tauri::async_runtime::spawn_blocking(f).await.map_err(err)?
}

/// Checks a pasted key with one free request (the list of models), then keeps it in the keychain.
#[tauri::command]
async fn ai_key_save(provider: String, key: String) -> Res<Vec<String>> {
    blocking(move || {
        let p = ai::Provider::parse(&provider)?;
        let key = ai::clean_key(&key)?;
        let models = ai::list_models(p, "", Some(&key))?;
        ai::key_set(p, &key)?;
        Ok(models)
    })
    .await
}

#[tauri::command]
async fn ai_key_hint(provider: String) -> Res<Option<String>> {
    blocking(move || ai::key_hint(ai::Provider::parse(&provider)?)).await
}

#[tauri::command]
async fn ai_key_remove(provider: String) -> Res<()> {
    blocking(move || ai::key_delete(ai::Provider::parse(&provider)?)).await
}

#[tauri::command]
async fn ai_models(provider: String, endpoint: String) -> Res<Vec<String>> {
    blocking(move || ai::list_models(ai::Provider::parse(&provider)?, &endpoint, None)).await
}

/// One explanation; its text is sent to `on_text` piece by piece as it arrives.
#[tauri::command]
async fn ai_ask(app: AppHandle, ask: ai::Ask, on_text: Channel<String>) -> Res<String> {
    let data = data_dir(&app)?;
    blocking(move || {
        let local = if ask.provider == "builtin" {
            Some(builtin::ensure_running(&data, &ask.model)?)
        } else {
            None
        };
        let r = ai::ask(&ask, local.as_deref(), |t| {
            on_text.send(t.to_string()).ok();
            if local.is_some() {
                builtin::touch();
            }
        });
        if local.is_some() {
            builtin::touch();
        }
        r
    })
    .await
}

#[tauri::command]
async fn builtin_status(app: AppHandle) -> Res<builtin::Status> {
    let data = data_dir(&app)?;
    blocking(move || Ok(builtin::status(&data))).await
}

#[tauri::command]
async fn builtin_download(
    app: AppHandle,
    model: String,
    on_progress: Channel<builtin::Progress>,
) -> Res<()> {
    let data = data_dir(&app)?;
    blocking(move || {
        builtin::download(&data, &model, &|p| {
            on_progress.send(p).ok();
        })
    })
    .await
}

#[tauri::command]
fn builtin_cancel() {
    builtin::cancel();
}

#[tauri::command]
async fn builtin_delete(app: AppHandle, model: Option<String>) -> Res<()> {
    let data = data_dir(&app)?;
    blocking(move || builtin::delete(&data, model.as_deref())).await
}

/// Prints the page (export to PDF, M6): the system's print window, where "Save as PDF" is.
#[tauri::command]
fn print_page(window: tauri::WebviewWindow) -> Res<()> {
    window.print().map_err(err)
}

/// Writes an exported .tex file where the user chose in the save dialog. Only .tex files.
#[tauri::command]
fn save_tex(path: String, contents: String) -> Res<()> {
    let p = std::path::Path::new(&path);
    if !p.is_absolute()
        || p.extension()
            .and_then(|e| e.to_str())
            .map(|e| e.eq_ignore_ascii_case("tex"))
            != Some(true)
    {
        return Err("Only a .tex file can be saved here.".into());
    }
    std::fs::write(p, contents).map_err(err)
}

/// Opens the notes of a release on GitHub in the browser (the update card's "What's new").
/// Only this one address is ever opened, with a version made of digits and dots.
#[tauri::command]
fn open_release_notes(version: String) -> Res<()> {
    if version.is_empty() || !version.chars().all(|c| c.is_ascii_digit() || c == '.') {
        return Err("Not a version number.".into());
    }
    let url = format!("https://github.com/ChonkieMonkie/margin/releases/tag/v{version}");
    #[cfg(target_os = "macos")]
    let r = std::process::Command::new("open").arg(&url).spawn();
    #[cfg(target_os = "windows")]
    let r = std::process::Command::new("explorer").arg(&url).spawn();
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    let r = std::process::Command::new("xdg-open").arg(&url).spawn();
    r.map(|_| ()).map_err(err)
}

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
    let builder = tauri::Builder::default();
    // One Margin at a time (user, 2026-12-14): starting it again brings the open window forward
    // instead of opening a second one on the same library. Registered first, as the plugin asks.
    #[cfg(desktop)]
    let builder = builder.plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
        if let Some(window) = app.get_webview_window("main") {
            let _ = window.unminimize();
            let _ = window.show();
            let _ = window.set_focus();
        }
    }));
    builder
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let dir = app.path().app_data_dir()?;
            // Debug builds use their own file, so testing never touches the real library.
            let name = if cfg!(debug_assertions) {
                "library-debug.sqlite3"
            } else {
                "library.sqlite3"
            };
            app.manage(Store {
                lib: Arc::new(Mutex::new(None)),
                path: dir.join(name),
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            library_load,
            library_append,
            library_put_draft,
            library_add_version,
            library_versions,
            library_purge,
            library_clear_history,
            library_reveal,
            legacy_storage,
            ai_key_save,
            ai_key_hint,
            ai_key_remove,
            ai_models,
            ai_ask,
            builtin_status,
            builtin_download,
            builtin_cancel,
            builtin_delete,
            open_release_notes,
            print_page,
            save_tex
        ])
        .build(tauri::generate_context!())
        .expect("error while starting the Margin app")
        .run(|_, event| {
            if let tauri::RunEvent::Exit = event {
                builtin::stop();
            }
        });
}

#[cfg(test)]
mod tests {
    /// Downloads llama.cpp and the small model into Margin's data folder (2.7 GB), then asks the
    /// built-in model for one explanation: `cargo test live_builtin -- --ignored --nocapture`.
    #[test]
    #[ignore]
    fn live_builtin() {
        let home = std::env::var("HOME").unwrap();
        let data =
            std::path::PathBuf::from(home).join("Library/Application Support/app.margin.desktop");
        let t0 = std::time::Instant::now();
        crate::builtin::download(&data, "small", &|p| {
            if p.done == p.total {
                println!("{} done: {} bytes", p.what, p.total);
            }
        })
        .unwrap();
        println!("downloaded in {:.0} s", t0.elapsed().as_secs_f64());
        let t1 = std::time::Instant::now();
        let base = crate::builtin::ensure_running(&data, "small").unwrap();
        println!("started in {:.1} s at {base}", t1.elapsed().as_secs_f64());
        let ask = crate::ai::Ask {
            provider: "builtin".into(),
            model: "small".into(),
            endpoint: String::new(),
            system: "You explain one step of a student's math solution. A computer algebra system has already checked the step and found what is wrong. Never judge whether the step is right yourself. Explain why the step goes wrong, in two or three short sentences.".into(),
            user: "1: $\\int_0^1 x e^x\\,dx$\n2: $= [x e^x]_0^1 + \\int_0^1 e^x\\,dx$\nKind of step: Integration by parts\nChecker's finding: Wrong sign in front of the integral.\nA correct version of line 2: $= [x e^x]_0^1 - \\int_0^1 e^x\\,dx$".into(),
            max_tokens: 400,
        };
        let t2 = std::time::Instant::now();
        let mut first = None;
        let text = crate::ai::ask(&ask, Some(&base), |_| {
            first.get_or_insert(t2.elapsed().as_secs_f64());
        })
        .unwrap();
        println!(
            "first text after {:.1} s, all in {:.1} s:\n{text}",
            first.unwrap_or(0.0),
            t2.elapsed().as_secs_f64()
        );
        crate::builtin::stop();
    }
}
