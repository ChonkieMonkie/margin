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

import { describe, expect, it } from 'vitest';
import {
  DAY,
  ago,
  canMove,
  changed,
  children,
  countIn,
  daysLeft,
  defaultTitle,
  event,
  expired,
  fold,
  folderPath,
  foldersToShow,
  isLive,
  legacyDraft,
  mistakeScope,
  restoreEvents,
  search,
  trashItems,
  uniqueName,
  versionDue,
  worstMark,
  type DraftRow,
  type EventData,
  type LibEvent,
  openLines,
} from '../src/index';

/** Builds stored events from a list of [time, subject, data]. */
function log(...items: [number, string, EventData][]): LibEvent[] {
  return items.map(([at, subject, e], i) => ({ id: i + 1, at, ...event(subject, e) }));
}
const draft = (exercise: string, title: string, lines: string[], status = '', at = 100): DraftRow => ({
  exercise,
  at,
  title,
  lines: JSON.stringify(lines),
  status,
});

const BASE = log(
  [1, 'library', { kind: 'library.created', imported: false }],
  [2, 'calc', { kind: 'folder.create', name: 'Calculus I', parent: null }],
  [3, 'ch10', { kind: 'folder.create', name: 'Chapter 10', parent: 'calc' }],
  [4, 'ch6', { kind: 'folder.create', name: 'Chapter 6', parent: 'calc' }],
  [5, 'e1', { kind: 'exercise.create', title: '', folder: 'ch6' }],
  [6, 'e2', { kind: 'exercise.create', title: '', folder: 'ch6' }],
  [7, 'e3', { kind: 'exercise.create', title: '', folder: null }],
);
const DRAFTS = [
  draft('e1', 'Exercise 6.10', ['x'], 'error'),
  draft('e2', 'Exercise 6.4 b', ['y'], 'ok'),
  draft('e3', 'Quick one', ['z']),
];

describe('fold', () => {
  it('builds folders and exercises from events and drafts', () => {
    const lib = fold(BASE, DRAFTS);
    expect(lib.created).toBe(true);
    expect(lib.folders.get('ch6')?.parent).toBe('calc');
    expect(lib.exercises.get('e1')).toMatchObject({ title: 'Exercise 6.10', lines: ['x'], status: 'error', folder: 'ch6' });
    expect(lib.exercises.get('e3')?.folder).toBeNull();
  });

  it('skips unknown kinds and broken data', () => {
    const lib = fold([...BASE, { id: 99, at: 9, kind: 'something.new', subject: 'e1', data: '{' }, { id: 100, at: 9, kind: 'folder.rename', subject: 'calc', data: 'nonsense' }], DRAFTS);
    expect(lib.folders.get('calc')?.name).toBe('Calculus I');
    expect(lib.exercises.size).toBe(3);
  });

  it('puts items whose folder was deleted for good at the top level', () => {
    const lib = fold(BASE.filter((e) => e.subject !== 'calc'), DRAFTS);
    expect(lib.folders.get('ch6')?.parent).toBeNull();
  });

  it('cuts a folder loop instead of hanging', () => {
    const lib = fold([...BASE, ...log([8, 'calc', { kind: 'folder.move', parent: 'ch6' }])], DRAFTS);
    expect(folderPath(lib, 'ch6').length).toBeLessThan(5);
  });
});

describe('tree', () => {
  const lib = fold(BASE, DRAFTS);

  it('sorts folders and exercises by name, numbers in order', () => {
    expect(children(lib, 'calc').folders.map((f) => f.name)).toEqual(['Chapter 6', 'Chapter 10']);
    expect(children(lib, 'ch6').exercises.map((x) => x.title)).toEqual(['Exercise 6.4 b', 'Exercise 6.10']);
    expect(children(lib, null).exercises.map((x) => x.id)).toEqual(['e3']);
  });

  it('counts exercises at any depth', () => {
    expect(countIn(lib, 'calc')).toBe(2);
    expect(countIn(lib, null)).toBe(1);
  });

  it('never moves a folder into itself or below itself', () => {
    expect(canMove(lib, 'calc', 'ch6')).toBe(false);
    expect(canMove(lib, 'calc', 'calc')).toBe(false);
    expect(canMove(lib, 'ch6', null)).toBe(true);
    expect(canMove(lib, 'e1', 'ch10')).toBe(true);
  });

  it('finds exercises by title or folder, ignoring case and accents', () => {
    expect([...search(lib, 'chapter 6')].sort()).toEqual(['e1', 'e2']);
    expect([...search(lib, 'QUICK')]).toEqual(['e3']);
    const accents = fold([...BASE, ...log([8, 'e4', { kind: 'exercise.create', title: 'Övning 2', folder: null }])], DRAFTS);
    expect([...search(accents, 'ovning')]).toEqual(['e4']);
    expect(foldersToShow(lib, ['e1'])).toEqual(new Set(['calc', 'ch6']));
  });
});

