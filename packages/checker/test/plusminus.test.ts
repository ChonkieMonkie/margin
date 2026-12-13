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

const st = (lines: string[]) => check(lines).map((r) => r.status);

describe('the ± sign', () => {
  it('reads x = ±a as two solutions', () => {
    expect(st(['x^2=4', '\\iff x=\\pm 2'])).toEqual(['ok', 'ok']);
    expect(st(['x^2=2', 'x=\\pm\\sqrt{2}'])).toEqual(['ok', 'ok']);
    expect(st(['x^2+2x-3=0', 'x=-1\\mp 2'])).toEqual(['ok', 'ok']);
    expect(st(['x^2-5x+6=0', 'x=\\frac{5\\pm\\sqrt{25-24}}{2}', '=\\frac{5\\pm 1}{2}', 'x=2 \\lor x=3'])).toEqual(['ok', 'ok', 'ok', 'ok']);
  });

  it('flags wrong solutions with ±, and a lost ±', () => {
    expect(st(['x^2=4', '\\iff x=\\pm 3'])).toEqual(['ok', 'error']);
    expect(st(['x^2=4', '\\iff x=2'])).toEqual(['ok', 'warning']);
  });

  it('compares expressions with ± for both signs', () => {
    expect(st(['(a\\pm b)^2', '= a^2 \\pm 2ab + b^2'])).toEqual(['ok', 'ok']);
    expect(st(['(a\\pm b)^2', '= a^2 \\pm ab + b^2'])).toEqual(['ok', 'error']);
  });

  it('shows ± in messages', () => {
    const r = check(['x=1\\pm\\sqrt{4}', '=1\\pm 3']);
    expect(r[1].issues[0].message).toContain('1 \\pm 2');
  });
});

describe('a line "= …" after "x = …"', () => {
  it('continues the right side', () => {
    expect(st(['x=1+\\sqrt{4}', '=3'])).toEqual(['ok', 'ok']);
    expect(st(['x=1+\\sqrt{4}', '=1+4'])).toEqual(['ok', 'error']);
    expect(st(['x^2-2x-3=0', 'x=1\\pm\\sqrt{1+3}', '=1\\pm 3'])).toEqual(['ok', 'ok', 'error']);
  });
});

describe('complex solutions', () => {
  it('accepts complex roots', () => {
    expect(st(['x^2+1=0', '\\iff x^2=-1', '\\iff x=\\pm i'])).toEqual(['ok', 'ok', 'ok']);
    expect(st(['x^2+1=0', '\\iff x^2=-1', '\\iff x=\\pm\\sqrt{-1}'])).toEqual(['ok', 'ok', 'ok']);
    expect(st(['x^2-2x+5=0', '\\iff x=1\\pm 2i'])).toEqual(['ok', 'ok']);
    expect(st(['x^2=-4', 'x = 2i \\lor x=-2i'])).toEqual(['ok', 'ok']);
  });

  it('flags wrong complex roots', () => {
    const r = check(['x^2-2x+5=0', '\\iff x=1\\pm i']);
    expect(r[1].status).toBe('error');
    expect(r[1].issues[0].message).toContain('1 + 2i');
  });

  it('keeps real answers for real equations', () => {
    expect(st(['x^3=8', '\\iff x=2'])).toEqual(['ok', 'ok']);
  });
});
