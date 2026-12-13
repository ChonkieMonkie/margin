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

const t = (name: string, flag: number[], lines: string[]): TestCase => ({ name, area: 'trig-log', source: 'suite', flag, lines });
const m = (name: string, flag: number[], lines: string[]): TestCase => ({ name, area: 'linear-algebra', source: 'suite', flag, lines });
const p = (name: string, flag: number[], lines: string[]): TestCase => ({ name, area: 'physics', source: 'suite', flag, lines });

const A = '\\begin{pmatrix}1&2\\\\3&4\\end{pmatrix}';

export const trigLog: TestCase[] = [
  t('Double angle for sine, correct', [], ['\\sin 2x = 2\\sin x\\cos x']),
  t('Double angle for cosine, wrong', [0], ['\\cos 2x \\equiv 1-\\sin^2 x']),
  t('The task on its own line is not an error', [], ['x^3=2x']),
  t('Tangent identity, correct', [], ['1+\\tan^2 x = \\frac{1}{\\cos^2 x}']),
  t('Log of a sum split into a sum of logs', [0], ['\\ln(x+y) = \\ln x + \\ln y']),
  t('Logs with base 2, correct', [], ['\\log_2 8 + \\log_2 4 = 3 + 2 = 5']),
  t('Exponent law, multiplied the exponents', [0], ['e^{x}\\cdot e^{y} = e^{xy}']),
  t('Sum to product, correct', [], ['\\sin x + \\sin 3x = 2\\sin 2x\\cos x']),
  t('Exact values, correct', [], ['\\sin\\frac{\\pi}{6} + \\cos\\frac{\\pi}{3} = \\frac{1}{2} + \\frac{1}{2} = 1']),
  t('Exact value, mixed up sin and cos', [0], ['\\sin\\frac{\\pi}{3} = \\frac{1}{2}']),
  t('Hyperbolic identity, correct', [], ['\\cosh^2 x - \\sinh^2 x = 1']),
  t('General solution of cos x = 1/2, correct', [], ['\\cos x=\\frac{1}{2}', 'x=\\pm\\frac{\\pi}{3}+2\\pi n,\\quad n\\in\\mathbb{Z}']),
  t('General solution, wrong period and n real', [1], ['\\cos x=\\frac{1}{2}', 'x=\\frac{\\pi}{3}+2\\pi n,\\ x=-\\frac{\\pi}{3}+\\pi n,\\ n\\in\\mathbb{R}']),
  t('General solution of sin x, two branches, correct', [], ['\\sin x=\\frac{\\sqrt{3}}{2}', 'x=\\frac{\\pi}{3}+2\\pi k \\lor x=\\frac{2\\pi}{3}+2\\pi k']),
  t('General solution of tan x, correct', [], ['\\tan x=1', 'x=\\frac{\\pi}{4}+\\pi n,\\ n\\in\\mathbb{Z}']),
];

export const linearAlgebra: TestCase[] = [
  m('Matrix times vector, correct', [], [`${A}\\begin{pmatrix}5\\\\6\\end{pmatrix} = \\begin{pmatrix}1\\cdot5+2\\cdot6\\\\3\\cdot5+4\\cdot6\\end{pmatrix} = \\begin{pmatrix}17\\\\39\\end{pmatrix}`]),
  m('Matrix times vector, one entry wrong', [0], [`${A}\\begin{pmatrix}5\\\\6\\end{pmatrix} = \\begin{pmatrix}1\\cdot5+2\\cdot6\\\\3\\cdot5+4\\cdot6\\end{pmatrix} = \\begin{pmatrix}17\\\\38\\end{pmatrix}`]),
  m('2x2 determinant, correct', [], ['\\det\\begin{pmatrix}3&1\\\\4&2\\end{pmatrix} = 3\\cdot2-1\\cdot4 = 2']),
  m('2x2 determinant, added instead of subtracted', [0], ['\\det\\begin{pmatrix}3&1\\\\4&2\\end{pmatrix} = 3\\cdot2+1\\cdot4 = 10']),
  m('Matrix sum, correct', [], [`${A}+\\begin{pmatrix}0&1\\\\1&0\\end{pmatrix} = \\begin{pmatrix}1&3\\\\4&4\\end{pmatrix}`]),
  m('Scalar times matrix, missed an entry', [0], ['3\\begin{pmatrix}1&-2\\\\0&4\\end{pmatrix} = \\begin{pmatrix}3&-6\\\\0&4\\end{pmatrix}']),
  m('Matrix product, correct', [], ['\\begin{pmatrix}1&2\\\\0&1\\end{pmatrix}\\begin{pmatrix}2&0\\\\1&3\\end{pmatrix} = \\begin{pmatrix}4&6\\\\1&3\\end{pmatrix}']),
  m('Matrix product, wrong entries', [0], ['\\begin{pmatrix}1&2\\\\0&1\\end{pmatrix}\\begin{pmatrix}2&0\\\\1&3\\end{pmatrix} = \\begin{pmatrix}2&6\\\\1&5\\end{pmatrix}']),
  m('Inverse of a 2x2 matrix, correct', [], ['\\begin{pmatrix}2&1\\\\1&1\\end{pmatrix}^{-1} = \\begin{pmatrix}1&-1\\\\-1&2\\end{pmatrix}']),
  m('3x3 determinant by Sarrus, correct', [], ['\\det\\begin{pmatrix}2&0&1\\\\1&3&2\\\\1&1&1\\end{pmatrix} = 2\\cdot3\\cdot1+0\\cdot2\\cdot1+1\\cdot1\\cdot1-1\\cdot3\\cdot1-2\\cdot2\\cdot1-0\\cdot1\\cdot1 = 0']),
  m('Transpose left unchanged', [0], [`${A}^T = ${A}`]),
];

