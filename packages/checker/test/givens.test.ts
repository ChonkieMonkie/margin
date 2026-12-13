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
import { check } from '../src/index';

const statuses = (lines: string[]) => check(lines).map((r) => r.status);

describe('given values inside an equation', () => {
  it('flags a value that does not solve the equation once the given value is put in', () => {
    const r = check(['\\frac{a}{b} = 3', 'a = 2', 'b = \\frac{5}{3}']);
    expect(r.map((l) => l.status)).toEqual(['ok', 'ok', 'error']);
    expect(r[2].issues[0].diagnosis).toMatchObject({ kind: 'wrong-solve', variable: 'b', expected: '\\frac{2}{3}' });
  });

  it('accepts the value that does solve it', () => {
    expect(statuses(['\\frac{a}{b} = 3', 'a = 2', 'b = \\frac{2}{3}'])).toEqual(['ok', 'ok', 'ok']);
  });

  it('collects several given values', () => {
    expect(statuses(['F = ma', 'm = 2', 'a = 3', 'F = 6'])).toEqual(['ok', 'ok', 'ok', 'ok']);
    expect(statuses(['F = ma', 'm = 2', 'a = 3', 'F = 7'])).toEqual(['ok', 'ok', 'ok', 'error']);
  });

  it('allows a rounded answer and the positive root', () => {
    expect(statuses(['v^2 = 2gh', 'g = 9.82', 'h = 5', 'v = 9.9'])).toEqual(['ok', 'ok', 'ok', 'ok']);
    expect(statuses(['v^2 = 2gh', 'g = 9.82', 'h = 5', 'v = 9.8'])[3]).toBe('error');
  });

  it('leaves a one-unknown equation to the solution-set rule', () => {
    expect(statuses(['x^2 = 4', 'x = 2'])).toEqual(['ok', 'warning']);
  });
});
