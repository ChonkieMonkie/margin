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
import { allCases, runCase } from '../cases/index';
import { check } from '../src';
import { ce, fastShadow, num, numAt } from '../src/engine';
import { fastComplexFunction, fastFunction } from '../src/fastnum';

describe('fast numbers', () => {
  it('give the same numbers as the Compute Engine over the whole suite', () => {
    fastShadow.on = true;
    fastShadow.checked = 0;
    fastShadow.mismatches = [];
    try {
      for (const c of allCases) expect(runCase(c).pass, c.name).toBe(true);
    } finally {
      fastShadow.on = false;
    }
    expect(fastShadow.checked).toBeGreaterThan(10000);
    expect(fastShadow.mismatches.slice(0, 5)).toEqual([]);
  });

  it('leave what they do not know to the Compute Engine', () => {
    expect(fastFunction(['Integrate', 'x', 'x'], {})).toBeNull();
    expect(fastFunction(['Add', 'x', 'ImaginaryUnit'], {})).toBeNull();
    // a negative base with a fractional power is the Compute Engine's real root
    expect(num(ce.parse('(-8)^{1/3}'))).toBeCloseTo(-2);
    expect(num(ce.parse('\\sqrt[3]{x}'), { x: -8 })).toBeCloseTo(-2);
    expect(num(ce.parse('\\log_2 x'), { x: 8 })).toBeCloseTo(3);
    expect(num(ce.parse('\\log x'), { x: 100 })).toBeCloseTo(2);
  });

  it('give the same complex numbers as the Compute Engine, for integrands with i', () => {
    const integrands = [
      '\\frac{e^{ix}-e^{-ix}}{2i}\\frac{e^{ix}-e^{-ix}}{2i}',
      '-\\frac{1}{4}(e^{2ix}-1-1+e^{-2ix})',
      '\\frac{2}{4}-\\frac{1}{2}\\frac{1}{2}(e^{2ix}+e^{-2ix})',
      '\\cos(2x) e^{3ix}',
      '\\sin(x+i)\\cosh(ix)-\\sinh(2-ix)',
      '\\frac{1}{(x+i)^3}+(1+i)^2x^{-2}',
      '|e^{ix}+2|\\sqrt{x}',
      'x^{1/2}e^{-ix}',
    ];
    fastShadow.on = true;
    fastShadow.complex = 0;
    fastShadow.mismatches = [];
    try {
      for (const t of integrands) {
        const e = ce.parse(t);
        expect(fastComplexFunction(e.json, {}), t).not.toBeNull();
        for (let k = 1; k <= 40; k++) numAt(e, { x: k * 0.137 - 1.3 }, true);
      }
      // a whole solution with definite integrals written with e^{ix}
      const lines = check([
        '\\int_0^{\\pi}\\sin^2xdx',
        '=\\int_0^{\\pi}\\frac{e^{ix}-e^{-ix}}{2i}\\frac{e^{ix}-e^{-ix}}{2i}dx',
        '=\\int_0^{\\pi}-\\frac{1}{4}\\left(e^{2ix}-1-1+e^{-2ix}\\right)dx',
        '=\\int_{0}^{\\pi}\\frac{2}{4}-\\frac{1}{2}\\frac{1}{2}(e^{2ix}+e^{-2ix})dx',
        '=\\int_{0}^{\\pi}\\frac{1}{2}-\\frac{1}{2}\\cos 2xdx',
        '=\\frac{\\pi}{2}',
      ]);
      expect(lines.map((l) => l.status)).toEqual(['ok', 'ok', 'ok', 'ok', 'ok', 'ok']);
    } finally {
      fastShadow.on = false;
    }
    expect(fastShadow.complex).toBeGreaterThan(300);
    expect(fastShadow.mismatches.slice(0, 5)).toEqual([]);
  });

  it('leave complex values they do not know to the Compute Engine', () => {
    expect(fastComplexFunction(['Integrate', 'x', 'x'], {})).toBeNull();
    const f = fastComplexFunction(ce.parse('\\ln(x) + x^{i}').json, {});
    expect(f?.({ x: 2 }).every(Number.isNaN)).toBe(true);
    // the Compute Engine still gives the value
    const v = numAt(ce.parse('\\ln(x) + x^{i}'), { x: 2 }, true);
    expect(v[0]).toBeCloseTo(Math.log(2) + Math.cos(Math.log(2)));
  });
});

