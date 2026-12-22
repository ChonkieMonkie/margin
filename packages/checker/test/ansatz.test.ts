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
import { check, checkAnsatz } from '../src';

const st = (lines: string[]) => check(lines).map((r) => r.status);
const first = (lines: string[]) => check(lines).map((r) => r.issues[0]?.diagnosis ?? r.status);

describe('partial fractions and other forms with unknown constants', () => {
  it('accepts a form that some values of its constants make right', () => {
    expect(st(['\\frac{1}{(1-x)^2}', '=\\frac{A}{1-x}+\\frac{B}{(1-x)^2}'])).toEqual(['ok', 'ok']);
    expect(st(['\\frac{1}{(x-1)(x+2)}', '=\\frac{A}{x-1}+\\frac{B}{x+2}'])).toEqual(['ok', 'ok']);
    expect(st(['\\frac{1}{x(x^2+1)}', '=\\frac{A}{x}+\\frac{Bx+C}{x^2+1}'])).toEqual(['ok', 'ok']);
    expect(st(['\\frac{x+3}{(x-1)^2(x+1)}', '=\\frac{A_1}{x-1}+\\frac{A_2}{(x-1)^2}+\\frac{B}{x+1}'])).toEqual(['ok', 'ok']);
  });

  it('flags a form no values fit, and says why', () => {
    expect(first(['\\frac{1}{(x-1)^2(x+2)}', '=\\frac{A}{x-1}+\\frac{B}{x+2}'])[1]).toMatchObject({ kind: 'ansatz-impossible', names: 'A, B', variable: 'x', fraction: true });
    expect(first(['\\frac{x^2}{x-1}', '=\\frac{A}{x-1}'])[1]).toMatchObject({ kind: 'ansatz-impossible' });
  });

  it('checks the equation for the constants and their values against the values that fit', () => {
    const start = ['\\frac{1}{(x-1)(x+2)}', '=\\frac{A}{x-1}+\\frac{B}{x+2}'];
    expect(st([...start, '1=A(x+2)+B(x-1)', 'A=\\frac{1}{3},\\ B=-\\frac{1}{3}'])).toEqual(['ok', 'ok', 'ok', 'ok']);
    expect(st([...start, '1=A(x+2)+B(x-1)', 'A+B=0', '2A-B=1'])).toEqual(['ok', 'ok', 'ok', 'ok', 'ok']);
    expect(first([...start, '1=A(x-1)+B(x+2)'])[2]).toMatchObject({ kind: 'ansatz-equation' });
    expect(first([...start, '1=A(x+2)+B(x-1)', 'A=\\frac{1}{3},\\ B=\\frac{1}{3}'])[3]).toMatchObject({ kind: 'ansatz-value', name: 'B', expected: '-\\frac{1}{3}', got: '\\frac{1}{3}' });
  });

  it('needs the equation for the constants to be the form times one factor, not only true for the values', () => {
    const start = ['\\frac{1}{(1-x)^2}', '=\\frac{A}{1-x}+\\frac{B}{(1-x)^2}'];
    // with A = 0 this holds, but (x + 1) should be (1 - x)
    expect(first([...start, '\\iff 1=A(x+1)+B'])[2]).toMatchObject({ kind: 'ansatz-equation', how: 'factor' });
    expect(first([...start, '1=A(x+1)+B'])[2]).toMatchObject({ kind: 'ansatz-equation', how: 'factor' });
    for (const right of ['1=A(1-x)+B', '\\iff 1=A(1-x)+B', 'A(1-x)+B=1', '1=A+B-Ax', '1-B=A(1-x)']) expect(st([...start, right])[2]).toBe('ok');
    // without x: checked with the values (x = 1 gives B = 1)
    expect(st([...start, '1=A(1-x)+B', '1=B', 'A=0'])).toEqual(['ok', 'ok', 'ok', 'ok', 'ok']);
    expect(first([...start, '1=A(1-x)+B', '2=B'])[3]).toMatchObject({ kind: 'ansatz-equation', how: 'values' });
  });

  it('says what a form is missing: a numerator Bx + C over a quadratic, a power of a repeated factor', () => {
    const quad = '\\frac{A}{x-1}+\\frac{B}{4x^2+1}';
    expect(first(['\\frac{-2}{(x-1)(4x^2+1)}', `=${quad}`])[1]).toMatchObject({ kind: 'ansatz-form', problem: 'numerator', factor: '4x^2+1', expected: 'Bx + C', got: 'B' });
    // only the numerator written on the left: the form is still checked
    expect(first([`2=${quad}`])[0]).toMatchObject({ kind: 'ansatz-form', problem: 'numerator' });
    expect(first(['\\frac{1}{(x+1)(x^2+x+1)^1}', '=\\frac{A}{x+1}+\\frac{B}{x^2+x+1}'])[1]).toMatchObject({ kind: 'ansatz-form', expected: 'Bx + C' });
    expect(first(['\\frac{x+3}{(x-1)^2(x+1)}', '=\\frac{A}{(x-1)^2}+\\frac{B}{x+1}'])[1]).toMatchObject({ kind: 'ansatz-form', problem: 'power', expected: 'x-1' });
    // values fit this time, but the form is not the one that always works: a warning
    const lucky = check(['\\frac{1}{(x-1)^3}', '=\\frac{A}{x-1}+\\frac{C}{(x-1)^3}'])[1];
    expect(lucky.status).toBe('warning');
    expect(lucky.issues[0].diagnosis).toMatchObject({ kind: 'ansatz-form', problem: 'power', expected: '(x-1)^2' });
  });

  it('never flags a complete form, or a formula that is not a form', () => {
    expect(st(['\\frac{-2}{(x-1)(4x^2+1)}', '=\\frac{A}{x-1}+\\frac{Bx+C}{4x^2+1}'])).toEqual(['ok', 'ok']);
    expect(st(['\\frac{x+3}{(x-1)^2(x+1)}', '=\\frac{A}{x-1}+\\frac{B}{(1-x)^2}+\\frac{C}{x+1}'])).toEqual(['ok', 'ok']);
    expect(st(['\\frac{x^3}{x^2-1}', '=x+\\frac{A}{x-1}+\\frac{B}{x+1}'])).toEqual(['ok', 'ok']);
    expect(st(['\\frac{1}{x^2(x+1)}', '=\\frac{A}{x}+\\frac{B}{x^2}+\\frac{C}{x+1}'])).toEqual(['ok', 'ok']);
    expect(st(['E=\\frac{Q}{r^2}+\\frac{P}{r^3}'])).toEqual(['ok']);
    expect(st(['V = \\frac{Q}{r}+\\frac{P}{r^3}'])).toEqual(['ok']);
  });

  it('reads A(4x^2+1) as A times the bracket, and A4x^2 after it', () => {
    expect(st(['y=A(x+1)', '=Ax+A'])).toEqual(['ok', 'ok']);
    expect(st(['2=A\\left(4x^2+1\\right)+B(x-1)', '=A4x^2+A+Bx-B'])[1]).toBe('ok');
    // a function of a letter stays a function
    expect(st(['A(r)=\\pi r^2', 'A(2)', '=4\\pi'])[2]).toBe('ok');
  });

  it('checks the cleared equation of a form with Bx + C, and equations at one value of x', () => {
    const form = '\\frac{2}{(x-1)(4x^2+1)}=\\frac{A}{x-1}+\\frac{Bx+C}{4x^2+1}';
    // B(x - 1) where (Bx + C)(x - 1) belongs; the next line still reads
    expect(first([form, '2=A(4x^2+1)+B(x-1)', '=A4x^2+A+Bx-B'])).toMatchObject(['ok', { kind: 'ansatz-equation', how: 'factor' }, 'ok']);
    expect(st([form, '2=A\\left(4x^2+1\\right)+(Bx+C)(x-1)', '=4Ax^2+A+Bx^2-Bx+Cx-C', 'x=1:\\ 2=5A', 'A=\\frac{2}{5},\\ B=-\\frac{8}{5},\\ C=-\\frac{8}{5}'])).toEqual(['ok', 'ok', 'ok', 'ok', 'ok']);
    const two = ['\\frac{1}{(x-1)(x+2)}=\\frac{A}{x-1}+\\frac{B}{x+2}', '1=A(x+2)+B(x-1)'];
    expect(st([...two, 'x=1:\\ 1=3A', 'x=-2 \\Rightarrow 1=-3B'])).toEqual(['ok', 'ok', 'ok', 'ok']);
    expect(first([...two, 'x=1:\\ 1=2A'])[2]).toMatchObject({ kind: 'ansatz-equation', how: 'values' });
  });

  it('marks a whole form written on a line of its own (a side calculation shows it)', () => {
    const r = checkAnsatz(['\\frac{2}{(x-1)(4x^2+1)}=\\frac{A}{x-1}+\\frac{Bx+C}{4x^2+1}', '2=A(4x^2+1)+(Bx+C)(x-1)']);
    expect(r.map((x) => x?.status ?? '-')).toEqual(['ok', 'ok']);
  });

  it('puts the values in when the chain goes on with numbers', () => {
    const start = ['\\frac{1}{(x-1)(x+2)}', '=\\frac{A}{x-1}+\\frac{B}{x+2}'];
    expect(st([...start, '=\\frac{1/3}{x-1}-\\frac{1/3}{x+2}'])).toEqual(['ok', 'ok', 'ok']);
    expect(st([...start, '=\\frac{1/3}{x-1}+\\frac{1/3}{x+2}'])[2]).toBe('error');
    expect(st(['\\frac{1}{(x-1)(x+2)}=\\frac{A}{x-1}+\\frac{B}{x+2}=\\frac{1/3}{x-1}-\\frac{1/3}{x+2}'])).toEqual(['ok']);
  });

  it('marks only the lines that work on the constants (for side calculations)', () => {
    const r = checkAnsatz(['\\frac{1}{(1-x)^2}', '=\\frac{A}{1-x}+\\frac{B}{(1-x)^2}', '1=A(1-x)+B', 'A=0,\\ B=1', 'x^2', '=x\\cdot x']);
    expect(r.map((x) => x?.status ?? '-')).toEqual(['-', '-', 'ok', 'ok', '-', '-']);
  });

  it('leaves a constant of integration and given values alone', () => {
    expect(st(['\\int 2x\\,dx', '= x^2 + C'])).toEqual(['ok', 'ok']);
    expect(st(['m = 2', 'F = m \\cdot 3', '= 6'])[2]).toBe('ok');
  });
});

