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

// The numeric core: randomized identity testing on top of the Compute Engine CAS.
// Two expressions are "identical" when they agree at several random points. The points
// come from a fixed seed, so every run gives the same answer.

import { ComputeEngine, isFunction, isSymbol } from '@cortex-js/compute-engine';
import type { Expression, ExpressionInput } from '@cortex-js/compute-engine';
import { fastComplexFunction, fastFunction } from './fastnum';
import { dimsOf, dimsText, hasUnits, SI_ONES, UNIT_SYMBOLS, UNIT_VALUES, unitsForDisplay } from './units';

export type Expr = Expression;
export const ce = new ComputeEngine();

/** The arguments of a function expression (empty for numbers and symbols). */
export function opsOf(e: Expr): readonly Expr[] {
  return isFunction(e) ? e.ops : [];
}

export function symbolOf(e: Expr): string | undefined {
  return isSymbol(e) ? e.symbol : undefined;
}

const TOL = 1e-7;
const SAMPLES = 7;
const SEED = 12345;
/** Symbols that are constants, not unknowns. */
/**
 * "±" is read as this sign symbol, +1 or -1 (the same sign everywhere on a line; "∓" is minus it).
 * It is not an unknown: comparisons are made once for each sign.
 */
export const PM = 'pmsign';
const CONSTANTS = new Set(['e', 'i', 'Pi', 'ExponentialE', 'ImaginaryUnit', PM, ...UNIT_SYMBOLS]);

export const hasPM = (e: Expr): boolean => JSON.stringify(e.json).includes(`"${PM}"`);
/** The two branches of an expression with "±": the + sign and the − sign. */
export const branches = (e: Expr): Expr[] => (hasPM(e) ? [e.subs({ [PM]: 1 }), e.subs({ [PM]: -1 })] : [e]);

/** "a \\pm b" → "a + s·b", with s the sign symbol. */
export function pmAsSign(latex: string): string {
  return latex.replace(/\\(pm|mp)(?![a-zA-Z])/g, (_, w: string) => `${w === 'pm' ? '+' : '-'}\\mathrm{${PM}}\\cdot `);
}

/** Substitutions in force (for example t := x^2 + 1), applied after symbolic evaluation. */
export type SubstitutionMap = Record<string, Expr>;

export function symbolsOf(e: Expr): string[] {
  return ([...(e.unknowns ?? [])] as string[]).filter((v) => !CONSTANTS.has(v));
}

export function allVars(...es: Expr[]): string[] {
  return [...new Set(es.flatMap(symbolsOf))].sort();
}

/** A fresh linear congruential generator for each call, so results never depend on call order. */
function samplePoints(vars: string[], n: number, sign: 1 | -1, range: [number, number]): Record<string, number>[] {
  let state = SEED;
  const rand = () => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state / 2147483648;
  };
  const [lo, hi] = range;
  return Array.from({ length: n }, () =>
    Object.fromEntries(vars.map((v) => [v, sign * (lo + (hi - lo) * rand())])),
  );
}

/** Evaluate symbolically (D, Integrate, Limit, Det ...), then apply the substitutions in force. */
/** Gauss–Legendre nodes and weights on [-1, 1], five points. It never evaluates at the ends. */
const GL5: [number, number][] = [
  [0, 0.5688888888888889],
  [-0.5384693101056831, 0.4786286704993665],
  [0.5384693101056831, 0.4786286704993665],
  [-0.906179845938664, 0.2369268850561891],
  [0.906179845938664, 0.2369268850561891],
];

/** ∫_a^b f by composite Gauss–Legendre with n pieces, as [re, im]; NaN if f is not finite somewhere. */
function quad(f: Expr, v: string, a: number, b: number, n: number): [number, number] {
  const h = (b - a) / n;
  let re = 0;
  let im = 0;
  for (let k = 0; k < n; k++) {
    const mid = a + (k + 0.5) * h;
    for (const [t, w] of GL5) {
      const z = numAt(f, { [v]: mid + (t * h) / 2 }, true);
      if (z.length !== 2 || !z.every(Number.isFinite)) return [NaN, NaN];
      re += (w * h * z[0]) / 2;
      im += (w * h * z[1]) / 2;
    }
  }
  return [re, im];
}

const checkedIntegrals = new Map<string, unknown>();

/**
 * While on, a definite integral with number limits and no other letters is worked out by numbers
 * only (two step sizes that agree), never by the Compute Engine's symbolic integration, which
 * takes 50–100 ms an integral. For screening candidate corrections (stepfix.ts): each changes one
 * term, so each has integrals never seen before. A candidate that passes is checked again the
 * usual way, so nothing decided changes.
 */
export const quickIntegrals = { on: false };

