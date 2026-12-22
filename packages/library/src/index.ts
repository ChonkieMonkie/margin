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

// The exercise library as pure data: folders and exercises are folded from an append-only list
// of events plus one working copy (draft) per exercise. No storage, UI or platform code here;
// the app stores the events and drafts (SQLite in the app, local storage in the browser preview).

/** The worst mark of an exercise's last check; "" if it was never checked. */
export type Mark = 'ok' | 'error' | 'warning' | 'unknown' | '';

export interface LibEvent {
  id: number;
  /** Milliseconds since 1970. */
  at: number;
  kind: string;
  /** The folder or exercise the event is about. */
  subject: string;
  /** JSON. */
  data: string;
}

export interface DraftRow {
  exercise: string;
  at: number;
  title: string;
  /** JSON array of LaTeX lines. */
  lines: string;
  status: string;
}

export interface Folder {
  id: string;
  name: string;
  parent: string | null;
  createdAt: number;
  trashedAt: number | null;
  /** Left out of the error profile ("Mistakes"), with what is inside it (M6). */
  leftOut: boolean;
}

export interface Exercise {
  id: string;
  title: string;
  lines: string[];
  status: Mark;
  /** null means Unsorted. */
  folder: string | null;
  createdAt: number;
  updatedAt: number;
  trashedAt: number | null;
  /** The marks of the exercise's parts from the last check, in order (M3); empty without parts. */
  partMarks: Mark[];
  /** Bookmarked to come back to (M3). */
  flagged: boolean;
}

export interface Library {
  folders: Map<string, Folder>;
  exercises: Map<string, Exercise>;
  /** Set once the library has been created (and the old draft imported). */
  created: boolean;
  /** The Mistakes page counts only checks from this time on, after "Reset Mistakes" (M6). */
  mistakesSince: number | null;
}

/** The kinds of event, with their data. */
export type EventData =
  | { kind: 'library.created'; imported: boolean }
  | { kind: 'folder.create'; name: string; parent: string | null }
  | { kind: 'folder.rename'; name: string }
  | { kind: 'folder.move'; parent: string | null }
  | { kind: 'folder.mistakes'; leftOut: boolean }
  /** Settings, "Reset Mistakes": count from now on. `undo` counts every check again. Subject "library". */
  | { kind: 'mistakes.reset'; undo?: boolean }
  | { kind: 'exercise.create'; title: string; folder: string | null }
  | { kind: 'exercise.move'; folder: string | null }
  | { kind: 'exercise.flag' }
  | { kind: 'exercise.unflag' }
  | { kind: 'trash' }
  | { kind: 'restore' };

/** An event that has not been stored yet. */
export interface NewEvent {
  kind: EventData['kind'];
  subject: string;
  data: string;
}

export function event(subject: string, e: EventData): NewEvent {
  const { kind, ...rest } = e;
  return { kind, subject, data: JSON.stringify(rest) };
}

const MARKS = new Set(['ok', 'error', 'warning', 'unknown']);
const asMark = (s: unknown): Mark => (typeof s === 'string' && MARKS.has(s) ? (s as Mark) : '');

function parse(data: string): Record<string, unknown> {
  try {
    const v = JSON.parse(data);
    return v && typeof v === 'object' ? v : {};
  } catch {
    return {};
  }
}
const str = (v: unknown, fallback = '') => (typeof v === 'string' ? v : fallback);
const strOrNull = (v: unknown) => (typeof v === 'string' ? v : null);

export function parseLines(json: string): string[] {
  try {
    const v = JSON.parse(json);
    return Array.isArray(v) ? v.filter((l): l is string => typeof l === 'string') : [];
  } catch {
    return [];
  }
}

/** Builds the library from its events and drafts. */
export function fold(events: readonly LibEvent[], drafts: readonly DraftRow[] = []): Library {
  return withDrafts(foldEvents(events), drafts);
}

const read = new WeakMap<DraftRow, { from: Exercise; made: Exercise }>();
/**
 * The library with the exercises' texts put in; a later draft of the same exercise wins. The
 * library given is not changed, and a draft that was put in before is not read again: typing
 * changes one draft among all of them.
 */