describe('trash', () => {
  const trashed = fold(
    [...BASE, ...log([10 * DAY, 'ch6', { kind: 'trash' }], [20 * DAY, 'e3', { kind: 'trash' }])],
    DRAFTS,
  );

  it('hides a trashed folder with everything inside', () => {
    expect(isLive(trashed, 'ch6')).toBe(false);
    expect(isLive(trashed, 'e1')).toBe(false);
    expect(isLive(trashed, 'calc')).toBe(true);
    expect(countIn(trashed, 'calc')).toBe(0);
    expect(search(trashed, 'exercise').size).toBe(0);
  });

  it('lists only what was put in the Trash, newest first', () => {
    const items = trashItems(trashed);
    expect(items.map((t) => t.id)).toEqual(['e3', 'ch6']);
    expect(items[1]).toMatchObject({ kind: 'folder', from: 'Calculus I', count: 2 });
    expect(items[0].from).toBe('Unsorted');
  });

  it('deletes for good only after the set number of days, with the contents of folders', () => {
    expect(expired(trashed, 39 * DAY, 30)).toEqual([]);
    expect(expired(trashed, 40 * DAY, 30).sort()).toEqual(['ch6', 'e1', 'e2'].sort());
    expect(expired(trashed, 50 * DAY, 30)).toContain('e3');
    expect(expired(trashed, 1000 * DAY, 0)).toEqual([]);
    expect(daysLeft(10 * DAY, 11 * DAY, 30)).toBe(29);
  });

  it('restores to the top level when the old folder is gone', () => {
    const both = fold([...BASE, ...log([5 * DAY, 'e1', { kind: 'trash' }], [6 * DAY, 'ch6', { kind: 'trash' }])], DRAFTS);
    const evs = restoreEvents(both, 'e1').map((e) => e.kind);
    expect(evs).toEqual(['restore', 'exercise.move']);
    expect(restoreEvents(trashed, 'e3').map((e) => e.kind)).toEqual(['restore']);
  });
});

