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

// Handwritten solutions to textbook exercises, typed in LaTeX line by line as they were
// written, mistakes included. The "corrected" cases are the same exercises done right.

import type { TestCase } from './types';

export const handwritten: TestCase[] = [
  { name: 'Rewrite (1+e^{-x})^{-1} before integrating, correct', area: 'integrals', source: 'handwritten', flag: [], lines: [
    '\\int_0^1 (1+e^{-x})^{-1}\\,dx = \\int_0^1 \\frac{1}{1+e^{-x}}\\,dx =',
    '= \\int_0^1 \\frac{e^x}{e^x(1+e^{-x})}\\,dx = \\int_0^1 \\frac{e^x}{e^x+1}\\,dx' ] },
  { name: 'Substitution t = e^x + 1 (dx kept, limits not changed)', area: 'integrals', source: 'handwritten', flag: [0, 1], lines: [
    '\\int_0^1 \\frac{e^x}{e^x+1}\\,dx = \\left[\\begin{array}{l} t = e^x+1 \\\\ dt = e^x\\,dx \\\\ \\int_0^1 \\to \\int_1^{e^x} \\end{array}\\right] = \\int_0^1 \\frac{1}{t+1}\\,dx =',
    '= \\Big[\\ln(t+1)\\Big]_1^{e^x} = \\ln(e^x+1) - \\ln(1+1) = \\ln\\left(\\frac{e^x+1}{2}\\right)' ] },
  { name: 'Substitution t = e^x + 1, corrected', area: 'integrals', source: 'handwritten', flag: [], lines: [
    '\\int_0^1 \\frac{e^x}{e^x+1}\\,dx = \\left[\\begin{array}{l} t = e^x+1 \\\\ dt = e^x\\,dx \\\\ x=0 \\Rightarrow t=2 \\\\ x=1 \\Rightarrow t=e+1 \\end{array}\\right] = \\int_2^{e+1} \\frac{1}{t}\\,dt =',
    '= \\left[\\ln t\\right]_2^{e+1} = \\ln(e+1) - \\ln 2 = \\ln\\frac{e+1}{2}' ] },
  { name: 'Integral of e^{2x} from 0 to 1, correct', area: 'integrals', source: 'handwritten', flag: [], lines: [
    '\\int_0^1 e^{2x}\\,dx = \\left[\\frac{1}{2}e^{2x}\\right]_0^1 =',
    '= \\frac{1}{2}e^{2\\cdot1} - \\frac{1}{2}e^{2\\cdot0} = \\frac{e^2}{2} - \\frac{1}{2}' ] },
  { name: 'Polynomial integral (wrong power, then a sign slip in the bracket)', area: 'integrals', source: 'handwritten', flag: [0, 2], lines: [
    '\\int_1^2 (x^4-3x+1)\\,dx = \\left[\\frac{1}{4}x^4 - \\frac{3}{2}x^2 + x\\right]_1^2 =',
    '= \\frac{1}{4}2^4 - \\frac{3}{2}2^2 + 2 - \\left(\\frac{1}{4} - \\frac{3}{2} + 1\\right) =',
    '= 4 - 6 + 2 - \\frac{1}{4} + \\frac{3}{2} + 1 = \\frac{10}{4} - \\frac{1}{4} = \\frac{9}{4}' ] },
  { name: 'Polynomial integral, corrected', area: 'integrals', source: 'handwritten', flag: [], lines: [
    '\\int_1^2 (x^4-3x+1)\\,dx = \\left[\\frac{x^5}{5} - \\frac{3x^2}{2} + x\\right]_1^2 =',
    '= \\frac{32}{5} - 6 + 2 - \\left(\\frac{1}{5} - \\frac{3}{2} + 1\\right) = \\frac{12}{5} + \\frac{3}{10} = \\frac{27}{10}' ] },
  { name: 'Substitution t = x^2 + 1 with new limits, correct', area: 'integrals', source: 'handwritten', flag: [], lines: [
    '\\int_0^1 \\frac{2x}{x^2+1}\\,dx = \\left[\\begin{array}{l} t = x^2+1 \\\\ dt = 2x\\,dx \\\\ x=0 \\Rightarrow t=1 \\\\ x=1 \\Rightarrow t=2 \\end{array}\\right] = \\int_1^2 \\frac{1}{t}\\,dt =',
    '= \\Big[\\ln(t)\\Big]_1^2 = \\ln\\left(\\frac{2}{1}\\right) = \\ln 2' ] },
];