/**
 * Tanh-sinh quadrature on [a, b] with step h: the points crowd towards the ends and never reach
 * them, so an integrand like \sqrt{x^2-1} on [1, 3] (a root at an end) converges fast, where
 * Gauss–Legendre needs far more points.
 */
function tanhSinh(f: Expr, v: string, a: number, b: number, h: number): [number, number] {
  const c = (a + b) / 2;
  const d = (b - a) / 2;
  let re = 0;
  let im = 0;
  for (let k = -Math.ceil(3.2 / h); k <= Math.ceil(3.2 / h); k++) {
    const t = k * h;
    const u = (Math.PI / 2) * Math.sinh(t);
    const x = Math.tanh(u);
    const w = ((Math.PI / 2) * Math.cosh(t)) / Math.cosh(u) ** 2;
    if (w < 1e-300 || Math.abs(x) >= 1) continue;
    const z = numAt(f, { [v]: c + d * x }, true);
    if (z.length !== 2 || !z.every(Number.isFinite)) return [NaN, NaN];
    re += w * z[0];
    im += w * z[1];
  }
  return [re * d * h, im * d * h];
}
const quickValues = new Map<string, unknown>();
function quickValue(k: unknown[], key: string): unknown {
  if (quickValues.has(key)) return quickValues.get(key);
  let out: unknown = null;
  try {
    const fn = k[1] as unknown[];
    const lim = k[2] as unknown[];
    const v = fn[2] as string;
    const body = Array.isArray(fn[1]) && fn[1][0] === 'Block' && fn[1].length === 2 ? fn[1][1] : fn[1];
    const f = ce.box(body as Parameters<typeof ce.box>[0]);
    const a = num(ce.box(lim[2] as Parameters<typeof ce.box>[0]));
    const b = num(ce.box(lim[3] as Parameters<typeof ce.box>[0]));
    if (Number.isFinite(a) && Number.isFinite(b) && symbolsOf(f).every((u) => u === v)) {
      const coarse = quad(f, v, a, b, 24);
      const fine = quad(f, v, a, b, 48);
      const scale = 1 + Math.abs(fine[0]) + Math.abs(fine[1]);
      const stable = fine.every(Number.isFinite) && Math.abs(coarse[0] - fine[0]) + Math.abs(coarse[1] - fine[1]) < 1e-9 * scale;
      let best: [number, number] | null = stable ? fine : null;
      if (!best) {
        // an end where the integrand has a root or another kink: tanh-sinh, two step sizes
        const half = tanhSinh(f, v, a, b, 1 / 16);
        const quarter = tanhSinh(f, v, a, b, 1 / 32);
        const sc = 1 + Math.abs(quarter[0]) + Math.abs(quarter[1]);
        if (quarter.every(Number.isFinite) && Math.abs(half[0] - quarter[0]) + Math.abs(half[1] - quarter[1]) < 1e-10 * sc) best = quarter;
      }
      if (best) out = Math.abs(best[1]) < 1e-12 * (1 + Math.abs(best[0]) + Math.abs(best[1])) ? best[0] : ['Complex', best[0], best[1]];
    }
  } catch {
    out = null;
  }
  quickValues.set(key, out);
  return out;
}

// The Compute Engine's symbolic value of one integral (its MathJSON as the key). Working out an
// integral can take tens of milliseconds, and each one was worked out three times per check.
const integralValues = new Map<string, unknown>();
function integralValue(key: string, k: unknown): unknown {
  if (!integralValues.has(key)) integralValues.set(key, ce.box(k as Parameters<typeof ce.box>[0]).evaluate().json);
  return integralValues.get(key);
}

/**
 * Compute Engine's symbolic integration can be wrong (with i in the integrand it gave 0 for
 * ∫_0^π sin²x written with e^{ix}). A definite integral with number limits and no other letters is
 * also worked out by numbers; when the two differ and the numbers are stable (two step sizes
 * agree), the numbers are used.
 */