export function withDrafts(lib: Library, drafts: readonly DraftRow[]): Library {
  const exercises = new Map(lib.exercises);
  for (const d of drafts) {
    const from = exercises.get(d.exercise);
    if (!from) continue;
    const before = read.get(d);
    if (before?.from === from) {
      exercises.set(d.exercise, before.made);
      continue;
    }
    const st = parseStatus(d.status);
    const made: Exercise = { ...from, title: d.title, lines: parseLines(d.lines), status: st.mark, partMarks: st.parts, updatedAt: Math.max(from.updatedAt, d.at) };
    read.set(d, { from, made });
    exercises.set(d.exercise, made);
  }
  return { ...lib, exercises };
}

/**
 * The folders and exercises, still without texts. Unknown kinds and broken data are skipped, so
 * data written by a newer version still loads.
 */
export function foldEvents(events: readonly LibEvent[]): Library {
  const lib: Library = { folders: new Map(), exercises: new Map(), created: false, mistakesSince: null };
  for (const e of events) {
    const d = parse(e.data);
    const folder = lib.folders.get(e.subject);
    const ex = lib.exercises.get(e.subject);
    switch (e.kind) {
      case 'library.created':
        lib.created = true;
        break;
      case 'folder.create':
        lib.folders.set(e.subject, { id: e.subject, name: str(d.name, 'Folder'), parent: strOrNull(d.parent), createdAt: e.at, trashedAt: null, leftOut: false });
        break;
      case 'folder.rename':
        if (folder) folder.name = str(d.name, folder.name);
        break;
      case 'folder.move':
        if (folder) folder.parent = strOrNull(d.parent);
        break;
      case 'folder.mistakes':
        if (folder) folder.leftOut = d.leftOut === true;
        break;
      case 'mistakes.reset':
        lib.mistakesSince = d.undo === true ? null : e.at;
        break;
      case 'exercise.create':
        lib.exercises.set(e.subject, {
          id: e.subject,
          title: str(d.title),
          lines: [],
          status: '',
          folder: strOrNull(d.folder),
          createdAt: e.at,
          updatedAt: e.at,
          trashedAt: null,
          partMarks: [],
          flagged: false,
        });
        break;
      case 'exercise.flag':
        if (ex) ex.flagged = true;
        break;
      case 'exercise.unflag':
        if (ex) ex.flagged = false;
        break;
      case 'exercise.move':
        if (ex) ex.folder = strOrNull(d.folder);
        break;
      case 'trash':
        if (folder) folder.trashedAt = e.at;
        if (ex) ex.trashedAt = e.at;
        break;
      case 'restore':
        if (folder) folder.trashedAt = null;
        if (ex) ex.trashedAt = null;
        break;
    }
  }
  // A parent that no longer exists (deleted for good) means the top level, or Unsorted.
  for (const f of lib.folders.values()) if (f.parent !== null && !lib.folders.has(f.parent)) f.parent = null;
  for (const x of lib.exercises.values()) if (x.folder !== null && !lib.folders.has(x.folder)) x.folder = null;
  // A folder loop (only possible through damaged data) is cut at the top level.
  for (const f of lib.folders.values()) {
    const seen = new Set<string>();
    let p = f.parent;
    while (p !== null) {
      if (seen.has(p) || p === f.id) {
        f.parent = null;
        break;
      }
      seen.add(p);
      p = lib.folders.get(p)?.parent ?? null;
    }
  }
  return lib;
}

/** The folders from the top level down to this folder (inclusive). */
export function folderPath(lib: Library, id: string | null): Folder[] {
  const out: Folder[] = [];
  const seen = new Set<string>();
  let f = id === null ? undefined : lib.folders.get(id);
  while (f && !seen.has(f.id)) {
    seen.add(f.id);
    out.unshift(f);
    f = f.parent === null ? undefined : lib.folders.get(f.parent);
  }
  return out;
}

/** True if neither the item nor any folder above it is in the Trash. */
export function isLive(lib: Library, id: string): boolean {
  const item = lib.folders.get(id) ?? lib.exercises.get(id);
  if (!item || item.trashedAt !== null) return false;
  const parent = 'parent' in item ? item.parent : item.folder;
  return folderPath(lib, parent).every((f) => f.trashedAt === null);
}

