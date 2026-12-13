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
import { ce, fastShadow, num } from '../src/engine';
import { fastFunction } from '../src/fastnum';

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
});
