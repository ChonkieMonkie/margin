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

// A form with unknown constants (user, 2026-12-14): partial fractions
// "\frac{1}{(x-1)(x+2)} = \frac{A}{x-1} + \frac{B}{x+2}" are right when some values of A and B
// make the two sides equal for every x. The constants are found from numbers: the right side is
// linear in them, so values at a few points give a linear system. A form no values fit is an
// error only when the system is clearly inconsistent; anything unclear is "cannot decide".

import { ce, identical, num, sym, symbolsOf, tex, type Expr } from './engine';

/** A name that can be an unknown constant of a form: A, B, C …, or one with an index (A_1). */
const UNKNOWN = /^[A-Z](_\{?\w+\}?)?$/;
const CALC = /"(D|Integrate|Limit|Sum|Product|Derivative)"/;

export type Ansatz =
  /** Values that make it hold (`values`: one value each, when there is only one choice). */
  | { kind: 'fits'; names: string[]; variable: string; values: Record<string, Expr> | null }
  /** No values make it hold for every value of the variables (`fraction`: the variable is in a denominator). */
  | { kind: 'impossible'; names: string[]; variable: string; fraction: boolean }
  | { kind: 'unknown'; names: string[]; variable: string };

/** A fresh generator for each call, so results never depend on call order. */
function points(vars: string[], n: number): Record<string, number>[] {
  let state = 20261214;
  const rand = () => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state / 2147483648;
  };
  return Array.from({ length: n }, () => Object.fromEntries(vars.map((v) => [v, -3.3 + 6.6 * rand()])));
}

/** A number as a fraction with a small denominator, when it is one. */
function exact(x: number): Expr {
  for (let q = 1; q <= 1000; q++) {
    const p = Math.round(x * q);
    if (Math.abs(p / q - x) <= 1e-9 * (1 + Math.abs(x))) return q === 1 ? ce.number(p) : ce.box(['Rational', p, q]);
  }
  return ce.number(x);
}

/**
 * Least squares for M c = r by Gaussian elimination with pivoting on the normal equations.
 * Returns the solution (free unknowns set to 0) and the rank.
 */
function leastSquares(M: number[][], r: number[]): { c: number[]; rank: number } {
  const n = M[0].length;
  const A = Array.from({ length: n }, (_, i) => [...Array.from({ length: n }, (_, j) => M.reduce((s, row) => s + row[i] * row[j], 0)), M.reduce((s, row, k) => s + row[i] * r[k], 0)]);
  const scale = Math.max(1e-300, ...A.map((row, i) => Math.abs(row[i])));
  const pivots: number[] = [];
  let row = 0;
  for (let col = 0; col < n && row < n; col++) {
    let best = row;
    for (let k = row + 1; k < n; k++) if (Math.abs(A[k][col]) > Math.abs(A[best][col])) best = k;
    if (Math.abs(A[best][col]) <= 1e-10 * scale) continue;
    [A[row], A[best]] = [A[best], A[row]];
    for (let k = 0; k < n; k++) {
      if (k === row) continue;
      const f = A[k][col] / A[row][col];
      for (let j = col; j <= n; j++) A[k][j] -= f * A[row][j];
    }
    pivots.push(col);
    row++;
  }
  const c = new Array<number>(n).fill(0);
  pivots.forEach((col, i) => (c[col] = A[i][n] / A[i][col]));
  return { c, rank: pivots.length };
}

/**
 * `before = after`, where `after` has unknown constants `before` does not: do some values of them
 * make it hold for every value of the variables? null when it is not such a form.
 */
/** The unknown constants `after` brings in that `before` does not have (A, B, C …). */
export function freshNames(before: Expr, after: Expr, known: Set<string>): string[] {
  try {
    if (CALC.test(JSON.stringify(before.json)) || CALC.test(JSON.stringify(after.json))) return [];
    const mine = symbolsOf(before);
    // the variable is new too when the other side is a number ("2 = \\frac{A}{x-1} + …")
    return symbolsOf(after).filter((v) => !mine.includes(v) && !known.has(v) && UNKNOWN.test(v)).sort();
  } catch {
    return [];
  }
}

