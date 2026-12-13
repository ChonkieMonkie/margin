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

const statuses = (lines: string[]) => check(lines).map((r) => r.status);

describe('functions defined in the exercise', () => {
  it('checks f′ and f″ of a function defined by an integral with x in a limit', () => {
    const def = 'f(x)=\\int_0^{x^2}\\sin t\\,dt';
    expect(statuses([def, "f'(x)=2x\\sin x^2"])).toEqual(['ok', 'ok']);
    expect(statuses([def, "f'(x)=\\sin x^2"])).toEqual(['ok', 'error']);
    expect(statuses([def, "f''(x)=2\\sin x^2+4x^2\\cos x^2"])).toEqual(['ok', 'ok']);
    expect(statuses([def, "f''(x)=2\\sin x^2+2x\\cos x^2"])).toEqual(['ok', 'error']);
  });

  it('works for an integrand with no elementary antiderivative', () => {
    expect(statuses(['f(x)=\\int_0^x e^{-t^2}\\,dt', "f'(x)=e^{-x^2}"])).toEqual(['ok', 'ok']);
  });

  it('checks f′ after the integral was worked out, and flags a wrong one', () => {
    const head = ['f(x)=\\int_0^x te^t\\,dt', '=\\left[te^t-e^t\\right]_0^x', '=xe^x-e^x+1'];
    expect(statuses([...head, "f'(x)=xe^x"])).toEqual(['ok', 'ok', 'ok', 'ok']);
    expect(statuses([...head, "f'(x)=2xe^x"])[3]).toBe('error');
  });

  it('reads F after f as an antiderivative, and warns when F′ is not f', () => {
    const r = check(['f(x)=xe^x', 'F(x)=xe^x-e^x+C']);
    expect(r[1].status).toBe('ok');
    expect(r[1].notes.map((n) => n.message)).toContain("Checked as an antiderivative of $f$: $F' = f$.");
    expect(check(['f(x)=xe^x', 'F(x)=xe^x+C'])[1].status).toBe('warning');
  });

  it('uses f and F in values, integrals and compositions', () => {
    expect(statuses(['f(x)=xe^x', 'F(x)=xe^x-e^x+C', '\\int_0^1 f(x)\\,dx=F(1)-F(0)', '=1'])).toEqual(['ok', 'ok', 'ok', 'ok']);
    expect(statuses(['f(x)=xe^x', 'f(2x)=2xe^{2x}'])).toEqual(['ok', 'ok']);
    expect(statuses(['f(x)=xe^x', 'f(2x)=2xe^x'])).toEqual(['ok', 'error']);
    expect(statuses(['f(x)=x^2', 'g(x)=\\sin x', 'g(f(x))=\\sin x^2', '\\lim_{h\\to0}\\frac{f(x+h)-f(x)}{h}=2x'])).toEqual(['ok', 'ok', 'ok', 'ok']);
  });

  it('does not let a definition be changed; the earlier one stays (user, 2026-12-10)', () => {
    const r = check(['f(x)=x^2', 'f(2)=4', 'f(x)=x^3', 'f(2)=4']);
    expect(r.map((x) => x.status)).toEqual(['ok', 'ok', 'error', 'ok']);
    expect(r[2].issues[0].message).toBe('$f(x)$ is already defined as $x^2$. A new function needs a new name, such as $g(x)$.');
    const integral = check(['f(x)=\\int_0^x t^2\\ln(t+1)\\,dt, x>-1', 'f(x)=2x']);
    expect(integral.map((x) => x.status)).toEqual(['ok', 'error']);
  });

  it('accepts the same function written again in another form', () => {
    const r = check(['f(x)=x^2+2x+1', 'f(x)=(x+1)^2', "f'(x)=2x+2"]);
    expect(r.map((x) => x.status)).toEqual(['ok', 'ok', 'ok']);
    expect(r[1].notes[0].message).toBe('The same function as the definition of $f(x)$ before.');
    // working out the integral that defines f
    expect(statuses(['f(x)=\\int_0^x \\sin t\\,dt', 'f(x)=1-\\cos x'])).toEqual(['ok', 'ok']);
  });

  it('says what each line defines, as written', () => {
    const r = check(['f(x)=xe^x', 'F(x)=xe^x-e^x+C']);
    expect(r.map((x) => x.defines)).toEqual(['f(x) = xe^x', 'F(x) = xe^x-e^x + C']);
  });

  it('uses lines from an earlier part as context: definitions only, never the step before', () => {
    // the user's report: part b started with an integral, read as the next step after f's definition
    const L = ['f(x)=\\int_0^x t^2\\ln(t+1)dt, x>-1', '\\int_0^x\\ln(t+1)dt, x>-1'];
    expect(check(L, { context: 1 })[1].status).toBe('ok');
    expect(check(L, { context: 1 })[1].notes.map((n) => n.message)).toEqual(['Checked where $x>-1$.']);
    // the definition still holds
    expect(check(['f(x)=x^2', "f'(x)=2x", 'f(3)=9'], { context: 1 }).map((r) => r.status)).toEqual(['ok', 'ok', 'ok']);
    expect(check(['f(x)=x^2', 'f(3)=10'], { context: 1 })[1].status).toBe('error');
    // a context equation does not make the first line an equation to solve
    expect(check(['g(x)=x+1', 'x^2-1=(x-1)(x+1)'], { context: 1 })[1].status).toBe('ok');
  });

  it('reads a prime typed with the ´ key, and other look-alikes, as a derivative (user, 2026-12-11)', () => {
    const def = 'f(x)=\\int_0^x t^2\\ln(t+1)dt, x>-1';
    const rhs = '=\\frac{1}{3}(3x^2\\ln(x+1)+\\frac{x^3}{x+1}-x^2+x-1+\\frac{1}{x+1})';
    for (const p of ['´', '′', '’', '\\acute{}', '\\prime']) expect(check([def, `f${p}(x)${rhs}`])[1].status, p).toBe('ok');
    expect(check(['f(x)=x^3', 'f″(x)=6x'])[1].status).toBe('ok');
    expect(check(['f(x)=x^3', 'f´(x)=3x'])[1].status).toBe('error');
  });
});
