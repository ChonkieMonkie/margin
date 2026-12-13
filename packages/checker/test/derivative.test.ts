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

const status = (line: string) => check([line])[0].status;

describe('derivative notations', () => {
  it('reads the differential d as a math field writes it', () => {
    expect(status('\\frac{d\\left(\\sin x\\right)}{\\differentialD x}=\\cos x')).toBe('ok');
    expect(status('\\frac{d\\left(\\sin x\\right)}{\\differentialD x}=-\\cos x')).toBe('error');
    expect(status('\\frac{\\differentialD}{\\differentialD t}\\left(t^3\\right) = 3t^2')).toBe('ok');
  });

  it('works with any variable, not only x', () => {
    expect(status('\\frac{d}{dt}(t^3) = 3t^2')).toBe('ok');
    expect(status('\\frac{d(e^{2u})}{du} = 2e^{2u}')).toBe('ok');
    expect(status('\\frac{d}{d\\theta}\\sin\\theta = \\cos\\theta')).toBe('ok');
    expect(status('\\frac{d}{dt}(t^3) = 3t')).toBe('error');
  });

  it("reads a prime after a bracket with one variable", () => {
    expect(status("(x^3)' = 3x^2")).toBe('ok');
    expect(status("(x^3)' = 3x")).toBe('error');
    expect(status('\\left(t^2+t\\right)^{\\prime} = 2t+1')).toBe('ok');
    expect(status("(\\sin\\theta)' = \\cos\\theta")).toBe('ok');
    expect(status("(x^3)'' = 6x")).toBe('ok');
  });

  it('cannot decide a prime when the bracket has two letters', () => {
    expect(status("(a x^2)' = 2ax")).toBe('unknown');
  });

  it("keeps f'(x) after a definition working", () => {
    expect(check(['f(x) = x^2', "f'(x) = 2x", 'f^{\\prime}(x) = 2x']).map((r) => r.status)).toEqual(['ok', 'ok', 'ok']);
  });
});
