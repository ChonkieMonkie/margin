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

const c = (name: string, flag: number[], lines: string[]): TestCase => ({ name, area: 'equations', source: 'suite', flag, lines });

export const equations: TestCase[] = [
  c('Plus-minus: x^2 = 4, correct', [], ['x^2=4', '\\iff x=\\pm 2']),
  c('Plus-minus: quadratic formula, correct', [], ['x^2-5x+6=0', 'x=\\frac{5\\pm\\sqrt{25-24}}{2}', '=\\frac{5\\pm 1}{2}', 'x=2 \\lor x=3']),
  c('Plus-minus: quadratic formula, slip after the root', [2], ['x^2-2x-3=0', 'x=1\\pm\\sqrt{1+3}', '=1\\pm 3']),
  c('Complex roots: x^2 = -1, correct', [], ['x^2+1=0', '\\iff x^2=-1', '\\iff x=\\pm i']),
  c('Complex roots: root of -1 written out, correct', [], ['x^2+1=0', '\\iff x^2=-1', '\\iff x=\\pm\\sqrt{-1}']),
  c('Complex roots: quadratic, wrong imaginary part', [1], ['x^2-2x+5=0', '\\iff x=1\\pm i']),
  c('Linear equation with brackets, correct', [], ['2(x-3)=4x+2', '2x-6=4x+2', '-2x=8', 'x=-4']),
  c('Given value put into an equation, wrong value', [2], ['\\frac{a}{b} = 3', 'a = 2', 'b = \\frac{5}{3}']),
  c('Given value put into an equation, correct', [], ['\\frac{a}{b} = 3', 'a = 2', 'b = \\frac{2}{3}']),
  c('Two given values, rounded answer', [], ['v^2 = 2gh', 'g = 9.82', 'h = 5', 'v = 9.9']),
  c('Linear equation, lost the sign when dividing', [3], ['2(x-3)=4x+2', '2x-6=4x+2', '-2x=8', 'x=4']),
  c('Linear equation, bracket expanded wrong', [1], ['2(x-3)=4x+2', '2x-3=4x+2', '-2x=5', 'x=-\\frac{5}{2}']),
  c('Quadratic formula, correct', [], ['x^2-4x+1=0', 'x=2+\\sqrt{3} \\lor x=2-\\sqrt{3}']),
  c('Quadratic formula, sign of b', [1], ['x^2-4x+1=0', 'x=-2+\\sqrt{3} \\lor x=-2-\\sqrt{3}']),
  c('Rational equation, correct', [], ['\\frac{3}{x-1}=2', '3=2(x-1)', '3=2x-2', 'x=\\frac{5}{2}']),
  c('Squaring both sides adds a solution', [1], ['\\sqrt{x+2}=x', 'x+2=x^2', 'x^2-x-2=0', 'x=2 \\lor x=-1']),
  c('Exponential equation, correct', [], ['2^{x+1}=16', 'x+1=4', 'x=3']),
  c('Log equation, correct', [], ['\\ln x+\\ln 2=\\ln 10', '\\ln(2x)=\\ln 10', '2x=10', 'x=5']),
  c('Log equation, log of a product read as a sum', [1], ['\\ln x+\\ln 2=\\ln 10', '\\ln(x+2)=\\ln 10', 'x+2=10', 'x=8']),
  c('Cubic, divided by x and lost x = 0', [1], ['x^3=4x', 'x^2=4', 'x=2 \\lor x=-2']),
  c('Cubic, factorised, correct', [], ['x^3=4x', 'x^3-4x=0', 'x(x-2)(x+2)=0', 'x=0 \\lor x=2 \\lor x=-2']),
  c('Clearing denominators, correct', [], ['\\frac{x}{3}+\\frac{x}{2}=5', '2x+3x=30', '5x=30', 'x=6']),
  c('Clearing denominators, forgot the right side', [1], ['\\frac{x}{3}+\\frac{x}{2}=5', '2x+3x=5', 'x=1']),
  c('Completing the square, wrong last step', [4], ['x^2+4x-5=0', '(x+2)^2-9=0', '(x+2)^2=9', 'x+2=3 \\lor x+2=-3', 'x=1 \\lor x=-1']),
  c('Equation with 1/x terms, correct', [], ['\\frac{1}{x}+\\frac{1}{2x}=3', '\\frac{3}{2x}=3', 'x=\\frac{1}{2}']),
  c('System by elimination, correct', [], ['x + y = 5, x - y = 1', '2x = 6', 'x = 3', 'y = 2']),
  c('System with the cases brace, correct solution', [], ['\\begin{cases} x + y = 5 \\\\ x - y = 1 \\end{cases}', 'x = 3, y = 2']),
  c('System, wrong solution', [1], ['x + y = 5, x - y = 1', 'x = 3, y = 3']),
  c('System by substitution, correct', [], ['\\begin{cases} 2x + y = 7 \\\\ x - y = -1 \\end{cases}', 'y = 7 - 2x', 'x - (7 - 2x) = -1', '3x = 6', 'x = 2', 'y = 3']),
  c('System, wrong elimination', [1], ['x + y = 5, x - y = 1', '2x = 4', 'x = 2']),
  c('Nonlinear system, correct solution', [], ['x^2 + y^2 = 25, x + y = 7', 'x = 3, y = 4']),
  c('Inequality, correct', [], ['2x - 3 > 5', '2x > 8', 'x > 4']),
  c('Inequality, dividing by a negative number, correct', [], ['-2x < 6', 'x > -3']),
  c('Inequality, the sign does not turn', [1], ['-2x < 6', 'x < -3']),
  c('Inequality, strict became not strict', [1], ['2x \\le 8', 'x < 4']),
  c('Quadratic inequality, correct', [], ['x^2 < 4', '-2 < x < 2']),
  c('Quadratic inequality, a half lost', [0], ['x^2 < 4 \\iff x < 2']),
  c('Absolute value inequality, correct', [], ['|x-1| \\ge 3', 'x - 1 \\le -3 \\lor x - 1 \\ge 3', 'x \\le -2 \\lor x \\ge 4']),
  c('Inequality as an interval, correct', [], ['x^2 < 4', 'x \\in (-2, 2)']),
];
