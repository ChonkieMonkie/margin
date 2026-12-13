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
import { paramSet, piFmt } from '../src/periodic';

const st = (lines: string[]) => check(lines).map((r) => r.status);
const kinds = (lines: string[]) => check(lines)[lines.length - 1].issues.map((i) => i.diagnosis.kind);
const cos = '\\cos x=\\frac{1}{2}';

describe('general solutions with an integer parameter', () => {
  it('accepts right general solutions', () => {
    expect(st([cos, 'x=\\frac{\\pi}{3}+2\\pi n,\\ x=-\\frac{\\pi}{3}+2\\pi n,\\ n\\in\\mathbb{Z}'])).toEqual(['ok', 'ok']);
    expect(st([cos, 'x=\\pm\\frac{\\pi}{3}+2\\pi n,\\quad n\\in\\mathbb{Z}'])).toEqual(['ok', 'ok']);
    expect(st(['\\sin x=\\frac{\\sqrt{3}}{2}', 'x=\\frac{\\pi}{3}+2\\pi k \\lor x=\\frac{2\\pi}{3}+2\\pi k'])).toEqual(['ok', 'ok']);
    expect(st(['\\sin x=1', 'x=\\frac{\\pi}{2}+2\\pi n'])).toEqual(['ok', 'ok']);
    expect(st(['\\tan x=1', 'x=\\frac{\\pi}{4}+\\pi n'])).toEqual(['ok', 'ok']);
    expect(st(['\\sin 2x=0', 'x=\\frac{\\pi n}{2}'])).toEqual(['ok', 'ok']);
  });

  it('flags a branch with the wrong period and a parameter that is not an integer', () => {
    const lines = [cos, 'x=\\frac{\\pi}{3}+2\\pi n,\\ x=-\\frac{\\pi}{3}+\\pi n,\\ n\\in\\mathbb{R}'];
    expect(st(lines)).toEqual(['ok', 'error']);
    expect(kinds(lines)).toEqual(['parameter-set', 'general-solution-wrong']);
    expect(check(lines)[1].issues[1].message).toContain('\\frac{2\\pi}{3}');
  });

  it('warns about a missing branch', () => {
    expect(kinds([cos, 'x=\\frac{\\pi}{3}+2\\pi n,\\ n\\in\\mathbb{Z}'])).toEqual(['general-solution-missing']);
    expect(kinds(['\\tan x=1', 'x=\\frac{\\pi}{4}+2\\pi n'])).toEqual(['general-solution-missing']);
    expect(kinds(['\\cos x=1', 'x=2\\pi n,\\ n\\in\\mathbb{N}'])).toEqual(['general-solution-missing']);
  });

  it('still reads lists of solutions and systems', () => {
    expect(check(['x^2=4', 'x=2,\\ x=-2'])[1].notes[0].message).toContain('Same solutions');
    expect(check(['x+y=3,\\ x-y=1'])[0].notes[0].message).toBe('A system of 2 equations.');
  });
});

describe('helpers', () => {
  it('reads the number set of the parameter', () => {
    expect(paramSet('x = 2\\pi n,\\ n\\in\\mathbb{Z}', 'n')).toBe('Z');
    expect(paramSet('x = 2\\pi k, k \\in \\mathbb R', 'k')).toBe('R');
    expect(paramSet('x = 2\\pi n', 'n')).toBeNull();
  });

  it('writes multiples of π', () => {
    expect(piFmt((2 * Math.PI) / 3)).toBe('\\frac{2\\pi}{3}');
    expect(piFmt(-Math.PI)).toBe('-\\pi');
    expect(piFmt(Math.PI / 4)).toBe('\\frac{\\pi}{4}');
    expect(piFmt(0)).toBe('0');
  });
});
