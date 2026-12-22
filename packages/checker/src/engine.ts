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

import { functionOf, hasI, hasIndefiniteIntegral, hasIntegral, isCall, matrixShape, mentions, sameJson, unblock, type Json } from './mathjson';
import { ComputeEngine, isFunction, isSymbol } from '@cortex-js/compute-engine';
import type { Expression, ExpressionInput } from '@cortex-js/compute-engine';
import { fastComplexFunction, fastFunction, GL5, NoValue, sizedFunction, type Sized } from './fastnum';
import { randomNumbers } from './random';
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
/**
 * "±" is read as this sign symbol, +1 or -1 (the same sign everywhere on a line; "∓" is minus it).
 * It is not an unknown: comparisons are made once for each sign.
 */
export const PM = 'pmsign';
/** Symbols that are constants, not unknowns. */
const CONSTANTS = new Set(['e', 'i', 'Pi', 'ExponentialE', 'ImaginaryUnit', PM, ...UNIT_SYMBOLS]);

export const hasPM = (e: Expr): boolean => mentions(e.json, PM);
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

/** `n` points with the letters between `lo` and `hi`, all with the same sign; the same points in every call. */
function samplePoints(vars: string[], n: number, sign: 1 | -1, [lo, hi]: [number, number]): Record<string, number>[] {
  const rand = randomNumbers(SEED);
  return Array.from({ length: n }, () => Object.fromEntries(vars.map((v) => [v, sign * (lo + (hi - lo) * rand())])));
}

/**
 * Points where a step that holds for positive letters may still fail: letters of different signs
 * (\sqrt{x^2y^2} = xy), and far out, past a kink such as the one of |x - 20|.
 */
function otherPoints(vars: string[]): Record<string, number>[] {
  const rand = randomNumbers(SEED + 1);
  const signed = (lo: number, hi: number) => (rand() < 0.5 ? -1 : 1) * (lo + (hi - lo) * rand());
  const some = (n: number, lo: number, hi: number) => Array.from({ length: n }, () => Object.fromEntries(vars.map((v) => [v, signed(lo, hi)])));
  return [...some(20, 0.35, 12), ...some(12, 12, 200)];
}

/** Gauss–Legendre with five points: nodes on [-1, 1] and their weights. */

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

/** Results kept by text. Emptied when full: the checker lives as long as the app does. */
class Kept<V> extends Map<string, V> {
  constructor(private readonly most: number) {
    super();
  }
  override set(k: string, v: V): this {
    if (this.size >= this.most && !this.has(k)) this.clear();
    return super.set(k, v);
  }
}

const checkedIntegrals = new Kept<unknown>(5000);

/**
 * A definite integral with number limits and no other letters is worked out by numbers (two step
 * sizes that agree): under 1 ms, where the Compute Engine's symbolic integration takes 50 to 1000
 * ms an integral. Numbers are all that comparing needs. Only a message that shows the value wants
 * it exact ("2 \ln 2", not 1.3863): the work for it runs inside `exactly`.
 */
let exact = false;
export function exactly<T>(work: () => T): T {
  const was = exact;
  exact = true;
  try {
    return work();
  } finally {
    exact = was;
  }
}

/**
 * An integral that is improper, or has a root or another kink at an end: a double exponential rule,
 * whose points crowd towards the end without reaching it. The integrand is written in the distance
 * u from the end (x = a + u), so \sqrt{x-1} next to x = 1 is \sqrt{u}, with no digits lost.
 * `length` is where to stop, Infinity for a tail. Two step sizes must agree; null when they do not
 * (it diverges, oscillates for ever, or needs more points).
 */
function fromEnd(f: Expr, v: string, a: number, side: 1 | -1, length: number): [number, number] | null {
  const shifted = f.subs({ [v]: ce.box(['Add', a, side === 1 ? 'endgap' : ['Negate', 'endgap']]) });
  const rule = (f: Expr, h: number): [number, number] => {
    let re = 0;
    let im = 0;
    const last = Number.isFinite(length) ? 3.4 : 4.6;
    for (let k = -Math.round(4.6 / h); k <= Math.round(last / h); k++) {
      const t = k * h;
      const s = (Math.PI / 2) * Math.sinh(t);
      const slope = (Math.PI / 2) * Math.cosh(t);
      // the distance and its derivative: e^s on a tail, L / (1 + e^{-2s}) on a finite piece
      const u = Number.isFinite(length) ? length / (1 + Math.exp(-2 * s)) : Math.exp(s);
      const w = Number.isFinite(length) ? (u * 2 * slope) / (1 + Math.exp(2 * s)) : u * slope;
      if (w < 1e-300 || !Number.isFinite(u) || !Number.isFinite(w)) continue;
      const z = fastAt(f, { endgap: u });
      if (!z) return [NaN, NaN];
      re += w * h * z[0];
      im += w * h * z[1];
    }
    return [re, im];
  };
  const value = (f: Expr) => {
    const coarse = rule(f, 1 / 16);
    const fine = coarse.every(Number.isFinite) ? rule(f, 1 / 32) : coarse;
    return apart(coarse, fine) < 1e-9 * (1 + Math.abs(fine[0]) + Math.abs(fine[1])) ? fine : null;
  };
  const found = value(shifted);
  if (found) return found;
  // simplified (some 10 ms) only where digits can have been lost: large, or no value, next to the end
  const near = fastAt(shifted, { endgap: 1e-17 });
  const off = fastAt(shifted, { endgap: Number.isFinite(length) ? length : 1 });
  return off && (!near || Math.hypot(...near) > 1e3 * (1 + Math.hypot(...off))) ? value(shifted.simplify()) : null;
}

