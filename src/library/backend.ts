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

// Where the library is stored: SQLite through the Rust core in the app, local storage in the
// browser preview (development only). Both keep the same shape: append-only events, one draft per
// exercise, append-only versions.

import type { DraftRow, LibEvent, NewEvent } from '@margin/library';

export interface Version {
  exercise: string;
  at: number;
  reason: 'check' | 'switch' | 'close' | 'pause' | 'save' | 'restore';
  title: string;
  lines: string;
  status: string;
}

/** A saved version as read back, with its id. */
export interface StoredVersion extends Version {
  id: number;
}

export interface Loaded {
  events: LibEvent[];
  drafts: DraftRow[];
  versions: number;
  bytes: number;
}

export interface Backend {
  /** True in the app (the library file can be shown in Finder). */
  native: boolean;
  load(): Promise<Loaded>;
  append(at: number, e: NewEvent): Promise<LibEvent>;
  putDraft(d: DraftRow): Promise<void>;
  addVersion(v: Version): Promise<void>;
  /** The saved versions of one exercise, or of all, oldest first. */
  versions(exercise?: string): Promise<StoredVersion[]>;
  purge(subjects: string[]): Promise<void>;
  /** Deletes every version except the newest of each exercise; how many were deleted. */
  clearHistory(): Promise<number>;
  reveal(): Promise<void>;
}

export const inApp = () => '__TAURI_INTERNALS__' in window;

async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<T>(cmd, args);
}

const tauriBackend: Backend = {
  native: true,
  load: () => call<Loaded>('library_load'),
  append: (at, e) => call<LibEvent>('library_append', { at, kind: e.kind, subject: e.subject, data: e.data }),
  putDraft: (draft) => call('library_put_draft', { draft }),
  addVersion: (version) => call('library_add_version', { version }),
  versions: (exercise) => call<StoredVersion[]>('library_versions', { exercise: exercise ?? null }),
  purge: (subjects) => call('library_purge', { subjects }),
  clearHistory: () => call<number>('library_clear_history'),
  reveal: () => call('library_reveal'),
};

const PREVIEW_KEY = 'margin.library.preview.v1';
interface PreviewData {
  events: LibEvent[];
  drafts: Record<string, DraftRow>;
  versions: Version[];
}
function readPreview(): PreviewData {
  try {
    const d = JSON.parse(localStorage.getItem(PREVIEW_KEY) ?? '') as PreviewData;
    if (Array.isArray(d.events) && d.drafts && Array.isArray(d.versions)) return d;
  } catch {
    // Empty or broken: start over (preview only).
  }
  return { events: [], drafts: {}, versions: [] };
}
function writePreview(d: PreviewData) {
  localStorage.setItem(PREVIEW_KEY, JSON.stringify(d));
}

const previewBackend: Backend = {
  native: false,
  async load() {
    const d = readPreview();
    const bytes = d.versions.reduce((n, v) => n + v.lines.length + v.title.length, 0);
    return { events: d.events, drafts: Object.values(d.drafts), versions: d.versions.length, bytes };
  },
  async append(at, e) {
    const d = readPreview();
    const ev: LibEvent = { id: (d.events.at(-1)?.id ?? 0) + 1, at, ...e };
    d.events.push(ev);
    writePreview(d);
    return ev;
  },
  async putDraft(draft) {
    const d = readPreview();
    d.drafts[draft.exercise] = draft;
    writePreview(d);
  },
  async addVersion(v) {
    const d = readPreview();
    d.versions.push(v);
    writePreview(d);
  },
  async versions(exercise) {
    return readPreview()
      .versions.map((v, i) => ({ ...v, id: i + 1 }))
      .filter((v) => exercise === undefined || v.exercise === exercise)
      .sort((a, b) => a.at - b.at || a.id - b.id);
  },
  async purge(subjects) {
    const d = readPreview();
    const s = new Set(subjects);
    d.events = d.events.filter((e) => !s.has(e.subject));
    for (const id of subjects) delete d.drafts[id];
    d.versions = d.versions.filter((v) => !s.has(v.exercise));
    writePreview(d);
  },
  async clearHistory() {
    const d = readPreview();
    const newest = new Map<string, number>();
    d.versions.forEach((v, i) => newest.set(v.exercise, i));
    const keep = new Set(newest.values());
    const n = d.versions.length - keep.size;
    d.versions = d.versions.filter((_, i) => keep.has(i));
    writePreview(d);
    return n;
  },
  async reveal() {},
};

export const backend: Backend = inApp() ? tauriBackend : previewBackend;

const LEGACY_FLAG = 'margin.legacy.v1';

/**
 * Once, in the app: copy the draft and settings that the app kept under its old identifier into
 * this identifier's local storage, so the library can import them. The old files are only read.
 */
export async function carryOverLegacy(): Promise<void> {
  if (!inApp() || localStorage.getItem(LEGACY_FLAG)) return;
  try {
    const old = await call<{ draft: string | null; settings: string | null }>('legacy_storage');
    if (old.draft && !localStorage.getItem('margin.draft.v1')) localStorage.setItem('margin.draft.v1', old.draft);
    if (old.settings && !localStorage.getItem('margin.settings.v1')) localStorage.setItem('margin.settings.v1', old.settings);
    localStorage.setItem(LEGACY_FLAG, '1');
  } catch {
    // Not found or not readable: nothing to carry over. Try again next start.
  }
}