/**
 * The exercises the error profile counts: live ones in this folder and the folders inside it
 * (null: everywhere), except those in a folder that is left out of Mistakes (M6).
 */
export function mistakeScope(lib: Library, folder: string | null): Set<string> {
  const out = new Set<string>();
  for (const x of lib.exercises.values()) {
    if (!isLive(lib, x.id)) continue;
    const path = folderPath(lib, x.folder);
    if (path.some((f) => f.leftOut)) continue;
    if (folder !== null && !path.some((f) => f.id === folder)) continue;
    out.add(x.id);
  }
  return out;
}

const natural = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
/** The name a new exercise gets: the date and time, "2026-12-09 21:45" (local time, sorts in order). */
export function defaultTitle(at: number): string {
  const d = new Date(at);
  const two = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`;
}

/** The name shown for an exercise; one without a name shows when it was created. */
export const titleOf = (ex: Pick<Exercise, 'title' | 'createdAt'>) => ex.title.trim() || defaultTitle(ex.createdAt);

/** The live folders and exercises directly inside a folder (null: the top level / Unsorted). */
export function children(lib: Library, parent: string | null): { folders: Folder[]; exercises: Exercise[] } {
  const folders = [...lib.folders.values()].filter((f) => f.parent === parent && f.trashedAt === null).sort((a, b) => natural(a.name, b.name));
  const exercises = [...lib.exercises.values()]
    .filter((x) => x.folder === parent && x.trashedAt === null)
    .sort((a, b) => natural(titleOf(a), titleOf(b)));
  return { folders, exercises };
}

/** Every folder and exercise below a folder, at any depth (not the folder itself). */
export function descendants(lib: Library, id: string): string[] {
  const out: string[] = [];
  const walk = (p: string) => {
    for (const x of lib.exercises.values()) if (x.folder === p) out.push(x.id);
    for (const f of lib.folders.values())
      if (f.parent === p && !out.includes(f.id)) {
        out.push(f.id);
        walk(f.id);
      }
  };
  walk(id);
  return out;
}

/** How many live exercises a folder holds, at any depth. */
export function countIn(lib: Library, id: string | null): number {
  if (id === null) return children(lib, null).exercises.length;
  return descendants(lib, id).filter((d) => lib.exercises.has(d) && isLive(lib, d)).length;
}

/** Can this folder or exercise be moved into the target folder (null: top level / Unsorted)? */
export function canMove(lib: Library, id: string, target: string | null): boolean {
  if (target !== null && (!lib.folders.has(target) || !isLive(lib, target))) return false;
  if (lib.exercises.has(id)) return true;
  if (!lib.folders.has(id)) return false;
  return target === null || (target !== id && !descendants(lib, id).includes(target));
}

export interface TrashItem {
  id: string;
  kind: 'folder' | 'exercise';
  name: string;
  /** Where it was: the folder names, or "Unsorted". */
  from: string;
  trashedAt: number;
  /** For a folder: how many exercises are inside. */
  count: number;
}

/** What the Trash shows: items put there directly, not the contents of a trashed folder. Newest first. */
export function trashItems(lib: Library): TrashItem[] {
  const out: TrashItem[] = [];
  const parentLive = (p: string | null) => folderPath(lib, p).every((f) => f.trashedAt === null);
  const fromText = (p: string | null) => (p === null ? 'Unsorted' : folderPath(lib, p).map((f) => f.name).join(' › '));
  for (const f of lib.folders.values())
    if (f.trashedAt !== null && parentLive(f.parent))
      out.push({
        id: f.id,
        kind: 'folder',
        name: f.name,
        from: f.parent === null ? 'the top level' : fromText(f.parent),
        trashedAt: f.trashedAt,
        count: descendants(lib, f.id).filter((d) => lib.exercises.has(d)).length,
      });
  for (const x of lib.exercises.values())
    if (x.trashedAt !== null && parentLive(x.folder))
      out.push({ id: x.id, kind: 'exercise', name: titleOf(x), from: fromText(x.folder), trashedAt: x.trashedAt, count: 0 });
  return out.sort((a, b) => b.trashedAt - a.trashedAt);
}

export const DAY = 24 * 60 * 60 * 1000;

/** Everything to delete for good: one Trash item and, for a folder, all that is inside it. */
export function purgeSubjects(lib: Library, id: string): string[] {
  return lib.folders.has(id) ? [id, ...descendants(lib, id)] : [id];
}

/** The subjects to delete for good because they have been in the Trash for `days` days or more. */
export function expired(lib: Library, now: number, days: number): string[] {
  if (!(days > 0)) return [];
  return trashItems(lib)
    .filter((t) => now - t.trashedAt >= days * DAY)
    .flatMap((t) => purgeSubjects(lib, t.id));
}

/** Whole days left before a Trash item is deleted for good (at least 0). */
export function daysLeft(trashedAt: number, now: number, days: number): number {
  return Math.max(0, Math.ceil((trashedAt + days * DAY - now) / DAY));
}

/** The events that restore a Trash item. Its folder may be gone or in the Trash: then it goes to the top level. */
export function restoreEvents(lib: Library, id: string): NewEvent[] {
  const out = [event(id, { kind: 'restore' })];
  const ex = lib.exercises.get(id);
  const f = lib.folders.get(id);
  const parent = ex ? ex.folder : (f?.parent ?? null);
  if (parent !== null && !isLive(lib, parent))
    out.push(ex ? event(id, { kind: 'exercise.move', folder: null }) : event(id, { kind: 'folder.move', parent: null }));
  return out;
}

const fold1 = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Live exercises whose title or folder names contain the query (case and accents ignored). */
export function search(lib: Library, query: string): Set<string> {
  const q = fold1(query.trim());
  const out = new Set<string>();
  if (!q) return out;
  for (const x of lib.exercises.values()) {
    if (!isLive(lib, x.id)) continue;
    const hay = [titleOf(x), ...folderPath(lib, x.folder).map((f) => f.name)].map(fold1).join(' / ');
    if (hay.includes(q)) out.add(x.id);
  }
  return out;
}

/** The folders that must be shown open so these exercises are visible. */
export function foldersToShow(lib: Library, exercises: Iterable<string>): Set<string> {
  const out = new Set<string>();
  for (const id of exercises) for (const f of folderPath(lib, lib.exercises.get(id)?.folder ?? null)) out.add(f.id);
  return out;
}

/** "New folder", or "New folder 2" if that name is taken among these names. */
export function uniqueName(taken: Iterable<string>, base: string): string {
  const names = new Set([...taken].map((n) => n.toLowerCase()));
  if (!names.has(base.toLowerCase())) return base;
  for (let i = 2; ; i++) if (!names.has(`${base} ${i}`.toLowerCase())) return `${base} ${i}`;
}

const ORDER: Mark[] = ['error', 'warning', 'unknown', 'ok'];
/** The mark shown for an exercise: its worst line. */
export function worstMark(statuses: readonly (string | undefined)[]): Mark {
  for (const m of ORDER) if (statuses.includes(m)) return m;
  return '';
}

export interface Snapshot {
  title: string;
  lines: readonly string[];
  /** The stored status: the worst mark, and the parts' marks if any (see encodeStatus). */
  status: string;
}

/** A new version is kept only if something changed since the last one (empty lines do not count). */
export function changed(last: Snapshot | undefined, now: Snapshot): boolean {
  if (!last) return true;
  const a = last.lines.filter((l) => l.trim() !== '');
  const b = now.lines.filter((l) => l.trim() !== '');
  return last.title !== now.title || last.status !== now.status || a.length !== b.length || a.some((l, i) => l !== b[i]);
}

/** Checks run often (auto-check), so a check keeps a version at most this often, unless its mark changed. */
export const CHECK_VERSION_MS = 60 * 1000;

/** Should this moment keep a version? */
export function versionDue(reason: string, last: Snapshot | undefined, lastAt: number | undefined, now: Snapshot, at: number): boolean {
  if (!changed(last, now) || isBlank(now)) return false;
  if (reason !== 'check' || !last || lastAt === undefined) return true;
  return last.status !== now.status || at - lastAt >= CHECK_VERSION_MS;
}

/** After this long without typing, a version is kept. */
export const PAUSE_MS = 3 * 60 * 1000;

/**
 * The lines to open an exercise with: empty lines left behind (for example when you switched
 * exercise while on one) are dropped, except the last line, where you write the next step.
 */
export function openLines(lines: string[]): string[] {
  const kept = lines.filter((l, i) => l.trim() !== '' || i === lines.length - 1);
  return kept.length ? kept : [''];
}

/** A solution with no title and no text. */
export const isBlank = (s: Pick<Snapshot, 'title' | 'lines'>) => s.title.trim() === '' && s.lines.every((l) => l.trim() === '');

/** The solution the app kept in local storage before the library existed, if it has anything in it. */
export function legacyDraft(raw: string | null | undefined): { title: string; lines: string[] } | null {
  if (!raw) return null;
  const d = parse(raw);
  if (!Array.isArray(d.lines)) return null;
  const draft = { title: str(d.title), lines: d.lines.filter((l): l is string => typeof l === 'string') };
  return isBlank(draft) ? null : draft;
}

/** "just now", "5 minutes ago", "yesterday", "3 days ago", … */
export function ago(at: number, now: number): string {
  const s = Math.max(0, now - at) / 1000;
  if (s < 60) return 'just now';
  const m = Math.floor(s / 60);
  if (m < 60) return m === 1 ? 'a minute ago' : `${m} minutes ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return h === 1 ? 'an hour ago' : `${h} hours ago`;
  const d = Math.floor(h / 24);
  if (d === 1) return 'yesterday';
  if (d < 7) return `${d} days ago`;
  const w = Math.floor(d / 7);
  if (d < 30) return w === 1 ? 'last week' : `${w} weeks ago`;
  const mo = Math.floor(d / 30);
  return mo <= 1 ? 'a month ago' : `${mo} months ago`;
}

