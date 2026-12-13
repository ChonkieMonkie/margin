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

// Inequalities and systems of equations. A step is right when it keeps the solutions:
// for inequalities that is tested at many points (does each point satisfy both lines, or
// neither?); for linear systems with linear algebra (does the new equation follow from the
// system?). Anything else is "cannot decide": these never guess.

import { allVars, ce, fmt, num, opsOf, tex, type Expr } from './engine';

type Json = unknown;
const TOL = 1e-9;

/** Relations an inequality line can be made of. */
const INEQ = new Set(['Less', 'LessEqual', 'Greater', 'GreaterEqual', 'NotEqual', 'And', 'Or', 'Not', 'Element']);

/** Is this expression an inequality (or a combination with and/or, or "x ∈ interval")? */
export function isInequality(e: Expr): boolean {
  const op = e.operator;
  if (!INEQ.has(op)) return false;
  if (op === 'NotEqual') return false; // "x ≠ 0" alone is a condition, not a step
  return true;
}

/** The parts of a line "A ⇔ B ⇔ C" (one part if there is no ⇔). */
export function equivalentParts(e: Expr): Expr[] {
  if (e.operator === 'Equivalent') return [...opsOf(e)];
  return [e];
}

function value(json: Json, pt: Record<string, number>): number {
  return num(ce.box(json as never), pt);
}

/**
 * Is the relation true at the point? undefined when a side is not a real number there.
 * Sides that differ by less than the tolerance count as equal, so a boundary point gives the
 * same answer however it was computed.
 */
export function truthAt(json: Json, pt: Record<string, number>): boolean | undefined {
  if (!Array.isArray(json)) return undefined;
  const [op, ...args] = json as [string, ...Json[]];
  const cmp = (a: number, b: number): -1 | 0 | 1 | undefined => {
    if (!Number.isFinite(a) || !Number.isFinite(b)) return undefined;
    const d = a - b;
    if (Math.abs(d) <= TOL * Math.max(1, Math.abs(a), Math.abs(b))) return 0;
    return d < 0 ? -1 : 1;
  };
  const chain = (ok: (c: -1 | 0 | 1) => boolean): boolean | undefined => {
    const vs = args.map((a) => value(a, pt));
    for (let i = 0; i + 1 < vs.length; i++) {
      const c = cmp(vs[i], vs[i + 1]);
      if (c === undefined) return undefined;
      if (!ok(c)) return false;
    }
    return true;
  };
  switch (op) {
    case 'Less':
      return chain((c) => c < 0);
    case 'LessEqual':
      return chain((c) => c <= 0);
    case 'Greater':
      return chain((c) => c > 0);
    case 'GreaterEqual':
      return chain((c) => c >= 0);
    case 'NotEqual':
      return chain((c) => c !== 0);
    case 'Equal':
      return chain((c) => c === 0);
    case 'Not': {
      const t = truthAt(args[0], pt);
      return t === undefined ? undefined : !t;
    }
    case 'And':
    case 'Or': {
      const ts = args.map((a) => truthAt(a, pt));
      if (ts.some((t) => t === undefined)) return undefined;
      return op === 'And' ? ts.every(Boolean) : ts.some(Boolean);
    }
    case 'Element': {
      const x = value(args[0], pt);
      const iv = args[1];
      if (!Array.isArray(iv) || iv[0] !== 'Interval') return undefined;
      const end = (b: Json) => (Array.isArray(b) && b[0] === 'Open' ? { v: value(b[1], pt), open: true } : { v: value(b, pt), open: false });
      const lo = end(iv[1]);
      const hi = end(iv[2]);
      const a = cmp(x, lo.v);
      const b = cmp(x, hi.v);
      if (a === undefined || b === undefined) return undefined;
      return (lo.open ? a > 0 : a >= 0) && (hi.open ? b < 0 : b <= 0);
    }
  }
  return undefined;
}

