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

// The 24 solutions from the pre-study.

import type { TestCase } from './types';

export const prestudy: TestCase[] = [
  { name: 'Expand and simplify (sign error in a bracket)', area: 'algebra', source: 'pre-study', flag: [2], lines: [
    '(x-3)^2-(x+1)(x-2)',
    '= x^2-6x+9-(x^2-x-2)',
    '= x^2-6x+9-x^2-x+2',
    '= -7x+11' ] },
  { name: 'Expand and simplify, correct', area: 'algebra', source: 'pre-study', flag: [], lines: [
    '(x-3)^2-(x+1)(x-2)',
    '= x^2-6x+9-(x^2-x-2)',
    '= x^2-6x+9-x^2+x+2',
    '= -5x+11' ] },
  { name: 'Linear equation (moved a term without changing sign)', area: 'equations', source: 'pre-study', flag: [1], lines: [
    '3x+5=2x-7',
    '3x-2x=-7+5',
    'x=-2' ] },
  { name: 'Quadratic, factorised correctly', area: 'equations', source: 'pre-study', flag: [], lines: [
    'x^2-5x+6=0',
    '(x-2)(x-3)=0',
    'x=2 \\lor x=3' ] },
  { name: 'Dividing by x (lost solution)', area: 'equations', source: 'pre-study', flag: [1], lines: [
    'x^2=3x',
    'x=3' ] },
  { name: 'Chain rule (forgot the inner derivative)', area: 'derivatives', source: 'pre-study', flag: [0], lines: [
    '\\frac{d}{dx}\\sin(x^2)=\\cos(x^2)' ] },
  { name: 'Product rule, correct', area: 'derivatives', source: 'pre-study', flag: [], lines: [
    '\\frac{d}{dx}x^2e^x=2xe^x+x^2e^x' ] },
  { name: 'Integration by parts (wrong factor at the end)', area: 'integrals', source: 'pre-study', flag: [1], lines: [
    '\\int xe^{2x}\\,dx=\\frac{x}{2}e^{2x}-\\int\\frac{1}{2}e^{2x}\\,dx',
    '=\\frac{x}{2}e^{2x}-\\frac{1}{2}e^{2x}+C' ] },
  { name: 'Integration by parts, correct', area: 'integrals', source: 'pre-study', flag: [], lines: [
    '\\int xe^{2x}\\,dx=\\frac{x}{2}e^{2x}-\\int\\frac{1}{2}e^{2x}\\,dx',
    '=\\frac{x}{2}e^{2x}-\\frac{1}{4}e^{2x}+C' ] },
  { name: 'Determinant by cofactors (sign slip)', area: 'linear-algebra', source: 'pre-study', flag: [0], lines: [
    '\\det\\begin{pmatrix}1&2&0\\\\3&1&4\\\\0&2&1\\end{pmatrix}=1(1\\cdot1-4\\cdot2)-2(3\\cdot1-4\\cdot0)=-7+6' ] },
  { name: 'Limit (wrong value)', area: 'limits', source: 'pre-study', flag: [0], lines: [
    '\\lim_{x\\to0}\\frac{1-\\cos x}{x^2}=1' ] },
  { name: 'Cancel a factor, correct', area: 'algebra', source: 'pre-study', flag: [], lines: [
    '\\frac{x^2-1}{x-1}=\\frac{(x-1)(x+1)}{x-1}=x+1' ] },
  { name: 'Log rule (wrong)', area: 'trig-log', source: 'pre-study', flag: [1], lines: [
    'e^{2\\ln x}', '=2x' ] },
  { name: 'Trig identity, correct', area: 'trig-log', source: 'pre-study', flag: [], lines: [
    '\\sin^2x+\\cos(2x)=\\sin^2x+1-2\\sin^2x=1-\\sin^2x' ] },
  { name: 'Partial fractions, correct', area: 'algebra', source: 'pre-study', flag: [], lines: [
    '\\frac{1}{x^2-1}=\\frac{1}{2}\\left(\\frac{1}{x-1}-\\frac{1}{x+1}\\right)' ] },
  { name: 'Arithmetic slip in a long chain', area: 'algebra', source: 'pre-study', flag: [0], lines: [
    '\\frac{3}{4}+\\frac{5}{6}=\\frac{9}{12}+\\frac{10}{12}=\\frac{18}{12}' ] },
  { name: 'Physics: kinetic energy, dropped the 1/2', area: 'physics', source: 'pre-study', flag: [1], lines: [
    'mgh=\\frac{1}{2}mv^2',
    'v=\\sqrt{gh}' ] },
  { name: 'Quotient rule, correct', area: 'derivatives', source: 'pre-study', flag: [], lines: [
    '\\frac{d}{dx}\\frac{\\ln x}{x}=\\frac{\\frac{1}{x}\\cdot x-\\ln x}{x^2}=\\frac{1-\\ln x}{x^2}' ] },
  { name: 'Substitution integral, correct', area: 'integrals', source: 'pre-study', flag: [], lines: [
    '\\int 2x\\cos(x^2)\\,dx=\\sin(x^2)+C' ] },
  { name: 'Complete the square, correct', area: 'equations', source: 'pre-study', flag: [], lines: [
    'x^2+6x-7=0',
    '(x+3)^2-16=0',
    '(x+3)^2=16',
    'x+3=4 \\lor x+3=-4',
    'x=1 \\lor x=-7' ] },
  { name: 'Log laws, correct', area: 'trig-log', source: 'pre-study', flag: [], lines: [
    '\\ln(4x^3)-\\ln(2x)=\\ln\\frac{4x^3}{2x}=\\ln(2x^2)=\\ln 2+2\\ln x' ] },
  { name: 'Square root of a square (only true for x >= 0)', area: 'algebra', source: 'pre-study', flag: [0], lines: [
    '\\sqrt{x^2}=x' ] },
  { name: 'Ideal gas law solved for T, correct', area: 'physics', source: 'pre-study', flag: [], lines: [
    'PV=nRT',
    'T=\\frac{PV}{nR}' ] },
  { name: 'Ideal gas law solved for T, wrong', area: 'physics', source: 'pre-study', flag: [1], lines: [
    'PV=nRT',
    'T=\\frac{nR}{PV}' ] },
];
