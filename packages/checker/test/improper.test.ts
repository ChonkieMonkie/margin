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

const F = '\\frac{1}{x\\sqrt{x-1}}';
const L1 = `\\int_{1}^{\\infty}${F}dx`;
const L2 = `=\\int_{1}^{2}${F}dx+\\int_{2}^{\\infty}${F}dx`;
const limits = (c: string) => `=\\lim_{c\\to${c}}\\int_{c}^{2}${F}dx+\\lim_{b\\to\\infty}\\int_{2}^{b}${F}dx`;
const kinds = (lines: string[]) => check(lines).map((r) => r.issues[0]?.diagnosis ?? r.status);

describe('improper integrals', () => {
  it('accepts a split and limits taken from inside the interval', () => {
    expect(check([L1, L2, limits('1^{+}')]).map((r) => r.status)).toEqual(['ok', 'ok', 'ok']);
    expect(check(['\\int_0^1\\frac{1}{\\sqrt{1-x}}dx', '=\\lim_{b\\to1^{-}}\\int_0^b\\frac{1}{\\sqrt{1-x}}dx']).map((r) => r.status)).toEqual(['ok', 'ok']);
  });

  it('flags a one-sided limit from the side where the integral has no value', () => {
    expect(kinds([L1, L2, limits('1^{-}')])[2]).toMatchObject({ kind: 'limit-side', variable: 'c', point: '1', written: 'below' });
    expect(kinds(['\\int_0^1\\frac{1}{\\sqrt{1-x}}dx', '=\\lim_{b\\to1^{+}}\\int_0^b\\frac{1}{\\sqrt{1-x}}dx'])[1]).toMatchObject({ kind: 'limit-side', written: 'above' });
  });

  it('never flags a one-sided limit of something defined on both sides', () => {
    expect(check(['\\lim_{x\\to0^{-}}e^{x}', '= 1']).map((r) => r.status)).toEqual(['ok', 'ok']);
    expect(check(['\\lim_{x\\to2^{-}}(x^2+1)', '= 5']).map((r) => r.status)).toEqual(['ok', 'ok']);
  });

  it('says where the pieces of a split integral go wrong', () => {
    const split = (a: string, b: string, c: string, d: string) => `=\\int_{${a}}^{${b}}${F}dx+\\int_{${c}}^{${d}}${F}dx`;
    expect(kinds([L1, split('1', '5', '2', '\\infty')])[1]).toMatchObject({ kind: 'split-integral', problem: 'overlap', from: '2', to: '5' });
    expect(kinds([L1, split('1', '2', '3', '\\infty')])[1]).toMatchObject({ kind: 'split-integral', problem: 'gap', from: '2', to: '3' });
    expect(kinds([L1, split('2', '3', '3', '\\infty')])[1]).toMatchObject({ kind: 'split-integral', problem: 'start', from: '2', to: '1' });
    expect(kinds([L1, split('1', '2', '2', '5')])[1]).toMatchObject({ kind: 'split-integral', problem: 'end', from: '5', to: '\\infty' });
  });

  it('says which point a limit should go to', () => {
    expect(kinds([L1, L2, limits('3^{-}')])[2]).toMatchObject({ kind: 'limit-point', variable: 'c', bound: '1', expected: '1^{+}', got: '3^{-}' });
  });

  it('does not search for a changed line when it has improper integrals (it took seconds)', () => {
    const r = check([L1, `=\\int_{1}^{5}${F}dx+\\int_{2}^{\\infty}${F}dx`]);
    expect(r[1].status).toBe('error');
    expect(r[1].ms).toBeLessThan(1000);
  });
});

describe('by parts with limits written without braces', () => {
  it('quotes the whole written integrand in the message', () => {
    const r = check([
      '\\int_1^3x^2\\ln\\left(\\sqrt{1+x^2}\\right)dx',
      '=\\left[\\frac{1}{3}x^3\\ln\\left(\\sqrt{1+x^2}\\right)\\right]_1^3-\\int_1^32x\\left(\\sqrt{1+x^2}\\ln\\left(\\sqrt{1+x^2}\\right)-\\sqrt{1+x^2}\\right)dx',
    ]);
    expect(r[1].status).toBe('error');
    const m = r[1].issues.map((i) => i.message).join(' ');
    expect(m).toContain('not $2x\\left(\\sqrt{1+x^2}\\ln');
    expect(m).toContain('-\\sqrt{1+x^2}\\right)$');
  });
});

