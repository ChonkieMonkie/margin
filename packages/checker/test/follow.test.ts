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
import { buildsOnError, check } from '../src/index';

describe('buildsOnError()', () => {
  it('points correct steps after an error back to the wrong line', () => {
    const r = check(['(x+1)^2', '= x^2+2x+2', '= x^2+2x+2+0', '= x^2+2(x+1)']);
    expect(r.map((l) => l.status)).toEqual(['ok', 'error', 'ok', 'ok']);
    expect(buildsOnError(r)).toEqual([null, null, 1, 1]);
  });

  it('gives nothing when there is no error', () => {
    const r = check(['(x+1)^2', '= x^2+2x+1']);
    expect(buildsOnError(r)).toEqual([null, null]);
  });

  it('skips empty lines and restarts at a new error', () => {
    const r = check(['(x+1)^2', '= x^2+2x+2', '', '= x^2+2x+3', '= x^2+2x+3']);
    expect(r.map((l) => l.status)).toEqual(['ok', 'error', 'ok', 'error', 'ok']);
    expect(buildsOnError(r)).toEqual([null, null, null, null, 3]);
  });

  it('stops at a line that stands on its own, such as a given value', () => {
    const r = check(['(x+1)^2', '= x^2+2x+2', 'a = 2', 'a^2 = 4']);
    expect(r[1].status).toBe('error');
    expect(r[2].notes.some((n) => n.message.startsWith('Given:'))).toBe(true);
    const f = buildsOnError(r);
    expect(f[2]).toBeNull();
    expect(f[3]).toBeNull();
  });

  it('does not let a new system or a first inequality build on an earlier error', () => {
    const r = check(['x + y = 5, x - y = 1', 'x = 3, y = 3', '-2x < 6', 'x > -3']);
    expect(buildsOnError(r)).toEqual([null, null, null, null]);
  });
});

describe('an expression line without "=" in front', () => {
  it('is read as the next step: equal is fine, different is a warning', () => {
    expect(check(['(x+1)^2', 'x^2+2x+1']).map((r) => r.status)).toEqual(['ok', 'ok']);
    const r = check(['(x+1)^2', 'x^2+1']);
    expect(r[1].status).toBe('warning');
    expect(r[1].notes.at(-1)?.message).toContain('does not start with');
  });

  it('is not read as a step after an equation or a given value', () => {
    expect(check(['x^2=4', 'x+1'])[1].status).toBe('ok');
    expect(check(['v = 3', 'v^2']).map((r) => r.status)).toEqual(['ok', 'ok']);
  });
});
