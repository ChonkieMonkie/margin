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
use std::sync::Mutex;
use tauri::ipc::Channel;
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
fn library_versions(store: State<Store>, exercise: Option<String>) -> Res<Vec<StoredVersion>> {
    store
        .lib
        .lock()
        .map_err(err)?
        .versions(exercise.as_deref())
        .map_err(err)
}

#[tauri::command]
fn library_purge(store: State<Store>, subjects: Vec<String>) -> Res<()> {
    store.lib.lock().map_err(err)?.purge(&subjects).map_err(err)
}

/// Settings, "Clear history": deletes every version except the newest of each exercise.
#[tauri::command]
fn library_clear_history(store: State<Store>) -> Res<usize> {
    store.lib.lock().map_err(err)?.clear_history().map_err(err)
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
fn data_dir(app: &AppHandle) -> Res<PathBuf> {
    app.path().app_data_dir().map_err(err)
}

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
fn builtin_status(app: AppHandle) -> Res<builtin::Status> {
    Ok(builtin::status(&data_dir(&app)?))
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
