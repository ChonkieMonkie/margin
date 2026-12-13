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
import { convertUnits, readUnit } from '../src/units';

const st = (lines: string[]) => check(lines).map((r) => r.status);

describe('reading units', () => {
  it('reads units with prefixes, powers and fractions', () => {
    expect(readUnit('km/h')?.[0]).toBeCloseTo(1 / 3.6);
    expect(readUnit('m/s^2')?.[1]).toEqual([1, 0, -2, 0, 0, 0]);
    expect(readUnit('kg\\cdot m/s^{2}')?.[1]).toEqual([1, 1, -2, 0, 0, 0]);
    expect(readUnit('kWh')?.[0]).toBe(3.6e6);
    expect(readUnit('cm^2')?.[0]).toBeCloseTo(1e-4);
    expect(readUnit('d')).toBeNull();
    expect(readUnit('and')).toBeNull();
  });

  it('rewrites only real units', () => {
    expect(convertUnits('3\\,\\mathrm{m}')).toContain('unitm');
    expect(convertUnits('\\int x\\,\\mathrm{d}x')).toBe('\\int x\\,\\mathrm{d}x');
    expect(convertUnits('A^{\\mathrm{T}}')).toBe('A^{\\mathrm{T}}');
    expect(convertUnits('\\mathrm{m}')).toBe('\\mathrm{m}'); // not after a number
  });
});

describe('physics with units', () => {
  it('accepts conversions and calculations with units', () => {
    expect(st(['v = 72\\,\\mathrm{km/h} = 20\\,\\mathrm{m/s}'])).toEqual(['ok']);
    expect(st(['v = 20\\,\\mathrm{m/s}', 't = 3\\,\\mathrm{s}', 's = vt = 20 \\cdot 3 = 60\\,\\mathrm{m}', '= 6000\\,\\mathrm{cm}'])).toEqual(['ok', 'ok', 'ok', 'ok']);
    expect(st(['F = 2\\,\\mathrm{kg} \\cdot 9.82\\,\\mathrm{m}/\\mathrm{s}^2 = 19.64\\,\\mathrm{N}'])).toEqual(['ok']);
  });

  it('flags a wrong conversion and says the right value', () => {
    const r = check(['v = 72\\,\\mathrm{km/h} = 7.2\\,\\mathrm{m/s}']);
    expect(r[0].issues[0].diagnosis).toEqual({ kind: 'unit-conversion', expected: '20\\,\\mathrm{m}/\\mathrm{s}' });
  });

  it('flags units that do not agree', () => {
    const r = check(['t = \\frac{60\\,\\mathrm{m}}{20\\,\\mathrm{m/s}} = 3\\,\\mathrm{m}']);
    expect(r[0].issues[0].diagnosis).toEqual({ kind: 'unit-mismatch', expected: '\\mathrm{s}', got: '\\mathrm{m}' });
  });

  it('shows quantities simply in notes', () => {
    expect(check(['v = 72\\,\\mathrm{km/h} = 20\\,\\mathrm{m/s}'])[0].notes[0].message).toBe('Definition: $v = 20\\,\\mathrm{m}/\\mathrm{s}$.');
  });
});