/** Points to test: simple numbers first (they make readable examples and hit boundaries), then random ones. */
function testPoints(vars: string[]): Record<string, number>[] {
  const nice = [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 0.5, -0.5, 1.5, -1.5, 2.5, -2.5, 6, -6, 8, -8, 10, -10, 0.25, -0.25];
  let state = 4242;
  const rand = () => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state / 2147483648;
  };
  const pts: Record<string, number>[] = [];
  if (vars.length === 1) {
    for (const x of nice) pts.push({ [vars[0]]: x });
    for (let i = 0; i < 60; i++) pts.push({ [vars[0]]: -12 + 24 * rand() });
  } else {
    for (let i = 0; i < 40; i++) pts.push(Object.fromEntries(vars.map((v) => [v, nice[Math.floor(rand() * 13)]])));
    for (let i = 0; i < 120; i++) pts.push(Object.fromEntries(vars.map((v) => [v, -12 + 24 * rand()])));
  }
  return pts;
}

export type InequalityVerdict =
  | { same: true }
  | { same: false; point: string; holdsBefore: boolean }
  | { same: null };

/** Do the two inequalities have the same solutions? A point is only used where both sides are real numbers. */
export function compareInequalities(a: Expr, b: Expr): InequalityVerdict {
  const vars = allVars(a, b);
  if (!vars.length) return { same: true };
  let used = 0;
  for (const pt of testPoints(vars)) {
    const ta = truthAt(a.json, pt);
    const tb = truthAt(b.json, pt);
    if (ta === undefined || tb === undefined) continue;
    used++;
    if (ta !== tb) return { same: false, point: vars.map((v) => `${v} = ${fmt(pt[v])}`).join(',\\ '), holdsBefore: ta };
  }
  return used >= 8 ? { same: true } : { same: null };
}

/** The relation symbols of an inequality written in LaTeX, and the one with the sign turned. */
const TURN: [RegExp, string][] = [
  [/\\lt(?![a-z])/g, '\\gt'],
  [/\\gt(?![a-z])/g, '\\lt'],
  [/\\leq?(?![a-z])|\\leqslant/g, '\\ge'],
  [/\\geq?(?![a-z])|\\geqslant/g, '\\le'],
  [/</g, '>'],
  [/>/g, '<'],
];

/**
 * "x < -3" with the sign turned ("x > -3"), if the line has exactly one relation sign;
 * otherwise null.
 */
export function turned(latex: string): string | null {
  const signs = latex.match(/\\leq?(?![a-z])|\\leqslant|\\geq?(?![a-z])|\\geqslant|\\[lg]t(?![a-z])|<|>/g);
  if (!signs || signs.length !== 1) return null;
  for (const [re, to] of TURN) {
    if (re.test(latex)) return latex.replace(re, to);
  }
  return null;
}

// ---------- systems of equations ----------

/** An equation as "left - right", which is 0 when it holds. */
export type Equation = { f: Expr; latex: string };

/** Coefficients of a linear expression in the variables, plus the constant; null if it is not linear. */
function linear(f: Expr, vars: string[]): number[] | null {
  const zero = Object.fromEntries(vars.map((v) => [v, 0]));
  const c = num(f, zero);
  if (!Number.isFinite(c)) return null;
  const coef = vars.map((v) => num(f, { ...zero, [v]: 1 }) - c);
  if (coef.some((k) => !Number.isFinite(k))) return null;
  // the affine model must hold at other points too
  const probes = [[0.7, -1.3, 2.1, 0.4, -0.9], [-2.2, 1.9, 0.3, -1.1, 1.6]];
  for (const p of probes) {
    const pt = Object.fromEntries(vars.map((v, i) => [v, p[i % p.length]]));
    const model = c + vars.reduce((s, v, i) => s + coef[i] * pt[v], 0);
    const real = num(f, pt);
    if (!Number.isFinite(real) || Math.abs(real - model) > 1e-7 * Math.max(1, Math.abs(real))) return null;
  }
  return [...coef, c];
}

/** Rank of a matrix (rows), by Gaussian elimination with a tolerance. */
function rank(rows: number[][]): number {
  const m = rows.map((r) => [...r]);
  let r = 0;
  const cols = m[0]?.length ?? 0;
  for (let c = 0; c < cols && r < m.length; c++) {
    let p = r;
    for (let i = r + 1; i < m.length; i++) if (Math.abs(m[i][c]) > Math.abs(m[p][c])) p = i;
    if (Math.abs(m[p][c]) < 1e-9) continue;
    [m[r], m[p]] = [m[p], m[r]];
    for (let i = 0; i < m.length; i++) {
      if (i === r) continue;
      const k = m[i][c] / m[r][c];
      for (let j = c; j < cols; j++) m[i][j] -= k * m[r][j];
    }
    r++;
  }
  return r;
}