describe('helpers', () => {
  it('makes unique names', () => {
    expect(uniqueName(['Calculus I'], 'New folder')).toBe('New folder');
    expect(uniqueName(['New folder', 'new folder 2'], 'New folder')).toBe('New folder 3');
  });

  it('shows the worst mark', () => {
    expect(worstMark(['ok', 'warning', 'ok'])).toBe('warning');
    expect(worstMark(['ok', undefined, 'error', 'unknown'])).toBe('error');
    expect(worstMark([undefined])).toBe('');
  });

  it('keeps a version only when something changed', () => {
    const a = { title: 'T', lines: ['x', 'y'], status: 'ok' as const };
    expect(changed(undefined, a)).toBe(true);
    expect(changed(a, { ...a, lines: ['x', 'y'] })).toBe(false);
    expect(changed(a, { ...a, lines: ['x'] })).toBe(true);
    expect(changed(a, { ...a, status: 'error' })).toBe(true);
  });

  it('does not count empty lines as a change', () => {
    const a = { title: 'T', lines: ['x', 'y'], status: 'ok' as const };
    expect(changed(a, { ...a, lines: ['x', '', 'y'] })).toBe(false);
  });

  it('keeps a version for a check at most once a minute, unless the mark changed', () => {
    const a = { title: 'T', lines: ['x'], status: 'ok' as const };
    const b = { ...a, lines: ['x', 'y'] };
    expect(versionDue('check', a, 0, b, 30_000)).toBe(false);
    expect(versionDue('check', a, 0, b, 61_000)).toBe(true);
    expect(versionDue('check', a, 0, { ...b, status: 'error' }, 30_000)).toBe(true);
    expect(versionDue('switch', a, 0, b, 1_000)).toBe(true);
    expect(versionDue('switch', a, 0, a, 1_000)).toBe(false);
    expect(versionDue('check', undefined, undefined, b, 0)).toBe(true);
  });

  it('reads the old draft only if it has something in it', () => {
    expect(legacyDraft('{"v":1,"title":"","lines":["x^2"]}')).toEqual({ title: '', lines: ['x^2'] });
    expect(legacyDraft('{"v":1,"title":"","lines":[""]}')).toBeNull();
    expect(legacyDraft('broken')).toBeNull();
    expect(legacyDraft(null)).toBeNull();
  });

  it('names a new exercise by its date and time', () => {
    const at = new Date(2026, 11, 9, 7, 5).getTime();
    expect(defaultTitle(at)).toBe('2026-12-09 07:05');
    const lib = fold(log([at, 'e9', { kind: 'exercise.create', title: '', folder: null }]));
    expect(children(lib, null).exercises.map((x) => x.id)).toEqual(['e9']);
    expect(search(lib, '2026-12-09').has('e9')).toBe(true);
  });

  it('says how long ago', () => {
    expect(ago(0, 30_000)).toBe('just now');
    expect(ago(0, 5 * 60_000)).toBe('5 minutes ago');
    expect(ago(0, DAY + 1)).toBe('yesterday');
    expect(ago(0, 3 * DAY)).toBe('3 days ago');
  });
});

describe('opening an exercise', () => {
  it('drops empty lines left behind, but keeps the last line', () => {
    expect(openLines(['a', '', 'b', ''])).toEqual(['a', 'b', '']);
    expect(openLines(['a', ' ', 'b'])).toEqual(['a', 'b']);
    expect(openLines(['', ''])).toEqual(['']);
    expect(openLines([])).toEqual(['']);
  });
});

describe('mistakeScope', () => {
  it('counts a folder with the folders inside it, and everything for null', () => {
    const lib = fold(BASE, DRAFTS);
    expect([...mistakeScope(lib, null)].sort()).toEqual(['e1', 'e2', 'e3']);
    expect([...mistakeScope(lib, 'calc')].sort()).toEqual(['e1', 'e2']);
    expect([...mistakeScope(lib, 'ch10')]).toEqual([]);
  });

  it('leaves out folders marked so, with what is inside them, until they are counted again', () => {
    const left = fold([...BASE, ...log([8, 'calc', { kind: 'folder.mistakes', leftOut: true }])], DRAFTS);
    expect(left.folders.get('calc')?.leftOut).toBe(true);
    expect([...mistakeScope(left, null)]).toEqual(['e3']);
    const back = fold([...BASE, ...log([8, 'calc', { kind: 'folder.mistakes', leftOut: true }], [9, 'calc', { kind: 'folder.mistakes', leftOut: false }])], DRAFTS);
    expect([...mistakeScope(back, null)].sort()).toEqual(['e1', 'e2', 'e3']);
  });

  it('leaves out exercises in the Trash', () => {
    const lib = fold([...BASE, ...log([8, 'e2', { kind: 'trash' }])], DRAFTS);
    expect([...mistakeScope(lib, null)].sort()).toEqual(['e1', 'e3']);
  });
});

describe('Reset Mistakes', () => {
  it('counts from the time of the newest reset, and again from the start after undo', () => {
    expect(fold(BASE, DRAFTS).mistakesSince).toBeNull();
    const reset = fold([...BASE, ...log([50, 'library', { kind: 'mistakes.reset' }], [70, 'library', { kind: 'mistakes.reset' }])], DRAFTS);
    expect(reset.mistakesSince).toBe(70);
    const undone = fold([...BASE, ...log([50, 'library', { kind: 'mistakes.reset' }], [60, 'library', { kind: 'mistakes.reset', undo: true }])], DRAFTS);
    expect(undone.mistakesSince).toBeNull();
  });
});