/*
 * Parts of an exercise (M3): "a", "b", … inside one exercise. A part starts at a line "%part a"
 * among the exercise's lines (a LaTeX comment, so the text stays plain LaTeX). The lines before
 * the first part line belong to no part. The parts' marks are kept in the status after a "|":
 * "error|ok,error" (worst mark, then one mark per part, in order). A status without "|" is the
 * plain mark that every exercise had before M3.
 */
const PART = /^%part(?:\s+(.*))?$/;

/** The label if this line starts a part, else null. */
export function partLabel(line: string): string | null {
  const m = PART.exec(line.trim());
  return m ? (m[1] ?? '').trim() : null;
}
export const partLine = (label: string) => `%part ${label.trim()}`;

export interface Part {
  label: string;
  /** Index of the "%part" line. */
  at: number;
  /** The part's lines, after its "%part" line, up to the next part. */
  lines: string[];
}

/** The exercise's parts, in order; empty if it has none. */
export function partsOf(lines: readonly string[]): Part[] {
  const out: Part[] = [];
  lines.forEach((l, i) => {
    const label = partLabel(l);
    if (label !== null) out.push({ label, at: i, lines: [] });
    else if (out.length) out[out.length - 1].lines.push(l);
  });
  return out;
}

/** The label after the last one: "b" after "a", "c)" after "b)", "iii" after "ii"; "a" first. */
export function nextLabel(labels: readonly string[]): string {
  const last = labels[labels.length - 1];
  if (last === undefined) return 'a';
  // a label that is not a letter, number or roman numeral (a name such as "ln(t+1)"): the letter
  // for the next part's place, so "a", "ln(t+1)" is followed by "c"
  if (!/^\(?([a-zA-Z]|\d+|[ivxIVX]+)[).:]?$/.test(last)) return labels.length < 26 ? String.fromCharCode(97 + labels.length) : `${labels.length + 1}`;
  const roman = ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x', 'xi', 'xii'];
  const m = /^(.*?)([a-zA-Z]+|\d+)(\W*)$/.exec(last);
  if (!m) return `${last}′`;
  const [, pre, core, post] = m;
  const r = roman.indexOf(core);
  // "i" counts as a roman numeral only after a roman one, or when it is the first label
  if (r >= 0 && r < roman.length - 1 && (core !== 'i' || labels.length === 1) && labels.every((l) => /^\W*[ivx]+\W*$/.test(l))) return `${pre}${roman[r + 1]}${post}`;
  if (/^\d+$/.test(core)) return `${pre}${Number(core) + 1}${post}`;
  if (core.length === 1 && core !== 'z' && core !== 'Z') return `${pre}${String.fromCharCode(core.charCodeAt(0) + 1)}${post}`;
  return `${last}′`;
}