function withCheckedIntegrals(e: Expr): Expr {
  let changed = false;
  const fix = (j: unknown): unknown => {
    if (!Array.isArray(j)) return j;
    const k = j.map(fix);
    if (k[0] !== 'Integrate' || !Array.isArray(k[1]) || k[1][0] !== 'Function' || typeof k[1][2] !== 'string') return k;
    const lim = k[2];
    if (!Array.isArray(lim) || lim[0] !== 'Limits' || lim[1] !== k[1][2] || lim.length !== 4) return k;
    const key = JSON.stringify(k);
    if (quickIntegrals.on) {
      const q = quickValue(k, key);
      if (q !== null) {
        changed = true;
        return q;
      }
    }
    if (checkedIntegrals.has(key)) {
      const c = checkedIntegrals.get(key);
      if (c !== k) changed = true;
      return c ?? k;
    }
    let out: unknown = k;
    try {
      const v = k[1][2] as string;
      const body = Array.isArray(k[1][1]) && k[1][1][0] === 'Block' && k[1][1].length === 2 ? k[1][1][1] : k[1][1];
      const f = ce.box(body as Parameters<typeof ce.box>[0]);
      const a = num(ce.box(lim[2] as Parameters<typeof ce.box>[0]));
      const b = num(ce.box(lim[3] as Parameters<typeof ce.box>[0]));
      if (Number.isFinite(a) && Number.isFinite(b) && symbolsOf(f).every((u) => u === v)) {
        const coarse = quad(f, v, a, b, 24);
        const fine = quad(f, v, a, b, 48);
        const scale = 1 + Math.abs(fine[0]) + Math.abs(fine[1]);
        const stable = fine.every(Number.isFinite) && Math.abs(coarse[0] - fine[0]) + Math.abs(coarse[1] - fine[1]) < 1e-9 * scale;
        if (stable) {
          const value = integralValue(key, k);
          const s = numAt(ce.box(value as Parameters<typeof ce.box>[0]), {}, true);
          const agree = s.length === 2 && Math.abs(s[0] - fine[0]) + Math.abs(s[1] - fine[1]) < 1e-7 * scale;
          // agreeing: the Compute Engine's value, so it is not worked out again below
          out = agree ? value : Math.abs(fine[1]) < 1e-12 * scale ? fine[0] : ['Complex', fine[0], fine[1]];
        }
      }
    } catch {
      out = k;
    }
    checkedIntegrals.set(key, out);
    if (out !== k) changed = true;
    return out;
  };
  const j = fix(e.json);
  return changed ? ce.box(j as Parameters<typeof ce.box>[0]) : e;
}

const hasIntegrate = (j: unknown): boolean => Array.isArray(j) && (j[0] === 'Integrate' || j.some(hasIntegrate));
const simplerIntegrals = new Map<string, unknown>();

/**
 * Compute Engine does not simplify an integrand before integrating: it leaves ∫ x·(1/x) dx
 * unsolved, though it solves ∫ 1 dx. When an integral stays unsolved, its integrand is tried
 * simplified and expanded. A new integrand is used only when it is numerically the same function
 * (at least four sample points where both are real, all agreeing) and the CE can integrate it.
 */
function withSimplerIntegrands(e: Expr): Expr {
  if (!hasIntegrate(e.json)) return e;
  let changed = false;
  const fix = (j: unknown): unknown => {
    if (!Array.isArray(j)) return j;
    const k = j.map(fix);
    if (k[0] !== 'Integrate' || !Array.isArray(k[1]) || k[1][0] !== 'Function' || typeof k[1][2] !== 'string') return k;
    const key = JSON.stringify(k);
    if (simplerIntegrals.has(key)) {
      const c = simplerIntegrals.get(key);
      if (c !== k) changed = true;
      return c ?? k;
    }
    let out: unknown = k;
    try {
      if (hasIntegrate(integralValue(key, k))) {
        const v = k[1][2] as string;
        const block = Array.isArray(k[1][1]) && k[1][1][0] === 'Block' && k[1][1].length === 2;
        const body = ce.box((block ? k[1][1][1] : k[1][1]) as Parameters<typeof ce.box>[0]);
        const vars = allVars(body);
        const pts = [...samplePoints(vars, SAMPLES, 1, [0.3, 3]), ...samplePoints(vars, SAMPLES, -1, [0.3, 3])];
        for (const cand of [body.simplify(), ce.box(['Expand', body.json]).evaluate()]) {
          if (JSON.stringify(cand.json) === JSON.stringify(body.json) || hasIntegrate(cand.json)) continue;
          let agree = 0;
          let same = true;
          for (const pt of pts) {
            const a = numAt(body, pt);
            const b = numAt(cand, pt);
            if (a.length !== 1 || b.length !== 1 || !Number.isFinite(a[0]) || !Number.isFinite(b[0])) continue;
            if (Math.abs(a[0] - b[0]) > TOL * (1 + Math.abs(a[0]))) {
              same = false;
              break;
            }
            agree++;
          }
          if (!same || agree < 4) continue;
          const next = [k[0], ['Function', block ? ['Block', cand.json] : cand.json, v], ...k.slice(2)];
          if (hasIntegrate(ce.box(next as unknown as Parameters<typeof ce.box>[0]).evaluate().json)) continue;
          out = next;
          break;
        }
      }
    } catch {
      out = k;
    }
    simplerIntegrals.set(key, out);
    if (out !== k) changed = true;
    return out;
  };
  const j = fix(e.json);
  return changed ? ce.box(j as Parameters<typeof ce.box>[0]) : e;
}

