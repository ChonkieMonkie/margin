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

// The library in the running app: loads it, applies changes at once on screen, and writes them
// to the backend. Autosave writes the open exercise about a second after you stop typing. A
// version (a copy kept for later) is added at real moments only: a check, switching exercise,
// closing, a pause, or a manual save.

import { useSyncExternalStore } from 'react';
import {
  combineLines,
  defaultTitle,
  encodeStatus,
  event,
  expired,
  fold,
  legacyDraft,
  PAUSE_MS,
  purgeSubjects,
  restoreEvents,
  titleOf,
  type DraftRow,
  type EventData,
  type LibEvent,
  type Library,
  type NewEvent,
  type Snapshot,
  versionDue,
} from '@margin/library';
import { backend, type StoredVersion, type Version } from './backend';
import { OLD_DRAFT_KEY } from '../draft';

export type SaveState = 'saved' | 'saving' | 'unsaved';

export interface LibraryState {
  ready: boolean;
  lib: Library;
  /** Exercises with changes that are not written yet. */
  unsaved: ReadonlySet<string>;
  /** True while a write is waiting or running. */
  saving: boolean;
  versions: number;
  bytes: number;
  error: string | null;
}

const AUTOSAVE_MS = 1000;

export const uid = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

class LibraryStore {
  private events: LibEvent[] = [];
  private saved = new Map<string, DraftRow>();
  private working = new Map<string, Snapshot>();
  private lastVersion = new Map<string, Snapshot>();
  private lastVersionAt = new Map<string, number>();
  private autosaveTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private pauseTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private pending = 0;
  private listeners = new Set<() => void>();
  private versions = 0;
  private bytes = 0;
  private error: string | null = null;
  private ready = false;
  private loading: Promise<void> | null = null;
  autosave = true;
  private state: LibraryState = this.build();

  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };
  getState = () => this.state;

  private build(): LibraryState {
    const drafts = [...this.saved.values()];
    for (const [id, w] of this.working) drafts.push(this.row(id, w));
    return {
      ready: this.ready,
      lib: fold(this.events, drafts),
      unsaved: new Set(this.working.keys()),
      saving: this.pending > 0 || this.autosaveTimers.size > 0,
      versions: this.versions,
      bytes: this.bytes,
      error: this.error,
    };
  }
  private emit() {
    this.state = this.build();
    for (const l of this.listeners) l();
  }
  private row(id: string, s: Snapshot): DraftRow {
    return { exercise: id, at: Date.now(), title: s.title, lines: JSON.stringify(s.lines), status: s.status };
  }
  private async write<T>(job: () => Promise<T>): Promise<T | undefined> {
    this.pending++;
    this.emit();
    try {
      return await job();
    } catch (e) {
      this.error = `Could not save: ${e instanceof Error ? e.message : String(e)}`;
      return undefined;
    } finally {
      this.pending--;
      this.emit();
    }
  }
  clearError() {
    this.error = null;
    this.emit();
  }

  /** Loads the library; the first time, it imports the solution M1 kept before the library existed. */
  load(trashDays: number): Promise<void> {
    this.loading ??= this.doLoad(trashDays);
    return this.loading;
  }
  private async doLoad(trashDays: number) {
    try {
      const l = await backend.load();
      this.events = l.events;
      this.saved = new Map(l.drafts.map((d) => [d.exercise, d]));
      this.versions = l.versions;
      this.bytes = l.bytes;
      for (const ex of fold(this.events, l.drafts).exercises.values())
        this.lastVersion.set(ex.id, { title: ex.title, lines: ex.lines, status: encodeStatus(ex.status, ex.partMarks) });
      this.emit();
      if (!fold(this.events).created) {
        const old = legacyDraft(localStorage.getItem(OLD_DRAFT_KEY));
        if (old) {
          const id = uid();
          await this.act([event(id, { kind: 'exercise.create', title: '', folder: null })]);
          await this.putDraft(id, { ...old, status: '' });
        }
        await this.act([event('library', { kind: 'library.created', imported: old !== null })]);
      }
      await this.purgeExpired(trashDays);
    } catch (e) {
      this.error = `Could not open the library: ${e instanceof Error ? e.message : String(e)}`;
    }
    this.ready = true;
    this.emit();
  }

  async purgeExpired(trashDays: number) {
    const old = expired(this.state.lib, Date.now(), trashDays);
    if (old.length) await this.purge(old);
  }

  /** Applies events now and stores them in order. */
  async act(evs: NewEvent[]) {
    const at = Date.now();
    const local = evs.map((e, i) => ({ id: -(this.events.length + i + 1), at, ...e }));
    this.events = [...this.events, ...local];
    this.emit();
    await this.write(async () => {
      for (const e of evs) await backend.append(at, e);
    });
  }
  private do(subject: string, e: EventData) {
    return this.act([event(subject, e)]);
  }

  private async putDraft(id: string, s: Snapshot) {
    const r = this.row(id, s);
    this.saved.set(id, r);
    await this.write(() => backend.putDraft(r));
  }

  /** The current text of an exercise, saved or not. */
  snapshot(id: string): Snapshot | undefined {
    const w = this.working.get(id);
    if (w) return w;
    const ex = this.state.lib.exercises.get(id);
    return ex ? { title: ex.title, lines: ex.lines, status: encodeStatus(ex.status, ex.partMarks) } : undefined;
  }

  /** The editor changed an exercise. */
  edit(id: string, title: string, lines: string[]) {
    const prev = this.snapshot(id);
    this.working.set(id, { title, lines, status: prev?.status ?? '' });
    if (this.autosave) this.schedule(id);
    this.schedulePause(id);
    this.emit();
  }

  /** A check finished: remember its mark (and its parts' marks, see encodeStatus), save, and keep a version. */
  async checked(id: string, status: string) {
    const prev = this.snapshot(id);
    if (!prev) return;
    this.working.set(id, { ...prev, status });
    this.emit();
    if (this.autosave) {
      await this.flush(id);
      await this.keepVersion(id, 'check');
    }
  }

  private schedule(id: string) {
    clearTimeout(this.autosaveTimers.get(id));
    this.autosaveTimers.set(
      id,
      setTimeout(() => {
        this.autosaveTimers.delete(id);
        void this.flush(id);
      }, AUTOSAVE_MS),
    );
  }
  private schedulePause(id: string) {
    clearTimeout(this.pauseTimers.get(id));
    this.pauseTimers.set(
      id,
      setTimeout(() => {
        this.pauseTimers.delete(id);
        if (this.autosave) void this.flush(id).then(() => this.keepVersion(id, 'pause'));
      }, PAUSE_MS),
    );
  }

  /** Writes unsaved changes of one exercise (or all). */
  async flush(id?: string) {
    const ids = id ? [id] : [...this.working.keys()];
    for (const x of ids) {
      clearTimeout(this.autosaveTimers.get(x));
      this.autosaveTimers.delete(x);
      const w = this.working.get(x);
      if (!w) continue;
      this.working.delete(x);
      await this.putDraft(x, w);
    }
    this.emit();
  }

  /** Throws away unsaved changes (autosave off, "Don't save"). */
  discard(id: string) {
    clearTimeout(this.autosaveTimers.get(id));
    this.autosaveTimers.delete(id);
    this.working.delete(id);
    this.emit();
  }

  /** Saves by hand (⌘S): writes and keeps a version. */
  async save(id: string) {
    await this.flush(id);
    await this.keepVersion(id, 'save');
  }

  /** Keeps a copy of the saved exercise if it changed since the last copy. */
  async keepVersion(id: string, reason: Version['reason']) {
    const d = this.saved.get(id);
    if (!d) return;
    const snap: Snapshot = { title: d.title, lines: JSON.parse(d.lines) as string[], status: d.status };
    const at = Date.now();
    if (!versionDue(reason, this.lastVersion.get(id), this.lastVersionAt.get(id), snap, at)) return;
    await this.addVersion(id, reason, d, snap, at);
  }

  private async addVersion(id: string, reason: Version['reason'], d: DraftRow, snap: Snapshot, at: number) {
    this.lastVersion.set(id, snap);
    this.lastVersionAt.set(id, at);
    this.versions++;
    this.bytes += d.lines.length + d.title.length;
    await this.write(() => backend.addVersion({ exercise: id, at, reason, title: d.title, lines: d.lines, status: d.status }));
  }

  /**
   * Makes an old version the current text again (M6, not the Trash's restore). The text it replaces is kept as a version
   * first, and the old one is added as a new version, so nothing is lost or rewritten.
   */
  async restoreVersion(id: string, v: { title: string; lines: string[]; status: string }) {
    clearTimeout(this.pauseTimers.get(id));
    this.pauseTimers.delete(id);
    await this.flush(id);
    // The text now is kept unless it is the newest version already. (The library's memory of
    // the last version starts from the saved text at start, so keepVersion would skip it.)
    const d = this.saved.get(id);
    if (d) {
      const last = (await backend.versions(id).catch(() => [])).at(-1);
      if (!last || last.lines !== d.lines || last.title !== d.title)
        await this.addVersion(id, 'save', d, { title: d.title, lines: JSON.parse(d.lines) as string[], status: d.status }, Date.now());
    }
    await this.putDraft(id, { title: v.title, lines: v.lines, status: v.status });
    await this.keepVersion(id, 'restore');
    this.emit();
  }

  /** Before leaving an exercise: save it (autosave) and keep a version. */
  async leave(id: string, reason: 'switch' | 'close') {
    clearTimeout(this.pauseTimers.get(id));
    this.pauseTimers.delete(id);
    if (this.autosave) await this.flush(id);
    await this.keepVersion(id, reason);
  }

  async createExercise(folder: string | null, init?: { title: string; lines: string[] }): Promise<string> {
    const id = uid();
    // the text first: the exercise can open as soon as it exists, and must open with its lines
    if (init) await this.putDraft(id, { ...init, status: '' });
    await this.do(id, { kind: 'exercise.create', title: init?.title ?? defaultTitle(Date.now()), folder });
    return id;
  }

  async createFolder(parent: string | null, name: string): Promise<string> {
    const id = uid();
    await this.do(id, { kind: 'folder.create', name, parent });
    return id;
  }

  async rename(id: string, name: string) {
    if (this.state.lib.folders.has(id)) return this.do(id, { kind: 'folder.rename', name });
    const w = this.working.get(id);
    if (w) this.working.set(id, { ...w, title: name });
    const s = this.saved.get(id);
    const ex = this.state.lib.exercises.get(id);
    if (!ex) return;
    const base: Snapshot = s ? { title: s.title, lines: JSON.parse(s.lines), status: s.status } : { title: ex.title, lines: ex.lines, status: encodeStatus(ex.status, ex.partMarks) };
    await this.putDraft(id, { ...base, title: name });
  }

  move(id: string, target: string | null) {
    return this.state.lib.folders.has(id) ? this.do(id, { kind: 'folder.move', parent: target }) : this.do(id, { kind: 'exercise.move', folder: target });
  }

  async duplicate(id: string): Promise<string | undefined> {
    const ex = this.state.lib.exercises.get(id);
    const s = this.snapshot(id);
    if (!ex || !s) return undefined;
    return this.createExercise(ex.folder, { title: `${titleOf({ title: s.title, createdAt: ex.createdAt })} (copy)`, lines: [...s.lines] });
  }

  /** Bookmark an exercise to come back to, or take the bookmark away. */
  flag(id: string, on: boolean) {
    return this.do(id, { kind: on ? 'exercise.flag' : 'exercise.unflag' });
  }

  /**
   * Combines exercises as parts of the first one (a, b, c … in this order) and moves the others
   * to the Trash, from where they can be restored. Their marks are kept as the parts' marks.
   */
  async combine(ids: readonly string[]) {
    const [target, ...rest] = ids;
    const lib = this.state.lib;
    const items = ids.map((id) => {
      const ex = lib.exercises.get(id);
      const s = this.snapshot(id);
      return ex && s ? { ex, s } : null;
    });
    if (!target || !rest.length || items.some((x) => x === null)) return;
    for (const id of ids) await this.flush(id);
    const parts = items.map((x) => {
      const { ex, s } = x!;
      return { lines: s.lines, status: ex.status, partMarks: ex.partMarks };
    });
    const { lines, marks } = combineLines(parts);
    const worst = (['error', 'warning', 'unknown', 'ok'] as const).find((m) => marks.includes(m)) ?? '';
    const title = this.snapshot(target)!.title;
    this.working.delete(target);
    await this.putDraft(target, { title, lines, status: encodeStatus(worst, marks) });
    await this.keepVersion(target, 'save');
    await this.act(rest.map((id) => event(id, { kind: 'trash' })));
  }

  /** Leaves a folder out of the error profile, or counts it again (M6). */
  setLeftOut(id: string, leftOut: boolean) {
    return this.do(id, { kind: 'folder.mistakes', leftOut });
  }

  async trash(id: string) {
    if (this.state.lib.exercises.has(id)) await this.flush(id);
    await this.do(id, { kind: 'trash' });
  }

  restore(id: string) {
    return this.act(restoreEvents(this.state.lib, id));
  }

  /** Settings, "Reset Mistakes": count only checks from now on; `undo` counts them all again. */
  resetMistakes(undo = false) {
    return this.act([event('library', undo ? { kind: 'mistakes.reset', undo: true } : { kind: 'mistakes.reset' })]);
  }

  /**
   * Settings, "Clear history": deletes every version except the newest of each exercise, for
   * good. The text as it is now is kept as a version first where it is not the newest already,
   * so what is kept is the current text.
   */
  async clearHistory(): Promise<number> {
    await this.flush();
    const newest = new Map<string, StoredVersion>();
    for (const v of await backend.versions()) newest.set(v.exercise, v);
    for (const [id, last] of newest) {
      const d = this.saved.get(id);
      if (d && (last.lines !== d.lines || last.title !== d.title))
        await this.addVersion(id, 'save', d, { title: d.title, lines: JSON.parse(d.lines) as string[], status: d.status }, Date.now());
    }
    const n = (await this.write(() => backend.clearHistory())) ?? 0;
    const l = await backend.load().catch(() => null);
    if (l) {
      this.versions = l.versions;
      this.bytes = l.bytes;
    }
    this.emit();
    return n;
  }

  /** Deletes for good (only called for Trash items). */
  async purge(subjects: string[]) {
    const s = new Set(subjects);
    this.events = this.events.filter((e) => !s.has(e.subject));
    for (const id of subjects) {
      this.saved.delete(id);
      this.working.delete(id);
      this.lastVersion.delete(id);
    }
    this.emit();
    await this.write(() => backend.purge(subjects));
    const l = await backend.load().catch(() => null);
    if (l) {
      this.versions = l.versions;
      this.bytes = l.bytes;
      this.emit();
    }
  }

  deleteForever(id: string) {
    return this.purge(purgeSubjects(this.state.lib, id));
  }
}

export const store = new LibraryStore();

export function useLibrary(): LibraryState {
  return useSyncExternalStore(store.subscribe, store.getState);
}