/** The status kept for an exercise: its worst mark, and its parts' marks if it has parts. */
export function encodeStatus(mark: Mark, parts: readonly Mark[] = []): string {
  return parts.length ? `${mark}|${parts.join(',')}` : mark;
}
export function parseStatus(s: string): { mark: Mark; parts: Mark[] } {
  const [mark, parts] = s.split('|');
  return { mark: asMark(mark), parts: parts === undefined || parts === '' ? [] : parts.split(',').map(asMark) };
}

/** The lines of exercises combined as parts of the first one, labelled a, b, c … in order. */
export function combineLines(exercises: readonly { lines: readonly string[]; status: Mark; partMarks: readonly Mark[] }[]): { lines: string[]; marks: Mark[] } {
  const lines: string[] = [];
  const marks: Mark[] = [];
  const labels: string[] = [];
  const add = (body: readonly string[], mark: Mark) => {
    const label = nextLabel(labels);
    labels.push(label);
    lines.push(partLine(label), ...body.filter((l) => l.trim() !== ''));
    marks.push(mark);
  };
  for (const ex of exercises) {
    const parts = partsOf(ex.lines);
    if (!parts.length) {
      add(ex.lines, ex.status);
      continue;
    }
    // lines before its first part go with that part
    const lead = ex.lines.slice(0, parts[0].at);
    parts.forEach((p, i) => add(i === 0 ? [...lead, ...p.lines] : p.lines, ex.partMarks[i] ?? ''));
  }
  lines.push('');
  return { lines, marks };
}