describe('a limit that changed between two integrals', () => {
  const last = (lines: string[]) => check(lines).at(-1)!;
  it('names the lower limit and gives the line with it back', () => {
    const r = last(['\\int_1^3\\frac{x^4}{3(1+x^2)}dx', '=\\frac{1}{3}\\int_0^3\\frac{x^4}{1+x^2}dx']);
    expect(r.status).toBe('error');
    expect(r.issues[0].message).toBe('The lower limit changed: it should still be $1$, not $0$.');
    expect(r.issues[0].correct).toContain('\\int_{1}^{3}');
  });
  it('names the upper limit', () => {
    const r = last(['\\int_0^2 x^2dx', '=\\int_0^3 x^2dx']);
    expect(r.issues[0].message).toBe('The upper limit changed: it should still be $2$, not $3$.');
  });
  it('says nothing about limits when an odd function is folded onto half the interval', () => {
    const r = last(['\\int_{-1}^1 x^3dx', '=2\\int_0^1 x^3dx']);
    expect(r.status).toBe('error');
    expect(r.issues[0].message).not.toContain('limit');
  });
  it('accepts an even function folded onto half the interval', () => {
    expect(last(['\\int_{-1}^1 x^2dx', '=2\\int_0^1 x^2dx']).status).toBe('ok');
  });
});

describe('limits put into a bracket', () => {
  const last = (lines: string[]) => check(lines).at(-1)!;
  const F = '[\\frac{1}{3}x^3\\ln(\\sqrt{1+x^2})]_1^3';
  const rest = '-\\frac{1}{3}\\left(\\frac{20}{3}-\\frac{\\pi}{4}+\\arctan(3)\\right)';
  it('names both limits when both terms are wrong, with no made-up term', () => {
    const r = last([`=${F}${rest}`, `=6\\ln(\\sqrt{10})-\\ln(\\sqrt{2})${rest}`]);
    expect(r.status).toBe('error');
    expect(r.issues[0].message).toContain('Put both limits in again: $x = 3$ gives $9\\ln(\\sqrt{10})$');
    expect(r.issues[0].correct).toContain('9\\ln(\\sqrt{10})');
    expect(r.issues[0].correct).not.toMatch(/000/);
  });
  it('names the lower limit when only that term is wrong', () => {
    const r = last([`=${F}${rest}`, `=9\\ln(\\sqrt{10})-\\ln(\\sqrt{2})${rest}`]);
    expect(r.issues[0].message).toMatch(/^At the lower limit \$x = 1\$/);
  });
  it('names the upper limit when only that term is wrong', () => {
    const r = last([`=${F}${rest}`, `=6\\ln(\\sqrt{10})-\\frac{1}{3}\\ln(\\sqrt{2})${rest}`]);
    expect(r.issues[0].message).toMatch(/^At the upper limit \$x = 3\$ the bracket gives \$9\\ln\(\\sqrt\{10\}\)\$, so the term \$6\\ln/);
  });
  it('blames the wrong term, not the right one', () => {
    const r = last(['[x^3]_1^2', '=8-2']);
    expect(r.issues[0].message).toBe('At the lower limit $x = 1$ the bracket gives $1$, so the term $-2$ should be $-1$.');
    expect(r.issues[0].correct).toBe('8-1');
  });
  it('accepts the limits put in right', () => {
    expect(last([`=${F}${rest}`, `=9\\ln(\\sqrt{10})-\\frac{1}{3}\\ln(\\sqrt{2})${rest}`]).status).toBe('ok');
  });
});

describe('limits put into a bracket, sign only', () => {
  it('calls a term with only its sign wrong a sign error', () => {
    const r = check(['[x^3]_1^2', '=8+1']).at(-1)!;
    expect(r.issues[0].message).toMatch(/^Sign error/);
  });
});