/** A value from the fast numbers alone, real or complex: null where only the Compute Engine has one. */
function fastAt(e: Expr, pt: Record<string, number>): [number, number] | null {
  let v: number | undefined;
  try {
    v = fastOf(e)?.(pt);
  } catch (err) {
    if (err instanceof NoValue) return null;
    throw err;
  }
  if (v !== undefined && Number.isFinite(v)) return [v, 0];
  const z = complexAt(e, pt);
  return z && z.every(Number.isFinite) ? z : null;
}

/** The complex value from the fast numbers; null when they do not know, or there is none. */
function complexAt(e: Expr, pt: Record<string, number>): [number, number] | null {
  try {
    return fastComplexOf(e)?.(pt) ?? null;
  } catch (err) {
    if (err instanceof NoValue) return null;
    throw err;
  }
}

/** ∫_a^b f where an end is infinite, or f has a root, a kink or a pole there. */
function improperValue(f: Expr, v: string, a: number, b: number): [number, number] | null {
  if (Number.isNaN(a) || Number.isNaN(b) || a === b) return null;
  if (a > b) {
    const r = improperValue(f, v, b, a);
    return r && [-r[0], -r[1]];
  }
  const mid = Number.isFinite(a) && Number.isFinite(b) ? (a + b) / 2 : Number.isFinite(a) ? a + 1 : Number.isFinite(b) ? b - 1 : 0;
  const left = Number.isFinite(a) ? fromEnd(f, v, a, 1, mid - a) : fromEnd(f, v, mid, -1, Infinity);
  if (!left) return null;
  const right = Number.isFinite(b) ? fromEnd(f, v, b, -1, b - mid) : fromEnd(f, v, mid, 1, Infinity);
  return right && [left[0] + right[0], left[1] + right[1]];
}

const quickValues = new Kept<unknown>(5000);
/** A definite integral with number limits (or infinite ones) and no other letters. null for any other. */
function integralOf(k: Json): { f: Expr; v: string; a: number; b: number } | null {
  const fn = functionOf(k);
  const lim = isCall(k) ? k[2] : null;
  if (!fn || !isCall(lim, 'Limits') || lim.length !== 4) return null;
  const end = (j: Json) => (j === 'PositiveInfinity' ? Infinity : isInfinite(j) && j !== 'ComplexInfinity' ? -Infinity : num(boxed(j)));
  const [a, b] = [end(lim[2]), end(lim[3])];
  const f = boxed(fn.body);
  if (Number.isNaN(a) || Number.isNaN(b) || symbolsOf(f).some((u) => u !== fn.variable)) return null;
  return { f, v: fn.variable, a, b };
}

/**
 * "\\lim_{b\\to\\infty}\\int_2^b f" is \\int_2^\\infty f, and "\\lim_{c\\to1^+}\\int_c^2 f" is \\int_1^2 f, when
 * that has a value: the integral, or null when the limit is of something else.
 */
function limitAsIntegral(k: Json): Json {
  const fn = functionOf(k);
  if (!isCall(k, 'Limit') || !fn || !isCall(fn.body, 'Integrate')) return null;
  const inner = functionOf(fn.body);
  const lim = fn.body[2];
  if (!inner || !isCall(lim, 'Limits') || lim.length !== 4 || mentions(inner.body, fn.variable)) return null;
  const at = [2, 3].filter((i) => lim[i] === fn.variable);
  if (at.length !== 1 || mentions(lim[at[0] === 2 ? 3 : 2], fn.variable)) return null;
  return [fn.body[0], fn.body[1], lim.map((x, i) => (i === at[0] ? k[2] : x))];
}

/**
 * A definite integral with number limits and no other letters, by numbers: two step sizes, and
 * whether they agree. null for any other integral.
 */
function byNumbers(k: Json): { value: [number, number]; scale: number; stable: boolean } | null {
  const I = integralOf(k);
  if (!I || !Number.isFinite(I.a) || !Number.isFinite(I.b)) return null;
  const { f, v, a, b } = I;
  const coarse = quad(f, v, a, b, 24);
  const value = quad(f, v, a, b, 48);
  const scale = 1 + Math.abs(value[0]) + Math.abs(value[1]);
  return { value, scale, stable: value.every(Number.isFinite) && apart(coarse, value) < 1e-9 * scale };
}
const apart = (p: number[], q: number[]) => Math.abs(p[0] - q[0]) + Math.abs(p[1] - q[1]);
const boxed = (j: Json): Expr => ce.box(j as Parameters<typeof ce.box>[0]);
/** A value as MathJSON, without an imaginary part that is only rounding. */
const asJson = ([re, im]: [number, number]): Json => (Math.abs(im) < 1e-12 * (1 + Math.abs(re) + Math.abs(im)) ? re : ['Complex', re, im]);

function quickValue(k: Json, key: string): Json {
  if (quickValues.has(key)) return quickValues.get(key);
  let out: Json = null;
  try {
    const q = byNumbers(k);
    const p = q?.stable ? null : integralOf(k);
    const best = q?.stable ? q.value : p && improperValue(p.f, p.v, p.a, p.b);
    if (best) out = asJson(best);
  } catch {
    out = null;
  }
  quickValues.set(key, out);
  return out;
}

/** Has it a definite integral with number limits that no numbers were found for (a pole inside, no real or complex value)? */
export function hasUnworkableIntegral(e: Expr): boolean {
  const walk = (j: unknown): boolean => {
    if (!Array.isArray(j)) return false;
    if (j[0] === 'Integrate' && Array.isArray(j[2]) && j[2][0] === 'Limits' && !symbolsOf(boxed(j)).length) return quickValue(j, JSON.stringify(j)) === null;
    return j.slice(1).some(walk);
  };
  return walk(e.json);
}

