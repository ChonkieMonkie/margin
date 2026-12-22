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

// The review of 2026-12-22: each of these lines got a wrong verdict before.

import { describe, expect, it } from 'vitest';
import { check } from '../src/index';
import { ce, fmt, holdsInPart, identical } from '../src/engine';
import { sizedFunction } from '../src/fastnum';
import { divergesInside, scannedRoots } from '../src/numberline';

const p = (s: string) => ce.parse(s);
const last = (lines: string[]) => check(lines).at(-1)!;
const kind = (lines: string[]) => last(lines).issues[0]?.diagnosis.kind;
const all = (lines: string[]) => check(lines).map((r) => r.status);

describe('small and large numbers', () => {
  it('tells small numbers apart', () => {
    for (const lines of [
      ['1.6\\cdot 10^{-19}\\cdot 2', '= 5\\cdot 10^{-19}'],
      ['x + 10^{-8}', '= x'],
      ['10^{-9} x', '= 2\\cdot 10^{-9} x'],
      ['E = 5\\,\\mathrm{nm}\\cdot 2', '= 11\\,\\mathrm{nm}'],
      ['F=2\\,\\mathrm{kg}\\cdot 1.6\\cdot10^{-19}\\,\\mathrm{m/s^2}', '= 4\\cdot10^{-19}'],
      ['\\int_0^{1} 10^{-9}x dx', '= 10^{-9}'],
      ['x + y = 10^{-9}, x - y = 0', 'x = 10^{-9}, y = 10^{-9}'],
      ['x^2=10^{-10}', 'x=2\\cdot 10^{-5}'],
    ]) expect([lines[1], last(lines).status]).toEqual([lines[1], 'error']);
    expect(all(['1.6\\cdot 10^{-19}\\cdot 2', '= 3.2\\cdot 10^{-19}'])).toEqual(['ok', 'ok']);
    expect(all(['10^{-6}x = 3\\cdot 10^{-6}', 'x = 3'])).toEqual(['ok', 'ok']);
  });

  it('does not lose a term next to a large one', () => {
    expect(kind(['x^{20}+x', '= x^{20}'])).toBe('dropped-term');
    expect(kind(['e^{x^3}+1', '= e^{x^3}'])).toBe('dropped-term');
    expect(all(['(x-1)^{20}(x+1)^{20}', '= (x^2-1)^{20}'])).toEqual(['ok', 'ok']);
    expect(all(['e^{30x}-1', '= (e^{15x}-1)(e^{15x}+1)'])).toEqual(['ok', 'ok']);
  });

  it('accepts a rounded value of any size, with or without a unit', () => {
    for (const lines of [
      ['\\frac{2}{3}', '= 0.67'],
      ['\\frac{1.6\\cdot 10^{-19}}{3}', '= 5.33\\cdot 10^{-20}'],
      ['5\\,\\mathrm{m}/3', '= 1.67\\,\\mathrm{m}'],
      ['2\\,\\mathrm{eV}', '= 3.2\\cdot 10^{-19}\\,\\mathrm{J}'],
      ['100\\,\\mathrm{km}/1\\,\\mathrm{h}', '= 27.8\\,\\mathrm{m/s}'],
    ]) expect([lines[1], last(lines).status]).toEqual([lines[1], 'ok']);
    expect(last(['\\frac{2}{3}\\cdot 10^{-6}', '\\approx 0.5\\cdot 10^{-6}']).status).toBe('error');
    expect(last(['100\\,\\mathrm{km}/1\\,\\mathrm{h}', '= 28.8\\,\\mathrm{m/s}']).status).toBe('error');
  });

  it('writes them so that they can be read', () => {
    expect(fmt(3.2e-19)).toBe('3.2 \\cdot 10^{-19}');
    expect(fmt(-1e-5)).toBe('-10^{-5}');
    expect(fmt(0)).toBe('0');
    expect(fmt(5 / 3)).toBe('\\frac{5}{3}');
    expect(fmt(6e24)).toBe('6 \\cdot 10^{24}');
    expect(fmt(800000)).toBe('800000');
  });

  it('bounds the rounding error of a value', () => {
    const f = sizedFunction(['Subtract', ['Add', 1e9, 'x'], 1e9], {})!;
    const [v, size] = f({ x: 0.1 });
    expect(Math.abs(v - 0.1)).toBeLessThan(1e-15 * size);
    expect(size).toBeGreaterThan(1e8);
  });
});

describe('steps that hold on part of the number line', () => {
  it('gives the same answer for the same mistake', () => {
    for (const lines of [
      ['\\sqrt{x^2}', '= x'],
      ['\\sqrt{(x-3)^2}', '= x-3'],
      ['\\sqrt{(x-3)^2}', '= 3-x'],
      ['|x-20|', '= 20-x'],
      ['\\sqrt{x^2y^2}', '= xy'],
      ['\\sqrt{1-\\sin^2 u}', '= \\cos u'],
    ]) expect([lines[1], last(lines).status, kind(lines)]).toEqual([lines[1], 'warning', 'condition-negative']);
  });

  it('names a condition that works, and accepts the step with it', () => {
    expect(last(['|x-3|', '= 3-x']).issues[0].diagnosis).toMatchObject({ suggest: 'x \\le 3' });
    expect(all(['|x-3|', '= 3-x, \\quad x \\le 3'])).toEqual(['ok', 'ok']);
    expect(all(['\\sqrt{x^2y^2}', '= |x||y|'])).toEqual(['ok', 'ok']);
  });

  it('does not take a mistake for a condition', () => {
    expect(holdsInPart(p('x^{20}+x'), p('x^{20}'))).toBeNull();
    expect(holdsInPart(p('(x+y)^2'), p('x^2+y^2'))).toBeNull();
    expect(identical(p('\\sin(1000x)'), p('\\sin(1000x)+0.1'))).toBe(false);
  });
});

