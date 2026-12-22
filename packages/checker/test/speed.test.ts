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

// The ways a step is decided without the Compute Engine's symbolic integration (engine.ts,
// fastnum.ts): each must give the same verdict, only sooner.

import { describe, expect, it } from 'vitest';
import { check } from '../src/index';
import { ce, expTrigIntegral, identical, num, sym } from '../src/engine';
import { fastFunction, NoValue } from '../src/fastnum';

const last = (...lines: string[]) => check(lines).at(-1)!;
const P = (s: string) => ce.parse(s);

describe('integrals worked out by numbers', () => {
  it('compares definite integrals, and still shows an exact value', () => {
    expect(last('\\int_{3}^{8}\\frac{2+\\sqrt{x+1}}{5-\\sqrt{x+1}}dx', '=\\int_{3}^{8}(2+\\sqrt{x+1})\\frac{1}{5-\\sqrt{x+1}}dx').status).toBe('ok');
    const r = last('\\int_1^{2}\\frac{1}{x}dx', '=\\ln 3');
    expect(r.status).toBe('error');
    expect(r.issues[0].message).toContain('\\ln(2)');
  });

  it('knows improper integrals, also as limits', () => {
    expect(num(sym(P('\\int_0^{\\infty}\\frac{1}{\\sqrt{x}(x+1)}dx')))).toBeCloseTo(Math.PI, 8);
    expect(num(sym(P('\\int_{-\\infty}^{\\infty}e^{-x^2}dx')))).toBeCloseTo(Math.sqrt(Math.PI), 8);
    expect(num(sym(P('\\int_0^1\\ln x\\,dx')))).toBeCloseTo(-1, 8);
    expect(num(sym(P('\\lim_{b\\to\\infty}\\int_2^b\\frac{1}{x^2}dx')))).toBeCloseTo(0.5, 8);
  });

  it('never gives a divergent integral a value', () => {
    for (const s of ['\\int_1^{\\infty}\\frac{1}{x}dx', '\\int_0^1\\frac{1}{x^2}dx']) expect(Number.isFinite(num(sym(P(s))))).toBe(false);
    expect(last('\\int_1^{\\infty}\\frac{1}{x}dx', '=1').status).not.toBe('ok');
    expect(last('\\int_{-1}^{2}\\frac{1}{x}dx', '=\\ln 2').status).toBe('error');
  });

  it('works out integrals with letters in the limits, and stops at a pole', () => {
    const f = fastFunction(P('x+\\int_0^x\\frac{1}{t+1}dt').json, {})!;
    expect(f({ x: 2 })).toBeCloseTo(2 + Math.log(3), 10);
    expect(() => f({ x: -3 })).toThrow(NoValue);
    // a root at an end is no pole: left to the Compute Engine, not refused
    expect(Number.isNaN(fastFunction(P('\\int_0^x\\frac{1}{\\sqrt{t}}dt').json, {})!({ x: 2 }))).toBe(true);
    expect(last('\\int_0^x\\frac{t}{1+t^2}dt', '=\\frac{1}{2}\\ln(1+x^2)').status).toBe('ok');
    expect(last('\\int_0^x\\frac{t}{1+t^2}dt', '=\\ln(1+x^2)').status).toBe('error');
  });
});

describe('antiderivatives', () => {
  it('decides those the Compute Engine cannot find', () => {
    expect(last('\\int e^{2x}\\sin(3x)dx', '=\\frac{e^{2x}}{13}(2\\sin 3x-3\\cos 3x)+C').status).toBe('ok');
    expect(last('\\int\\cos(\\ln x)dx', '=\\frac{x}{2}(\\cos(\\ln x)+\\sin(\\ln x))+C').status).toBe('ok');
    expect(last('\\int\\cos(\\ln x)dx', '=\\frac{x}{2}(\\cos(\\ln x)-\\sin(\\ln x))+C').status).toBe('error');
  });

  it('decides those that are real between -1 and 1 only', () => {
    expect(last('\\int\\frac{x^2}{\\sqrt{1-x^2}}dx', '=\\frac{1}{2}\\arcsin x-\\frac{1}{2}x\\sqrt{1-x^2}+C').status).toBe('ok');
    expect(last('\\int\\frac{x^2}{\\sqrt{1-x^2}}dx', '=\\frac{1}{2}\\arcsin x+\\frac{1}{2}x\\sqrt{1-x^2}+C').status).toBe('error');
  });

  it('has the closed form of e^{ax} times a sine or cosine', () => {
    for (const s of ['e^{2x}\\sin(3x)', '-5e^{-x}\\cos(4x+1)', 'e^{ax}\\sin(bx)']) {
      const f = P(s);
      const F = expTrigIntegral(f, 'x')!;
      expect(identical(ce.box(['D', F.json, 'x']), f), s).toBe(true);
    }
    for (const s of ['x e^x\\sin x', 'e^{x^2}\\sin x', 'e^x', 'e^x\\sin(x)\\cos(x)']) expect(expTrigIntegral(P(s), 'x'), s).toBeNull();
  });
});

describe('time', () => {
  // each took 1 to 15 s before; the limit is generous, for slow machines
  it.each([
    ['a function with no formula in a sum', ['\\sum_{k=1}^{n}\\frac{1}{\\sqrt{k(2+\\sqrt{k})}}\\ge\\ln\\frac{n}{9}, n\\in\\mathbb{Z}', 'F(n)=\\ln(\\frac{n}{9})', '\\implies f(n)=\\frac{1}{n}', '\\sum_{k=2}^{n}f(k)\\le\\int_1^{n}f(x)dx\\le\\sum_{k=1}^{n-1}f(k)', '\\sum_{k=1}^{n}\\frac{1}{\\sqrt{k(2+\\sqrt{k})}}-f(k)\\ge0']],
    ['a wrong line with an integral next to a letter', ['\\int_1^{\\sqrt{3}}\\frac{3t}{t^2+2t}dt', '=3t\\ln(t^2+2t)-\\int_{1}^{\\sqrt{3}}3\\ln(t^2+2t)dt']],
    ['a wrong antiderivative of e^{2x} sin 3x', ['\\int e^{2x}\\sin(3x)dx', '=\\frac{e^{2x}}{13}(2\\sin 3x+3\\cos 3x)+C']],
  ])('%s', (_, lines) => {
    const t = performance.now();
    check(lines);
    expect(performance.now() - t).toBeLessThan(4000);
  });
});