// sym() is called again and again on the same expressions (identical() works out both sides
// every time). Its result depends only on the expression and the substitutions: kept per
// expression object, so it is dropped with the expression.
const symCache = new WeakMap<Expr, Map<string, Expr>>();
const subsKey = (subs: SubstitutionMap) => {
  const ks = Object.keys(subs);
  if (!ks.length) return '';
  return JSON.stringify(ks.sort().map((k) => [k, (subs[k] as Expr).json]));
};

/**
 * Every check parses its lines again, so the per-object cache above starts empty each time: a
 * check after the last line changed worked out every limit and integral of the lines above it
 * again (100–300 ms). These two caches keep results by text across checks: the expression's
 * MathJSON, the substitutions, and how the check's scope reads letters (`scopeTag`: the letters
 * declared numbers there, see check.ts). They keep MathJSON and numbers, never boxed expressions,
 * and are emptied when they grow large.
 */
export const scopeTag = { value: '' };
const LASTING = 20000;
const symLasting = new Map<string, unknown>();
const numLasting = new Map<string, number[]>();
const lastingPut = <V>(m: Map<string, V>, k: string, v: V) => {
  if (m.size >= LASTING) m.clear();
  m.set(k, v);
};

export function sym(e: Expr, subs: SubstitutionMap = {}): Expr {
  const key = (quickIntegrals.on ? 'quick:' : '') + subsKey(subs);
  let m = symCache.get(e);
  const hit = m?.get(key);
  if (hit) return hit;
  const text = `${scopeTag.value}|${key}|${JSON.stringify(e.json)}`;
  const known = symLasting.get(text);
  let r: Expr | null = null;
  if (known !== undefined) {
    try {
      r = ce.box(known as Parameters<typeof ce.box>[0]);
    } catch {
      r = null;
    }
  }
  if (!r) {
    r = symUncached(e, subs);
    lastingPut(symLasting, text, r.json);
  }
  if (!m) symCache.set(e, (m = new Map()));
  m.set(key, r);
  return r;
}

function symUncached(e: Expr, subs: SubstitutionMap): Expr {
  let r: Expr;
  try {
    if (quickIntegrals.on) {
      // the integrals worked out by numbers first: the rest, if any, the usual way
      const pre = withCheckedIntegrals(e);
      r = (hasIntegrate(pre.json) ? withCheckedIntegrals(withSimplerIntegrands(pre)) : pre).evaluate();
    } else r = withCheckedIntegrals(withSimplerIntegrands(e)).evaluate();
  } catch {
    return e;
  }
  if (Object.keys(subs).length) {
    try {
      r = r.subs(subs).evaluate();
    } catch {
      /* keep r */
    }
  }
  return r;
}

/**
 * Flatten a number, vector or matrix into a list of real numbers. NaN marks a value that is not a
 * real number. With `complex`, a number gives its real and imaginary parts instead.
 */
function flatten(v: Expr, complex = false): number[] {
  const op = v.operator;
  if (op === 'List' || op === 'Matrix' || op === 'Vector') {
    return opsOf(v).flatMap((x) => flatten(x, complex));
  }
  const n = v.N();
  const re = n.re;
  const im = n.im ?? 0;
  if (complex) return typeof re === 'number' && Number.isFinite(re) && Number.isFinite(im) ? [re, im] : [NaN, NaN];
  return [typeof re === 'number' && Number.isFinite(re) && Math.abs(im) < 1e-9 ? re : NaN];
}

// Fast numbers (fastnum.ts): one compiled function per expression, kept while the expression lives.
const fastCache = new WeakMap<Expr, ReturnType<typeof fastFunction>>();
function fastOf(e: Expr) {
  let f = fastCache.get(e);
  if (f === undefined) {
    f = fastFunction(e.json, UNIT_VALUES);
    fastCache.set(e, f);
  }
  return f;
}
/** For tests: compare every fast number with the Compute Engine's. */
export const fastShadow = { on: false, checked: 0, complex: 0, mismatches: [] as string[] };

const fastComplexCache = new WeakMap<Expr, ReturnType<typeof fastComplexFunction>>();
function fastComplexOf(e: Expr) {
  let f = fastComplexCache.get(e);
  if (f === undefined) {
    f = fastComplexFunction(e.json, UNIT_VALUES);
    fastComplexCache.set(e, f);
  }
  return f;
}