// The Compute Engine's symbolic value of one integral (its MathJSON as the key). Working out an
// integral can take tens of milliseconds, and each one was worked out three times per check.
const integralValues = new Kept<unknown>(5000);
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
    if (j[0] === 'Limit') {
      const fn = functionOf(j as Json);
      if (fn && !mentions(fn.body, fn.variable)) {
        changed = true;
        return fix(fn.body); // of something that does not change
      }
    }
    if (!exact && j[0] === 'Limit') {
      // before its inside is touched: the bound variable is the limit's
      const I = limitAsIntegral(j as Json);
      const q = I && quickValue(I, JSON.stringify(I));
      if (q != null) {
        changed = true;
        return q;
      }
    }
    const k = j.map(fix);
    if (k[0] !== 'Integrate' || !Array.isArray(k[1]) || k[1][0] !== 'Function' || typeof k[1][2] !== 'string') return k;
    const lim = k[2];
    if (!Array.isArray(lim) || lim[0] !== 'Limits' || lim[1] !== k[1][2] || lim.length !== 4) return k;
    const key = JSON.stringify(k);
    if (!exact) {
      const q = quickValue(k, key);
      if (q !== null) {
        changed = true;
        return q;
      }
    }
    if (checkedIntegrals.has(key)) {
      const c = checkedIntegrals.get(key);
      if (c === null) return k;
      changed = true;
      return c;
    }
    let out: Json = null; // null: leave it as it is
    try {
      const q = byNumbers(k);
      if (q?.stable) {
        const value = integralValue(key, k);
        const s = numAt(boxed(value), {}, true);
        // agreeing: the Compute Engine's value, so it is not worked out again below
        out = s.length === 2 && apart(s, q.value) < 1e-7 * q.scale ? value : asJson(q.value);
      }
    } catch {
      out = null;
    }
    checkedIntegrals.set(key, out);
    if (out !== null) changed = true;
    return out ?? k;
  };
  const j = fix(e.json);
  return changed ? ce.box(j as Parameters<typeof ce.box>[0]) : e;
}

const simplerIntegrals = new Kept<unknown>(5000);

/**
 * Compute Engine does not simplify an integrand before integrating: it leaves ∫ x·(1/x) dx
 * unsolved, though it solves ∫ 1 dx. When an integral stays unsolved, its integrand is tried
 * simplified and expanded. A new integrand is used only when it is numerically the same function
 * (at least four sample points where both are real, all agreeing) and the CE can integrate it.
 */
