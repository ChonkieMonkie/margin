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
import { check } from '@margin/checker';
import { checkExercise } from '../checking';

const L1 = '\\int_1^2 \\left(x^3-3x+1\\right)dx';
const L2 = '= \\left[\\frac{x^4}{4}-\\frac{3x^2}{2}+x\\right]_1^2';
const L3 = '= (4-6+2) - \\left(\\frac{1}{4}-\\frac{3}{2}+1\\right)';
const PIECE = '\\left(\\frac{1}{4}-\\frac{3}{2}+1\\right)';
const status = (r: ReturnType<typeof checkExercise>) => r.results.map((x) => x?.status ?? '-');

describe('side calculations in a check', () => {
  it('checks a side calculation as its own chain and the main line against the line it belongs to', () => {
    const lines = [L1, L2, L3, `%side ${PIECE}`, '\\frac{1}{4}-\\frac{3}{2}+1', '= \\frac{1}{4}-\\frac{6}{4}+\\frac{4}{4}', '= -\\frac{1}{4}', '%endside', '= 0 - \\left(-\\frac{1}{4}\\right)', '= \\frac{1}{4}'];
    const r = checkExercise(lines);
    // the piece starts the side calculation: no mark; the markers have no result
    expect(status(r)).toEqual(['ok', 'ok', 'ok', '-', '-', 'ok', 'ok', '-', 'ok', 'ok']);
    expect(r.follows.every((f) => f === null)).toBe(true);
  });

  it('flags an error inside it, and the main line after it follows from that error', () => {
    const lines = [L1, L2, L3, `%side ${PIECE}`, '\\frac{1}{4}-\\frac{3}{2}+1', '= \\frac{1}{4}-\\frac{5}{4}+\\frac{4}{4}', '= 0', '%endside', '= 0 - 0', '= 0'];
    const r = checkExercise(lines);
    expect(status(r)).toEqual(['ok', 'ok', 'ok', '-', '-', 'error', 'ok', '-', 'ok', 'ok']);
    expect(r.follows[8]).toBe(5);
    expect(r.follows[9]).toBe(5);
  });

  it('never flags a free side calculation of separate statements, and ticks a right differential', () => {
    const lines = ['\\int_0^1 x e^{x^2}\\,dx', '%side', 'u = x^2', 'du = 2x\\,dx', '%endside', '= \\frac{1}{2}\\int_0^1 e^u\\,du', '= \\frac{1}{2}(e-1)'];
    const r = checkExercise(lines);
    expect(r.results[2]).toBeUndefined();
    expect(r.results[3]?.status).toBe('ok');
    expect(r.results.filter(Boolean).every((x) => x?.status !== 'error')).toBe(true);
  });

  it('checks a substitution written in a free side calculation', () => {
    const I = '\\int_0^1 2x\\left(x^2+1\\right)^3dx';
    const sub = (dt: string, lim: string) => ['%part a', I, '%side', 't = x^2+1', dt, lim, '%endside', '= \\int_1^2 t^3dt'];
    expect(status(checkExercise(sub('dt = 2x + 2dx', 'x = 0 \\Longrightarrow t = 1, x = 1 \\Longrightarrow t = 2')))).toEqual(['-', 'ok', '-', '-', 'error', 'ok', '-', 'ok']);
    expect(status(checkExercise(sub('dt = 2x\\,dx', 'x = 0 \\Longrightarrow t = 1, x = 1 \\Longrightarrow t = 3')))).toEqual(['-', 'ok', '-', '-', 'ok', 'error', '-', 'ok']);
  });

  it('counts an error in a side calculation in its part', () => {
    const lines = ['%part a', L3, `%side ${PIECE}`, '\\frac{1}{4}-\\frac{3}{2}+1', '= 1', '%endside', '%part b', 'x', '= x'];
    expect(checkExercise(lines).parts).toEqual(['error', 'ok']);
  });

  it('checks an exercise without side calculations as before', () => {
    const lines = ['(x-3)^2-(x+1)(x-2)', '= x^2-6x+9-(x^2-x-2)', '= x^2-6x+9-x^2-x+2', '= -7x+11'];
    expect(checkExercise(lines).results.map((x) => x?.status)).toEqual(check(lines).map((x) => x.status));
  });
});
