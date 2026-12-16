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
import { splitConditions } from '../src/parse';

const st = (lines: string[]) => check(lines).map((r) => r.status);

describe('conditions on a line', () => {
  it('reads conditions after a comma, or after \\quad \\text{for}', () => {
    expect(splitConditions('x, \\quad x \\ge 0')?.conditions.map((c) => c.latex)).toEqual(['x \\ge 0']);
    expect(splitConditions('\\sqrt{x^2} = x \\quad \\text{for } x \\ge 0')?.main).toBe('\\sqrt{x^2} = x');
    expect(splitConditions('x, \\quad x > 0, \\quad y \\ne 1')?.conditions).toHaveLength(2);
    // an inequality with a comma is not a condition, nor are given values
    expect(splitConditions('x \\le -2, x \\ge 4')).toBeNull();
    expect(splitConditions('m = 2, g = 9.82')).toBeNull();
  });

  it('suggests a condition, and accepts the step with it', () => {
    const r = check(['\\sqrt{x^2}', '= x']);
    expect(r[1].issues[0].diagnosis).toEqual({ kind: 'condition-negative', suggest: 'x \\ge 0' });
    expect(st(['\\sqrt{x^2}', '= x, \\quad x \\ge 0'])).toEqual(['ok', 'ok']);
    expect(st(['\\sqrt{x^2} = x \\quad \\text{for } x \\ge 0'])).toEqual(['ok']);
    expect(check(['\\sqrt{x^2}', '= x, \\quad x \\ge 0'])[1].notes[0].message).toBe('Checked where $x \\ge 0$.');
  });

  it('says when a condition is not enough', () => {
    const r = check(['\\sqrt{x^2}', '= x, \\quad x \\ne 0']);
    expect(r[1].status).toBe('warning');
    expect(r[1].issues[0].diagnosis).toMatchObject({ given: 'x \\ne 0', suggest: 'x \\ge 0' });
  });

  it('checks at negative values when the condition says so', () => {
    expect(st(['\\sqrt{x^2}', '= -x, \\quad x < 0'])).toEqual(['ok', 'ok']);
    expect(st(['\\sqrt{x^2}', '= x, \\quad x < 0'])[1]).toBe('error');
  });
});

describe('conditions on a short interval', () => {
  const lines = (c: string, rhs = '\\cos u') => check(['\\sqrt{1-\\sin^2 u}', `=${rhs}, ${c}`]).map((r) => r.status);
  it('reads u ∈ [a, b] with plain or \\left brackets, a ≤ u ≤ b and an open interval', () => {
    for (const c of [
      'u\\in[-\\frac{\\pi}{2},\\frac{\\pi}{2}]',
      'u\\in\\left[-\\frac{\\pi}{2},\\frac{\\pi}{2}\\right]',
      '-\\frac{\\pi}{2}\\le u\\le\\frac{\\pi}{2}',
      'u\\in(0,1)',
    ])
      expect(lines(c), c).toEqual(['ok', 'ok']);
  });
  it('still finds the step wrong where the condition makes it wrong', () => {
    expect(lines('u\\in[\\frac{\\pi}{2},\\frac{3\\pi}{2}]')).toEqual(['ok', 'error']);
    expect(lines('u\\in[\\frac{\\pi}{2},\\frac{3\\pi}{2}]', '-\\cos u')).toEqual(['ok', 'ok']);
  });
});