export function numAt(e: Expr, pt: Record<string, number>, complex = false): number[] {
  const fast = fastOf(e);
  // with i in it (integrands written with e^{ix}): complex fast numbers, when asked for
  const fc = complex && !fast ? fastComplexOf(e) : null;
  if (fc) {
    const [re, im] = fc(pt);
    if (Number.isFinite(re) && Number.isFinite(im) && Math.hypot(re, im) < 1e7) {
      if (!fastShadow.on) return [re, im];
      const slow = slowNumAt(e, pt, true);
      fastShadow.checked++;
      fastShadow.complex++;
      const scale = 1 + Math.hypot(re, im);
      const ok = slow.length === 2 && Math.abs(slow[0] - re) + Math.abs(slow[1] - im) <= 1e-9 * scale;
      if (!ok) fastShadow.mismatches.push(`${JSON.stringify(e.json)} at ${JSON.stringify(pt)}: fast ${re},${im}, slow ${slow.join(',')}`);
      return slow;
    }
  }
  if (fast) {
    const v = fast(pt);
    // huge values (near a pole) are left to the Compute Engine: there rounding decides the digits.
    // A finite fast value is real (every way to leave the reals gives NaN), so its imaginary part is 0.
    if (Number.isFinite(v) && Math.abs(v) < 1e7) {
      const out = complex ? [v, 0] : [v];
      if (!fastShadow.on) return out;
      const slow = slowNumAt(e, pt, complex);
      fastShadow.checked++;
      const ok = slow.length === out.length && slow.every((x, i) => Math.abs(x - out[i]) <= 1e-9 * (1 + Math.abs(v)));
      if (!ok) fastShadow.mismatches.push(`${JSON.stringify(e.json)} at ${JSON.stringify(pt)}: fast ${v}, slow ${slow.join(',')}`);
      return slow;
    }
  }
  return slowNumAt(e, pt, complex);
}

function slowNumAt(e: Expr, pt: Record<string, number>, complex: boolean): number[] {
  const text = `${scopeTag.value}|${complex ? 'c' : 'r'}|${JSON.stringify(pt)}|${JSON.stringify(e.json)}`;
  const known = numLasting.get(text);
  if (known) return known;
  let out: number[];
  try {
    // the base units of physics quantities have fixed values (see units.ts)
    const v = e.subs({ ...UNIT_VALUES, ...pt }).evaluate();
    out = flatten(v.N(), complex);
  } catch {
    out = [NaN];
  }
  lastingPut(numLasting, text, out);
  return out;
}

/**
 * Has the expression a definite integral (number limits, one variable) whose integrand is not
 * real anywhere inside its interval, with the imaginary part of one sign at every point tried?
 * Then that integral has a non-zero imaginary part, so the expression is not real either (unless
 * another such integral cancels it: only one is allowed). A candidate correction such as
 * \sqrt{1-x^2} on [1, 3] is dropped with this before the Compute Engine works on it for 0.5 s.
 */
export function nonRealIntegral(e: Expr): boolean {
  const found: unknown[][] = [];
  const walk = (j: unknown) => {
    if (!Array.isArray(j)) return;
    if (j[0] === 'Integrate') found.push(j);
    j.slice(1).forEach(walk);
  };
  walk(e.json);
  if (found.length !== 1) return false;
  const k = found[0];
  try {
    if (!Array.isArray(k[1]) || k[1][0] !== 'Function' || typeof k[1][2] !== 'string') return false;
    const lim = k[2];
    if (!Array.isArray(lim) || lim[0] !== 'Limits' || lim[1] !== k[1][2] || lim.length !== 4) return false;
    const v = k[1][2];
    const f = ce.box(unblock(k[1][1]) as Parameters<typeof ce.box>[0]);
    if (!symbolsOf(f).every((u) => u === v)) return false;
    const a = num(ce.box(lim[2] as Parameters<typeof ce.box>[0]));
    const b = num(ce.box(lim[3] as Parameters<typeof ce.box>[0]));
    if (!Number.isFinite(a) || !Number.isFinite(b) || a === b) return false;
    let sign = 0;
    for (let n = 1; n <= 9; n++) {
      const z = numAt(f, { [v]: a + ((b - a) * n) / 10 }, true);
      if (z.length !== 2 || !z.every(Number.isFinite)) return false;
      const s = Math.abs(z[1]) <= 1e-9 * (1 + Math.abs(z[0])) ? 0 : Math.sign(z[1]);
      if (s === 0 || (sign !== 0 && s !== sign)) return false;
      sign = s;
    }
    return true;
  } catch {
    return false;
  }
}

const INFINITE = new Set(['PositiveInfinity', 'NegativeInfinity', 'ComplexInfinity']);
const isInfinite = (j: unknown): boolean => (typeof j === 'string' ? INFINITE.has(j) : Array.isArray(j) && j[0] === 'Negate' && isInfinite(j[1]));
/** The expression inside a function's ["Block", …]. */
const unblock = (j: unknown): unknown => (Array.isArray(j) && j[0] === 'Block' && j.length === 2 ? unblock(j[1]) : j);