export function solveAnsatz(before: Expr, after: Expr, known: Set<string>): Ansatz | null {
  if (CALC.test(JSON.stringify(before.json)) || CALC.test(JSON.stringify(after.json))) return null;
  const vars = symbolsOf(before);
  const fresh = symbolsOf(after).filter((v) => !vars.includes(v) && !known.has(v));
  if (!vars.length || !fresh.length || !fresh.every((v) => UNKNOWN.test(v)) || vars.some((v) => known.has(v))) return null;
  const names = fresh.sort();
  const variable = vars[0];
  const unknown: Ansatz = { kind: 'unknown', names, variable };
  try {
    const L = sym(before);
    const R = sym(after);
    const zero = Object.fromEntries(names.map((v) => [v, 0]));
    const unit = (j: number) => Object.fromEntries(names.map((v, k) => [v, k === j ? 1 : 0]));
    const M: number[][] = [];
    const r: number[] = [];
    const tries = points(vars, 6 * (names.length + 4));
    const want = names.length + 6;
    for (const pt of tries) {
      if (M.length >= want) break;
      const l = num(L, pt);
      const r0 = num(R, { ...pt, ...zero });
      const cols = names.map((_, j) => num(R, { ...pt, ...unit(j) }) - r0);
      if (![l, r0, ...cols].every((x) => Number.isFinite(x) && Math.abs(x) < 1e8)) continue;
      // the form must be linear in its constants: check at a mixed choice of them
      const mix = Object.fromEntries(names.map((v, k) => [v, 0.7 + 0.37 * k]));
      const at = num(R, { ...pt, ...mix });
      const lin = r0 + cols.reduce((s, c, k) => s + c * (0.7 + 0.37 * k), 0);
      if (!(Math.abs(at - lin) <= 1e-7 * (1 + Math.abs(at)))) return unknown;
      M.push(cols);
      r.push(l - r0);
    }
    if (M.length < want) return unknown;
    const { c, rank } = leastSquares(M, r);
    const size = Math.max(1, ...r.map(Math.abs));
    const residual = Math.max(...M.map((row, k) => Math.abs(row.reduce((s, x, j) => s + x * c[j], 0) - r[k])));
    if (residual > 1e-4 * size) return { kind: 'impossible', names, variable, fraction: inDenominator(before, vars) };
    if (residual > 1e-8 * size) return unknown;
    const values = Object.fromEntries(names.map((v, j) => [v, exact(c[j])]));
    // the values found must make it hold exactly as the checker compares
    if (identical(before, after.subs(values)) !== true) return unknown;
    return { kind: 'fits', names, variable, values: rank === names.length ? values : null };
  } catch {
    return unknown;
  }
}

/**
 * Does the equation `eq` come from the form `form` by multiplying both of its sides by the same
 * expression in the variables ("1 = A(x+2) + B(x-1)" from "\\frac{1}{(x-1)(x+2)} = \\frac{A}{x-1} + \\frac{B}{x+2}")?
 * Then (left - right of eq) / (left - right of form) is the same for every choice of the
 * constants. Holding only for the values that fit is not enough: with A = 0, "1 = A(x+1) + B"
 * holds, but does not follow from "\\frac{1}{(1-x)^2} = \\frac{A}{1-x} + \\frac{B}{(1-x)^2}".
 */
export function followsFromForm(form: [Expr, Expr], eq: [Expr, Expr], names: string[], vars: string[]): boolean | null {
  try {
    const F = sym(ce.box(['Subtract', form[0].json, form[1].json]));
    const E = sym(ce.box(['Subtract', eq[0].json, eq[1].json]));
    const choices = [0.7, -1.1, 2.3].map((a, j) => Object.fromEntries(names.map((v, k) => [v, a + (0.37 - 0.45 * j) * (k + 1)])));
    let checked = 0;
    for (const pt of points(vars, 40)) {
      if (checked >= 5) break;
      const ratios: number[] = [];
      for (const c of choices) {
        const f = num(F, { ...pt, ...c });
        const e = num(E, { ...pt, ...c });
        if (!Number.isFinite(f) || !Number.isFinite(e) || Math.abs(f) < 1e-6 || Math.abs(f) > 1e8) break;
        ratios.push(e / f);
      }
      if (ratios.length < choices.length) continue;
      // the same factor would be zero: the equation says nothing (0 = 0)
      if (Math.abs(ratios[0]) < 1e-12) return null;
      if (ratios.some((r) => Math.abs(r - ratios[0]) > 1e-6 * (1 + Math.abs(ratios[0])))) return false;
      checked++;
    }
    return checked >= 3 ? true : null;
  } catch {
    return null;
  }
}

