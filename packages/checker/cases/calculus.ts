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

const d = (name: string, flag: number[], lines: string[]): TestCase => ({ name, area: 'derivatives', source: 'suite', flag, lines });
const i = (name: string, flag: number[], lines: string[]): TestCase => ({ name, area: 'integrals', source: 'suite', flag, lines });
const l = (name: string, flag: number[], lines: string[]): TestCase => ({ name, area: 'limits', source: 'suite', flag, lines });

export const calculus: TestCase[] = [
  d('Power rule, correct', [], ['\\frac{d}{dx}\\left(3x^4-2x^2+5\\right) = 12x^3-4x']),
  d('Power rule, kept the constant', [0], ['\\frac{d}{dx}\\left(3x^4-2x^2+5\\right) = 12x^3-4x+5']),
  d('Chain rule, correct', [], ['\\frac{d}{dx}e^{x^2} = 2xe^{x^2}']),
  d('Chain rule twice, correct', [], ['\\frac{d}{dx}\\ln(\\cos x) = \\frac{-\\sin x}{\\cos x} = -\\tan x']),
  d('Product rule, wrong sign', [0], ['\\frac{d}{dx}\\left(x\\cos x\\right) = \\cos x + x\\sin x']),
  d('Quotient rule, terms in the wrong order', [0], ['\\frac{d}{dx}\\frac{x}{x+1} = \\frac{x-(x+1)}{(x+1)^2}']),
  d('Quotient rule, correct', [], ['\\frac{d}{dx}\\frac{x}{x+1} = \\frac{(x+1)-x}{(x+1)^2} = \\frac{1}{(x+1)^2}']),
  d("Function notation f'(x), correct", [], ['f(x) = x^2\\sin x', "f'(x) = 2x\\sin x + x^2\\cos x"]),
  d("Function notation f'(x), product rule forgotten", [1], ['f(x) = x^2\\sin x', "f'(x) = 2x\\cos x"]),
  d("Second derivative f''(x), correct", [], ['f(x) = x^3-3x', "f''(x) = 6x"]),
  d('Derivative of arctan, correct', [], ['\\frac{d}{dx}\\arctan(2x) = \\frac{2}{1+4x^2}']),
  d('Derivative of a root, inner derivative missing', [0], ['\\frac{d}{dx}\\sqrt{x^2+1} = \\frac{1}{2\\sqrt{x^2+1}}']),

  i('Polynomial antiderivative, correct', [], ['\\int (3x^2+2x)\\,dx = x^3+x^2+C']),
  i('Antiderivative without + C', [0], ['\\int \\frac{1}{x}\\,dx = \\ln|x|']),
  i('Antiderivative with a lower-case c, correct', [], ['\\int \\frac{1}{x}\\,dx = \\ln(|x|)+c']),
  i('Antiderivative with another name for the constant, correct', [], ['\\int \\frac{1}{x}\\,dx = \\ln|x| + \\pi T']),
  i('Antiderivative with an extra term', [0], ['\\int \\frac{1}{x}\\,dx = \\ln|x| + 2x + C']),
  i('Derivative as a math field writes it, correct', [], ['\\frac{d\\left(\\sin x\\right)}{\\differentialD x}=\\cos x']),
  i('Prime on a bracket in t, wrong', [0], ["(t^3+t)' = 3t^2"]),
  i('Differentiated instead of integrated', [0], ['\\int (3x^2+2x)\\,dx = 6x+2+C']),
  i('Integral of 1/x, correct', [], ['\\int \\frac{1}{x}\\,dx = \\ln|x|+C']),
  i('Definite integral, correct', [], ['\\int_0^2 x^3\\,dx = \\left[\\frac{x^4}{4}\\right]_0^2 = \\frac{16}{4} - 0 = 4']),
  i('Definite integral, limits swapped when evaluating', [0], ['\\int_0^2 x^3\\,dx = \\left[\\frac{x^4}{4}\\right]_0^2 = 0 - \\frac{16}{4} = -4']),
  i('Evaluation bar notation, correct', [], ['\\int_1^e \\frac{1}{x}\\,dx = \\ln x\\Big|_1^e = 1 - 0 = 1']),
  i('Integration by parts, definite, correct', [], [
    '\\int_0^{\\pi} x\\sin x\\,dx = \\Big[-x\\cos x\\Big]_0^{\\pi} + \\int_0^{\\pi}\\cos x\\,dx =',
    '= \\pi + \\Big[\\sin x\\Big]_0^{\\pi} = \\pi']),
  i('Integration by parts, wrong sign', [0], ['\\int x\\cos x\\,dx = x\\sin x + \\int \\sin x\\,dx', '= x\\sin x - \\cos x + C']),
  i('By parts, ln x with x times 1/x left in the integral, correct', [], ['\\int\\ln xdx', '=x\\ln x-\\int x\\frac{1}{x}dx', '=x\\ln x-x+C']),
  i('By parts, ln x, wrong sign before the integral', [1], ['\\int\\ln xdx', '=x\\ln x+\\int x\\frac{1}{x}dx']),
  i('Substitution, indefinite, correct', [], ['\\int x e^{x^2}\\,dx = \\left[ t = x^2,\\ dt = 2x\\,dx \\right] = \\int \\frac{1}{2}e^t\\,dt = \\frac{1}{2}e^t + C = \\frac{1}{2}e^{x^2} + C']),
  i('Substitution, wrong differential', [0], ['\\int x e^{x^2}\\,dx = \\left[ t = x^2,\\ dt = x\\,dx \\right] = \\int e^t\\,dt = e^{x^2} + C']),
  i('By parts, definite, dx left out, correct', [], ['\\int_0^1\\frac{dx}{\\sqrt{x^2+4}}', '=\\left[x\\frac{1}{\\sqrt{x^2+4}}\\right]_0^1-\\int_0^1-\\frac{1}{2}x(x^2+4)^{-3/2}2x']),
  i('By parts, definite, integrand simplified wrong', [2], ['\\int_0^1\\frac{dx}{\\sqrt{x^2+4}}', '=\\left[x\\frac{1}{\\sqrt{x^2+4}}\\right]_0^1-\\int_0^1-\\frac{1}{2}x(x^2+4)^{-3/2}2x', '=\\frac{1}{\\sqrt5}-\\int_0^1-x(x^2+4)^{-\\frac12}']),
  i('Integral with dx twice, rewritten without "=", correct', [], ['\\int_0^1\\frac{dx}{\\sqrt{x^2+4}}\\mathrm{d}x', '\\int_0^1\\frac{dx}{2\\sqrt{\\frac{x^2}{4}+1}}dx']),
  i('Definite integral with sin x written with e^{ix}, correct', [], ['\\int_0^\\pi\\sin^2xdx', '=\\int_0^\\pi\\frac{e^{ix}-e^{-ix}}{2i}\\frac{e^{ix}-e^{-ix}}{2i}dx', '=\\frac{\\pi}{2}']),
  i('Definite integral, wrong antiderivative with the right value', [2], ['\\int_0^\\pi\\sin^2xdx', '=\\int_0^\\pi\\frac24-\\frac12\\cos2xdx', '=\\left[\\frac24x+\\frac14\\cos2x\\right]_0^\\pi']),
  i('|sin x| over a whole period, sin typed without a backslash, correct', [], ['\\int_0^{2\\pi}|\\sin x|dx', '=2\\int_0^{\\pi}sinxdx', '=4']),
  i('By parts, plus instead of minus before the integral', [1], ['\\int_0^1 xe^x\\,dx', '=\\left[xe^x\\right]_0^1+\\int_0^1 e^x\\,dx']),
  i('By parts, integrand not differentiated', [1], ['\\int_0^1 xe^x\\,dx', '=\\left[xe^x\\right]_0^1-\\int_0^1 xe^x\\,dx']),
  i('By parts, correct', [], ['\\int_0^1 xe^x\\,dx', '=\\left[xe^x\\right]_0^1-\\int_0^1 e^x\\,dx', '=e-\\left[e^x\\right]_0^1', '=1']),
  i('Logarithms over a common denominator, minus before a bracket missed', [1], ['=\\frac{\\ln 4}{2}-\\ln 3+\\frac{\\ln 8}{2}-\\left(\\frac{\\ln 2}{2}-\\ln 2+\\frac{\\ln 6}{2}\\right)', '=\\frac{\\ln 4+\\ln 8-\\ln 2-\\ln 6-2\\ln 3-2\\ln 2}{2}']),
  i('Logarithms over a common denominator, correct', [], ['=\\frac{\\ln 4}{2}-\\ln 3+\\frac{\\ln 8}{2}-\\left(\\frac{\\ln 2}{2}-\\ln 2+\\frac{\\ln 6}{2}\\right)', '=\\frac{\\ln 4+\\ln 8-\\ln 2-\\ln 6-2\\ln 3+2\\ln 2}{2}']),
  i("f defined by an integral, f' by the fundamental theorem, correct", [], ['f(x)=\\int_0^{x^2}\\sin t\\,dt', "f'(x)=2x\\sin x^2"]),
  i("f defined by an integral, f'' with the chain rule missed", [1], ['f(x)=\\int_0^{x^2}\\sin t\\,dt', "f''(x)=2\\sin x^2+2x\\cos x^2"]),
  i('f and an antiderivative F, F(1) - F(0), correct', [], ['f(x)=xe^x', 'F(x)=xe^x-e^x+C', '\\int_0^1 f(x)\\,dx=F(1)-F(0)', '=1']),
  i('f defined by an integral, then changed to another function', [1], ['f(x)=\\int_0^x t^2\\ln(t+1)\\,dt, x>-1', 'f(x)=2x']),
  i('f written again in another form, correct', [], ['f(x)=x^2+2x+1', 'f(x)=(x+1)^2', "f'(x)=2x+2"]),
  i('Substitution into a diverging integral, divided by dx/dt', [2], ['\\int_0^1\\cos\\sqrt[3]{x}\\,dx', '=\\left[t=\\sqrt[3]{x},\\,dx=3t^2dt,x=0\\Longrightarrow t=0,\\;x=1\\Longrightarrow t=1\\right]', '=\\int_0^1\\frac{1}{3t^2}\\cos tdt']),
  i('Substitution, both integrals diverge, correct', [], ['\\int_0^1\\frac{\\cos\\sqrt{x}}{x}\\,dx', '=\\left[t=\\sqrt{x},dx=2tdt\\right]', '=\\int_0^1\\frac{2\\cos t}{t}dt']),
  i('Substitution, differential without a space, wrong', [1], ['\\int\\frac{2x}{x^2+1}dx', '=\\left[t=x^2+1,dt=xdx\\right]', '=\\int\\frac{1}{t}dt', '=\\ln\\left|t\\right|+c', '=\\ln\\left|x^2+1\\right|+c']),
  i('Substitution, answer in x at once, correct', [], ['\\int\\frac{1}{x}dx', '=\\left[t=x,dt=dx\\right]', '=\\int\\frac{1}{t}dt', '=\\ln\\left|x\\right|+c']),
  i('Substitution, answer in x at once, wrong', [3], ['\\int x e^{x^2}\\,dx', '= \\left[ t = x^2,\\ dt = 2x\\,dx \\right]', '= \\int \\frac{1}{2}e^t\\,dt', '= \\frac{1}{2}e^{x} + C']),
  i('Trigonometric substitution, correct', [], ['\\int_0^1 \\sqrt{1-x^2}\\,dx = \\left[\\begin{array}{l} x = \\sin t \\\\ dx = \\cos t\\,dt \\end{array}\\right] = \\int_0^{\\pi/2} \\cos^2 t\\,dt = \\frac{\\pi}{4}']),
  i('Substitution, forgot to change the limits', [0], ['\\int_0^2 2x(x^2+1)^3\\,dx = \\left[ u = x^2+1,\\ du = 2x\\,dx \\right] = \\int_0^2 u^3\\,du = \\left[\\frac{u^4}{4}\\right]_0^2 = 4']),
  i('Partial fractions, correct', [], ['\\int \\frac{1}{x^2-1}\\,dx = \\frac{1}{2}\\int\\left(\\frac{1}{x-1}-\\frac{1}{x+1}\\right)dx = \\frac{1}{2}\\ln|x-1| - \\frac{1}{2}\\ln|x+1| + C']),
  i('Improper integral, correct', [], ['\\int_1^{\\infty} \\frac{1}{x^2}\\,dx = \\left[-\\frac{1}{x}\\right]_1^{\\infty} = 0-(-1) = 1']),
  i('sin^2 via the double angle, correct', [], ['\\int \\sin^2 x\\,dx = \\int \\frac{1-\\cos 2x}{2}\\,dx = \\frac{x}{2} - \\frac{\\sin 2x}{4} + C']),
  i('sin^2 via the double angle, wrong sign', [0], ['\\int \\sin^2 x\\,dx = \\int \\frac{1+\\cos 2x}{2}\\,dx = \\frac{x}{2} + \\frac{\\sin 2x}{4} + C']),

  l('Standard limit, correct', [], ['\\lim_{x\\to 0}\\frac{\\sin 3x}{x} = 3']),
  l('Standard limit, forgot the factor', [0], ['\\lim_{x\\to 0}\\frac{\\sin 3x}{x} = 1']),
  l('Limit at infinity with steps, correct', [], ['\\lim_{x\\to\\infty}\\frac{3x^2+1}{x^2-x} = \\lim_{x\\to\\infty}\\frac{3+\\frac{1}{x^2}}{1-\\frac{1}{x}} = 3']),
  l("L'Hôpital, correct", [], ['\\lim_{x\\to0}\\frac{e^x-1}{x} = \\lim_{x\\to0}\\frac{e^x}{1} = 1']),
  l('Limit at infinity, wrong value', [0], ['\\lim_{x\\to\\infty}\\frac{2x+1}{4x-3} = 2']),
];
