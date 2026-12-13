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

// Fixed rules that turn a failed check into a concrete reason: a sign error, a dropped term,
// a wrong antiderivative, limits that were not changed in a substitution ... No AI here.

import {
  allVars,
  branches,
  ce,
  hasPM,
  numAt,
  constantRatio,
  opsOf,
  symbolOf,
  symbolsOf,
  fmt,
  identical,
  num,
  onePoint,
  sym,
  tex,
  type Expr,
  type SubstitutionMap,
} from './engine';
import type { Diagnosis } from './types';
import type { Segment } from './parse';

/** The terms of a sum, as the user wrote them where possible, each with its sign. */
export function userTerms(seg: { expr: Expr; written: Expr | null }): Expr[] {
  const src = seg.written;
  if (!src) return seg.expr.operator === 'Add' ? [...opsOf(seg.expr)] : [seg.expr];
  const out: Expr[] = [];
  const walk = (e: Expr, sign: 1 | -1) => {
    const op = e.operator;
    const ops = opsOf(e);
    if (op === 'Add') {
      ops.forEach((t) => walk(t, sign));
    } else if (op === 'Subtract' && ops.length === 2) {
      walk(ops[0], sign);
      walk(ops[1], sign === 1 ? -1 : 1);
    } else if (op === 'Negate' && ops.length === 1) {
      walk(ops[0], sign === 1 ? -1 : 1);
    } else {
      const t = ce.box(e.json).canonical;
      out.push(sign === 1 ? t : ce.box(['Negate', t.json]).evaluate());
    }
  };
  try {
    walk(src, 1);
  } catch {
    return [seg.expr];
  }
  return out.length ? out : [seg.expr];
}

function neg(t: Expr): Expr {
  return t.neg().simplify();
}

/** Rows of a matrix or vector value (null for a scalar). */
function rowsOf(e: Expr): Expr[][] | null {
  if (e.operator !== 'List' && e.operator !== 'Matrix') return null;
  const rows = opsOf(e);
  if (rows.every((r) => r.operator === 'List')) return rows.map((r) => [...opsOf(r)]);
  return rows.map((r) => [r]);
}

function matrixDiagnosis(a: Expr, b: Expr): Diagnosis | null {
  const ra = rowsOf(a.evaluate());
  const rb = rowsOf(b.evaluate());
  if (!ra || !rb) return null;
  if (ra.length !== rb.length || ra.some((r, i) => r.length !== rb[i].length)) {
    return { kind: 'matrix-shape', expected: `${ra.length}\times${ra[0]?.length ?? 0}`, got: `${rb.length}\times${rb[0]?.length ?? 0}` };
  }
  for (let i = 0; i < ra.length; i++) {
    for (let j = 0; j < ra[i].length; j++) {
      if (identical(ra[i][j], rb[i][j]) === false) {
        return { kind: 'matrix-entry', row: i + 1, column: j + 1, expected: exactOr(ra[i][j], num(ra[i][j])), got: exactOr(rb[i][j], num(rb[i][j])) };
      }
    }
  }
  return null;
}

function short(e: Expr): string {
  const t = tex(e.simplify());
  // a number the Compute Engine could only work out as a decimal (next to an integral it could
  // not do exactly): four decimals are enough to compare with, twenty are noise
  if (/\d\.\d{5,}|\d\.\d{3}\\,\d/.test(t) && !symbolsOf(e).length) {
    const v = num(e);
    if (Number.isFinite(v)) return fmt(v);
  }
  return t;
}

/** The general rules for "these two expressions should be equal but are not". */
export function diagnose(prev: Segment, next: Segment, A: Expr, B: Expr, subs: SubstitutionMap): Diagnosis {
  const a = sym(A, subs);
  const b = sym(B, subs);
  const diff = ce.box(['Subtract', a.json, b.json]);
  const vars = allVars(a, b);
  const nextTerms = userTerms(next);
  const prevTerms = userTerms(prev);
  const matrix = matrixDiagnosis(a, b);
  if (matrix) return matrix;
  // 1) one term in `next` has the wrong sign: A - B == -2t
  if (nextTerms.length > 1) for (const t of nextTerms) {
    if (identical(diff, ce.box(['Multiply', -2, t.json]), { subs })) {
      return { kind: 'sign', term: tex(t), expected: short(neg(t)) };
    }
  }
  // 2) a term of `prev` was dropped
  if (prevTerms.length > 1) {
    for (const t of prevTerms) if (identical(diff, t, { subs })) return { kind: 'dropped-term', term: tex(t) };
  }
  if (!vars.length) {
    const va = num(a);
    const vb = num(b);
    return { kind: 'arithmetic', expected: exactOr(a, va), got: exactOr(b, vb) };
  }
  // 3) exactly one term of `next` is wrong
  if (nextTerms.length > 1) {
    for (const t of nextTerms) {
      const rest = ce.box(['Subtract', b.json, t.json]);
      const should = ce.box(['Subtract', a.json, rest.json]).simplify();
      if (constantRatio(should, t, subs) !== null) return { kind: 'wrong-term', term: tex(t), expected: tex(should) };
    }
  }
  // 4) off by a constant, or by a factor
  if (identical(a, b, { upToConstant: true, subs })) {
    const p = onePoint(vars);
    const c = num(a, p) - num(b, p);
    return { kind: 'off-by-constant', amount: fmt(Math.abs(c)), direction: c > 0 ? 'too-small' : 'too-large' };
  }
  const r = constantRatio(a, b, subs);
  if (r !== null) {
    if (Math.abs(r + 1) < 1e-9) return { kind: 'whole-sign' };
    return { kind: 'wrong-factor', factor: fmt(r) };
  }
  // 5) a missing factor (for example the inner derivative in the chain rule)
  const q = ce.box(['Divide', a.json, b.json]).simplify();
  if (tex(q).length < 14 && allVars(q).length) return { kind: 'missing-factor', factor: tex(q), expected: short(a) };
  return { kind: 'not-equal', expected: short(a) };
}