/**
 * A limit, or an integral that is improper: an infinite bound, or an integrand that is not finite
 * at a bound. The Compute Engine takes tens to hundreds of milliseconds for each one, so the
 * checker does not try changed versions of such a line (stepfix.ts).
 */
export function isImproper(e: Expr): boolean {
  let found = false;
  const walk = (j: unknown) => {
    if (found || !Array.isArray(j)) return;
    if (j[0] === 'Limit') {
      found = true;
      return;
    }
    if (j[0] === 'Integrate' && Array.isArray(j[1]) && j[1][0] === 'Function' && typeof j[1][2] === 'string' && Array.isArray(j[2]) && j[2][0] === 'Limits' && j[2].length === 4) {
      const [, , lo, hi] = j[2];
      if (isInfinite(lo) || isInfinite(hi)) {
        found = true;
        return;
      }
      try {
        const body = ce.box(unblock(j[1][1]) as Parameters<typeof ce.box>[0]);
        for (const b of [lo, hi]) {
          const x = num(ce.box(b as Parameters<typeof ce.box>[0]));
          if (Number.isFinite(x) && !Number.isFinite(num(body, { [j[1][2]]: x }))) {
            found = true;
            return;
          }
        }
      } catch {
        /* not read: not known to be improper */
      }
    }
    j.slice(1).forEach(walk);
  };
  walk(e.json);
  return found;
}

/**
 * A one-sided limit taken from the side where its expression has no real value, while it has one
 * on the other side: "\lim_{c \to 1^-} \int_c^2 \frac{1}{x\sqrt{x-1}} dx" (the integrand needs x > 1).
 * The Compute Engine works such a limit out as if from the right side. Only flagged when every
 * point tried on the written side has no real value and every point on the other side has one.
 */
export function wrongSideLimit(e: Expr): { variable: string; point: string; written: 'below' | 'above' } | null {
  let out: { variable: string; point: string; written: 'below' | 'above' } | null = null;
  const walk = (j: unknown) => {
    if (out || !Array.isArray(j)) return;
    if (j[0] === 'Limit' && Array.isArray(j[1]) && j[1][0] === 'Function' && typeof j[1][2] === 'string' && (j[3] === 1 || j[3] === -1)) {
      const v = j[1][2];
      const dir = j[3] as number;
      try {
        const at = ce.box(j[2] as Parameters<typeof ce.box>[0]);
        const a = num(at);
        if (Number.isFinite(a)) {
          const body = ce.box(unblock(j[1][1]) as Parameters<typeof ce.box>[0]);
          // a real value there (the Compute Engine's own numbers: fast numbers may drop a small imaginary part)
          const real = (x: number) => {
            try {
              const n = sym(body.subs({ [v]: ce.number(x) })).N();
              const re = n.re;
              return typeof re === 'number' && Number.isFinite(re) && Math.abs(n.im ?? 0) <= 1e-9 * (1 + Math.abs(re));
            } catch {
              return false;
            }
          };
          const scale = Math.max(1, Math.abs(a));
          // not closer: very near the point the engine's numbers lose a small imaginary part
          const steps = [1e-1, 1e-2, 1e-3].map((d) => d * scale);
          if (steps.every((d) => !real(a + dir * d)) && steps.every((d) => real(a - dir * d))) {
            out = { variable: v, point: tex(at), written: dir < 0 ? 'below' : 'above' };
            return;
          }
        }
      } catch {
        /* not read: not flagged */
      }
    }
    j.slice(1).forEach(walk);
  };
  walk(e.json);
  return out;
}

export function num(e: Expr, pt: Record<string, number> = {}): number {
  const v = numAt(e, pt);
  return v.length === 1 ? v[0] : NaN;
}

export interface CompareOptions {
  /** Only points where this holds count (the conditions written on the line). */
  where?: (pt: Record<string, number>) => boolean;
  upToConstant?: boolean;
  sign?: 1 | -1;
  subs?: SubstitutionMap;
}

/**
 * true: equal at every usable point. false: different. null: cannot decide
 * (too few points where both sides are real numbers).
 */