describe('results kept between checks', () => {
  it('gives the same results whatever was checked before (A as a function, then as a constant)', () => {
    const area = ['A(r)=\\pi r^2', 'A(2)', '=4\\pi'];
    const form = ['y=A(x+1)', '=Ax+A'];
    const pbu = ['\\frac{1}{(x-1)(x+2)}=\\frac{A}{x-1}+\\frac{B}{x+2}', '1=A(x+2)+B(x-1)', '=Ax+2A+Bx-B'];
    const alone = [area, form, pbu].map((l) => JSON.stringify(check(l).map((r) => [r.status, r.issues.map((i) => i.message)])));
    for (let round = 0; round < 2; round++) {
      for (const [k, l] of [pbu, area, form, area, pbu].entries()) {
        const want = alone[[area, form, pbu].indexOf(l)];
        expect(JSON.stringify(check(l).map((r) => [r.status, r.issues.map((i) => i.message)])), `round ${round}, check ${k}`).toBe(want);
      }
    }
  });
});

describe('a constant named D', () => {
  const a = '\\frac{x}{(4+x^2)^2}';
  const f = '\\frac{Ax+B}{4+x^2}+\\frac{Cx+D}{(4+x^2)^2}';
  it('is a constant of the form, not a derivative, on one line or two', () => {
    expect(check([`${a}=${f}`, '\\implies(Ax+B)(4+x^2)+Cx+D=x']).map((r) => r.status)).toEqual(['ok', 'ok']);
    expect(check([a, `=${f}`, '\\implies(Ax+B)(4+x^2)+Cx+D=x']).map((r) => r.status)).toEqual(['ok', 'ok', 'ok']);
    expect(check([a, f, '\\implies(Ax+B)(4+x^2)+Cx+D=x']).map((r) => r.status)).toEqual(['ok', 'ok', 'ok']);
  });
  it('still finds an equation that does not follow from the form', () => {
    const r = check([a, f, '\\implies(Ax+B)(4+x^2)+Cx+D=2x']);
    expect(r[2].status).toBe('error');
    expect(r[2].issues[0].message).toMatch(/^This does not follow from the form above/);
  });
});