function exactOr(e: Expr, v: number): string {
  const f = fmt(v);
  if (!/[.?]|sqrt/.test(f)) return f;
  const l = tex(e.simplify());
  return l.length <= 24 ? l : f;
}

function derivative(F: Expr, v: string): Expr {
  return ce.box(['D', F.json, v]).evaluate();
}

/**
 * Is F an antiderivative of f? If not, name the term of F that is wrong and its correct form.
 * Returns null when F is right.
 */
export function antiderivativeDiagnosis(f: Expr, F: Expr, v: string, subs: SubstitutionMap, written?: Expr | null): Diagnosis | null {
  const dF = derivative(F, v);
  if (identical(dF, f, { subs }) !== false) return null;
  const terms = userTerms({ expr: F, written: written ?? null });
  // Every term that could be the wrong one, with what it should be instead. The simplest fix wins:
  // in ln|x| + 2x the term 2x should not be there, rather than ln|x| should be ln|x| - 2x.
  const fixes: { term: string; expected: string }[] = [];
  for (const T of terms) {
    const rest = ce.box(['Subtract', F.json, T.json]);
    const needed = ce.box(['Subtract', f.json, derivative(rest, v).json]).simplify();
    if (identical(derivative(T, v), needed, { subs }) !== false) continue;
    if (identical(needed, ce.box(0), { subs }) === true) {
      fixes.push({ term: tex(T), expected: '0' });
      continue;
    }
    const G = ce.box(['Integrate', needed.json, v]).evaluate();
    if (G.operator === 'Integrate' || !G.isValid) continue;
    fixes.push({ term: tex(T), expected: tex(G.simplify()) });
  }
  const best = fixes.sort((a, b) => a.expected.length - b.expected.length)[0];
  if (best) return { kind: 'antiderivative', derivative: short(dF), integrand: tex(f), ...best };
  return { kind: 'antiderivative', derivative: short(dF), integrand: tex(f) };
}

function sameValue(a: Expr, b: Expr, subs: SubstitutionMap): boolean {
  return identical(a, b, { subs }) === true;
}

/**
 * A definite integral after a substitution t = g(x): check the differential, the limits and the integrand.
 */
export function substitutionDiagnosis(prev: Segment, next: Segment, subs: SubstitutionMap): Diagnosis[] {
  const I1 = prev.integral;
  const I2 = next.integral;
  if (!I1 || !I2 || !I1.lower || !I1.upper || !I2.lower || !I2.upper) return [];
  const x = I1.variable;
  const t = Object.keys(subs).find((k) => k !== x && (I2.variable === k || allVars(I2.integrand).includes(k)));
  if (!t) return [];
  const g = subs[t];
  if (!allVars(g).includes(x)) return [];
  const out: Diagnosis[] = [];
  if (I2.variable !== t) out.push({ kind: 'substitution-differential', variable: t, oldVariable: x });
  const ga = g.subs({ [x]: I1.lower }).evaluate();
  const gb = g.subs({ [x]: I1.upper }).evaluate();
  if (!sameValue(ga, I2.lower, {}) || !sameValue(gb, I2.upper, {})) {
    out.push({
      kind: 'substitution-limits',
      variable: t,
      expected: [short(ga), short(gb)],
      got: [tex(I2.lower), tex(I2.upper)],
    });
  }
  // integrand: h(t) dt should equal f(x) dx, that is h(g(x)) g'(x) = f(x)
  const back = ce.box(['Multiply', I2.integrand.subs({ [t]: g }).json, derivative(g, x).json]).simplify();
  if (identical(back, I1.integrand) === false) {
    out.push({ kind: 'substitution-integrand', variable: t, backSubstituted: tex(back), expected: tex(I1.integrand) });
  }
  return out;
}