export function identical(a: Expr, b: Expr, opts: CompareOptions = {}): boolean | null {
  const { upToConstant = false, sign = 1, subs = {}, where } = opts;
  const A = sym(a, subs);
  const B = sym(b, subs);
  if (!A.isValid || !B.isValid) return null;
  if (hasPM(A) || hasPM(B)) {
    // "±": equal only if equal for both signs
    const r = [1, -1].map((s) => identical(A.subs({ [PM]: s }), B.subs({ [PM]: s }), { ...opts, subs: {} }));
    return r.includes(false) ? false : r.every((x) => x === true) ? true : null;
  }
  const vars = allVars(A, B);
  // With the imaginary unit in it, the values are complex: compare both parts.
  const complex = /ImaginaryUnit|"Complex"/.test(JSON.stringify([A.json, B.json]));
  const ranges: [number, number, number][] = [
    [0.35, 2.65, SAMPLES],
    [1.5, 12, SAMPLES],
  ];
  // a condition on the line (u ∈ [−π/2, π/2]) can leave too few of those: many points on both sides of 0
  if (where && vars.length) ranges.push([-12, 12, 400]);
  for (const [lo, hi, n] of ranges) {
    const all = vars.length ? samplePoints(vars, n, sign, [lo, hi]) : [{}];
    const pts = where ? all.filter(where) : all;
    const diffs: number[] = [];
    let scale = 1;
    let shapeMismatch = false;
    for (const p of pts) {
      const va = numAt(A, p, complex);
      const vb = numAt(B, p, complex);
      if (va.length !== vb.length) {
        if (va.every(Number.isFinite) && vb.every(Number.isFinite)) shapeMismatch = true;
        continue;
      }
      if (!va.every(Number.isFinite) || !vb.every(Number.isFinite)) continue;
      va.forEach((x, i) => {
        diffs.push(x - vb[i]);
        scale = Math.max(scale, Math.abs(x) + Math.abs(vb[i]));
      });
    }
    if (shapeMismatch) return false;
    const enough = vars.length ? diffs.length >= 3 : diffs.length >= 1;
    if (!enough) continue;
    if (upToConstant) return diffs.every((d) => Math.abs(d - diffs[0]) < TOL * scale);
    return diffs.every((d) => Math.abs(d) < TOL * scale);
  }
  return null;
}

/**
 * Does `a` exist for negative values where `b` does not? True when, at negative sample points,
 * `a` is a real number at least three times and `b` is never one there.
 */
export function existsWhereOtherDoesNot(a: Expr, b: Expr, subs: SubstitutionMap = {}, where?: (pt: Record<string, number>) => boolean): boolean {
  const A = sym(a, subs);
  const B = sym(b, subs);
  if (!A.isValid || !B.isValid) return false;
  const vars = allVars(A, B);
  if (!vars.length) return false;
  let aReal = 0;
  let bReal = 0;
  for (const p of samplePoints(vars, SAMPLES, -1, [0.35, 2.65])) {
    if (where && !where(p)) continue;
    const va = numAt(A, p);
    const vb = numAt(B, p);
    if (va.length && va.every(Number.isFinite)) aReal++;
    if (vb.length && vb.every(Number.isFinite)) bReal++;
  }
  return aReal >= 3 && bReal === 0;
}

/** If a / b is a nonzero constant, return it; otherwise null. */
export function constantRatio(a: Expr, b: Expr, subs: SubstitutionMap = {}): number | null {
  const A = sym(a, subs);
  const B = sym(b, subs);
  const vars = allVars(A, B);
  const pts = vars.length ? samplePoints(vars, SAMPLES, 1, [0.35, 2.65]) : [{}];
  const r = pts.map((p) => num(A, p) / num(B, p)).filter(Number.isFinite);
  if (r.length < (vars.length ? 3 : 1)) return null;
  const ok = r.every((x) => Math.abs(x - r[0]) < TOL * Math.max(1, Math.abs(r[0])));
  return ok && Math.abs(r[0]) > TOL ? r[0] : null;
}

/** One random point for the given variables (used to measure a constant offset). */
export function onePoint(vars: string[]): Record<string, number> {
  return samplePoints(vars, 1, 1, [0.35, 2.65])[0];
}

export function fmt(x: number): string {
  if (!Number.isFinite(x)) return '?';
  if (Math.abs(x - Math.round(x)) < 1e-9) return String(Math.round(x));
  for (const d of [2, 3, 4, 5, 6, 8, 10, 12]) {
    const n = Math.round(x * d);
    if (Math.abs(x * d - n) < 1e-9) return n < 0 ? `-\\frac{${-n}}{${d}}` : `\\frac{${n}}{${d}}`;
  }
  const sq = x * x;
  for (const d of [1, 2, 3, 4]) {
    const n = Math.round(sq * d);
    if (n > 0 && n < 1000 && Math.abs(sq * d - n) < 1e-9) {
      const root = d === 1 ? `\\sqrt{${n}}` : `\\sqrt{\\frac{${n}}{${d}}}`;
      return x < 0 ? `-${root}` : root;
    }
  }
  return (Math.round(x * 1e4) / 1e4).toString();
}

