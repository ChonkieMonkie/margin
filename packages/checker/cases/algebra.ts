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

import type { TestCase } from './types';

const c = (name: string, flag: number[], lines: string[]): TestCase => ({ name, area: 'algebra', source: 'suite', flag, lines });

export const algebra: TestCase[] = [
  c('Square of a sum, dropped the middle term', [1], ['(2x+3)^2', '= 4x^2+9']),
  c('Square of a sum, correct', [], ['(2x+3)^2 = 4x^2+12x+9']),
  c('Difference of squares, correct', [], ['x^2-9 = (x-3)(x+3)']),
  c('Wrong factorisation', [1], ['x^2-5x+6', '= (x-1)(x-6)']),
  c('Common denominator, correct', [], ['\\frac{1}{x}+\\frac{1}{x+1} = \\frac{x+1+x}{x(x+1)} = \\frac{2x+1}{x^2+x}']),
  c('Adding fractions by adding denominators', [1], ['\\frac{1}{x}+\\frac{1}{x+1}', '= \\frac{2}{2x+1}']),
  c('Power laws, correct', [], ['\\frac{x^5\\cdot x^{-2}}{x^2} = x^{5-2-2} = x']),
  c('Power of a power', [1], ['(x^3)^2', '= x^5']),
  c('Minus in front of a bracket, over several lines', [1], ['5-(2x-3)', '= 5-2x-3', '= 2-2x']),
  c('Minus in front of a bracket, correct', [], ['5-(2x-3) = 5-2x+3 = 8-2x']),
  c('Rationalising a denominator, correct', [], ['\\frac{1}{\\sqrt{2}+1} = \\frac{\\sqrt{2}-1}{(\\sqrt{2}+1)(\\sqrt{2}-1)} = \\frac{\\sqrt{2}-1}{2-1} = \\sqrt{2}-1']),
  c('Cube of a sum, correct', [], ['(x+1)^3 = x^3+3x^2+3x+1']),
  c('Cube of a difference, wrong constant term', [1], ['(x-2)^3', '= x^3-6x^2+12x+8']),
  c('Polynomial division, correct', [], ['\\frac{x^3-1}{x-1} = x^2+x+1']),
  c('Cancelling a term instead of a factor', [1], ['\\frac{x^2+3x}{x}', '= x^2+3']),
  c('Expand and collect, correct', [], ['3(x+2)-2(x-1)', '= 3x+6-2x+2', '= x+8']),
  c('Expand and collect, slip in the last line', [2], ['3(x+2)-2(x-1)', '= 3x+6-2x+2', '= x+4']),
  c('Two variables, correct', [], ['(a+b)(a-b)+b^2 = a^2-b^2+b^2 = a^2']),
  c('Two variables, wrong coefficient', [0], ['(a+b)^2-(a-b)^2 = 2ab']),
  c('Fractions with numbers, correct', [], ['\\frac{2}{3}\\cdot\\frac{9}{4} - \\frac{1}{2} = \\frac{18}{12}-\\frac{1}{2} = \\frac{3}{2}-\\frac{1}{2} = 1']),
  c('Adding exponents wrong with numbers', [0], ['2^3\\cdot2^2 = 2^6 = 64']),
  c('Binomial coefficient, correct', [], ['\\binom{5}{2} = \\frac{5!}{2!\\,3!} = \\frac{120}{12} = 10']),
  c('Finite sum, correct', [], ['\\sum_{k=1}^{4} k^2 = 1+4+9+16 = 30']),
  c('Finite sum, added wrong', [0], ['\\sum_{k=1}^{4} k^2 = 1+4+9+16 = 31']),
  c('Square root of a square with a condition, correct', [], ['\\sqrt{x^2}', '= x, \\quad x \\ge 0']),
  c('Square root of a square for negative x, correct', [], ['\\sqrt{x^2}', '= -x, \\quad x < 0']),
  c('Square root of a square, condition not enough', [1], ['\\sqrt{x^2}', '= x, \\quad x \\ne 0']),
];
