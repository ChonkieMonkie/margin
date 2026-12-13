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
import { check } from '../src';
import { plausible } from '../src/check';

/** The error of the last line: its correct step and message. */
function last(lines: string[]) {
  const r = check(lines).at(-1)!;
  const issue = r.issues.find((i) => i.severity === 'error');
  return { status: r.status, correct: issue?.correct, message: issue?.message ?? '' };
}

// Correct steps the checker found by numbers but no person would write (seen in real solutions).
describe('correct steps worth showing', () => {
  it('gives a whole number or a fraction, not the decimal of an integral worked out by numbers', () => {
    const r = last(['=[\\frac{1}{3}x^3\\frac{1}{x-1}]_2^4+\\int_{2}^{4}\\frac{x^3}{3x^2-6x+3}dx', '=\\frac{81}{9}-\\frac{8}{3}+\\int_2^4\\frac{x^3}{3x^2-6x+3}dx'].map((l, i) => (i ? l : l.slice(1))));
    expect(r.status).toBe('error');
    expect(r.correct).toBe('\\frac{64}{9}-\\frac{8}{3}+\\int_2^4\\frac{x^3}{3x^2-6x+3}dx');
  });

  it('does not put a number in place of a term of an integrand', () => {
    const r = last(['\\int_0^{\\pi}\\sin^3xdx', '=\\int_0^{\\pi}\\frac{e^{ix}-e^{-ix}}{2i}\\frac{e^{ix}-e^{-ix}}{2i}dx']);
    expect(r.status).toBe('error');
    expect(r.correct).toBeUndefined();
  });

  it('does not put a minus sign into a limit', () => {
    const r = last(['\\int_0^{\\pi}\\frac{e^{ix}-e^{-ix}}{2i}\\frac{e^{ix}-e^{-ix}}{2i}dx', '=\\int_0^{\\pi}\\frac{1}{4}(e^{ix}-e^{-ix})\\left(e^{ix}-e^{-ix}\\right)dx']);
    expect(r.status).toBe('error');
    expect(r.correct ?? '').not.toMatch(/\^\{?-/);
  });

  it('fixes a changed integrand only to the right integrand, not to another with the same value', () => {
    const wrong = last(['\\int_0^{\\pi}\\sin^2xdx', '=\\int_0^{\\pi}-\\frac12(e^{xi}-e^{-xi})(e^{xi}-e^{-xi})dx']);
    expect(wrong.status).toBe('error');
    expect(wrong.correct).toBeUndefined();
    const right = last(['\\int_1^3(3x^3+2x^2)\\frac{1}{x}dx', '=\\int_1^3 3x^2+2x+1dx']);
    expect(right.status).toBe('error');
    expect(right.correct?.replace(/\s/g, '')).toBe('\\int_1^33x^2+2xdx');
  });

  it('rounds a value it could only work out as a decimal in the message', () => {
    const r = last(['\\int_{2}^{4}\\frac{x^3}{3x^2-6x+3}dx', '=fra']);
    expect(r.status).toBe('error');
    expect(r.message).not.toMatch(/\d\.\d{5}/);
    expect(r.correct).toBeUndefined();
  });

  it('judges a correct step by its form', () => {
    expect(plausible('7.111\\,111\\,111-\\frac{8}{3}', '\\frac{81}{9}-\\frac{8}{3}')).toBe(false);
    expect(plausible('2.75+x', '2.5+x')).toBe(true);
    expect(plausible('\\bigl\\lbrack\\frac{\\pi-x}{2}\\bigr\\rbrack', 'x')).toBe(false);
    expect(plausible('\\int_0^{-\\pi}f(x)dx', '\\int_0^{\\pi}g(x)dx')).toBe(false);
    expect(plausible('\\int_0^{\\pi}f(x)dx', '\\int_0^\\pi g(x)dx')).toBe(true);
  });

  it('marks the replaced term without the "+" that joins it, as the wrong term is marked', () => {
    const r = check(['x^2+3x+2x', '=x^2+4x']).at(-1)!;
    const issue = r.issues.find((i) => i.severity === 'error');
    expect(issue?.correctShown).toBe('x^2+\\mnhl{5x}');
  });

  it('marks only the sign when the sign is what is wrong', () => {
    const issue = check(['(a-b)-(c-d)', '=a-b-c-d']).at(-1)!.issues.find((i) => i.severity === 'error');
    expect(issue?.diagnosis.kind).toBe('sign');
    expect(issue?.correctShown).toBe('a-b-c\\mathbin{\\mnhl{+}}d');
  });
});

