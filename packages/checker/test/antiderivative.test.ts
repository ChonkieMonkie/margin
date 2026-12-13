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

const kinds = (line: string) => check([line])[0].issues.map((i) => i.diagnosis.kind);
const status = (line: string) => check([line])[0].status;
const I = '\\int \\frac{1}{x}\\,dx = ';

describe('antiderivatives', () => {
  it('accepts ln|x| + C, also with a lower-case c', () => {
    expect(status(I + '\\ln|x| + C')).toBe('ok');
    expect(status(I + '\\ln(|x|)+c')).toBe('ok');
  });

  it('warns when the constant of integration is missing', () => {
    expect(kinds(I + '\\ln|x|')).toEqual(['missing-constant']);
    expect(kinds('\\int x^2\\,dx = \\frac{x^3}{3}')).toEqual(['missing-constant']);
  });

  it('does not warn when a later step adds the constant', () => {
    expect(check(['\\int 2x\\,dx = x^2', '= x^2 + C']).map((r) => r.status)).toEqual(['ok', 'ok']);
  });

  it('warns that ln x only works for x > 0 and suggests ln|x|', () => {
    for (const line of [I + '\\ln x + C', I + '\\ln(x)+c']) {
      const r = check([line])[0];
      expect(r.status).toBe('warning');
      expect(r.issues[0].diagnosis).toEqual({ kind: 'antiderivative-domain', variable: 'x', useAbs: true });
    }
    expect(kinds(I + '\\ln(x)')).toEqual(['antiderivative-domain', 'missing-constant']);
  });

  it('gives no domain warning when the integrand itself needs x > 0', () => {
    expect(status('\\int \\frac{1}{\\sqrt{x}}\\,dx = 2\\sqrt{x} + C')).toBe('ok');
    expect(status('\\int \\ln x\\,dx = x\\ln x - x + C')).toBe('ok');
  });

  it('keeps a lower-case c as a variable outside integrals', () => {
    expect(status('(a+b)+c = a+(b+c)')).toBe('ok');
    expect(status('a+b+c = a+b')).toBe('error');
  });
});

describe('function names without a backslash', () => {
  it('reads ln, sin and sqrt as functions', () => {
    expect(status('\\int \\frac{1}{x}\\,dx = ln|x|+c')).toBe('ok');
    expect(status('sin(x)^2 + cos(x)^2 = 1')).toBe('ok');
    expect(status('sqrt{4} = 2')).toBe('ok');
  });

  it('reads a name followed or preceded by letters: sinx, xlnx, cost', () => {
    expect(check(['\\int_0^{2\\pi}|\\sin x|dx', '=2\\int_0^{\\pi}sinxdx', '=4']).map((r) => r.status)).toEqual(['ok', 'ok', 'ok']);
    expect(status('\\int lnxdx = xlnx - x + C')).toBe('ok');
    expect(status('\\int_0^1 cost\\,dt = sin1')).toBe('ok');
  });

  it('adds a note on how to type the function, and still ticks the line', () => {
    const r = check(['\\int_0^{2\\pi}|\\sin x|dx', '=2\\int_0^{\\pi}sinxdx'])[1];
    expect(r.status).toBe('ok');
    expect(r.notes.map((n) => n.message)).toContain('Read as the function $\\sin$. Type \\sin with a backslash, so it is not taken for letters.');
    const two = check(['\\int lnxdx = xlnx - x + C', '\\int_0^1 cost\\,dt = sin1']);
    expect(two[0].notes.map((n) => n.message).join(' ')).toContain('Type \\ln with a backslash');
    expect(two[1].notes.map((n) => n.message).join(' ')).toContain('Type \\cos, \\sin with a backslash, so they are');
    expect(check(['\\sin x + \\ln x = \\ln x + \\sin x'])[0].notes).toEqual([]);
  });

  it('leaves commands, words in \\text{} and spaced letters alone', () => {
    expect(status('\\cosh x + \\arctan x = \\cosh x + \\arctan x')).not.toBe('error');
    expect(status('x = 1 \\quad \\text{since } x > 0')).toBe('ok');
    expect(status('l n x = x n l')).toBe('ok');
  });
});

describe('any constant of integration', () => {
  it('accepts any new symbol as the constant', () => {
    for (const c of ['d', 'K', 'C_1', '\\pi T']) expect(status(I + `\\ln|x| + ${c}`)).toBe('ok');
  });

  it('accepts the constant when a later line adds it', () => {
    expect(check([I + '\\ln|x|', '= \\ln|x| + d']).map((r) => r.status)).toEqual(['ok', 'ok']);
  });

  it('rejects a new symbol that multiplies x, and names that term', () => {
    const r = check([I + '\\ln|x| + Tx'])[0];
    expect(r.status).toBe('error');
    expect(r.issues[0].diagnosis).toMatchObject({ kind: 'antiderivative', term: 'Tx', expected: '0' });
    expect(r.issues[0].message).toContain('should not be there');
  });

  it('keeps a new symbol an error outside antiderivatives', () => {
    expect(status('x + 1 = x + y')).toBe('error');
  });
});

