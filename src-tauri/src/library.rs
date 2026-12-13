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

//! The exercise library: one SQLite file in the app's data folder.
//!
//! - `events` is append-only: folders and exercises being created, renamed, moved, trashed and
//!   restored. The UI folds them into the current tree (`packages/library`).
//! - `drafts` holds the working copy of each exercise (title, lines, last check's mark). Autosave
//!   overwrites it; it is the only table that is updated in place.
//! - `versions` is append-only: a copy of the exercise at real moments (a check, switching
//!   exercise, closing, a pause).
//!
//! Rows are only ever deleted by `purge`, which the UI calls for items that have been in the
//! Trash longer than the user's setting, or that the user deletes forever by hand, and by
//! `clear_history`, when the user clears the history in Settings (each exercise keeps its newest
//! version).

use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use std::path::Path;

const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at INTEGER NOT NULL,
  kind TEXT NOT NULL,
  subject TEXT NOT NULL,
  data TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS events_subject ON events(subject);
CREATE TABLE IF NOT EXISTS drafts (
  exercise TEXT PRIMARY KEY,
  at INTEGER NOT NULL,
  title TEXT NOT NULL,
  lines TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS versions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  exercise TEXT NOT NULL,
  at INTEGER NOT NULL,
  reason TEXT NOT NULL,
  title TEXT NOT NULL,
  lines TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS versions_exercise ON versions(exercise);
INSERT OR IGNORE INTO meta (key, value) VALUES ('schema', '1');
";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Event {
    pub id: i64,
    /// Milliseconds since 1970, from the UI's clock.
    pub at: i64,
    pub kind: String,
    /// The folder or exercise the event is about.
    pub subject: String,
    /// JSON, read only by the UI.
    pub data: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Draft {
    pub exercise: String,
    pub at: i64,
    pub title: String,
    /// JSON array of LaTeX lines.
    pub lines: String,
    /// The worst mark of the last check ("ok", "error", …), or "" if never checked.
    pub status: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Version {
    pub exercise: String,
    pub at: i64,
    pub reason: String,
    pub title: String,
    pub lines: String,
    pub status: String,
}

/// A saved version as it is read back, with its row id (for the history and the error profile).
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct StoredVersion {
    pub id: i64,
    pub exercise: String,
    pub at: i64,
    pub reason: String,
    pub title: String,
    pub lines: String,
    pub status: String,
}

#[derive(Debug, Serialize)]
pub struct Loaded {
    pub events: Vec<Event>,
    pub drafts: Vec<Draft>,
    pub versions: i64,
    pub bytes: i64,
}

pub struct Library {
    db: Connection,
}

impl Library {
    pub fn open(path: &Path) -> rusqlite::Result<Self> {
        let db = Connection::open(path)?;
        db.pragma_update(None, "journal_mode", "WAL")?;
        Self::init(db)
    }

    #[cfg(test)]
    pub fn in_memory() -> rusqlite::Result<Self> {
        Self::init(Connection::open_in_memory()?)
    }

    fn init(db: Connection) -> rusqlite::Result<Self> {
        db.execute_batch(SCHEMA)?;
        Ok(Self { db })
    }

    pub fn load(&self) -> rusqlite::Result<Loaded> {
        let mut stmt = self
            .db
            .prepare("SELECT id, at, kind, subject, data FROM events ORDER BY id")?;
        let events = stmt
            .query_map([], |r| {
                Ok(Event {
                    id: r.get(0)?,
                    at: r.get(1)?,
                    kind: r.get(2)?,
                    subject: r.get(3)?,
                    data: r.get(4)?,
                })
            })?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        let mut stmt = self
            .db
            .prepare("SELECT exercise, at, title, lines, status FROM drafts")?;
        let drafts = stmt
            .query_map([], |r| {
                Ok(Draft {
                    exercise: r.get(0)?,
                    at: r.get(1)?,
                    title: r.get(2)?,
                    lines: r.get(3)?,
                    status: r.get(4)?,
                })
            })?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        let (versions, bytes): (i64, i64) = self.db.query_row(
            "SELECT COUNT(*), COALESCE(SUM(LENGTH(lines) + LENGTH(title)), 0) FROM versions",
            [],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )?;
        Ok(Loaded {
            events,
            drafts,
            versions,
            bytes,
        })
    }

    pub fn append(
        &self,
        at: i64,
        kind: &str,
        subject: &str,
        data: &str,
    ) -> rusqlite::Result<Event> {
        self.db.execute(
            "INSERT INTO events (at, kind, subject, data) VALUES (?1, ?2, ?3, ?4)",
            params![at, kind, subject, data],
        )?;
        Ok(Event {
            id: self.db.last_insert_rowid(),
            at,
            kind: kind.into(),
            subject: subject.into(),
            data: data.into(),
        })
    }

    pub fn put_draft(&self, d: &Draft) -> rusqlite::Result<()> {
        self.db.execute(
            "INSERT INTO drafts (exercise, at, title, lines, status) VALUES (?1, ?2, ?3, ?4, ?5)
             ON CONFLICT(exercise) DO UPDATE SET at = ?2, title = ?3, lines = ?4, status = ?5",
            params![d.exercise, d.at, d.title, d.lines, d.status],
        )?;
        Ok(())
    }

    pub fn add_version(&self, v: &Version) -> rusqlite::Result<()> {
        self.db.execute(
            "INSERT INTO versions (exercise, at, reason, title, lines, status) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![v.exercise, v.at, v.reason, v.title, v.lines, v.status],
        )?;
        Ok(())
    }

    /// The saved versions of one exercise, or of all exercises, oldest first. Read only.
    pub fn versions(&self, exercise: Option<&str>) -> rusqlite::Result<Vec<StoredVersion>> {
        let mut stmt = self.db.prepare(
            "SELECT id, exercise, at, reason, title, lines, status FROM versions
             WHERE ?1 IS NULL OR exercise = ?1 ORDER BY at, id",
        )?;
        let rows = stmt.query_map([exercise], |r| {
            Ok(StoredVersion {
                id: r.get(0)?,
                exercise: r.get(1)?,
                at: r.get(2)?,
                reason: r.get(3)?,
                title: r.get(4)?,
                lines: r.get(5)?,
                status: r.get(6)?,
            })
        })?;
        rows.collect()
    }

    /// Deletes every version except the newest of each exercise, for good (Settings, "Clear
    /// history"). Returns how many were deleted. The file is then made smaller.
    pub fn clear_history(&mut self) -> rusqlite::Result<usize> {
        let n = self.db.execute(
            "DELETE FROM versions WHERE id NOT IN (SELECT MAX(id) FROM versions GROUP BY exercise)",
            [],
        )?;
        if n > 0 {
            self.db.execute_batch("VACUUM")?;
        }
        Ok(n)
    }

    /// Deletes everything about these folders and exercises, for good.
    pub fn purge(&mut self, subjects: &[String]) -> rusqlite::Result<()> {
        let tx = self.db.transaction()?;
        for s in subjects {
            tx.execute("DELETE FROM events WHERE subject = ?1", [s])?;
            tx.execute("DELETE FROM drafts WHERE exercise = ?1", [s])?;
            tx.execute("DELETE FROM versions WHERE exercise = ?1", [s])?;
        }
        tx.commit()
    }
}

/// Values the app kept in the webview's local storage under its old identifier
/// (`app.mathnotes.desktop`). Read from a copy, so the old files are never touched.
#[derive(Debug, Default, Serialize)]
pub struct Legacy {
    pub draft: Option<String>,
    pub settings: Option<String>,
}

pub fn read_legacy(webkit_dir: &Path, scratch: &Path) -> Legacy {
    let Some(file) = find_file(webkit_dir, "localstorage.sqlite3", 6) else {
        return Legacy::default();
    };
    let Some(dir) = file.parent() else {
        return Legacy::default();
    };
    if std::fs::create_dir_all(scratch).is_err() {
        return Legacy::default();
    }
    for name in [
        "localstorage.sqlite3",
        "localstorage.sqlite3-wal",
        "localstorage.sqlite3-shm",
    ] {
        let from = dir.join(name);
        if from.exists() && std::fs::copy(&from, scratch.join(name)).is_err() {
            return Legacy::default();
        }
    }
    let out = read_items(&scratch.join("localstorage.sqlite3")).unwrap_or_default();
    let _ = std::fs::remove_dir_all(scratch);
    out
}

fn read_items(path: &Path) -> rusqlite::Result<Legacy> {
    let db = Connection::open(path)?;
    let get = |key: &str| -> Option<String> {
        let bytes: Vec<u8> = db
            .query_row("SELECT value FROM ItemTable WHERE key = ?1", [key], |r| {
                r.get(0)
            })
            .ok()?;
        // WebKit stores the values as UTF-16, little-endian.
        let units: Vec<u16> = bytes
            .as_chunks::<2>()
            .0
            .iter()
            .map(|c| u16::from_le_bytes(*c))
            .collect();
        String::from_utf16(&units).ok()
    };
    Ok(Legacy {
        draft: get("margin.draft.v1"),
        settings: get("margin.settings.v1"),
    })
}

fn find_file(dir: &Path, name: &str, depth: u32) -> Option<std::path::PathBuf> {
    let entries = std::fs::read_dir(dir).ok()?;
    let mut dirs = Vec::new();
    for e in entries.flatten() {
        let p = e.path();
        if p.is_dir() {
            dirs.push(p);
        } else if p.file_name().is_some_and(|n| n == name) {
            return Some(p);
        }
    }
    if depth == 0 {
        return None;
    }
    dirs.into_iter()
        .find_map(|d| find_file(&d, name, depth - 1))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn draft(id: &str, title: &str) -> Draft {
        Draft {
            exercise: id.into(),
            at: 1,
            title: title.into(),
            lines: "[\"x\"]".into(),
            status: "ok".into(),
        }
    }

    #[test]
    fn appends_events_in_order() {
        let lib = Library::in_memory().unwrap();
        lib.append(1, "folder.create", "f1", "{\"name\":\"Calculus I\"}")
            .unwrap();
        lib.append(2, "exercise.create", "e1", "{\"folder\":\"f1\"}")
            .unwrap();
        let l = lib.load().unwrap();
        assert_eq!(
            l.events.iter().map(|e| e.kind.as_str()).collect::<Vec<_>>(),
            ["folder.create", "exercise.create"]
        );
        assert!(l.events[0].id < l.events[1].id);
    }

    #[test]
    fn a_draft_is_overwritten_and_versions_are_counted() {
        let lib = Library::in_memory().unwrap();
        lib.put_draft(&draft("e1", "First")).unwrap();
        lib.put_draft(&draft("e1", "Second")).unwrap();
        let v = Version {
            exercise: "e1".into(),
            at: 2,
            reason: "check".into(),
            title: "T".into(),
            lines: "[]".into(),
            status: "".into(),
        };
        lib.add_version(&v).unwrap();
        lib.add_version(&v).unwrap();
        let l = lib.load().unwrap();
        assert_eq!(l.drafts.len(), 1);
        assert_eq!(l.drafts[0].title, "Second");
        assert_eq!(l.versions, 2);
    }

    #[test]
    fn reads_versions_of_one_exercise_or_all() {
        let lib = Library::in_memory().unwrap();
        let v = |e: &str, at: i64| Version {
            exercise: e.into(),
            at,
            reason: "check".into(),
            title: "T".into(),
            lines: "[\"x\"]".into(),
            status: "ok".into(),
        };
        lib.add_version(&v("e1", 3)).unwrap();
        lib.add_version(&v("e2", 1)).unwrap();
        lib.add_version(&v("e1", 2)).unwrap();
        let one = lib.versions(Some("e1")).unwrap();
        assert_eq!(one.iter().map(|v| v.at).collect::<Vec<_>>(), [2, 3]);
        assert!(one.iter().all(|v| v.exercise == "e1" && v.id > 0));
        assert_eq!(lib.versions(None).unwrap().len(), 3);
    }

    #[test]
    fn clearing_the_history_keeps_the_newest_version_of_each_exercise() {
        let mut lib = Library::in_memory().unwrap();
        for (ex, at, title) in [
            ("a", 1, "a1"),
            ("b", 2, "b1"),
            ("a", 3, "a2"),
            ("a", 4, "a3"),
        ] {
            lib.add_version(&Version {
                exercise: ex.into(),
                at,
                reason: "check".into(),
                title: title.into(),
                lines: "[]".into(),
                status: String::new(),
            })
            .unwrap();
        }
        assert_eq!(lib.clear_history().unwrap(), 2);
        let left: Vec<String> = lib
            .versions(None)
            .unwrap()
            .into_iter()
            .map(|v| v.title)
            .collect();
        assert_eq!(left, ["b1", "a3"]);
        assert_eq!(lib.clear_history().unwrap(), 0);
    }

    #[test]
    fn purge_removes_only_the_given_subjects() {
        let mut lib = Library::in_memory().unwrap();
        lib.append(1, "exercise.create", "e1", "{}").unwrap();
        lib.append(1, "exercise.create", "e2", "{}").unwrap();
        lib.put_draft(&draft("e1", "A")).unwrap();
        lib.put_draft(&draft("e2", "B")).unwrap();
        lib.purge(&["e1".into()]).unwrap();
        let l = lib.load().unwrap();
        assert_eq!(l.events.len(), 1);
        assert_eq!(l.events[0].subject, "e2");
        assert_eq!(l.drafts.len(), 1);
        assert_eq!(l.drafts[0].exercise, "e2");
    }

    #[test]
    fn reads_utf16_values_from_webkit_storage() {
        let dir = std::env::temp_dir().join(format!("margin-legacy-test-{}", std::process::id()));
        let deep = dir.join("WebsiteData/Default/a/a/LocalStorage");
        std::fs::create_dir_all(&deep).unwrap();
        let db = Connection::open(deep.join("localstorage.sqlite3")).unwrap();
        db.execute_batch("CREATE TABLE ItemTable (key TEXT UNIQUE ON CONFLICT REPLACE, value BLOB NOT NULL ON CONFLICT FAIL);").unwrap();
        let utf16: Vec<u8> = "{\"title\":\"π\"}"
            .encode_utf16()
            .flat_map(|u| u.to_le_bytes())
            .collect();
        db.execute(
            "INSERT INTO ItemTable VALUES ('margin.draft.v1', ?1)",
            [utf16],
        )
        .unwrap();
        drop(db);
        let got = read_legacy(&dir, &dir.join("scratch"));
        assert_eq!(got.draft.as_deref(), Some("{\"title\":\"π\"}"));
        assert!(got.settings.is_none());
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