describe('a form written on the left of "="', () => {
  const f = '\\frac{A}{x}+\\frac{Bx+C}{3x^2+1}';
  const a = '\\frac{1}{x(3x^2+1)}';
  const run = (eq: string, values: string) => check([`${f}=${a}`, eq, '\\iff x^2(3A+B)+xC+A=1', values]);
  it('is the same form as on the right: the values are checked, not taken as given', () => {
    const ok = run('\\iff A(3x^2+1)+x(Bx+C)=1', '\\iff A=1,B=-3,C=0');
    expect(ok.map((r) => r.status)).toEqual(['ok', 'ok', 'ok', 'ok']);
    expect(ok[0].notes.map((n) => n.message)).toContain('There are values of $A, B, C$ that make this hold for every $x$.');
    expect(ok[3].notes.map((n) => n.message).join(' ')).not.toContain('Given');
    const wrong = run('\\iff A(3x^2+1)+x(Bx+C)=1', '\\iff A=1,B=3,C=0');
    expect(wrong[3].issues[0].message).toBe('Wrong value: it should be $B = -3$, not $3$.');
  });
  it('finds an equation that does not follow from it', () => {
    expect(run('\\iff A(3x^2+1)+x(Bx+C)=2', '\\iff A=1,B=-3,C=0')[1].status).toBe('error');
  });
  it('finds an incomplete form on the left', () => {
    const r = check([`\\frac{A}{x}+\\frac{B}{3x^2+1}=${a}`])[0];
    expect(r.issues[0]?.diagnosis?.kind).toBe('ansatz-form');
  });
});

describe('a law with capital letters is not a form', () => {
  it('keeps PV = nRT an equation to solve for T', () => {
    expect(check(['PV=nRT', 'T=\\frac{PV}{nR}']).map((r) => r.status)).toEqual(['ok', 'ok']);
    expect(check(['nRT=PV', 'T=\\frac{PV}{nR}']).map((r) => r.status)).toEqual(['ok', 'ok']);
  });
  it('solves P = U^2/R for R, and names a wrong solution plainly', () => {
    expect(check(['P=\\frac{U^2}{R}', 'R=\\frac{U^2}{P}']).map((r) => r.status)).toEqual(['ok', 'ok']);
    const r = check(['P=\\frac{U^2}{R}', 'R=\\frac{U}{P}'])[1];
    expect(r.status).toBe('error');
    expect(r.issues[0].message).not.toMatch(/No values of/);
  });
});