type J = unknown;
const isVarIn = (j: J, vars: string[]): boolean => (typeof j === 'string' ? vars.includes(j) : Array.isArray(j) && j.slice(1).some((a) => isVarIn(a, vars)));
const namesIn = (j: J, names: string[]): string[] => {
  const out = new Set<string>();
  const walk = (x: J) => (typeof x === 'string' ? names.includes(x) && out.add(x) : Array.isArray(x) && x.slice(1).forEach(walk));
  walk(j);
  return [...out];
};

/** A term of a sum as its numerator factors and the factors of its denominator with their powers. */
function splitTerm(j: J): { num: J[]; den: [J, number][] } {
  if (Array.isArray(j) && j[0] === 'Negate') return splitTerm(j[1]);
  if (Array.isArray(j) && j[0] === 'Divide') {
    const top = splitTerm(j[1]);
    const below = splitTerm(j[2]);
    // a fraction in the denominator turns over
    return { num: [...top.num, ...below.den.map(([b, n]) => (n === 1 ? b : ['Power', b, n]))], den: [...top.den, ...below.num.map((b): [J, number] => (Array.isArray(b) && b[0] === 'Power' && typeof b[2] === 'number' && Number.isInteger(b[2]) && b[2] > 0 ? [b[1], b[2]] : [b, 1]))] };
  }
  if (Array.isArray(j) && j[0] === 'Multiply') {
    const parts = j.slice(1).map(splitTerm);
    return { num: parts.flatMap((p) => p.num), den: parts.flatMap((p) => p.den) };
  }
  if (Array.isArray(j) && j[0] === 'Power' && typeof j[2] === 'number' && Number.isInteger(j[2]) && j[2] < 0) return { num: [], den: [[j[1], -j[2]]] };
  return { num: [j], den: [] };
}

/** The degree of a polynomial in one variable, from its size far out; null when it is not one. */
function degree(f: Expr, v: string): number | null {
  const a = Math.abs(num(f, { [v]: 1e3 }));
  const b = Math.abs(num(f, { [v]: 1e4 }));
  if (!(a > 0) || !(b > 0) || !Number.isFinite(a) || !Number.isFinite(b)) return null;
  const d = Math.log10(b / a);
  const n = Math.round(d);
  return n >= 1 && Math.abs(d - n) < 0.01 ? n : null;
}

/** A polynomial numerator with fresh letters: "Bx + C" over a factor of degree 2. */
function fullNumerator(first: string, taken: string[], n: number, v: string): string {
  const letters = [first];
  for (let c = first.charCodeAt(0) + 1; letters.length < n && c <= 90; c++) {
    const l = String.fromCharCode(c);
    if (!taken.includes(l)) letters.push(l);
  }
  if (letters.length < n) return '';
  return letters.map((l, k) => {
    const p = n - 1 - k;
    return p === 0 ? l : p === 1 ? `${l}${v}` : `${l}${v}^{${p}}`;
  }).join(' + ');
}

export type FormProblem =
  | { problem: 'numerator'; factor: string; degree: number; expected: string; got: string }
  | { problem: 'power'; factor: string; expected: string };

/**
 * Is a partial fraction form complete? Over a factor of degree n the numerator needs n
 * constants (Bx + C over 4x^2 + 1), and a factor to the power n needs a term for each power
 * from 1 to n. Asked only of a sum of at least two fractions in one variable, each with an
 * unknown constant over one factor, when the other side is a number or a fraction in the
 * variable: never of a formula such as E = Q/r^2.
 */
