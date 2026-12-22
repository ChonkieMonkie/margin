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

import { allVars, ce, fmt, hasFastNumbers, num, opsOf, sizedAt, tex, zeroAt, type Expr } from './engine';
import { findCall, isCall, mentions, type Json } from './mathjson';
import { turningPoints } from './numberline';
import { randomNumbers } from './random';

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

/** Boxed once: the same sides are worked out at hundreds of points. */
const boxes = new WeakMap<object, Expr>();
function boxed(json: Json): Expr {
  if (!json || typeof json !== 'object') return ce.box(json as never);
  let e = boxes.get(json);
  if (!e) boxes.set(json, (e = ce.box(json as never)));
  return e;
}

/** The value of a side, with the size its rounding error is relative to. */
function value(json: Json, pt: Record<string, number>): [number, number] {
  const e = boxed(json);
  const s = sizedAt(e, pt);
  if (s) return [s[0], s[1]];
  const v = num(e, pt);
  return [v, Math.max(1, Math.abs(v))];
}

/**
 * Is the relation true at the point? undefined when a side is not a real number there.
 * Sides that differ by no more than their rounding count as equal, so a boundary point gives the
 * same answer however it was computed.
 */
export function truthAt(json: Json, pt: Record<string, number>): boolean | undefined {
  if (!Array.isArray(json)) return undefined;
  const [op, ...args] = json as [string, ...Json[]];
  const cmp = ([a, sa]: [number, number], [b, sb]: [number, number]): -1 | 0 | 1 | undefined => {
    if (!Number.isFinite(a) || !Number.isFinite(b)) return undefined;
    const d = a - b;
    if (Math.abs(d) <= TOL * (sa + sb)) return 0;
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

/** The differences whose sign decides an inequality: left - right of every comparison in it. */
function differences(json: Json): Expr[] {
  const out: Expr[] = [];
  const minus = (a: Json, b: Json) => out.push(ce.box(['Subtract', a, b] as never));
  const walk = (j: Json) => {
    if (!isCall(j)) return;
    const [op, ...args] = j;
    if (op === 'Element' && isCall(args[1], 'Interval')) {
      for (const end of args[1].slice(1)) {
        const at = isCall(end, 'Open') ? end[1] : end;
        if (!(typeof at === 'string' && at.endsWith('Infinity')) && !isCall(at, 'Negate')) minus(args[0], at);
        else if (isCall(at, 'Negate') && !(typeof at[1] === 'string' && at[1].endsWith('Infinity'))) minus(args[0], at);
      }
    } else if (['And', 'Or', 'Not'].includes(op)) args.forEach(walk);
    else for (let i = 0; i + 1 < args.length; i++) minus(args[i], args[i + 1]);
  };
  walk(json);
  return out;
}

/** The numbers written with decimals ("x > 0.33", "x = 2.41 \cdot 10^{-5}"), each with half a unit in its last decimal. */
export function roundedNumbers(json: Json): [number, number][] {
  const out: [number, number][] = [];
  const walk = (j: Json) => {
    const n = typeof j === 'number' ? j : isCall(j) ? null : Number((j as { num?: unknown } | null)?.num ?? NaN);
    const d = n === null ? null : /^-?\d+\.(\d+)(?:e([-+]\d+))?$/.exec(String(n));
    if (n !== null && d) out.push([n, 0.5 * 10 ** (Number(d[2] ?? 0) - d[1].length)]);
    if (Array.isArray(j)) j.slice(1).forEach(walk);
  };
  walk(json);
  return out;
}

/** Points to test: simple numbers first (they make readable examples and hit boundaries), then random ones. */
function testPoints(vars: string[]): Record<string, number>[] {
  const nice = [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 0.5, -0.5, 1.5, -1.5, 2.5, -2.5, 6, -6, 8, -8, 10, -10, 0.25, -0.25];
  const rand = randomNumbers(4242);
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

/** The points where the two inequalities can differ: their turning points and one between each two. */
function decidingPoints(a: Json, b: Json, vars: string[]): Record<string, number>[] {
  const fs = [...differences(a), ...differences(b)];
  if (!fs.every(hasFastNumbers)) return [];
  const rand = randomNumbers(777);
  const out: Record<string, number>[] = [];
  // with several letters: along each of them, with the others fixed at a few values
  const lines = vars.length === 1 ? 1 : 3;
  for (const v of vars) {
    for (let k = 0; k < lines; k++) {
      const rest = Object.fromEntries(vars.filter((u) => u !== v).map((u) => [u, Math.round(-5 + 10 * rand()) + 0.5]));
      const turns = [...new Set(fs.filter((f) => mentions(f.json, v)).flatMap((f) => turningPoints(f, v, rest)))].sort((p, q) => p - q);
      // two sides worked out differently give the same point twice, a hair apart
      const own = turns.filter((x, i) => i === 0 || Math.abs(x - turns[i - 1]) > 1e-9 * Math.max(Math.abs(x), Math.abs(turns[i - 1])));
      if (!own.length) continue;
      const between = own.slice(1).map((x, i) => middle(own[i], x));
      const first = own[0];
      const last = own[own.length - 1];
      for (const x of [first - 1 - Math.abs(first), ...between, ...own, last + 1 + Math.abs(last)]) out.push({ ...rest, [v]: x });
    }
  }
  return out;
}

/** A point between two others, the simplest one that is clearly inside. */
function middle(a: number, b: number): number {
  const w = b - a;
  for (const step of [100, 10, 5, 1, 0.5, 0.1]) {
    const x = Math.round((a + b) / 2 / step) * step;
    if (x > a + w / 5 && x < b - w / 5) return x;
  }
  return (a + b) / 2;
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
  const [ja, jb] = [a.json, b.json];
  const rounded = [...roundedNumbers(ja), ...roundedNumbers(jb)];
  for (const pt of [...testPoints(vars), ...decidingPoints(ja, jb, vars)]) {
    const ta = truthAt(ja, pt);
    const tb = truthAt(jb, pt);
    if (ta === undefined || tb === undefined) continue;
    used++;
    if (ta === tb) continue;
    // between 1/3 and "0.33": the limit was rounded
    if (vars.length === 1 && rounded.some(([n, half]) => Math.abs(pt[vars[0]] - n) <= half * (1 + 1e-9))) continue;
    return { same: false, point: vars.map((v) => `${tex(ce.box(v))} = ${fmt(pt[v])}`).join(',\\ '), holdsBefore: ta };
  }
  return used >= 8 ? { same: true } : { same: null };
}

/** The relation signs in LaTeX, and each one turned. */
const SIGN = /\\(?:leqslant|geqslant|leq?|geq?|lt|gt)(?![a-zA-Z])|<|>/g;
const TURNED: Record<string, string> = {
  '<': '>', '>': '<', '\\lt': '\\gt', '\\gt': '\\lt',
  '\\le': '\\ge', '\\leq': '\\ge', '\\leqslant': '\\ge', '\\ge': '\\le', '\\geq': '\\le', '\\geqslant': '\\le',
};

/** "x < -3" with the sign turned ("x > -3"), if the line has exactly one relation sign; otherwise null. */
export function turned(latex: string): string | null {
  return latex.match(SIGN)?.length === 1 ? latex.replace(SIGN, (s) => TURNED[s]) : null;
}

// ---------- systems of equations ----------

/** An equation as "left - right", which is 0 when it holds. */
export type Equation = { f: Expr; latex: string };

/**
 * Coefficients of a linear expression in the variables, plus the constant; null if it is not
 * linear. Read from the expression itself, so a term such as x^2 cannot hide behind a large
 * constant, and nothing is rounded: x^2 + y^2 - 10^{12} is not linear, whatever its values say.
 */
function linear(f: Expr, vars: string[]): number[] | null {
  const n = vars.length;
  const read = (j: Json): number[] | null => {
    const at = typeof j === 'string' ? vars.indexOf(j) : -1;
    if (at >= 0) return [...vars, ''].map((_, i) => (i === at ? 1 : 0));
    if (!vars.some((v) => mentions(j, v))) {
      const c = num(boxed(j));
      return Number.isFinite(c) ? [...vars.map(() => 0), c] : null;
    }
    if (!isCall(j)) return null;
    const [op, ...args] = j;
    const parts = args.map(read);
    if (parts.some((p) => !p)) return null;
    const ps = parts as number[][];
    const times = (p: number[], k: number) => p.map((x) => x * k);
    const plain = (p: number[]) => p.slice(0, n).every((x) => x === 0);
    switch (op) {
      case 'Add':
        return ps.reduce((s, p) => s.map((x, i) => x + p[i]));
      case 'Subtract':
        return ps.length === 2 ? ps[0].map((x, i) => x - ps[1][i]) : null;
      case 'Negate':
        return times(ps[0], -1);
      case 'Multiply': {
        const own = ps.filter((p) => !plain(p));
        const k = ps.filter(plain).reduce((s, p) => s * p[n], 1);
        return own.length > 1 ? null : times(own[0] ?? [...vars.map(() => 0), 1], k);
      }
      case 'Divide':
        return ps.length === 2 && plain(ps[1]) && ps[1][n] !== 0 ? times(ps[0], 1 / ps[1][n]) : null;
    }
    return null;
  };
  // as written first; "(x+1)^2 - x^2 = 3" is linear once it is multiplied out
  return read(f.json) ?? (findCall(f.json, (c) => c[0] === 'Power' || c[0] === 'Multiply') ? read(ce.box(['Expand', f.json]).evaluate().json) : null);
}

/**
 * Rank of a matrix (rows), by Gaussian elimination. Columns and then rows are scaled to size 1
 * first (that does not change the rank), so one tolerance fits numbers of any size.
 */
function rank(rows: number[][]): number {
  const cols = rows[0]?.length ?? 0;
  const top = (xs: number[]) => Math.max(...xs.map(Math.abs)) || 1;
  const width = Array.from({ length: cols }, (_, c) => top(rows.map((r) => r[c])));
  const m = rows.map((r) => {
    const s = r.map((x, c) => x / width[c]);
    const k = top(s);
    return s.map((x) => x / k);
  });
  let r = 0;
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
  if (!row || row[0] === 0) return null;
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
      failing = system.find((e) => zeroAt(e.f, pt) === false)?.latex;
    }
    return { ok: false, solution, failing };
  }
  // Not linear: a full solution can still be put in.
  const values = step.map((e) => assignment(e, vars));
  if (values.every((v) => v) && new Set(values.map((v) => v![0])).size === vars.length && step.length === vars.length) {
    const pt = Object.fromEntries(values as [string, number][]);
    const fits = system.map((e) => zeroAt(e.f, pt));
    if (fits.includes(null)) return { ok: null };
    const failing = system.find((_, i) => !fits[i]);
    return failing ? { ok: false, failing: failing.latex } : { ok: true, solves: true };
  }
  return { ok: null };
}

/** "x + y = 5" from left and right sides. */
export function equation(left: Expr, right: Expr): Equation {
  return { f: ce.box(['Subtract', left.json, right.json]), latex: `${tex(left)} = ${tex(right)}` };
}