function withSimplerIntegrands(e: Expr): Expr {
  if (!hasIntegral(e.json)) return e;
  let changed = false;
  const fix = (j: unknown): unknown => {
    if (!Array.isArray(j)) return j;
    const k = j.map(fix);
    if (k[0] !== 'Integrate' || !Array.isArray(k[1]) || k[1][0] !== 'Function' || typeof k[1][2] !== 'string') return k;
    const key = JSON.stringify(k);
    if (simplerIntegrals.has(key)) {
      const c = simplerIntegrals.get(key);
      if (c === null) return k;
      changed = true;
      return c;
    }
    let out: Json = null; // null: leave it as it is
    try {
      if (hasIntegral(integralValue(key, k))) {
        const v = k[1][2] as string;
        const block = Array.isArray(k[1][1]) && k[1][1][0] === 'Block' && k[1][1].length === 2;
        const body = ce.box((block ? k[1][1][1] : k[1][1]) as Parameters<typeof ce.box>[0]);
        const vars = allVars(body);
        const pts = [...samplePoints(vars, SAMPLES, 1, [0.3, 3]), ...samplePoints(vars, SAMPLES, -1, [0.3, 3])];
        for (const cand of [body.simplify(), ce.box(['Expand', body.json]).evaluate()]) {
          if (JSON.stringify(cand.json) === JSON.stringify(body.json) || hasIntegral(cand.json)) continue;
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
          if (hasIntegral(ce.box(next as unknown as Parameters<typeof ce.box>[0]).evaluate().json)) continue;
          out = next;
          break;
        }
      }
    } catch {
      out = null;
    }
    simplerIntegrals.set(key, out);
    if (out !== null) changed = true;
    return out ?? k;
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
const symLasting = new Kept<unknown>(LASTING);
const numLasting = new Kept<number[]>(LASTING);

/** Evaluate symbolically (D, Integrate, Limit, Det ...), then apply the substitutions in force. */
export function sym(e: Expr, subs: SubstitutionMap = {}): Expr {
  const key = (exact && hasIntegral(e.json) ? 'exact:' : '') + subsKey(subs);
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
    symLasting.set(text, r.json);
  }
  if (!m) symCache.set(e, (m = new Map()));
  m.set(key, r);
  return r;
}

/**
 * The letters the value of an expression depends on. Read from the integrand for \int f dx, whose
 * antiderivative the Compute Engine may need seconds for.
 */
export function lettersOf(e: Expr, subs: SubstitutionMap = {}): string[] {
  const walk = (j: Json): Json => {
    if (!isCall(j)) return j;
    const fn = functionOf(j);
    if (j[0] === 'Integrate' && fn && mentions(j.slice(2), 'Nothing')) return ['Add', fn.variable, walk(fn.body)];
    return j.map((x, i) => (i ? walk(x) : x));
  };
  return allVars(sym(hasIndefiniteIntegral(e.json) ? boxed(walk(e.json as Json)) : e, subs));
}

/** Has it an integral that the fast numbers cannot work out? */
function needsEngine(e: Expr): boolean {
  const walk = (j: Json): boolean => isCall(j) && (j[0] === 'Integrate' ? !fastFunction(j, UNIT_VALUES) || !symbolsOf(boxed(j)).length : j.some(walk));
  return walk(e.json as Json);
}

/** What an integral may stand inside and still be a plain part of a formula. */
const PLAIN = new Set(['Add', 'Subtract', 'Multiply', 'Divide', 'Negate', 'Power', 'Sqrt', 'Square', 'Rational']);

/**
 * Evaluate, leaving integrals with letters in their limits ("\\int_0^x t^2 \\ln(t+1) dt") as they
 * are when the fast numbers can work them out at any point: the Compute Engine's antiderivative
 * takes 50 to 2000 ms, and comparing does not need it.
 */
function evaluated(e: Expr): Expr {
  if (exact || !hasIntegral(e.json)) return e.evaluate();
  const held: Json[] = [];
  const hold = (j: Json): Json => {
    if (!isCall(j)) return j;
    if (j[0] === 'Integrate') {
      if (!isCall(j[2], 'Limits') || j[2].length !== 4 || !symbolsOf(boxed(j)).length || !fastFunction(j, UNIT_VALUES)) return j;
      held.push(j);
      return `heldintegral${held.length - 1}`;
    }
    return PLAIN.has(j[0] as string) ? j.map((x, i) => (i ? hold(x) : x)) : j;
  };
  const j = hold(e.json as Json);
  if (!held.length) return e.evaluate();
  const back = (x: Json): Json => (typeof x === 'string' && x.startsWith('heldintegral') ? held[Number(x.slice(12))] : isCall(x) ? x.map(back) : x);
  return boxed(back(boxed(j).evaluate().json as Json));
}

/**
 * "\\int f dx" as "\\int_c^x f dt": the same function up to a constant, and one the fast numbers can
 * work out, also where no antiderivative is known. For comparing up to a constant only.
 */
function fromBase(e: Expr, base: number): Expr {
  let changed = false;
  const walk = (j: Json): Json => {
    if (!isCall(j)) return j;
    const fn = functionOf(j);
    if (j[0] === 'Integrate' && fn && (j.length === 2 || (isCall(j[2], 'Limits') && j[2][2] === 'Nothing' && j[2][3] === 'Nothing'))) {
      const next = ['Integrate', ['Function', boxed(fn.body).subs({ [fn.variable]: ce.box('basevar') }).json, 'basevar'], ['Limits', 'basevar', base, fn.variable]] as Json;
      if (hasIntegral(fn.body) || !fastFunction(next, UNIT_VALUES)) return j;
      changed = true;
      return next;
    }
    return PLAIN.has(j[0] as string) ? j.map((x, i) => (i ? walk(x) : x)) : j;
  };
  const j = walk(e.json as Json);
  return changed ? boxed(j) : e;
}
/** The first is inside most domains met (ln x, 1/x, \sqrt{1 - x^2}, 1/(x - 1)), the second past the poles (1/(x - 5)). */
const BASES = [0.61, 7.3];

/**
 * \int c e^{ax} \sin(bx + d) dx (or \cos) in closed form: e^{ax} (a \sin - b \cos)/(a^2 + b^2). The
 * Compute Engine gives up on it after 200 to 600 ms unless a = b = 1. null for any other integrand.
 */
export function expTrigIntegral(f: Expr, v: string): Expr | null {
  const factors = f.operator === 'Multiply' ? opsOf(f) : f.operator === 'Negate' ? [ce.number(-1), ...(opsOf(f)[0].operator === 'Multiply' ? opsOf(opsOf(f)[0]) : opsOf(f))] : [];
  const isExp = (x: Expr) => x.operator === 'Exp' || (x.operator === 'Power' && symbolOf(opsOf(x)[0]) === 'ExponentialE');
  const withV = factors.filter((x) => symbolsOf(x).includes(v));
  const power = withV.find(isExp);
  const wave = withV.find((x) => x.operator === 'Sin' || x.operator === 'Cos');
  if (withV.length !== 2 || !power || !wave) return null;
  const slope = (x: Expr) => {
    const s = ce.box(['D', x.json, v]).evaluate();
    return symbolsOf(s).includes(v) || hasI(s.json) ? null : s;
  };
  const a = slope(power.operator === 'Exp' ? opsOf(power)[0] : opsOf(power)[1]);
  const angle = opsOf(wave)[0];
  const b = slope(angle);
  if (!a || !b) return null;
  const [sin, cos] = [['Sin', angle.json], ['Cos', angle.json]];
  const [first, second] = wave.operator === 'Sin' ? [sin, ['Negate', cos]] : [cos, sin];
  const rest = factors.filter((x) => !withV.includes(x)).map((x) => x.json);
  return boxed(['Divide', ['Multiply', ...rest, power.json, ['Add', ['Multiply', a.json, first], ['Multiply', b.json, second]]], ['Add', ['Square', a.json], ['Square', b.json]]]);
}

/** The integrals with a closed form the Compute Engine does not find, worked out. */
function withKnownIntegrals(e: Expr): Expr {
  if (!hasIntegral(e.json)) return e;
  let changed = false;
  const walk = (j: Json): Json => {
    if (!isCall(j)) return j;
    const fn = functionOf(j);
    if (j[0] === 'Integrate' && fn && isCall(j[2], 'Limits') && j[2].length === 4) {
      const [, , lo, hi] = j[2];
      const F = isInfinite(lo) || isInfinite(hi) ? null : expTrigIntegral(boxed(fn.body), fn.variable);
      if (F) {
        changed = true;
        if (lo === 'Nothing' && hi === 'Nothing') return F.json as Json;
        const at = (x: Json) => F.subs({ [fn.variable]: boxed(x) }).json as Json;
        return ['Subtract', at(hi), at(lo)];
      }
    }
    return j.map((x, i) => (i ? walk(x) : x));
  };
  const j = walk(e.json as Json);
  return changed ? boxed(j) : e;
}

function symUncached(whole: Expr, subs: SubstitutionMap): Expr {
  let e = whole;
  let r: Expr;
  try {
    e = withKnownIntegrals(whole);
    if (!exact) {
      // the integrals worked out by numbers first: the rest, if any, by the Compute Engine
      const pre = withCheckedIntegrals(e);
      r = evaluated(needsEngine(pre) ? withCheckedIntegrals(withSimplerIntegrands(pre)) : pre);
    } else r = withCheckedIntegrals(withSimplerIntegrands(e)).evaluate();
  } catch {
    return e;
  }
  if (Object.keys(subs).length) {
    try {
      r = evaluated(r.subs(subs));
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
  let v = NaN;
  try {
    if (fast) v = fast(pt);
  } catch (err) {
    if (err instanceof NoValue) return complex ? [NaN, NaN] : [NaN];
    throw err;
  }
  // with i in it, or not real there (the root of a negative number): complex fast numbers, when asked for
  const z = complex && !Number.isFinite(v) ? complexAt(e, pt) : null;
  if (z) {
    const [re, im] = z;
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
  // not real there, and the imaginary part is known: no need to ask the Compute Engine
  if (fast && !complex && !fastShadow.on) {
    const z = complexAt(e, pt);
    if (z && z.every(Number.isFinite) && Math.abs(z[1]) > 1e-6 * (1 + Math.hypot(...z))) return [NaN];
  }
  return slowNumAt(e, pt, complex);
}

const limitOfIntegralCache = new Kept<boolean>(500);
/**
 * A limit at infinity of an integral whose bound is the limit's variable, with no antiderivative
 * in closed form and an integrand that does not die out ("\\lim_{b\\to\\infty}\\int_0^b
 * \\frac{3\\cos x}{4-3\\cos x}dx"): the Compute Engine works it out by integrating numerically at
 * every point of a numeric limit, which took two minutes and decided nothing. Its value is left
 * unknown. An integrand that dies out (1/(x\\sqrt{x-1})) is left to the Compute Engine, which is
 * quick there.
 */
function limitOfNumericIntegral(json: unknown, pt: Record<string, number>): boolean {
  const key = `${JSON.stringify(pt)}|${JSON.stringify(json)}`;
  if (!key.includes('"Limit"') || !key.includes('"Integrate"')) return false;
  const known = limitOfIntegralCache.get(key);
  if (known !== undefined) return known;
  let found = false;
  const inside = (j: unknown, t: string, sign: number) => {
    if (found || !Array.isArray(j)) return;
    const fn = j[1];
    if (j[0] === 'Integrate' && Array.isArray(fn) && fn[0] === 'Function' && typeof fn[2] === 'string' && j.slice(2).some((x) => mentions(x, t))) {
      try {
        const F = ce.box(['Integrate', fn, fn[2]] as unknown as Parameters<typeof ce.box>[0]).evaluate();
        if (F.operator === 'Integrate' || !F.isValid) {
          const f = ce.box(unblock(fn[1]) as Parameters<typeof ce.box>[0]);
          const x = fn[2];
          if (symbolsOf(f).every((u) => u === x || u in pt)) {
            let most = 0;
            for (let k = 0; k <= 10; k++) {
              const z = numAt(f, { ...pt, [x]: sign * (1000 + k * 1.03) });
              most = Math.max(most, Number.isFinite(z[0]) ? Math.abs(z[0]) : Infinity);
            }
            if (most > 0.01) found = true;
          }
        }
      } catch {
        found = true;
      }
    }
    j.slice(1).forEach((y) => inside(y, t, sign));
  };
  const walk = (j: unknown) => {
    if (found || !Array.isArray(j)) return;
    const fn = j[1];
    const sign = j[2] === 'PositiveInfinity' ? 1 : j[2] === 'NegativeInfinity' ? -1 : 0;
    if (j[0] === 'Limit' && sign !== 0 && Array.isArray(fn) && fn[0] === 'Function' && typeof fn[2] === 'string') inside(fn[1], fn[2], sign);
    j.slice(1).forEach(walk);
  };
  walk(json);
  limitOfIntegralCache.set(key, found);
  return found;
}

/** Does it call a function that has no formula, such as f(k), or has it an integral with no limits left? Then it has no value at any point. */
const unknownCalls = new WeakMap<Expr, boolean>();
function callsUnknown(e: Expr): boolean {
  let known = unknownCalls.get(e);
  if (known === undefined) {
    const walk = (j: unknown): boolean => Array.isArray(j) && ((j[0] === 'Limits' && j[2] === 'Nothing' && j[3] === 'Nothing') || (typeof j[0] === 'string' && /^([a-zA-CE-MO-Z]|[a-zA-Z]_\w+)$/.test(j[0])) || j.slice(1).some(walk));
    known = walk(e.json);
    unknownCalls.set(e, known);
  }
  return known;
}

function slowNumAt(e: Expr, pt: Record<string, number>, complex: boolean): number[] {
  if (callsUnknown(e)) return complex ? [NaN, NaN] : [NaN];
  const text = `${scopeTag.value}|${complex ? 'c' : 'r'}|${JSON.stringify(pt)}|${JSON.stringify(e.json)}`;
  const known = numLasting.get(text);
  if (known) return known;
  if (limitOfNumericIntegral(e.json, pt)) return complex ? [NaN, NaN] : [NaN];
  let out: number[];
  try {
    // the base units of physics quantities have fixed values (see units.ts)
    const v = e.subs({ ...UNIT_VALUES, ...pt }).evaluate();
    out = flatten(v.N(), complex);
  } catch {
    out = [NaN];
  }
  numLasting.set(text, out);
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

const sizedCache = new WeakMap<Expr, ReturnType<typeof sizedFunction>>();
/** The value at a point with the size its rounding error is relative to (fastnum.ts); null if that is not known. */
export function sizedAt(e: Expr, pt: Record<string, number>): Sized | null {
  let f = sizedCache.get(e);
  if (f === undefined) {
    f = sizedFunction(e.json, UNIT_VALUES);
    sizedCache.set(e, f);
  }
  let r: Sized | undefined;
  try {
    r = f?.(pt);
  } catch (err) {
    if (!(err instanceof NoValue)) throw err;
  }
  return r && Number.isFinite(r[0]) && Number.isFinite(r[1]) ? r : null;
}

/** Can its values be worked out quickly, with a known bound? */
export const hasFastNumbers = (e: Expr): boolean => sizedFunction(e.json, UNIT_VALUES) !== null;

/** Is the expression 0 at the point, as far as the rounding of its own terms can tell? NaN there: null. */
export function zeroAt(e: Expr, pt: Record<string, number> = {}, tol = 1e-9): boolean | null {
  const s = sizedAt(e, pt);
  if (s) return Math.abs(s[0]) <= tol * s[1];
  const v = num(e, pt);
  return Number.isFinite(v) ? Math.abs(v) <= tol : null;
}

export interface CompareOptions {
  /** Only points where this holds count (the conditions written on the line). */
  where?: (pt: Record<string, number>) => boolean;
  upToConstant?: boolean;
  sign?: 1 | -1;
  subs?: SubstitutionMap;
}

/**
 * How closely two values must agree.
 * - exact: algebra with the numbers as written. Rounding is the only reason to differ, so a small
 *   multiple of its bound decides: x + 10^{-8} is not x, and 5·10^{-19} is not 3.2·10^{-19}.
 * - written: a number with many decimals stands in (0.33333333 for 1/3): its last digits do not count.
 * - integral: integrals may have been worked out by numbers, to about 10^{-9} of their size, and
 *   one that is 0 comes out as something like 10^{-17}.
 * - rough: limits, integrals to infinity and whatever else only the Compute Engine evaluates, with
 *   no bound for the error: relative to the largest value met, and to 1.
 */
type Precision = 'exact' | 'written' | 'integral' | 'rough';

function precisionOf(...es: Expr[]): Precision {
  let p: Precision = 'exact';
  const walk = (j: unknown) => {
    if (typeof j === 'number' || (j && typeof j === 'object' && 'num' in j)) {
      const digits = String(typeof j === 'number' ? j : (j as { num: unknown }).num).replace(/e.*$/i, '').replace(/^-?[0.]*/, '');
      if (digits.includes('.') || /^-?0?\./.test(String(typeof j === 'number' ? j : (j as { num: unknown }).num))) {
        if (digits.replace('.', '').length >= 7 && p === 'exact') p = 'written';
      }
      return;
    }
    if (typeof j === 'string') {
      if (/Infinity$/.test(j)) p = 'rough';
      return;
    }
    if (!Array.isArray(j)) return;
    if (j[0] === 'Limit' || j[0] === 'NLimit' || j[0] === 'Sum' || j[0] === 'Product') p = 'rough';
    else if ((j[0] === 'Integrate' || j[0] === 'NIntegrate') && p !== 'rough') p = 'integral';
    j.slice(1).forEach(walk);
  };
  es.forEach((e) => walk(e.json));
  return p;
}

/** The two sides at one point: their differences, how large each may be, and the size of the values. */
interface Meeting {
  diffs: number[];
  allowed: number[];
  scale: number;
}

function meet(A: Expr, B: Expr, pt: Record<string, number>, complex: boolean, precision: Precision, fastOnly = false): Meeting | 'shape' | null {
  const sa = complex || precision === 'rough' ? null : sizedAt(A, pt);
  const sb = complex || precision === 'rough' ? null : sizedAt(B, pt);
  if (sa && sb) {
    const size = sa[1] + sb[1];
    let allowed = (precision === 'exact' ? 1e-12 : TOL) * size;
    // an integral that is 0, or next to it: only noise is left of it
    if (precision === 'integral') allowed += Math.min(Math.abs(sa[0]), Math.abs(sb[0])) < 1e-13 ? TOL : 1e-13;
    return { diffs: [sa[0] - sb[0]], allowed: [allowed], scale: size };
  }
  if (fastOnly) return null;
  const va = numAt(A, pt, complex);
  const vb = numAt(B, pt, complex);
  const real = va.every(Number.isFinite) && vb.every(Number.isFinite);
  if (va.length !== vb.length) return real ? 'shape' : null;
  if (!real) return null;
  const scale = va.reduce((m, x, i) => Math.max(m, Math.abs(x) + Math.abs(vb[i])), 1);
  return { diffs: va.map((x, i) => x - vb[i]), allowed: va.map(() => NaN), scale };
}

/** Do all the meetings agree (up to one constant, when asked)? A bound that is not known is relative to the largest value. */
function agree(ms: Meeting[], upToConstant: boolean): boolean {
  const rough = TOL * Math.max(1, ...ms.filter((m) => m.allowed.some(Number.isNaN)).map((m) => m.scale));
  const at = (m: Meeting, i: number) => (Number.isNaN(m.allowed[i]) ? rough : m.allowed[i]);
  const first = ms[0];
  return ms.every((m) => m.diffs.every((d, i) => (upToConstant ? Math.abs(d - first.diffs[0]) <= at(m, i) + at(first, 0) : Math.abs(d) <= at(m, i))));
}

const isComplex = (...es: Expr[]) => es.some((e) => hasI(e.json));

/**
 * true: equal at every usable point. false: different. null: cannot decide
 * (too few points where both sides are real numbers).
 */
export function identical(a: Expr, b: Expr, opts: CompareOptions = {}): boolean | null {
  const { upToConstant = false, sign = 1, subs = {}, where } = opts;
  if (upToConstant) {
    for (const base of BASES) {
      const [p, q] = [fromBase(a, sign * base), fromBase(b, sign * base)];
      const r = p === a && q === b ? null : identical(p, q, opts);
      if (r !== null) return r;
    }
  }
  const A = sym(a, subs);
  const B = sym(b, subs);
  if (!A.isValid || !B.isValid) return null;
  if (hasPM(A) || hasPM(B)) {
    // "±": equal only if equal for both signs
    const r = [1, -1].map((s) => identical(A.subs({ [PM]: s }), B.subs({ [PM]: s }), { ...opts, subs: {} }));
    return r.includes(false) ? false : r.every((x) => x === true) ? true : null;
  }
  const shapes = [matrixShape(A.json), matrixShape(B.json)];
  if (shapes[0] && shapes[1] && !sameJson(shapes[0], shapes[1])) return false;
  const vars = allVars(A, B);
  // With the imaginary unit in it, the values are complex: compare both parts.
  const complex = isComplex(A, B);
  const precision = precisionOf(a, b, ...Object.values(subs));
  const ranges: [number, number, number][] = [
    [0.35, 2.65, SAMPLES],
    [1.5, 12, SAMPLES],
  ];
  // \sqrt{1 - x^2}, \arcsin x: real between -1 and 1 only
  if (vars.length) ranges.push([0.05, 0.98, SAMPLES]);
  // a condition on the line (u ∈ [−π/2, π/2]) can leave too few of those: many points on both sides of 0
  if (where && vars.length) ranges.push([-12, 12, 400]);
  for (const [lo, hi, n] of ranges) {
    const all = vars.length ? samplePoints(vars, n, sign, [lo, hi]) : [{}];
    const pts = where ? all.filter(where) : all;
    const ms = pts.map((p) => meet(A, B, p, complex, precision));
    if (ms.includes('shape')) return false;
    const used = ms.filter((m): m is Meeting => m !== null && m !== 'shape');
    if (used.reduce((k, m) => k + m.diffs.length, 0) < (vars.length ? 3 : 1)) continue;
    return agree(used, upToConstant);
  }
  return null;
}

/**
 * Two sides that agree on part of the number line only: \sqrt{x^2} = x, |x - 3| = x - 3,
 * \sqrt{1 - \sin^2 u} = \cos u. Formulas that differ by a mistake agree at single points at most,
 * never at several random ones, so agreeing at some and not at others means that the step holds
 * under a condition. Returns a point where it fails (null: none found, or it holds nowhere).
 * `negative` says that it holds for every positive value tried and fails for negative ones.
 */
export function holdsInPart(a: Expr, b: Expr, opts: CompareOptions = {}): { at: Record<string, number>; negative: boolean } | null {
  const { upToConstant = false, subs = {}, where } = opts;
  const A = sym(a, subs);
  const B = sym(b, subs);
  if (!A.isValid || !B.isValid || hasPM(A) || hasPM(B)) return null;
  const vars = allVars(A, B);
  if (!vars.length) return null;
  const complex = isComplex(A, B);
  const precision = precisionOf(a, b, ...Object.values(subs));
  const positive = identical(a, b, { ...opts, sign: 1 });
  if (positive === true && identical(a, b, { ...opts, sign: -1 }) === false) {
    const at = samplePoints(vars, SAMPLES, -1, [0.35, 2.65]).find((p) => {
      const m = meet(A, B, p, complex, precision);
      return m && m !== 'shape' && !agree([m], false);
    });
    return { at: at ?? {}, negative: true };
  }
  // the rest needs the sharp bounds, and is only looked for with the fast numbers
  if (upToConstant || complex || (precision !== 'exact' && precision !== 'written')) return null;
  const pts = [...samplePoints(vars, SAMPLES, 1, [0.35, 2.65]), ...samplePoints(vars, SAMPLES, 1, [1.5, 12]), ...otherPoints(vars)];
  const met = (where ? pts.filter(where) : pts).flatMap((p) => {
    const m = meet(A, B, p, false, precision, true);
    return m && m !== 'shape' ? [{ p, off: Math.abs(m.diffs[0]), allowed: m.allowed[0] }] : [];
  });
  const bad = met.filter((x) => x.off > x.allowed);
  if (!bad.length) return null;
  // agreeing counts only where a difference as large as at the other points would have shown:
  // next to x^{20} = 10^{40} nobody sees an x that was left out
  const least = Math.min(...bad.map((x) => x.off));
  if (met.filter((x) => x.off <= x.allowed && x.allowed < 1e-3 * least).length < 3) return null;
  return { at: simplePoint(vars, (p) => differAt(A, B, p, precision) === true && (!where || where(p))) ?? bad[0].p, negative: false };
}

/** Do the sides differ at the point? null when that cannot be told quickly. */
function differAt(A: Expr, B: Expr, p: Record<string, number>, precision: Precision): boolean | null {
  const m = meet(A, B, p, false, precision, true);
  return m && m !== 'shape' ? !agree([m], false) : null;
}

/** A point with small whole numbers for which `test` holds: easier to try by hand than a random one. */
function simplePoint(vars: string[], test: (p: Record<string, number>) => boolean): Record<string, number> | null {
  const whole = [1, -1, 2, -2, 3, -3, 4, 5, -5, 10, -10, 25, -25, 100, -100];
  const rand = randomNumbers(SEED);
  for (let k = 0; k < (vars.length === 1 ? whole.length : 60); k++) {
    const p = Object.fromEntries(vars.map((v) => [v, vars.length === 1 ? whole[k] : whole[Math.floor(rand() * 6)]]));
    if (test(p)) return p;
  }
  return null;
}

/**
 * For a step in one letter that holds in part: the end of the half-line where it holds, such as
 * { from: 3 } for \\sqrt{(x-3)^2} = x - 3. null when it is not one half-line.
 */
export function holdsFrom(a: Expr, b: Expr, subs: SubstitutionMap = {}): { side: 'above' | 'below'; end: number } | null {
  const A = sym(a, subs);
  const B = sym(b, subs);
  const [v, ...rest] = allVars(A, B);
  if (!v || rest.length) return null;
  const precision = precisionOf(a, b, ...Object.values(subs));
  const holds = (x: number) => {
    const d = differAt(A, B, { [v]: x }, precision);
    return d === null ? null : !d;
  };
  const seen: [number, boolean][] = [];
  for (let k = -40; k < 40; k++) {
    const x = k + 0.4142;
    const h = holds(x);
    if (h !== null) seen.push([x, h]);
  }
  const changes = seen.slice(1).flatMap(([, h], i) => (h !== seen[i][1] ? [i] : []));
  if (seen.length < 40 || changes.length !== 1) return null;
  const before = seen[changes[0]][1];
  let lo = seen[changes[0]][0];
  let hi = seen[changes[0] + 1][0];
  for (let k = 0; k < 60; k++) {
    const mid = (lo + hi) / 2;
    if (holds(mid) === before) lo = mid;
    else hi = mid;
  }
  // at the end itself both sides agree to within rounding, a little to either side of it
  const near = Math.round(lo * 12) / 12;
  return { side: before ? 'below' : 'above', end: Math.abs(near - lo) < 1e-6 ? near : lo };
}

/**
 * Does `a` exist somewhere that `b` does not? True when `a` is a real number and `b` is not at
 * three or more of the points tried, on both sides of 0.
 */
export function existsWhereOtherDoesNot(a: Expr, b: Expr, subs: SubstitutionMap = {}, where?: (pt: Record<string, number>) => boolean): boolean {
  const A = sym(a, subs);
  const B = sym(b, subs);
  if (!A.isValid || !B.isValid) return false;
  const vars = allVars(A, B);
  if (!vars.length) return false;
  const real = (e: Expr, p: Record<string, number>) => {
    const v = numAt(e, p);
    return v.length > 0 && v.every(Number.isFinite);
  };
  let missing = 0;
  for (const p of [...samplePoints(vars, SAMPLES, -1, [0.35, 2.65]), ...otherPoints(vars).slice(0, 20)]) {
    if ((!where || where(p)) && real(A, p) && !real(B, p) && ++missing >= 3) return true;
  }
  return false;
}

/** If a / b is a nonzero constant, return it; otherwise null. */
export function constantRatio(a: Expr, b: Expr, subs: SubstitutionMap = {}): number | null {
  const A = sym(a, subs);
  const B = sym(b, subs);
  const vars = allVars(A, B);
  const pts = vars.length ? samplePoints(vars, SAMPLES, 1, [0.35, 2.65]) : [{}];
  const r = pts.map((p) => num(A, p) / num(B, p)).filter(Number.isFinite);
  if (r.length < (vars.length ? 3 : 1)) return null;
  const ok = r[0] !== 0 && r.every((x) => Math.abs(x - r[0]) < TOL * Math.abs(r[0]));
  return ok ? r[0] : null;
}

/** One random point for the given variables (used to measure a constant offset). */
export function onePoint(vars: string[]): Record<string, number> {
  return samplePoints(vars, 1, 1, [0.35, 2.65])[0];
}

/** A number for a message: whole, a simple fraction or a root when it is one, else rounded. Small and large ones as a power of ten. */
export function fmt(x: number): string {
  if (!Number.isFinite(x)) return '?';
  const size = Math.abs(x);
  if (x !== 0 && (size < 1e-3 || size >= 1e7) && !(size < 1e15 && Number.isInteger(x) && String(size).replace(/0+$/, '').length > 4)) {
    const [mantissa, exponent] = x.toExponential(3).split('e');
    const m = String(Number(mantissa));
    const ten = `10^{${Number(exponent)}}`;
    return m === '1' ? ten : m === '-1' ? `-${ten}` : `${m} \\cdot ${ten}`;
  }
  const near = (a: number, b: number) => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a));
  if (x === 0 || (Math.round(x) !== 0 && near(x, Math.round(x)))) return String(Math.round(x));
  for (const d of [2, 3, 4, 5, 6, 8, 10, 12]) {
    const n = Math.round(x * d);
    if (n !== 0 && Math.abs(x * d - n) < 1e-9) return n < 0 ? `-\\frac{${-n}}{${d}}` : `\\frac{${n}}{${d}}`;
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
      if (mentions(['List', rest], PM)) return null;
      signed.push(`${sign} ${tex(ce.box(rest.length === 1 ? rest[0] : ['Multiply', ...rest]))}`);
      continue;
    }
    if (mentions(['List', t], PM)) return null;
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