export function formProblem(other: Expr, form: Expr, names: string[]): FormProblem | null {
  try {
    const vars = symbolsOf(form).filter((v) => !names.includes(v));
    if (vars.length !== 1) return null;
    const v = vars[0];
    const oj = other.json;
    if (!(typeof oj === 'number' || (Array.isArray(oj) && (oj[0] === 'Rational' || oj[0] === 'Negate') && !isVarIn(oj, vars))) && !inDenominator(other, vars)) return null;
    if (symbolsOf(other).some((s) => names.includes(s) || (s !== v && !CONSTANT_NAMES.has(s)))) return null;
    const j = form.json;
    const terms = Array.isArray(j) && j[0] === 'Add' ? j.slice(1) : [j];
    const groups: { base: Expr; powers: Set<number> }[] = [];
    const pts = [0.37, 1.91, -2.3];
    const sameBase = (a: Expr, b: Expr) => {
      const r = pts.map((x) => num(a, { [v]: x }) / num(b, { [v]: x }));
      return r.every((q) => Number.isFinite(q) && Math.abs(q - r[0]) <= 1e-9 * (1 + Math.abs(r[0])));
    };
    const problems: FormProblem[] = [];
    let fractions = 0;
    for (const t of terms) {
      const { num: top, den } = splitTerm(t);
      const own = den.filter(([b]) => isVarIn(b, vars));
      if (!own.length) continue; // a polynomial part (after a division)
      const bases: { base: Expr; power: number }[] = [];
      for (const [b, n] of own) {
        const e = ce.box(b as Parameters<typeof ce.box>[0]);
        const same = bases.find((x) => sameBase(x.base, e));
        if (same) same.power += n;
        else bases.push({ base: e, power: n });
      }
      if (bases.length !== 1) return null; // not taken apart into one factor a term
      const found = namesIn(['Multiply', ...top], names);
      if (!found.length) return null; // not a form: a term with numbers only
      fractions++;
      const { base, power } = bases[0];
      const deg = degree(base, v);
      if (deg === null) return null;
      if (found.length < deg) {
        const expected = fullNumerator(found[0], names, deg, v);
        const got = top.length === 1 ? tex(ce.box(top[0] as Parameters<typeof ce.box>[0])) : tex(ce.box(['Multiply', ...top] as Parameters<typeof ce.box>[0]));
        if (expected) problems.push({ problem: 'numerator', factor: tex(base), degree: deg, expected, got });
      }
      const g = groups.find((x) => sameBase(x.base, base));
      if (g) g.powers.add(power);
      else groups.push({ base, powers: new Set([power]) });
    }
    if (fractions < 2) return null;
    if (problems.length) return problems[0];
    for (const g of groups) {
      const top = Math.max(...g.powers);
      for (let k = 1; k < top; k++) {
        if (!g.powers.has(k)) return { problem: 'power', factor: tex(g.base), expected: k === 1 ? tex(g.base) : tex(ce.box(['Power', g.base.json, k])) };
      }
    }
    return null;
  } catch {
    return null;
  }
}

const CONSTANT_NAMES = new Set(['Pi', 'ExponentialE', 'ImaginaryUnit']);

/** Is one of the variables in a denominator (a negative power)? */
function inDenominator(e: Expr, vars: string[]): boolean {
  const has = (j: unknown): boolean => (typeof j === 'string' ? vars.includes(j) : Array.isArray(j) && j.slice(1).some(has));
  const walk = (j: unknown): boolean => {
    if (!Array.isArray(j)) return false;
    if (j[0] === 'Divide' && has(j[2])) return true;
    if (j[0] === 'Power' && typeof j[2] === 'number' && j[2] < 0 && has(j[1])) return true;
    return j.slice(1).some(walk);
  };
  return walk(e.json);
}

/** "A, B" for a message. */
export const namesTex = (names: string[]) => names.join(', ');
/** "A = 0, B = 1". */
export const valuesTex = (values: Record<string, Expr>) => Object.entries(values).map(([k, v]) => `${k} = ${tex(v)}`).join(',\\ ');
