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
import { ce } from '../src/engine';
import { compareInequalities, turned, truthAt } from '../src/relations';

const st = (lines: string[]) => check(lines).map((r) => r.status);
const kinds = (lines: string[]) => check(lines).map((r) => r.issues.map((i) => i.diagnosis.kind));

describe('inequalities', () => {
  it('evaluates relations at a point, with boundaries', () => {
    expect(truthAt(ce.parse('x < 4').json, { x: 4 })).toBe(false);
    expect(truthAt(ce.parse('x \\le 4').json, { x: 4 })).toBe(true);
    expect(truthAt(ce.parse('-2 < x < 2').json, { x: 1 })).toBe(true);
    expect(truthAt(ce.parse('x \\in (-2, 2]').json, { x: 2 })).toBe(true);
    expect(truthAt(ce.parse('\\sqrt{x} < 2').json, { x: -1 })).toBeUndefined();
  });

  it('compares solution sets', () => {
    expect(compareInequalities(ce.parse('|x| < 2'), ce.parse('-2 < x < 2')).same).toBe(true);
    expect(compareInequalities(ce.parse('x^2 > 1'), ce.parse('x > 1')).same).toBe(false);
    // only where both sides exist: ln x > 0 and x > 1 agree there
    expect(compareInequalities(ce.parse('\\ln x > 0'), ce.parse('x > 1')).same).toBe(true);
  });

  it('turns the sign in LaTeX', () => {
    expect(turned('x < -3')).toBe('x > -3');
    expect(turned('x \\le 2')).toBe('x \\ge 2');
    expect(turned('-2 < x < 2')).toBeNull();
  });

  it('checks inequality steps', () => {
    expect(st(['2x - 3 > 5', '2x > 8', 'x > 4'])).toEqual(['ok', 'ok', 'ok']);
    expect(kinds(['-2x < 6', 'x < -3'])[1]).toEqual(['inequality-turn']);
    expect(kinds(['2x \\le 8', 'x < 4'])[1]).toEqual(['inequality-changed']);
    expect(st(['x^2 < 4 \\iff -2 < x < 2'])).toEqual(['ok']);
    expect(st(['|x-1| \\ge 3', 'x \\le -2 \\lor x \\ge 4'])).toEqual(['ok', 'ok']);
  });

  it('says where the solutions differ', () => {
    const r = check(['2x \\le 8', 'x < 4']);
    expect(r[1].issues[0].message).toContain('x = 4');
  });
});

describe('systems of equations', () => {
  it('accepts elimination, substitution and the solution', () => {
    expect(st(['x + y = 5, x - y = 1', '2x = 6', 'x = 3', 'y = 2'])).toEqual(['ok', 'ok', 'ok', 'ok']);
    expect(st(['\\begin{cases} 2x + y = 7 \\\\ x - y = -1 \\end{cases}', 'y = 7 - 2x', 'x - (7 - 2x) = -1', '3x = 6', 'x = 2', 'y = 3'])).toEqual(['ok', 'ok', 'ok', 'ok', 'ok', 'ok']);
    expect(check(['\\begin{cases} x + y = 5 \\\\ x - y = 1 \\end{cases}', 'x = 3, y = 2'])[1].notes[0].message).toBe('Solves the system.');
  });

  it('flags a wrong solution and names the right one', () => {
    const r = check(['x + y = 5, x - y = 1', 'x = 3, y = 3']);
    expect(r[1].status).toBe('error');
    expect(r[1].issues[0].diagnosis).toMatchObject({ kind: 'system-step', solution: 'x = 3,\\ y = 2' });
  });

  it('flags a step that does not follow', () => {
    expect(kinds(['x + y = 5, x - y = 1', '2x = 4'])[1]).toEqual(['system-step']);
  });

  it('checks a nonlinear system only by putting in a full solution', () => {
    expect(st(['x^2 + y^2 = 25, x + y = 7', 'x = 3, y = 4'])).toEqual(['ok', 'ok']);
    expect(st(['x^2 + y^2 = 25, x + y = 7', 'x = 3, y = 3'])[1]).toBe('error');
    expect(st(['x^2 + y^2 = 25, x + y = 7', 'y = 7 - x', 'x^2 + (7 - x)^2 = 25'])).toEqual(['ok', 'unknown', 'unknown']);
  });

  it('keeps given values and alternatives as before', () => {
    expect(check(['m = 2, g = 9.82'])[0].notes.map((n) => n.message)).toEqual(['Given: $m = 2$.', 'Given: $g = 9.82$.']);
    expect(st(['x^2 = 3x', 'x = 0, x = 3'])).toEqual(['ok', 'ok']);
  });
});