describe('answer in the old variable after a substitution', () => {
  const st = (lines: string[]) => check(lines).map((r) => r.status);
  it('accepts the answer written in x straight away', () => {
    expect(st(['\\int\\frac{1}{x}dx', '=\\left[t=x,dt=dx\\right]', '=\\int\\frac{1}{t}dt', '=ln\\left|x\\right|+c'])).toEqual(['ok', 'ok', 'ok', 'ok']);
    expect(st(['\\int x e^{x^2}\\,dx', '= \\left[ t = x^2,\\ dt = 2x\\,dx \\right]', '= \\int \\frac{1}{2}e^t\\,dt', '= \\frac{1}{2}e^{x^2} + C'])).toEqual(['ok', 'ok', 'ok', 'ok']);
    expect(st(['\\int \\frac{2x}{x^2+1}\\,dx', '= \\left[ u = x^2+1,\\ du = 2x\\,dx \\right]', '= \\int \\frac{1}{u}\\,du', '= \\ln|x^2+1| + C'])).toEqual(['ok', 'ok', 'ok', 'ok']);
  });

  it('still flags a wrong answer in x, and says the right one in x', () => {
    const r = check(['\\int x e^{x^2}\\,dx', '= \\left[ t = x^2,\\ dt = 2x\\,dx \\right]', '= \\int \\frac{1}{2}e^t\\,dt', '= \\frac{1}{2}e^{x} + C']);
    expect(r[3].status).toBe('error');
    expect(r[3].issues[0].diagnosis.kind).toBe('not-equal');
    expect(r[3].issues[0].message).toContain('x^2');
  });
});

describe('the substitution note', () => {
  const first = '\\int\\frac{2x}{x^2+1}dx';
  it('reads "dt = xdx" without a space and flags the missing factor', () => {
    const r = check([first, '=\\left[t=x^2+1,dt=xdx\\right]', '=\\int\\frac{1}{t}dt']);
    expect(r[1].status).toBe('error');
    expect(r[1].issues[0].diagnosis).toMatchObject({ kind: 'substitution-note-wrong', expected: 'dt = 2x\\,dx' });
  });

  it('accepts "dt = 2xdx"', () => {
    expect(check([first, '=\\left[t=x^2+1,dt=2xdx\\right]', '=\\int\\frac{1}{t}dt']).map((r) => r.status)).toEqual(['ok', 'ok', 'ok']);
  });

  it('never ticks a part of the note it cannot read', () => {
    const r = check([first, '=\\left[t=x^2+1,dt\\approx 2\\right]']);
    expect(r[1].status).toBe('unknown');
  });
});

describe('a definite integral without dx', () => {
  const first = '\\int_0^1\\frac{dx}{\\sqrt{x^2+4}}';
  const parts = (inner: string) => `=\\left[x\\frac{1}{\\sqrt{x^2+4}}\\right]_0^1-\\int_0^1${inner}`;

  it('is read with the variable of the integrand, with a note', () => {
    const r = check([first, parts('-\\frac{1}{2}x(x^2+4)^{-3/2}2x')]);
    expect(r[1].status).toBe('ok');
    expect(r[1].notes.map((n) => n.message)).toContain('The $dx$ at the end of the integral is missing; it was read as $dx$.');
  });

  it('still finds a wrong step', () => {
    expect(check([first, parts('\\frac{1}{2}x(x^2+4)^{-3/2}2x')])[1].status).toBe('error');
  });

  it('says when only the integrand changed', () => {
    const r = check([first, parts('-\\frac{1}{2}x(x^2+4)^{-3/2}2x'), '=\\frac{1}{\\sqrt5}-\\int_0^1-x(x^2+4)^{-\\frac12}']);
    expect(r[2].status).toBe('error');
    expect(r[2].issues[0].diagnosis.kind).toBe('integrand-changed');
    expect(check([first, parts('-\\frac{1}{2}x(x^2+4)^{-3/2}2x'), '=\\frac{1}{\\sqrt5}-\\int_0^1-x^2(x^2+4)^{-\\frac32}'])[2].status).toBe('ok');
  });

  it('reads \\lbrack and \\rbrack as brackets', () => {
    const line = '=\\left\\lbrack x\\frac{1}{\\sqrt{x^2+4}}\\right\\rbrack_0^1-\\int_0^1-\\frac12x\\left(x^2+4\\right)^{-3/2}2x\\,dx';
    expect(check([first, line])[1].status).toBe('ok');
  });
});

