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
import { check } from '../src';

const F = '\\frac{1}{x\\sqrt{x-1}}';
const L1 = `\\int_{1}^{\\infty}${F}dx`;
const L2 = `=\\int_{1}^{2}${F}dx+\\int_{2}^{\\infty}${F}dx`;
const limits = (c: string) => `=\\lim_{c\\to${c}}\\int_{c}^{2}${F}dx+\\lim_{b\\to\\infty}\\int_{2}^{b}${F}dx`;
const kinds = (lines: string[]) => check(lines).map((r) => r.issues[0]?.diagnosis ?? r.status);

describe('improper integrals', () => {
  it('accepts a split and limits taken from inside the interval', () => {
    expect(check([L1, L2, limits('1^{+}')]).map((r) => r.status)).toEqual(['ok', 'ok', 'ok']);
    expect(check(['\\int_0^1\\frac{1}{\\sqrt{1-x}}dx', '=\\lim_{b\\to1^{-}}\\int_0^b\\frac{1}{\\sqrt{1-x}}dx']).map((r) => r.status)).toEqual(['ok', 'ok']);
  });

  it('flags a one-sided limit from the side where the integral has no value', () => {
    expect(kinds([L1, L2, limits('1^{-}')])[2]).toMatchObject({ kind: 'limit-side', variable: 'c', point: '1', written: 'below' });
    expect(kinds(['\\int_0^1\\frac{1}{\\sqrt{1-x}}dx', '=\\lim_{b\\to1^{+}}\\int_0^b\\frac{1}{\\sqrt{1-x}}dx'])[1]).toMatchObject({ kind: 'limit-side', written: 'above' });
  });

  it('never flags a one-sided limit of something defined on both sides', () => {
    expect(check(['\\lim_{x\\to0^{-}}e^{x}', '= 1']).map((r) => r.status)).toEqual(['ok', 'ok']);
    expect(check(['\\lim_{x\\to2^{-}}(x^2+1)', '= 5']).map((r) => r.status)).toEqual(['ok', 'ok']);
  });

  it('says where the pieces of a split integral go wrong', () => {
    const split = (a: string, b: string, c: string, d: string) => `=\\int_{${a}}^{${b}}${F}dx+\\int_{${c}}^{${d}}${F}dx`;
    expect(kinds([L1, split('1', '5', '2', '\\infty')])[1]).toMatchObject({ kind: 'split-integral', problem: 'overlap', from: '2', to: '5' });
    expect(kinds([L1, split('1', '2', '3', '\\infty')])[1]).toMatchObject({ kind: 'split-integral', problem: 'gap', from: '2', to: '3' });
    expect(kinds([L1, split('2', '3', '3', '\\infty')])[1]).toMatchObject({ kind: 'split-integral', problem: 'start', from: '2', to: '1' });
    expect(kinds([L1, split('1', '2', '2', '5')])[1]).toMatchObject({ kind: 'split-integral', problem: 'end', from: '5', to: '\\infty' });
  });

  it('says which point a limit should go to', () => {
    expect(kinds([L1, L2, limits('3^{-}')])[2]).toMatchObject({ kind: 'limit-point', variable: 'c', bound: '1', expected: '1^{+}', got: '3^{-}' });
  });

  it('does not search for a changed line when it has improper integrals (it took seconds)', () => {
    const r = check([L1, `=\\int_{1}^{5}${F}dx+\\int_{2}^{\\infty}${F}dx`]);
    expect(r[1].status).toBe('error');
    expect(r[1].ms).toBeLessThan(1000);
  });
});