/** The variable a bracket evaluation runs over. */
export function bracketVariable(F: Expr, preferred?: string): string | undefined {
  const vars = allVars(F);
  if (vars.length === 1) return vars[0];
  if (preferred && vars.includes(preferred)) return preferred;
  return ['x', 't', 'u', 's', 'y', 'z', 'v', 'r', 'theta'].find((v) => vars.includes(v));
}

// ---------- equations ----------

/** Symbolic solutions of f = 0 for v (empty if the solver gives none). */
function solveFor(f: Expr, v: string): Expr[] {
  try {
    return (ce.box(['Equal', f.json, 0]).solve(v) as Expr[] | null) ?? [];
  } catch {
    return [];
  }
}

export function solutions(f: Expr, v: string): number[] | null {
  try {
    const sols = ce.box(['Equal', f.json, 0]).solve(v);
    if (!sols) return null;
    return (sols as Expr[])
      .map((s) => num(s))
      .filter(Number.isFinite)
      .sort((p, q) => p - q);
  } catch {
    return null;
  }
}
/** Solutions of f = 0 as complex numbers [re, im], sorted (null if the solver fails). */
function complexSolutions(f: Expr, v: string): [number, number][] | null {
  try {
    const sols = ce.box(['Equal', f.json, 0]).solve(v) as Expr[] | null;
    if (!sols) return null;
    return sols
      .map((s) => numAt(s, {}, true) as [number, number])
      .filter((z) => z.length === 2 && z.every(Number.isFinite))
      .sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  } catch {
    return null;
  }
}
const near = (p: [number, number], q: [number, number]) => Math.abs(p[0] - q[0]) < 1e-7 && Math.abs(p[1] - q[1]) < 1e-7;
const cUniq = (a: [number, number][]) => a.filter((z, k) => a.findIndex((w) => near(w, z)) === k);
const cSubset = (a: [number, number][], b: [number, number][]) => a.every((z) => b.some((w) => near(z, w)));
/** "1+2i" */
function cFmt([re, im]: [number, number]): string {
  if (Math.abs(im) < 1e-9) return fmt(re);
  const i = Math.abs(Math.abs(im) - 1) < 1e-9 ? 'i' : `${fmt(Math.abs(im))}i`;
  if (Math.abs(re) < 1e-9) return im < 0 ? `-${i}` : i;
  return `${fmt(re)} ${im < 0 ? '-' : '+'} ${i}`;
}
const hasImaginary = (fs: Expr[]) => /ImaginaryUnit|"Complex"|\["Sqrt",-/.test(JSON.stringify(fs.map((f) => f.json)));

const uniq = (a: number[]) => a.filter((x, i) => i === 0 || Math.abs(x - a[i - 1]) > 1e-7);
const sameSet = (a: number[], b: number[]) => {
  const p = uniq(a);
  const q = uniq(b);
  return p.length === q.length && p.every((x, i) => Math.abs(x - q[i]) < 1e-7);
};
const subset = (a: number[], b: number[]) => a.every((x) => b.some((y) => Math.abs(x - y) < 1e-7));

export type Relation = { ok: true | false | 'warn' | null; diagnosis?: Diagnosis; note?: string };

/** How the equation f2 = 0 (or a disjunction of them) relates to the previous equation f1 = 0. */
export function equationRelation(f1s: Expr | Expr[], f2: Expr | Expr[], lhs2?: Expr, rhs2?: Expr): Relation {
  // "x = 1 \pm 2" is two equations: one for each sign
  const list = (f: Expr | Expr[]) => ([] as Expr[]).concat(f);
  if (list(f1s).some(hasPM) || list(f2).some(hasPM)) {
    return equationRelation(list(f1s).flatMap(branches), list(f2).flatMap(branches));
  }
  const f1 = Array.isArray(f1s) ? f1s[0] : f1s;
  const single = !Array.isArray(f1s) || f1s.length === 1;
  if (single && !Array.isArray(f2) && constantRatio(f1, f2) !== null) return { ok: true, note: 'Same equation, rearranged.' };
  const vars = allVars(...([] as Expr[]).concat(f1s), ...([] as Expr[]).concat(f2));
  // "v = expr" with several unknowns: does expr satisfy the previous equation?
  const lhsSymbol = lhs2 ? symbolOf(lhs2) : undefined;
  if (single && vars.length > 1 && lhsSymbol && rhs2 && !Array.isArray(f2)) {
    const v = lhsSymbol;
    if (!allVars(f1).includes(v)) return { ok: true, note: `Definition of $${v}$.` };
    if (!allVars(sym(rhs2)).length && allVars(f1).some((u) => u !== v)) return { ok: true, note: `Given: $${v} = ${tex(rhs2)}$.` };
    const sub = f1.subs({ [v]: rhs2 });
    const satisfies = identical(sub, ce.box(0));
    if (satisfies === true) return { ok: true, note: `$${v} = ${tex(rhs2)}$ satisfies the previous equation.` };
    if (satisfies === null) return { ok: null, diagnosis: { kind: 'undecided', reason: 'cannot-evaluate' } };
    const sols = solveFor(f1, v);
    const good = sols.find((sx) => constantRatio(sx, rhs2) !== null) ?? (sols.length === 1 ? sols[0] : undefined);
    if (good) {
      const s1: Segment = { latex: '', expr: good, value: good, written: null, brackets: [], onlyBracket: false, hadC: false, readable: true };
      const s2: Segment = { ...s1, expr: rhs2, value: rhs2 };
      return {
        ok: false,
        diagnosis: { kind: 'wrong-solve', variable: v, expected: tex(good.simplify()), got: tex(rhs2), detail: diagnose(s1, s2, good, rhs2, {}) },
      };
    }
    if (!sols.length) return { ok: false, diagnosis: { kind: 'wrong-solve', variable: v, got: tex(rhs2) } };
    return { ok: false, diagnosis: { kind: 'wrong-solve', variable: v, expected: sols.map((x) => tex(x.simplify())).join(' \\text{ or } '), got: tex(rhs2) } };
  }
  if (vars.length > 1 && single && !Array.isArray(f2)) {
    // several unknowns: solve the new equation for one of them and put that into the old one
    for (const v of vars) {
      const sols2 = solveFor(f2, v);
      if (!sols2.length || !allVars(f1).includes(v)) continue;
      const sols1 = solveFor(f1, v);
      // The step is accepted when the two equations share a solution branch. Squaring, or
      // taking the positive root, changes the branches but is a normal step with several unknowns.
      const back = sols2.map((sx) => identical(f1.subs({ [v]: sx }), ce.box(0)));
      const forward = sols1.map((sx) => identical(f2.subs({ [v]: sx }), ce.box(0)));
      if ([...back, ...forward].some((r) => r === null)) continue;
      if ([...back, ...forward].some((r) => r === true)) return { ok: true, note: 'Follows from the previous equation.' };
      return { ok: false, diagnosis: { kind: 'does-not-follow' } };
    }
  }
  if (vars.length !== 1) return { ok: null, diagnosis: { kind: 'undecided', reason: 'several-unknowns' } };
  const v = vars[0];
  const s1 = Array.isArray(f1s)
    ? f1s.flatMap((f) => solutions(f, v) ?? []).sort((p, q) => p - q)
    : solutions(f1, v);
  const s2 = Array.isArray(f2)
    ? f2.flatMap((f) => solutions(f, v) ?? []).sort((p, q) => p - q)
    : solutions(f2, v);
  const all1 = list(f1s);
  const all2 = list(f2);
  if (hasImaginary([...all1, ...all2]) || (s1 && s2 && !s1.length && !s2.length)) {
    const c1 = cUniq(all1.flatMap((f) => complexSolutions(f, v) ?? []));
    const c2 = cUniq(all2.flatMap((f) => complexSolutions(f, v) ?? []));
    if (c1.length || c2.length) {
      const show = (a: [number, number][]) => a.map(cFmt);
      if (c1.length === c2.length && cSubset(c1, c2)) return { ok: true, note: `Same solutions: $${v} = ${show(c1).join(', ')}$.` };
      if (c2.length && cSubset(c2, c1)) return { ok: 'warn', diagnosis: { kind: 'lost-solutions', before: show(c1), after: show(c2) } };
      if (c1.length && cSubset(c1, c2)) return { ok: 'warn', diagnosis: { kind: 'extra-solutions', extra: show(c2.filter((z) => !c1.some((w) => near(z, w)))) } };
      return { ok: false, diagnosis: { kind: 'not-equivalent', variable: v, before: show(c1), after: show(c2) } };
    }
  }
  if (!s1 || !s2 || (!s1.length && !s2.length)) return { ok: null, diagnosis: { kind: 'undecided', reason: 'solver-failed' } };
  if (sameSet(s1, s2)) return { ok: true, note: `Same solutions: $${v} = ${uniq(s1).map(fmt).join(', ')}$.` };
  if (subset(s2, s1)) return { ok: 'warn', diagnosis: { kind: 'lost-solutions', before: s1.map(fmt), after: s2.map(fmt) } };
  if (subset(s1, s2)) {
    return { ok: 'warn', diagnosis: { kind: 'extra-solutions', extra: s2.filter((x) => !s1.some((y) => Math.abs(x - y) < 1e-7)).map(fmt) } };
  }
  return { ok: false, diagnosis: { kind: 'not-equivalent', variable: v, before: s1.map(fmt), after: s2.map(fmt) } };
}