/** "-(x\sin(x))" -> "-x\sin(x)" when the bracket holds a single product. */
function dropNegationBrackets(s: string): string {
  let out = '';
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '-' && s[i + 1] === '(') {
      let depth = 0;
      let j = i + 1;
      for (; j < s.length; j++) {
        if (s[j] === '(' || s[j] === '{') depth++;
        if (s[j] === ')' || s[j] === '}') depth--;
        if (depth === 0) break;
      }
      const inner = s.slice(i + 2, j);
      let top = 0;
      let sum = false;
      for (const c of inner) {
        if (c === '(' || c === '{') top++;
        if (c === ')' || c === '}') top--;
        if (top === 0 && (c === '+' || c === '-')) sum = true;
      }
      if (j < s.length && !sum) {
        out += '-' + inner;
        i = j;
        continue;
      }
    }
    out += s[i];
  }
  return out;
}

/** \exp(…) as e^{…}, with the bracket matched. */
function expAsPower(s: string): string {
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const m = s.slice(i).match(/^\\exp\s*(\\left)?\(/);
    if (m) {
      let depth = 0;
      let j = i + m[0].length - 1;
      for (; j < s.length; j++) {
        if (s[j] === '(') depth++;
        if (s[j] === ')') depth--;
        if (depth === 0) break;
      }
      if (j < s.length) {
        let inner = s.slice(i + m[0].length, j);
        if (m[1]) inner = inner.replace(/\\right$/, '');
        out += `e^{${expAsPower(inner)}}`;
        i = j;
        continue;
      }
    }
    out += s[i];
  }
  return out;
}

/** LaTeX for messages, cleaned up so KaTeX can render it and reads like handwriting. */
/**
 * "1 + s·2" (s the ± sign) shown as "1 \\pm 2". Only for a sum whose ± terms are at the top;
 * null otherwise.
 */
function pmTex(e: Expr): string | null {
  const j = e.json;
  const terms = (Array.isArray(j) && j[0] === 'Add' ? j.slice(1) : [j]) as ExpressionInput[];
  const plain: ExpressionInput[] = [];
  const signed: string[] = [];
  for (const t of terms) {
    if (t === PM) {
      signed.push('\\pm 1');
      continue;
    }
    if (Array.isArray(t) && t[0] === 'Multiply' && t.filter((x) => x === PM).length === 1) {
      let rest = (t.slice(1) as ExpressionInput[]).filter((x) => x !== PM);
      let sign = '\\pm';
      if (typeof rest[0] === 'number' && rest[0] < 0) {
        sign = '\\mp';
        rest = [-rest[0], ...rest.slice(1)];
      }
      if (rest[0] === 1 && rest.length > 1) rest = rest.slice(1);
      if (JSON.stringify(rest).includes(`"${PM}"`)) return null;
      signed.push(`${sign} ${tex(ce.box(rest.length === 1 ? rest[0] : ['Multiply', ...rest]))}`);
      continue;
    }
    if (JSON.stringify(t).includes(`"${PM}"`)) return null;
    plain.push(t);
  }
  const base = plain.length ? tex(ce.box(plain.length === 1 ? plain[0] : ['Add', ...plain])) : '';
  return [base, ...signed].filter(Boolean).join(' ');
}

export function tex(e: Expr): string {
  if (hasPM(e)) return pmTex(e) ?? texPlain(e).replace(/(?:\\cdot\s*)?pmsign/g, '\\cdot(\\pm 1)');
  return texPlain(e);
}

function texPlain(e: Expr): string {
  if (hasUnits(e) && symbolsOf(e).length === 0) {
    const si = num(e, SI_ONES);
    const dims = dimsOf((u) => num(e, u));
    if (Number.isFinite(si) && dims) return dims.every((x) => x === 0) ? fmt(si) : `${fmt(si)}\\,${dimsText(dims)}`;
  }
  return unitsForDisplay(expAsPower(dropNegationBrackets(e.latex))
    .replace(/\\exponentialE/g, 'e')
    .replace(/\\imaginaryI/g, 'i')
    .replace(/\\vert/g, '|')
    // ln(|x|) as ln|x|, and no space after an opening bar
    .replace(/\\ln\s*\\left\(\s*\|([^|()]*)\|\s*\\right\)/g, '\\ln|$1|')
    .replace(/\\ln\s*\(\s*\|([^|()]*)\|\s*\)/g, '\\ln|$1|')
    .replace(/\|\s+/g, '|')
    .replace(/\\times/g, '\\cdot ')
    .replace(/\\mathrm\{(\w+)\}/g, (all, w: string) => (w.startsWith('unit') ? all : w))
    .replace(/\\operatorname\{(\w+)\}/g, '\\operatorname{$1}')
    // d/dx ln|x| comes out as sgn(x)/|x|, which is 1/x
    .replace(/\\frac\{(?:\\operatorname\{)?sgn\}?\((\w)\)\}\{\|\s*\1\s*\|\}/g, '\\frac{1}{$1}'));
}
