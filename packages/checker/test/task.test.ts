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

describe('the task on a line of its own', () => {
  it('reads an equation in one unknown as the equation to solve', () => {
    const r = check(['x^3=2x']);
    expect(r[0].status).toBe('ok');
    expect(r[0].task).toBe(true);
    expect(r[0].notes[0].message).toContain('An equation to solve');
  });

  it('is an ordinary line once the solution goes on', () => {
    const r = check(['x^3=2x', 'x^3-2x=0', 'x(x^2-2)=0']);
    expect(r.map((x) => x.status)).toEqual(['ok', 'ok', 'ok']);
    expect(r[0].task).toBeUndefined();
  });

  it('still checks claims that are true, or that have several letters', () => {
    expect(check(['(x+1)^2 = x^2+2x+1'])[0].task).toBeUndefined();
    expect(check(['(a+b)^2 = a^2+b^2'])[0].status).toBe('error');
  });

  it('checks a claim written with \\equiv for every value', () => {
    expect(check(['\\cos 2x \\equiv 1-\\sin^2 x'])[0].status).toBe('error');
    expect(check(['\\cos 2x \\equiv 1-2\\sin^2 x'])[0].status).toBe('ok');
  });
});