/*
 * Side calculations (M7): a short chain worked out on its own, under the line it belongs to.
 * Stored among the exercise's lines as LaTeX comments, like parts: a "%side" line right after
 * the line it belongs to, its own lines, then "%endside". "%side <piece>" when it was started
 * from a piece of that line (the piece as it is written there); "%side" alone for a free one;
 * "%side:folded" when it is folded. A side calculation never holds another one or a part.
 */
const SIDE = /^%side(:folded)?(?:\s+(.*))?$/;
export const SIDE_END = '%endside';

/** The piece and folded state if this line starts a side calculation, else null. */
export function sideStart(line: string): { piece: string; folded: boolean } | null {
  const m = SIDE.exec(line.trim());
  return m ? { piece: (m[2] ?? '').trim(), folded: m[1] !== undefined } : null;
}
export const isSideEnd = (line: string) => line.trim() === SIDE_END;
export const sideLine = (piece: string, folded = false) => `%side${folded ? ':folded' : ''}${piece.trim() ? ` ${piece.trim()}` : ''}`;
/** Part headings and the side calculations' start and end lines: lines that are not written math. */
export const isMarker = (line: string) => partLabel(line) !== null || sideStart(line) !== null || isSideEnd(line);

export interface SideBlock {
  /** Index of the "%side" line. */
  start: number;
  /** Index of the "%endside" line. */
  end: number;
  /** The line it belongs to (the written line just before it), or -1. */
  parent: number;
  piece: string;
  folded: boolean;
  /** Indexes of its lines. */
  lines: number[];
}