/** The single solution of a linear system, or null (none, or infinitely many). */
function solveLinear(rows: number[][], n: number): number[] | null {
  const m = rows.map((r) => [...r.slice(0, n), -r[n]]);
  if (rank(rows.map((r) => r.slice(0, n))) !== n || rank(m) !== n) return null;
  let row = 0;
  for (let c = 0; c < n; c++) {
    let p = row;
    for (let i = row + 1; i < m.length; i++) if (Math.abs(m[i][c]) > Math.abs(m[p][c])) p = i;
    [m[row], m[p]] = [m[p], m[row]];
    for (let i = 0; i < m.length; i++) {
      if (i === row) continue;
      const k = m[i][c] / m[row][c];
      for (let j = c; j <= n; j++) m[i][j] -= k * m[row][j];
    }
    row++;
  }
  return Array.from({ length: n }, (_, i) => m[i][n] / m[i][i]);
}

export type SystemVerdict =
  | { ok: true; solves?: boolean }
  | { ok: false; solution?: string; failing?: string }
  | { ok: null };

/** "x = 3" as [x, 3] when the equation gives a variable a number. */
function assignment(eq: Equation, vars: string[]): [string, number] | null {
  const own = allVars(eq.f);
  if (own.length !== 1 || !vars.includes(own[0])) return null;
  const row = linear(eq.f, own);
  if (!row || Math.abs(row[0]) < 1e-12) return null;
  return [own[0], -row[1] / row[0]];
}

/**
 * Does every equation of the step follow from the system? For a linear system: is each new
 * equation a combination of the system's equations? Otherwise, only a full solution
 * ("x = 3, y = 2") can be checked, by putting it in.
 */
export function followsFromSystem(system: Equation[], step: Equation[]): SystemVerdict {
  const vars = allVars(...system.map((e) => e.f), ...step.map((e) => e.f));
  const sysRows = system.map((e) => linear(e.f, vars));
  const stepRows = step.map((e) => linear(e.f, vars));
  if (sysRows.every((r) => r) && stepRows.every((r) => r)) {
    const S = sysRows as number[][];
    const r = rank(S);
    const bad = (stepRows as number[][]).findIndex((row) => rank([...S, row]) > r);
    const unique = solveLinear(S, vars.length);
    const solution = unique ? vars.map((v, i) => `${v} = ${fmt(unique[i])}`).join(',\\ ') : undefined;
    if (bad < 0) {
      const solves = !!unique && step.length === vars.length && step.every((e) => assignment(e, vars));
      return { ok: true, solves };
    }
    let failing: string | undefined;
    const values = step.map((e) => assignment(e, vars));
    if (values.every((v) => v) && new Set(values.map((v) => v![0])).size === vars.length) {
      const pt = Object.fromEntries(values as [string, number][]);
      failing = system.find((e) => Math.abs(num(e.f, pt)) > 1e-9)?.latex;
    }
    return { ok: false, solution, failing };
  }
  // Not linear: a full solution can still be put in.
  const values = step.map((e) => assignment(e, vars));
  if (values.every((v) => v) && new Set(values.map((v) => v![0])).size === vars.length && step.length === vars.length) {
    const pt = Object.fromEntries(values as [string, number][]);
    const res = system.map((e) => num(e.f, pt));
    if (res.some((x) => !Number.isFinite(x))) return { ok: null };
    const failing = system.find((_, i) => Math.abs(res[i]) > 1e-9 * Math.max(1, Math.abs(res[i])));
    return failing ? { ok: false, failing: failing.latex } : { ok: true, solves: true };
  }
  return { ok: null };
}

/** "x + y = 5" from left and right sides. */
export function equation(left: Expr, right: Expr): Equation {
  return { f: ce.box(['Subtract', left.json, right.json]), latex: `${tex(left)} = ${tex(right)}` };
}
