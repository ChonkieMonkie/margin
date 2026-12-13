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
import { combineLines, encodeStatus, event, fold, nextLabel, parseStatus, partLabel, partsOf, type EventData, type LibEvent } from '../src/index';

function log(...items: [number, string, EventData][]): LibEvent[] {
  return items.map(([at, subject, e], i) => ({ id: i + 1, at, ...event(subject, e) }));
}

describe('parts of an exercise', () => {
  it('finds the parts and their lines', () => {
    const lines = ['x^2 = 4', '%part a', 'x = 2', '%part b)', 'y = 1', ''];
    expect(partLabel('%part  b) ')).toBe('b)');
    expect(partLabel('x = 2')).toBeNull();
    expect(partsOf(lines)).toEqual([
      { label: 'a', at: 1, lines: ['x = 2'] },
      { label: 'b)', at: 3, lines: ['y = 1', ''] },
    ]);
    expect(partsOf(['x = 1'])).toEqual([]);
  });

  it('gives the next label', () => {
    expect(nextLabel([])).toBe('a');
    expect(nextLabel(['a'])).toBe('b');
    expect(nextLabel(['a', 'b', 'h'])).toBe('i');
    expect(nextLabel(['b)'])).toBe('c)');
    expect(nextLabel(['(c)'])).toBe('(d)');
    expect(nextLabel(['1'])).toBe('2');
    expect(nextLabel(['i', 'ii'])).toBe('iii');
    expect(nextLabel(['iv'])).toBe('v');
    // a part named by its content: the next letter by place, not "ln(t+2)"
    expect(nextLabel(['a', 'ln(t+1)'])).toBe('c');
    expect(nextLabel(['Kinetic energy'])).toBe('b');
  });

  it('keeps the parts’ marks in the status, and reads the old plain status', () => {
    expect(encodeStatus('error', ['ok', 'error'])).toBe('error|ok,error');
    expect(encodeStatus('ok')).toBe('ok');
    expect(parseStatus('error|ok,error')).toEqual({ mark: 'error', parts: ['ok', 'error'] });
    expect(parseStatus('ok')).toEqual({ mark: 'ok', parts: [] });
    expect(parseStatus('')).toEqual({ mark: '', parts: [] });
    expect(parseStatus('weird|ok,???')).toEqual({ mark: '', parts: ['ok', ''] });
  });

  it('reads the parts’ marks from a draft', () => {
    const lib = fold(log([1, 'e1', { kind: 'exercise.create', title: 'Exercise 4.12', folder: null }]), [
      { exercise: 'e1', at: 2, title: 'Exercise 4.12', lines: '["%part a","x=1"]', status: 'warning|warning' },
    ]);
    expect(lib.exercises.get('e1')).toMatchObject({ status: 'warning', partMarks: ['warning'] });
  });

  it('combines exercises as parts, keeping their marks', () => {
    const r = combineLines([
      { lines: ['x = 1', ''], status: 'ok', partMarks: [] },
      { lines: ['%part a', 'y = 2', '%part b', 'z = 3'], status: 'error', partMarks: ['ok', 'error'] },
    ]);
    expect(r.lines).toEqual(['%part a', 'x = 1', '%part b', 'y = 2', '%part c', 'z = 3', '']);
    expect(r.marks).toEqual(['ok', 'ok', 'error']);
  });
});

describe('bookmarks', () => {
  it('marks and unmarks an exercise', () => {
    const ev = log(
      [1, 'e1', { kind: 'exercise.create', title: 'Exercise 1', folder: null }],
      [2, 'e1', { kind: 'exercise.flag' }],
    );
    expect(fold(ev).exercises.get('e1')?.flagged).toBe(true);
    expect(fold([...ev, ...log([3, 'e1', { kind: 'exercise.unflag' }]).map((e) => ({ ...e, id: 9 }))]).exercises.get('e1')?.flagged).toBe(false);
    // exercises from before bookmarks existed are not bookmarked
    expect(fold(ev.slice(0, 1)).exercises.get('e1')?.flagged).toBe(false);
  });
});