/** The side calculations of an exercise, in order. Expects shaped lines (`shapeLines`). */
export function sideBlocks(lines: readonly string[]): SideBlock[] {
  const out: SideBlock[] = [];
  let open: SideBlock | null = null;
  lines.forEach((l, i) => {
    const s = sideStart(l);
    if (s && !open) {
      // the written line before it, past other side calculations of the same line
      let parent = i - 1;
      while (parent >= 0 && (sideStart(lines[parent]) !== null || isSideEnd(lines[parent]))) {
        if (isSideEnd(lines[parent])) while (parent >= 0 && sideStart(lines[parent]) === null) parent--;
        parent--;
      }
      open = { start: i, end: -1, parent: parent >= 0 && partLabel(lines[parent]) === null ? parent : -1, piece: s.piece, folded: s.folded, lines: [] };
    } else if (open && isSideEnd(l)) {
      open.end = i;
      out.push(open);
      open = null;
    } else if (open) open.lines.push(i);
  });
  return out;
}

/**
 * Puts stored lines in the shape the editor and the checker expect: every side calculation is
 * closed before the next part or the end and has at least one line; a "%side" inside one and a
 * stray "%endside" are dropped; every part has at least one line. Nothing written is lost.
 */
export function shapeLines(lines: readonly string[]): string[] {
  const out: string[] = [];
  let inSide = false;
  const close = () => {
    if (!inSide) return;
    if (sideStart(out[out.length - 1]) !== null) out.push('');
    out.push(SIDE_END);
    inSide = false;
  };
  for (const l of lines) {
    if (partLabel(l) !== null) {
      close();
      out.push(l);
    } else if (sideStart(l) !== null) {
      if (!inSide) {
        out.push(l);
        inSide = true;
      }
    } else if (isSideEnd(l)) close();
    else out.push(l);
  }
  close();
  // a part with no line of its own gets one to write in
  const shaped: string[] = [];
  out.forEach((l, i) => {
    shaped.push(l);
    if (partLabel(l) !== null && (i === out.length - 1 || partLabel(out[i + 1]) !== null)) shaped.push('');
  });
  return shaped.length ? shaped : [''];
}

/** Scans LaTeX at the top level (outside braces and brackets), calling `at` for each character there. */
function topLevel(latex: string, at: (ch: string, i: number) => void): void {
  let depth = 0;
  for (let i = 0; i < latex.length; i++) {
    const ch = latex[i];
    if (latex.startsWith('\\left', i) && !/[a-zA-Z]/.test(latex[i + 5] ?? '')) {
      depth++;
      i += 5;
      continue;
    }
    if (latex.startsWith('\\right', i) && !/[a-zA-Z]/.test(latex[i + 6] ?? '')) {
      depth--;
      i += 6;
      continue;
    }
    if (ch === '\\') {
      // a command name, or an escaped character
      const m = /^\\([a-zA-Z]+|.)/.exec(latex.slice(i));
      i += (m?.[0].length ?? 1) - 1;
      continue;
    }
    if (ch === '{' || ch === '(' || ch === '[') depth++;
    else if (ch === '}' || ch === ')' || ch === ']') depth--;
    else if (depth === 0) at(ch, i);
  }
}

const RELATION = /^\s*(=|\\Leftrightarrow|\\Rightarrow|\\iff|\\implies|\\approx|\\le(?:q)?\b|\\ge(?:q)?\b|<|>|\\lt\b|\\gt\b|\\neq?\b)/;
/** The line starts with a relation (=, ⇔, ⇒, ≈, ≤ …): it goes on from the line before. */
export const startsWithRelation = (latex: string) => RELATION.test(latex);

/** The piece without one pair of outer brackets that hold all of it: "\left(a+b\right)" → "a+b". */
export function unwrapPiece(piece: string): string {
  const p = piece.trim();
  const pairs: [string, string][] = [
    ['\\left(', '\\right)'],
    ['\\left[', '\\right]'],
    ['(', ')'],
    ['[', ']'],
  ];
  for (const [open, close] of pairs) {
    if (!p.startsWith(open) || !p.endsWith(close)) continue;
    const inner = p.slice(open.length, p.length - close.length);
    // the brackets must belong together: nothing of the inside reaches outside them
    let depth = 0;
    let ok = true;
    for (const ch of inner.replace(/\\left|\\right/g, '')) {
      if (ch === '(' || ch === '[' || ch === '{') depth++;
      else if (ch === ')' || ch === ']' || ch === '}') depth--;
      if (depth < 0) ok = false;
    }
    if (ok && depth === 0 && inner.trim()) return inner.trim();
  }
  return p;
}

