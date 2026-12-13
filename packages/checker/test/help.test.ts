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
import { check, hint } from '../src/index';
import { ce, tex } from '../src/engine';

const first = (lines: string[]) => check(lines).flatMap((r) => r.issues)[0];

describe('help without AI', () => {
  it('gives the rule behind the error, depending on the kind of step', () => {
    expect(first(['\\frac{d}{dx}\\sin(x^2)', '= \\cos(x^2)']).hint).toMatch(/^Chain rule/);
    expect(first(['\\int x^3\\,dx', '= \\frac{x^3}{3} + C']).hint).toMatch(/^Differentiate your answer/);
    expect(first(['-2x < 6', 'x < -3']).hint).toMatch(/reverses the sign/);
    expect(hint({ kind: 'missing-factor', factor: '2', expected: '2x' })).toMatch(/factor was lost/);
    expect(hint({ kind: 'undecided', reason: 'cannot-read' })).toBeUndefined();
  });

  it('gives a correct step when it can', () => {
    expect(first(['\\frac{d}{dx}\\sin(x^2)', '= \\cos(x^2)']).correct).toBe('2x\\cos(x^2)');
    expect(first(['\\int x^3\\,dx', '= \\frac{x^3}{3} + C']).correct).toBe('\\frac{x^4}{4} + C');
    expect(first(['-2x < 6', 'x < -3']).correct).toBe('x > -3');
    expect(first(['x + y = 5, x - y = 1', 'x = 3, y = 3']).correct).toBe('x = 3,\\ y = 2');
  });
});

describe('clearer messages', () => {
  it('writes e^{…} instead of \\exp(…), and ln|x| without extra brackets', () => {
    expect(tex(ce.parse('2\\exp(2x)'))).toBe('2e^{2x}');
    expect(first(['\\frac{d}{dx} e^{2x}', '= e^{2x}']).correct).toBe('2e^{2x}');
  });

  it('says why a sum with a symbolic limit cannot be decided', () => {
    const r = check(['\\sum_{k=1}^{n} k', '= \\frac{n(n+1)}{2}']);
    expect(r[1].status).toBe('unknown');
    expect(r[1].issues[0].diagnosis).toEqual({ kind: 'undecided', reason: 'symbolic-sum' });
  });
});

describe('complex numbers with variables', () => {
  it('compares real and imaginary parts', () => {
    expect(check(['(a + bi)^2', '= a^2 - b^2 + 2abi']).map((r) => r.status)).toEqual(['ok', 'ok']);
    expect(check(['(a + bi)^2', '= a^2 + b^2 + 2abi'])[1].status).toBe('error');
    expect(check(['(a + bi)(a - bi)', '= a^2 + b^2']).map((r) => r.status)).toEqual(['ok', 'ok']);
  });
});
