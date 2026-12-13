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
import { findSpot } from '../termSpot';

const at = (latex: string, term: string, link = 0, sign = false) => {
  const s = findSpot(latex, term, link, sign);
  return s ? latex.slice(0, s.start) + '[' + latex.slice(s.start, s.end) + ']' + latex.slice(s.end) : null;
};

describe('findSpot', () => {
  it("finds the sign in the bracket, not the integral's limit (the user's line)", () => {
    const line = '=\\int_0^1-(x^3+1)dx+\\int_1^2x^3-1dx';
    expect(at(line, '1', 0, true)).toBe('=\\int_0^1-(x^3[+]1)dx+\\int_1^2x^3-1dx');
    expect(at(line, '1', 0)).toBe('=\\int_0^1-(x^3+[1])dx+\\int_1^2x^3-1dx');
  });

  it('never marks inside limits or powers', () => {
    expect(at('=\\int_{1}^{2} x dx + 1', '1')).toBe('=\\int_{1}^{2} x dx + [1]');
    expect(at('=e^{-x}-x', '-x', 0, true)).toBe('=e^{-x}[-]x');
    expect(at('=x^2', '2')).toBeNull();
  });

  it('marks the term own sign or the one in front of it', () => {
    expect(at('=a-b-c-d', '-d', 0, true)).toBe('=a-b-c[-]d');
    expect(at('=-x+1', '-x', 0, true)).toBe('=[-]x+1');
    expect(at('=[F]_2^4 +\\int_{2}^{4}f dx', '\\int_{2}^{4}', 0, true)).toBe('=[F]_2^4 [+]\\int_{2}^{4}f dx');
  });

  it('looks after the right "="', () => {
    expect(at('x+1 = x+2 = x+1', '1', 1)).toBe('x+1 = x+2 = x+[1]');
    expect(at('x+1 = x+2', '1', 0)).toBeNull();
  });
});