describe('the logarithm of a negative number', () => {
  const I = '\\int_{\\sqrt{2}}^2\\left(-2q-4+\\frac{4}{1-q}\\right)dq';
  it('flags ln(1 − q) on an interval where 1 − q < 0, and offers ln|1 − q|', () => {
    const r = check([I, '=[-q^2-4q-4\\ln(1-q)]_{\\sqrt{2}}^2'])[1];
    expect(r.status).toBe('error');
    expect(r.issues[0].message).toBe('$\\ln(1-q)$ is not defined here: $1-q < 0$ for every $q$ from $\\sqrt{2}$ to $2$. Write $\\ln|1-q|$.');
    expect(r.issues[0].correct).toBe('[-q^2-4q-4\\ln\\left|1-q\\right|]_{\\sqrt{2}}^2');
  });
  it('flags ln of a negative number put in', () => {
    const r = check(['[-q^2-4q-4\\ln(1-q)]_{\\sqrt{2}}^2', '=-4-8+2+4\\sqrt{2}+4\\ln(1-\\sqrt{2})'])[1];
    expect(r.status).toBe('error');
    expect(r.issues[0].message).toMatch(/^\$1-\\sqrt\{2\} < 0\$, so/);
    expect(r.issues[0].correct).toBe('-4-8+2+4\\sqrt{2}+4\\ln\\left|1-\\sqrt{2}\\right|');
  });
  it('accepts ln|1 − q| and ln(q − 1)', () => {
    expect(check([I, '=[-q^2-4q-4\\ln|1-q|]_{\\sqrt{2}}^2', '=-4-8+2+4\\sqrt{2}+4\\ln|1-\\sqrt{2}|']).map((r) => r.status)).toEqual(['ok', 'ok', 'ok']);
    expect(check([I, '=[-q^2-4q-4\\ln(q-1)]_{\\sqrt{2}}^2', '=-4-8+2+4\\sqrt{2}+4\\ln(\\sqrt{2}-1)']).map((r) => r.status)).toEqual(['ok', 'ok', 'ok']);
  });
  it('flags ln x on a negative interval', () => {
    expect(check(['\\int_{-2}^{-1}\\frac{1}{x}dx', '=[\\ln x]_{-2}^{-1}'])[1].issues[0].message).toMatch(/^\$\\ln\(x\)\$ is not defined here/);
  });
  it('says nothing when the line before is not real either', () => {
    expect(check(['\\ln(-1)', '=\\ln(-1)']).at(-1)!.issues.every((i) => i.diagnosis?.kind !== 'log-negative')).toBe(true);
  });
});

describe('the square root of a negative expression', () => {
  const A = '\\int_0^2\\frac{-x^2+x}{\\sqrt{2+2x-x^2}}dx';
  it('flags a completed square with the sign the wrong way round, and turns it', () => {
    const r = check([A, '=\\int_0^2\\frac{-x(x-1)}{\\sqrt{(x-1)^2-3}}dx'])[1];
    expect(r.status).toBe('error');
    expect(r.issues[0].message).toBe(
      '$\\sqrt{(x-1)^2-3}$ is not defined: $(x-1)^2-3 < 0$ for every $x$ from $0$ to $2$. The sign under the root is the wrong way round: it should be $3-(x-1)^2$.',
    );
    expect(r.issues[0].correct).toBe('\\int_0^2\\frac{-x(x-1)}{\\sqrt{3-(x-1)^2}}dx');
  });
  it('accepts the square completed right', () => {
    expect(check([A, '=\\int_0^2\\frac{-x(x-1)}{\\sqrt{3-(x-1)^2}}dx']).map((r) => r.status)).toEqual(['ok', 'ok']);
  });
  it('flags the root of a negative number put in', () => {
    expect(check(['2', '=\\sqrt{-3}+2-\\sqrt{-3}']).at(-1)!.issues[0].message).toMatch(/^\$\\sqrt\{-3\}\$ is not defined/);
  });
  it('accepts a root that is negative only outside the interval', () => {
    expect(check(['\\int_2^3\\sqrt{x^2-4}dx', '=\\int_2^3\\sqrt{(x-2)(x+2)}dx']).map((r) => r.status)).toEqual(['ok', 'ok']);
  });
});

