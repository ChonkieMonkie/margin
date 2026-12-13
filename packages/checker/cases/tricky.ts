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

// Correct work written in ways that could trip the checker. None of these may be flagged
// (except the few with a planted error, for contrast).

import type { TestCase } from './types';

const c = (name: string, area: TestCase['area'], flag: number[], lines: string[]): TestCase => ({ name, area, source: 'suite', flag, lines });

export const tricky: TestCase[] = [
  c('Same fraction in another form', 'algebra', [], ['\\frac{1}{1-x} - \\frac{1}{1+x} = \\frac{2x}{1-x^2}']),
  c('Antiderivative that differs by a constant (sin^2)', 'integrals', [], ['\\int 2\\sin x\\cos x\\,dx = \\sin^2 x + C']),
  c('Antiderivative that differs by a constant (cos 2x)', 'integrals', [], ['\\int 2\\sin x\\cos x\\,dx = -\\frac{1}{2}\\cos 2x + C']),
  c('ln x instead of ln|x| in an antiderivative: only valid for x > 0', 'integrals', [0], ['\\int \\frac{1}{x}\\,dx = \\ln x + C']),
  c('Root times root', 'algebra', [], ['\\sqrt{x}\\cdot\\sqrt{x} = x']),
  c('Dividing an equation by 2', 'equations', [], ['2x+4=10', 'x+2=5', 'x=3']),
  c('Cross-multiplying', 'equations', [], ['\\frac{x+1}{2} = \\frac{x-1}{3}', '3(x+1) = 2(x-1)', 'x = -5']),
  c('Trig identity with fractions', 'trig-log', [], ['\\frac{\\sin x}{1+\\cos x} = \\frac{1-\\cos x}{\\sin x}']),
  c('Powers of 2 and 4', 'algebra', [], ['4^x = 2^{2x} = (2^x)^2']),
  c('Definite trig integral', 'integrals', [], ['\\int_0^{\\pi/2}\\sin x\\cos x\\,dx = \\frac{1}{2}']),
  c('Absolute values', 'algebra', [], ['|x-3| = |3-x|']),
  c('A first line without "=", then continued', 'algebra', [], ['x^2+2x+1', '= (x+1)^2']),
  c('A remark at the end of the line', 'algebra', [], ['(x+1)^2 = x^2+2x+1 \\quad \\text{(square rule)}']),
  c('Aligned lines with & and \\\\', 'algebra', [], ['(x+1)^2 &= x^2+2x+1 \\\\', '&= x(x+2)+1']),
  c('Function value after a definition', 'algebra', [], ['f(x) = x^2+1', 'f(2) = 5']),
  c('Conjugates with roots', 'algebra', [], ['(\\sqrt{5}+\\sqrt{3})(\\sqrt{5}-\\sqrt{3}) = 5-3 = 2']),
  c('Large power cancels', 'algebra', [], ['(x+1)^{10} - (x+1)^{10} = 0']),
  c('Solving for y with two unknowns, correct', 'equations', [], ['2x + 3y = 6', 'y = 2 - \\frac{2}{3}x']),
  c('Solving for y with two unknowns, wrong', 'equations', [1], ['2x+3y=6', 'y = 2 - \\frac{3}{2}x']),
  c("Euler's identity", 'trig-log', [], ['e^{i\\pi} + 1 = 0']),
  c('Parameter a', 'algebra', [], ['(x-a)(x+a) = x^2-a^2']),
];