describe('inequalities at the points that decide', () => {
  it('finds a difference anywhere on the line', () => {
    for (const lines of [
      ['x > 50', 'x > 100'],
      ['2x < 60', 'x < 20'],
      ['|x| < 0.01', '|x| < 0.02'],
      ['a+b > 100', 'a+b > 90'],
      ['(x-2)^2 > 0', 'x > 2'],
    ]) expect([lines[0], last(lines).status]).toEqual([lines[0], 'error']);
  });
  it('accepts right steps, also with a rounded limit', () => {
    for (const lines of [
      ['2x < 60', 'x < 30'],
      ['x > \\frac13', 'x > 0.33'],
      ['e^x > 1000', 'x > \\ln 1000'],
      ['(x-2)^2 > 0', 'x < 2 \\lor x > 2'],
      ['a^2+b^2 \\ge 2ab', '(a-b)^2 \\ge 0'],
    ]) expect([lines[0], last(lines).status]).toEqual([lines[0], 'ok']);
  });
});

describe('equations and systems', () => {
  it('does not use the linear solver on a system that is not linear', () => {
    expect(all(['x^2+y^2=10^{12}, x=y+200000', 'x=800000, y=600000'])).toEqual(['ok', 'ok']);
    expect(all(['(x+1)^2-x^2+y=4, x-y=0', 'x=1, y=1'])).toEqual(['ok', 'ok']);
  });
  it('finds solutions the solver gives up on', () => {
    expect(scannedRoots(p('\\cos x - x'), 'x')![0]).toBeCloseTo(0.7390851, 6);
    expect(all(['\\cos x = x', 'x = 0.739'])).toEqual(['ok', 'ok']);
    expect(all(['\\cos x = x', 'x \\approx 0.74'])).toEqual(['ok', 'ok']);
    expect(all(['\\cos x = x', 'x = 0.7'])).toEqual(['ok', 'ok']); // rounded to one decimal
    expect(last(['\\cos x = x', 'x = 0.8']).status).toBe('error');
    // infinitely many: not listed
    expect(scannedRoots(p('\\sin x'), 'x')).toBeNull();
  });
  it('says what was divided by', () => {
    const r = last(['mgh = \\frac{mv^2}{2}', 'gh=\\frac{v^2}{2}']);
    expect(r.status).toBe('ok');
    expect(r.notes[0].message).toBe('Divided by $m$: this holds for $m \\ne 0$.');
  });
  it('says when another solution was left out', () => {
    const note = (lines: string[]) => [last(lines).status, last(lines).notes[0]?.message];
    expect(note(['xy = x', 'y = 1'])).toEqual(['ok', 'Divided by $x$: this holds for $x \\ne 0$.']);
    expect(note(['x^2 = y^2', 'x = y'])).toEqual(['ok', 'There is another solution too: $x = -y$.']);
    expect(note(['v^2 = 2gh', 'v = \\sqrt{2gh}'])[1]).toContain('satisfies');
    expect(note(['F = ma', 'm = 2'])[1]).toBe('Given: $m = 2$.');
  });
  it('reads C as a letter where nothing is integrated', () => {
    expect(all(['2C+C', '= 3C'])).toEqual(['ok', 'ok']);
    expect(all(['\\int 2x dx', '= x^2 + C'])).toEqual(['ok', 'ok']);
  });
});

describe('integrals, matrices and hints', () => {
  it('flags a value for an integral that diverges inside its interval', () => {
    for (const lines of [
      ['\\int_{-1}^1 \\frac{1}{x}dx', '= 0'],
      ['\\int_{-1}^1 \\frac{1}{x^2}dx', '= -2'],
      ['\\int_{0}^{\\pi} \\frac{1}{\\cos^2 x}dx', '= [\\tan x]_0^\\pi'],
    ]) expect([lines[0], kind(lines)]).toEqual([lines[0], 'divergent-integral']);
  });
  it('leaves integrals with a finite value alone', () => {
    expect(divergesInside(p('\\frac{1}{\\sqrt{|x|}}'), 'x', -1, 1)).toBeNull();
    expect(divergesInside(p('\\ln|x|'), 'x', -1, 1)).toBeNull();
    expect(divergesInside(p('\\frac{1}{x^2+0.0001}'), 'x', -1, 1)).toBeNull();
    expect(divergesInside(p('\\frac{\\sin x}{x}'), 'x', -1, 1)).toBeNull();
    expect(all(['\\int_0^2 |x-1|dx', '= 1'])).toEqual(['ok', 'ok']);
  });
  it('tells a row from a column', () => {
    expect(kind(['\\begin{pmatrix}1&2\\\\3&4\\end{pmatrix}\\begin{pmatrix}1\\\\1\\end{pmatrix}', '= \\begin{pmatrix}3&7\\end{pmatrix}'])).toBe('matrix-shape');
  });
  it('names the logarithm it means', () => {
    expect(last(['\\int \\frac{1}{x-5}dx', '= \\ln(x-5) + C']).issues[0].message).toContain('\\ln|x-5|');
  });
  it('gives each kind its own hint', () => {
    expect(last(['2x=4', 'x=3']).issues[0].hint).not.toContain('dt');
  });
});
