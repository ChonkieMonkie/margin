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
import { check } from '../src/index';
import { termSpans } from '../src/stepfix';

const last = (lines: string[]) => {
  const r = check(lines);
  return r[r.length - 1];
};
const L6 = '=\\frac{\\ln 4}{2}-\\ln 3+\\frac{\\ln 8}{2}-\\left(\\frac{\\ln 2}{2}-\\ln 2+\\frac{\\ln 6}{2}\\right)';
const L7 = '=\\frac{\\ln 4+\\ln 8-\\ln 2-\\ln 6-2\\ln 3-2\\ln 2}{2}';
const BP = '\\int_0^1 xe^x\\,dx';

describe('terms as written', () => {
  it('finds the terms of every group, with their signs', () => {
    const t = termSpans('\\frac{a+b-2c}{2}-\\left(x-y\\right)').map((s) => s.text);
    expect(t).toEqual(expect.arrayContaining(['a', '+b', '-2c', '\\frac{a+b-2c}{2}', '-\\left(x-y\\right)', 'x', '-y']));
  });

  it('does not split at a sign in an exponent or after an operator', () => {
    const t = termSpans('e^{-x}+2\\cdot -3').map((s) => s.text);
    expect(t).toContain('e^{-x}');
    expect(t).not.toContain('-3');
  });
});

describe('help that fits the step', () => {
  it("names the term with the wrong sign in a line of numbers (the user's example)", () => {
    const r = last([L6, L7]);
    expect(r.status).toBe('error');
    expect(r.issues[0].diagnosis).toEqual({ kind: 'sign', term: '-2\\ln 2', expected: '2\\ln 2' });
    expect(r.issues[0].correct).toBe('\\frac{\\ln 4+\\ln 8-\\ln 2-\\ln 6-2\\ln 3+2\\ln 2}{2}');
    // only the sign is wrong, so only the sign is marked
    expect(r.issues[0].correctShown).toContain('\\mathbin{\\mnhl{+}}2\\ln 2');
    expect(r.issues[0].step?.kind).toBe('bracket');
    expect(r.issues[0].hint).toContain('minus in front of a bracket');
  });

  it('gives the by-parts line back, not the value of the integral', () => {
    const r = last([BP, '=\\left[xe^x\\right]_0^1+\\int_0^1 e^x\\,dx']);
    expect(r.issues[0].correct).toBe('\\left[xe^x\\right]_0^1-\\int_0^1 e^x\\,dx');
    expect(r.issues[0].step?.label).toBe("Integration by parts · $u = x$, $v' = e^{x}$");
    expect(r.issues[0].hint).toContain('uv − ∫u′v');
  });

  it("fixes the by-parts integrand with the user's own u and v", () => {
    const r = last([BP, '=\\left[xe^x\\right]_0^1-\\int_0^1 xe^x\\,dx']);
    expect(r.issues[0].diagnosis.kind).toBe('integrand-changed');
    expect(r.issues[0].correct).toContain('\\left[xe^x\\right]_0^1 - \\int_{0}^{1} e^{x}');
  });

  it('fixes one term of an expansion, and the antiderivative inside a bracket', () => {
    expect(last(['(x+1)^2', '=x^2+x+1']).issues[0].correct).toBe('x^2+2x+1');
    expect(last(['\\int_0^1 x^2\\,dx', '=\\left[\\frac{x^3}{2}\\right]_0^1']).issues[0].correct).toBe('\\left[\\frac{x^3}{3}\\right]_{0}^{1}');
  });

  it('never gives a correct step that goes further than the line (no value for a middle step)', () => {
    const r = last(['\\int_0^1 \\frac{x^3+1}{x+1}\\,dx', '=\\int_0^1 (x^2+x+1)\\,dx']);
    expect(r.status).toBe('error');
    const c = r.issues[0].correct;
    if (c) expect(c).toContain('\\int');
  });

  it('still gives the value when the line is itself the value', () => {
    expect(last(['\\int_0^1 x^2\\,dx', '=\\frac{1}{2}']).issues[0].correct).toBe('\\frac{1}{3}');
  });

  it('labels a derivative step with its rule', () => {
    const r = last(['\\frac{d}{dx}x^2\\sin x', '=2x\\sin x - x^2\\cos x']);
    expect(r.issues[0].step?.kind).toBe('product-rule');
    expect(r.issues[0].correct).toBe('2x\\sin x +x^2\\cos x');
  });

  it('still fixes a wrong term next to an integral that cannot be worked out, when the integral is unchanged', () => {
    const a = check(['\\frac{1}{\\sqrt5}-\\int_0^1 x^2(x^2+4)^{-3/2}\\,dx', '=\\frac{2}{\\sqrt5}-\\int_0^1 x^2(x^2+4)^{-3/2}\\,dx'])[1].issues[0];
    expect(a.correct).toBe('\\frac{\\sqrt{5}}{5}-\\int_0^1 x^2(x^2+4)^{-3/2}\\,dx');
    const b = check(['\\int_0^1 \\frac{e^{x}}{1+x^2}dx + 3', '=\\int_0^1 \\frac{e^{x}}{1+x^2}dx + 4'])[1].issues[0];
    expect(b.message).toBe('The term $4$ should be $3$.');
  });
});