/** Where `piece` is written in `line`, spaces ignored: [start, end) in `line`, or null. */
export function findPiece(line: string, piece: string): [number, number] | null {
  const chars = [...piece.replace(/\s+/g, '')];
  if (!chars.length) return null;
  const re = new RegExp(chars.map((c) => c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s*'));
  const m = re.exec(line);
  return m ? [m.index, m.index + m[0].length] : null;
}

/**
 * "Put into line N" (user, 2026-12-14): line N again, with the piece the side calculation was
 * started from replaced by its result, the right-hand side of its last line. Null when the
 * piece is no longer in line N or the last line has no "= …" yet.
 */
export function putInto(parent: string, piece: string, last: string): string | null {
  // the result: what follows the last top-level "=" of the last line
  let eq = -1;
  topLevel(last, (ch, i) => {
    if (ch === '=') eq = i;
  });
  if (eq < 0) return null;
  const value = last.slice(eq + 1).trim();
  const at = findPiece(parent, piece);
  if (!value || !at) return null;
  const inner = unwrapPiece(piece);
  let put: string;
  if (inner !== piece.trim()) {
    // the piece had its own brackets: keep them around the result
    const p = piece.trim();
    const open = p.slice(0, p.indexOf(inner));
    const close = p.slice(p.indexOf(inner) + inner.length);
    put = `${open}${value}${close}`;
  } else {
    let sum = false;
    topLevel(value, (ch, i) => {
      if ((ch === '+' || ch === '-') && i > 0) sum = true;
    });
    const before = parent.slice(0, at[0]).trimEnd();
    const after = parent.slice(at[1]).trimStart();
    // spacing commands do not change what the piece is joined to
    const bare = before.replace(/(\\[,;:! ]|\\quad|\\qquad|\s)+$/, '');
    const afterBare = after.replace(/^(\\[,;:! ]|\s)+/, '');
    // the piece starts a term (start of the line, after "=", "+", an opening bracket, a comma or a
    // relation); anything else before it (a factor such as \frac{1}{3} or 2, a minus, \cdot) joins it
    const startsTerm = bare === '' || /(=|\+|\(|\[|\{|,|<|>|&|\\le|\\leq|\\ge|\\geq|\\neq|\\approx|\\pm|\\mp|\\left\\\{)$/.test(bare);
    // after it: a factor, a power or a product joins it; a closing bracket or the end does not
    const endsTerm = afterBare === '' || /^(\\right|\\\\|\\quad|\\qquad|[-+=)\]},<>&]|\\le|\\ge|\\neq|\\approx)/.test(afterBare);
    const joined = !startsTerm || !endsTerm;
    const negative = value.startsWith('-') && before !== '' && !/(=|\(|\\left\(|\{)$/.test(before);
    put = (sum && joined) || negative ? `\\left(${value}\\right)` : value;
  }
  const line = `${parent.slice(0, at[0])}${put}${parent.slice(at[1])}`;
  if (startsWithRelation(line)) return line;
  // a line that was the start of the chain: an expression goes on with "=", an equation stays one
  let rel = false;
  topLevel(line, (ch) => {
    if (ch === '=' || ch === '<' || ch === '>') rel = true;
  });
  if (/\\(le|leq|ge|geq|neq|lt|gt|approx)(?![a-zA-Z])/.test(line)) rel = true;
  return rel ? line : `= ${line}`;
}

/**
 * The number shown beside each line: written lines 1, 2, 3 …; a side calculation's lines 3.1,
 * 3.2 … after the line it belongs to (or 0.1 … before any line); "" for part headings and markers.
 */
export function lineNumbers(lines: readonly string[]): string[] {
  const out: string[] = [];
  let n = 0;
  let side = -1;
  for (const l of lines) {
    if (partLabel(l) !== null || isSideEnd(l)) {
      if (isSideEnd(l)) side = -1;
      out.push('');
    } else if (sideStart(l) !== null) {
      side = 0;
      out.push('');
    } else if (side >= 0) out.push(`${n}.${++side}`);
    else out.push(String(++n));
  }
  return out;
}