describe('a bracket with a sign or a factor in front', () => {
  const I = '-\\int_{1}^3\\frac{1}{3x}-\\frac{x}{3x^2+1}dx';
  it('checks −[F] after −∫f as the antiderivative, and keeps the minus in the correct step', () => {
    const r = check([I, '=-[\\frac{1}{3}\\ln 3x-\\ln(3x^2+1)]_{1}^3'])[1];
    expect(r.status).toBe('error');
    expect(r.issues[0].message).toMatch(/^Wrong antiderivative: the term \$-\\ln\(3x\^2\+1\)\$ should be \$-\\frac\{1\}\{6\}\\ln/);
    expect(r.issues[0].correct).toMatch(/^-\\left\[/);
  });
  it('names a term that is 0 once worked out as it was written', () => {
    const r = check([I, '=-[\\frac{1}{3}\\ln 3x-(\\ln(3x^2+1)-\\ln(3x^2+1))]_{1}^3'])[1];
    expect(r.issues[0].message).toContain('the term $-(\\ln(3x^2+1)-\\ln(3x^2+1))$ should be');
  });
  it('works with a factor in front and accepts the right antiderivative', () => {
    expect(check(['\\frac{1}{2}\\int_0^1 x^2dx', '=\\frac{1}{2}[x^2]_0^1'])[1].issues[0].message).toMatch(/^Wrong antiderivative: the term \$x\^2\$ should be \$\\frac\{x\^3\}\{3\}\$/);
    expect(check([I, '=-[\\frac{1}{3}\\ln 3x-\\frac{1}{6}\\ln(3x^2+1)]_{1}^3'])[1].status).toBe('ok');
  });
});

describe('an improper integral written as a limit', () => {
  const f = '\\frac{3\\sin x}{4-3\\cos x}';
  const I = `\\int_0^\\infty${f}dx`;
  const L = (lo: string, g: string) => `=\\lim_{b \\to \\infty}\\int_{${lo}}^{b}${g}dx`;
  it('accepts the definition, also when the limit does not exist', () => {
    const r = check([I, L('0', f)]);
    expect(r.map((x) => x.status)).toEqual(['ok', 'ok']);
    expect(r[1].notes.map((n) => n.message)).toContain('The improper integral written as a limit.');
    expect(check([`-${I}`, `=-\\lim_{b\\to\\infty}\\int_0^b${f}dx`])[1].status).toBe('ok');
    expect(check(['\\int_0^1\\frac{1}{\\sqrt x}dx', '=\\lim_{\\varepsilon\\to0^+}\\int_\\varepsilon^1\\frac{1}{\\sqrt x}dx'])[1].status).toBe('ok');
  });
  it('names a changed bound or integrand, quickly', () => {
    const t = Date.now();
    expect(check([I, L('1', f)])[1].issues[0].message).toBe('The lower limit changed: it should still be $0$, not $1$.');
    expect(check([I, L('0', '\\frac{3\\cos x}{4-3\\cos x}')])[1].issues[0].message).toMatch(/^The rest is right, but the integrand changed/);
    expect(Date.now() - t).toBeLessThan(5000);
  });
  it('checks work under the same limit, and a wrong antiderivative there', () => {
    expect(check([I, L('0', f), '=\\lim_{b\\to\\infty}[\\ln(4-3\\cos x)]_0^b'])[2].status).toBe('ok');
    const r = check([I, L('0', f), '=\\lim_{b\\to\\infty}[-\\ln(4-3\\cos x)]_0^b'])[2];
    expect(r.issues[0].message).toMatch(/^Wrong antiderivative: the term \$-\\ln\(4-3\\cos\(x\)\)\$/);
  });
  it('compares under the limit where the limit is decided, not only near 0', () => {
    expect(check(['\\lim_{x\\to\\infty}\\frac{|x-20|}{x}', '=\\lim_{x\\to\\infty}\\frac{20-x}{x}'])[1].status).toBe('error');
  });
  it('does not work two minutes on a limit of an integral with no closed form', () => {
    const t = Date.now();
    const r = check([`\\lim_{b\\to\\infty}\\int_0^b${f}dx`, '=\\lim_{b\\to\\infty}\\int_0^b\\frac{3\\cos x}{4-3\\cos x}dx'])[1];
    expect(r.status).toBe('unknown');
    expect(Date.now() - t).toBeLessThan(5000);
  });
});

describe('a value for a limit that does not exist', () => {
  it('says so for ln(4 − 3 cos b) and other periodic expressions', () => {
    const r = check(['\\int_0^\\infty\\frac{3\\sin x}{4-3\\cos x}dx', '=\\lim_{b\\to\\infty}\\int_0^b\\frac{3\\sin x}{4-3\\cos x}dx', '=\\lim_{b\\to\\infty}\\ln(4-3\\cos b)', '=0']);
    expect(r.map((x) => x.status)).toEqual(['ok', 'ok', 'ok', 'error']);
    expect(r[3].issues[0].message).toBe('This limit does not exist: as $b \\to \\infty$, $\\ln(4-3\\cos(b))$ keeps moving between $0$ and $\\ln 7$, however large $b$ gets, so it has no value to equal.');
    expect(check(['\\lim_{x\\to-\\infty}\\cos x', '=1'])[1].issues[0].diagnosis).toMatchObject({ kind: 'limit-does-not-exist', low: '-1', high: '1' });
  });
  it('never for a limit that exists, however slowly it settles, nor for one going to infinity', () => {
    expect(check(['\\lim_{x\\to\\infty}\\frac{\\sin x}{x}', '=0'])[1].status).toBe('ok');
    expect(check(['\\lim_{x\\to\\infty}\\frac{\\sin x}{\\ln(\\ln x)}', '=0'])[1].status).toBe('ok');
    expect(check(['\\lim_{x\\to\\infty}e^{-x}\\cos x', '=0'])[1].status).toBe('ok');
    expect(check(['\\lim_{x\\to\\infty}\\arctan x', '=\\frac{\\pi}{2}'])[1].status).toBe('ok');
    expect(check(['\\lim_{x\\to\\infty}(x+\\sin x)', '=0'])[1].issues[0]?.diagnosis?.kind).not.toBe('limit-does-not-exist');
  });
});
