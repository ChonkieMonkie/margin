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

// The library store with a backend that can fail: nothing written on screen may get lost.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DraftRow, LibEvent } from '@margin/library';
import type { Backend, StoredVersion } from '../library/backend';
import { LibraryStore } from '../library/store';

function fakeBackend() {
  const db = { events: [] as LibEvent[], drafts: new Map<string, DraftRow>(), versions: [] as StoredVersion[] };
  const fail = { open: false, write: false, version: false };
  const calls: string[] = [];
  const guard = async (what: string, bad = fail.write) => {
    calls.push(what);
    await Promise.resolve();
    if (bad) throw new Error('disk full');
  };
  const backend: Backend = {
    native: false,
    async load() {
      if (fail.open) throw new Error('locked');
      return { events: [...db.events], drafts: [...db.drafts.values()], versions: db.versions.length, bytes: 0 };
    },
    async append(at, e) {
      await guard(`append ${e.kind}`);
      const ev = { id: db.events.length + 1, at, ...e };
      db.events.push(ev);
      return ev;
    },
    async putDraft(d) {
      await guard('put');
      db.drafts.set(d.exercise, d);
    },
    async addVersion(v) {
      await guard(`version ${v.reason}`, fail.write || fail.version);
      db.versions.push({ ...v, id: db.versions.length + 1 });
    },
    versions: async (ex) => db.versions.filter((v) => ex === undefined || v.exercise === ex),
    async purge(ids) {
      await guard('purge');
      db.events = db.events.filter((e) => !ids.includes(e.subject));
    },
    async clearHistory() {
      await guard('clear');
      const n = db.versions.length;
      db.versions = db.versions.filter((v, i) => !db.versions.slice(i + 1).some((w) => w.exercise === v.exercise));
      return n - db.versions.length;
    },
    async reveal() {},
  };
  return { db, fail, calls, backend, stored: (id: string) => JSON.parse(db.drafts.get(id)?.lines ?? 'null') as string[] | null };
}

let b: ReturnType<typeof fakeBackend>;
let store: LibraryStore;
let id: string;
beforeEach(async () => {
  vi.useFakeTimers();
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined });
  b = fakeBackend();
  store = new LibraryStore(b.backend);
  await store.load(30);
  id = await store.createExercise(null, { title: 'T', lines: ['x = 1'] });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('the library store', () => {
  it('writes an edit after a moment', async () => {
    store.edit(id, 'T', ['x = 2']);
    expect(store.getState().unsaved.has(id)).toBe(true);
    await vi.advanceTimersByTimeAsync(1500);
    expect(b.stored(id)).toEqual(['x = 2']);
    expect(store.hasUnsaved()).toBe(false);
  });

  it('keeps a text that could not be written, says so, and writes it later', async () => {
    b.fail.write = true;
    store.edit(id, 'T', ['x = 2']);
    await vi.advanceTimersByTimeAsync(1500);
    expect(store.getState()).toMatchObject({ saveFailed: true, error: 'Could not save: disk full' });
    expect(store.hasUnsaved()).toBe(true);
    expect(store.snapshot(id)?.lines).toEqual(['x = 2']);
    expect(await store.flush()).toBe(false);
    b.fail.write = false;
    await vi.advanceTimersByTimeAsync(6000);
    expect(b.stored(id)).toEqual(['x = 2']);
    expect(store.getState()).toMatchObject({ saveFailed: false, error: null });
  });

  it('does not put an older text back over a newer one', async () => {
    b.fail.write = true;
    store.edit(id, 'T', ['x = 2']);
    const first = store.flush(id);
    store.edit(id, 'T', ['x = 3']);
    await first;
    expect(store.snapshot(id)?.lines).toEqual(['x = 3']);
    b.fail.write = false;
    await vi.advanceTimersByTimeAsync(6000);
    expect(b.stored(id)).toEqual(['x = 3']);
  });

  it('stores events that failed later, in order and once', async () => {
    b.fail.write = true;
    const f = await store.createFolder(null, 'Calculus I');
    await store.move(id, f);
    expect(store.getState().lib.exercises.get(id)?.folder).toBe(f);
    b.fail.write = false;
    await vi.advanceTimersByTimeAsync(6000);
    expect(b.db.events.slice(-2).map((e) => e.kind)).toEqual(['folder.create', 'exercise.move']);
    expect(store.hasUnsaved()).toBe(false);
  });

  it('writes nothing for a check that gave the same mark', async () => {
    await store.checked(id, 'ok');
    await store.checked(id, 'ok');
    const n = b.calls.length;
    await store.checked(id, 'ok');
    expect(b.calls).toHaveLength(n);
  });

  it('clears no history when the text now could not be kept', async () => {
    await store.save(id);
    store.edit(id, 'T', ['x = 2']);
    await store.save(id);
    store.edit(id, 'T', ['x = 3']);
    await store.flush();
    b.fail.version = true;
    expect(await store.clearHistory()).toBeNull();
    expect(b.db.versions).toHaveLength(2);
    b.fail.version = false;
    expect(await store.clearHistory()).toBe(2);
    expect(JSON.parse(b.db.versions[0].lines)).toEqual(['x = 3']);
  });

  it('does not trash exercises whose lines could not be put together', async () => {
    const other = await store.createExercise(null, { title: 'U', lines: ['y = 1'] });
    b.fail.write = true;
    await store.combine([id, other]);
    expect(store.getState().lib.exercises.get(other)?.trashedAt).toBeNull();
  });

  it('writes nothing to a library that could not be opened, and can try again', async () => {
    const c = fakeBackend();
    c.fail.open = true;
    const s = new LibraryStore(c.backend);
    await s.load(30);
    expect(s.getState()).toMatchObject({ ready: false, openError: 'locked' });
    await s.createExercise(null, { title: 'T', lines: ['x'] });
    expect(c.calls).toEqual([]);
    c.fail.open = false;
    await s.load(30);
    expect(s.getState()).toMatchObject({ ready: true, openError: null });
  });

  it('empties the Trash only when the setting is known', async () => {
    await store.trash(id);
    vi.advanceTimersByTime(100 * 24 * 60 * 60 * 1000);
    const later = new LibraryStore(b.backend);
    await later.load(null);
    expect(later.getState().lib.exercises.has(id)).toBe(true);
    const known = new LibraryStore(b.backend);
    await known.load(30);
    expect(known.getState().lib.exercises.has(id)).toBe(false);
  });

  it('builds the library again only when something changed', () => {
    const lib = store.getState().lib;
    store.clearError();
    expect(store.getState().lib).toBe(lib);
    store.edit(id, 'T', ['x = 9']);
    expect(store.getState().lib).not.toBe(lib);
  });
});
