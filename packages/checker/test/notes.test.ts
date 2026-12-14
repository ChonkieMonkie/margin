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
import { check, checkNotes } from '../src';

const status = (lines: string[]) => checkNotes(lines).map((r) => r?.status ?? null);

describe('substitution notes in a side calculation', () => {
  it('flags a wrong differential and ticks right limits', () => {
    const r = checkNotes(['t = x^2+1', 'dt = 2x + 2dx', 'x = 0 \\Longrightarrow t = 1, x = 1 \\Longrightarrow t = 2']);
    expect(r.map((x) => x?.status ?? null)).toEqual([null, 'error', 'ok']);
    expect(r[1]?.issues[0].diagnosis).toMatchObject({ kind: 'substitution-note-wrong', expected: 'dt = 2x\\,dx' });
  });

  it('ticks a right differential however it is written', () => {
    expect(status(['t = x^2+1', 'dt = 2x\\,dx'])).toEqual([null, 'ok']);
    expect(status(['t=x^2+1', '\\mathrm{d}t=2x\\,\\mathrm{d}x'])).toEqual([null, 'ok']);
    expect(status(['t = x^2+1', '\\frac{dt}{dx} = 2x'])).toEqual([null, 'ok']);
    expect(status(['x = \\sin t', 'dx = \\cos t\\,dt'])).toEqual([null, 'ok']);
  });

  it('flags a wrong limit, with the right one', () => {
    const r = checkNotes(['t = x^2+1', 'x = 1 \\implies t = 3']);
    expect(r[1]?.status).toBe('error');
    expect(r[1]?.issues[0].diagnosis).toMatchObject({ kind: 'substitution-note-wrong', expected: 't = 2' });
  });

  it('marks nothing it cannot compare, and nothing that is not a note', () => {
    expect(status(['dt = 2x\\,dx'])).toEqual([null]);
    expect(status(['u = x^2'])).toEqual([null]);
    expect(status(['x^2 + 1', '= 2x', '(x+2)^2'])).toEqual([null, null, null]);
  });

  it('never ticks a note with a part it could not compare', () => {
    expect(status(['t = x^2+1', 'x = 1 \\Rightarrow t = 2, y = 0 \\Rightarrow s = 1'])).toEqual([null, 'unknown']);
  });
});

describe('a differential written without its dx', () => {
  const I = '\\int_0^{\\frac{1}{2}}\\frac{8x}{4x^2+1}dx';
  const box = (dt: string) => `=\\left[t=4x^2+1,${dt},x=0\\Longrightarrow t=1,x=\\frac{1}{2}\\Longrightarrow t=2\\right]`;

  it('reads "dt = 8x" in a box: right, but the dx is missing', () => {
    const r = check([I, box('dt=8x'), '=\\int_1^2\\frac{1}{t}dt']);
    expect(r[1].status).toBe('warning');
    expect(r[1].issues[0].diagnosis).toEqual({ kind: 'differential-missing', expected: 'dt = 8x\\,dx' });
    expect(r[2].status).toBe('ok');
  });

  it('flags a wrong one as a wrong differential, and a box with dx stays right', () => {
    expect(check([I, box('dt=16x')])[1].issues[0].diagnosis).toMatchObject({ kind: 'substitution-note-wrong', expected: 'dt = 8x\\,dx' });
    expect(check([I, box('dt=8xdx')])[1].status).toBe('ok');
  });

  it('says a statement of the note could not be read, not the whole line', () => {
    const r = check([I, box('du=3')]);
    expect(r[1].issues[0].diagnosis).toEqual({ kind: 'undecided', reason: 'note-unread' });
  });

  it('reads it in a free side calculation too', () => {
    expect(checkNotes(['t = 4x^2+1', 'dt = 8x']).map((x) => x?.status ?? '-')).toEqual(['-', 'warning']);
  });
});