export const physics: TestCase[] = [
  p('Kinematics solved for s, correct', [], ['v^2 = v_0^2 + 2as', 's = \\frac{v^2-v_0^2}{2a}']),
  p('Kinematics solved for s, lost the 2', [1], ['v^2 = v_0^2 + 2as', 's = \\frac{v^2-v_0^2}{a}']),
  p('Pendulum solved for L, correct', [], ['T = 2\\pi\\sqrt{\\frac{L}{g}}', 'T^2 = 4\\pi^2\\frac{L}{g}', 'L = \\frac{gT^2}{4\\pi^2}']),
  p('Pendulum, squared 2 pi wrong', [1], ['T = 2\\pi\\sqrt{\\frac{L}{g}}', 'T^2 = 2\\pi\\frac{L}{g}', 'L = \\frac{gT^2}{2\\pi}']),
  p('Electric power solved for R, correct', [], ['P = \\frac{U^2}{R}', 'R = \\frac{U^2}{P}']),
  p('Electric power solved for R, inverted', [1], ['P = \\frac{U^2}{R}', 'R = \\frac{P}{U^2}']),
  p('Orbital speed, correct', [], ['\\frac{GMm}{r^2} = \\frac{mv^2}{r}', 'v^2 = \\frac{GM}{r}', 'v = \\sqrt{\\frac{GM}{r}}']),
  p('Orbital speed, kept r squared', [1], ['\\frac{GMm}{r^2} = \\frac{mv^2}{r}', 'v^2 = \\frac{GM}{r^2}', 'v = \\frac{\\sqrt{GM}}{r}']),
  p('Energy conservation, correct', [], ['\\frac{1}{2}mv^2 = mgh', 'v = \\sqrt{2gh}']),
  p('Lens formula solved for b, correct', [], ['\\frac{1}{f} = \\frac{1}{a} + \\frac{1}{b}', '\\frac{1}{b} = \\frac{1}{f} - \\frac{1}{a}', 'b = \\frac{af}{a-f}']),
  p('Lens formula, inverted term by term', [2], ['\\frac{1}{f} = \\frac{1}{a} + \\frac{1}{b}', '\\frac{1}{b} = \\frac{1}{f} - \\frac{1}{a}', 'b = f - a']),
  p('Free fall solved for t, correct', [], ['h = \\frac{1}{2}gt^2', 't = \\sqrt{\\frac{2h}{g}}']),
  p('Free fall solved for t, forgot the root', [1], ['h = \\frac{1}{2}gt^2', 't = \\frac{2h}{g}']),
  p('Given values put into a formula, correct', [], ['m = 2,\\ v = 3', 'E_k = \\frac{1}{2}mv^2 = \\frac{1}{2}\\cdot 2\\cdot 3^2 = 9']),
  p('Given values and a rounded answer, correct', [], ['g = 9.82,\\ h = 5', 'v = \\sqrt{2gh} = \\sqrt{2\\cdot 9.82\\cdot 5} \\approx 9.91']),
  p('Given values, dropped the 2 under the root', [1], ['g = 9.82,\\ h = 5', 'v = \\sqrt{2gh} = \\sqrt{9.82\\cdot 5} \\approx 7.01']),
  p("Ohm's law with numbers, correct", [], ['R = \\frac{U}{I} = \\frac{12}{0.5} = 24']),
  p("Ohm's law with numbers, divided wrong", [0], ['R = \\frac{U}{I} = \\frac{12}{0.5} = 6']),
  p('Units: km/h to m/s, correct', [], ['v = 72\\,\\mathrm{km/h} = 20\\,\\mathrm{m/s}']),
  p('Units: km/h to m/s, wrong conversion', [0], ['v = 72\\,\\mathrm{km/h} = 7.2\\,\\mathrm{m/s}']),
  p('Units: distance with units left out in the middle, correct', [], ['v = 20\\,\\mathrm{m/s}', 't = 3\\,\\mathrm{s}', 's = vt = 20 \\cdot 3 = 60\\,\\mathrm{m}', '= 6000\\,\\mathrm{cm}']),
  p('Units: time with the wrong unit', [0], ['t = \\frac{60\\,\\mathrm{m}}{20\\,\\mathrm{m/s}} = 3\\,\\mathrm{m}']),
  p('Units: force in newtons, correct', [], ['F = 2\\,\\mathrm{kg} \\cdot 9.82\\,\\mathrm{m}/\\mathrm{s}^2 = 19.64\\,\\mathrm{N}']),
];