describe('an integral written with dx twice', () => {
  it('reads the dx in the fraction as 1', () => {
    const r = check(['\\int_0^1\\frac{dx}{\\sqrt{x^2+4}}\\mathrm{d}x', '=\\int_0^1\\frac{1}{2\\sqrt{\\frac{x^2}{4}+1}}dx']);
    expect(r.map((x) => x.status)).toEqual(['ok', 'ok']);
    expect(r[0].notes[0].message).toBe('$dx$ is written twice; the one in the fraction was read as $1$.');
  });
});

describe('definite integrals that the symbolic engine gets wrong', () => {
  const first = '\\int_0^\\pi\\sin^2xdx';
  it('accepts sin x written with e^{ix} (the engine alone gave 0)', () => {
    const line = '=\\int_0^\\pi\\frac{e^{ix}-e^{-ix}}{2i}\\frac{e^{ix}-e^{-ix}}{2i}dx';
    expect(check([first, line]).map((r) => r.status)).toEqual(['ok', 'ok']);
  });

  it('still flags a wrong integrand with i', () => {
    const line = '=\\int_0^\\pi\\frac{e^{ix}+e^{-ix}}{2i}\\frac{e^{ix}-e^{-ix}}{2i}dx';
    expect(check([first, line])[1].status).toBe('error');
  });
});

describe('a wrong antiderivative whose value happens to be right', () => {
  const head = ['\\int_0^\\pi\\sin^2xdx', '=\\int_0^\\pi\\frac24-\\frac12\\cos2xdx'];
  it('is an error, also on a later line', () => {
    const r = check([...head, '=\\left[\\frac24x+\\frac14\\cos2x\\right]_0^\\pi', '=\\left[\\frac24x+\\frac14\\sin2x\\right]_0^\\pi']);
    expect(r.map((x) => x.status)).toEqual(['ok', 'ok', 'error', 'error']);
    expect(r[2].issues[0].diagnosis.kind).toBe('antiderivative');
    expect(r[2].notes).toContainEqual({ message: 'The value happens to be right, but the antiderivative is not.' });
  });

  it('accepts the right antiderivative and its rewrites', () => {
    expect(check([...head, '=\\left[\\frac24x-\\frac14\\sin2x\\right]_0^\\pi', '=\\left[\\frac{x}{2}-\\frac{\\sin 2x}{4}\\right]_0^\\pi', '=\\frac{\\pi}{2}']).map((x) => x.status)).toEqual(['ok', 'ok', 'ok', 'ok', 'ok']);
  });
});

describe('a substitution into an integral that cannot be worked out', () => {
  const head = ['\\int_0^1\\cos\\sqrt[3]{x}\\,dx', '=\\left[t=\\sqrt[3]{x},\\,dx=3t^2dt,x=0\\Longrightarrow t=0,\\;x=1\\Longrightarrow t=1\\right]'];

  it('flags a new integrand that does not follow from the substitution', () => {
    const r = check([...head, '=\\int_0^1\\frac{1}{3t^2}\\cos tdt']);
    expect(r[2].status).toBe('error');
    expect(r[2].issues[0].diagnosis.kind).toBe('substitution-integrand');
  });

  it('accepts the right integrand', () => {
    expect(check([...head, '=\\int_0^1 3t^2\\cos tdt']).map((x) => x.status)).toEqual(['ok', 'ok', 'ok']);
  });

  it('stays undecided for a right substitution when both integrals diverge', () => {
    const r = check(['\\int_0^1\\frac{1}{x}\\,dx', '=\\left[t=x^2,dt=2xdx\\right]', '=\\int_0^1\\frac{1}{2t}dt']);
    expect(r[2].status).toBe('unknown');
  });
  it('solves an integral whose integrand only needs simplifying, such as x·(1/x) (user, 2026-12-11)', () => {
    const ok = check(['\\int\\ln xdx', '=x\\ln x-\\int x\\frac{1}{x}dx', '=x\\ln x-x+C']);
    expect(ok.map((r) => r.status)).toEqual(['ok', 'ok', 'ok']);
    expect(check(['\\int\\ln x\\,dx', '=x\\ln x+\\int x\\frac{1}{x}\\,dx'])[1].status).toBe('error');
    expect(check(['\\int\\ln x\\,dx', '=x\\ln x-\\int x\\frac{1}{x}\\,dx', '=x\\ln x+x+C'])[2].status).toBe('error');
  });
});
