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

// A fast numeric evaluator for the sample points of the identity test (engine.ts). Most of a
// check's time went to the Compute Engine working an expression out symbolically again at
// every point. This turns the MathJSON of an expression into plain JavaScript closures once,
// for the common real functions only. It never uses eval (the app's content security policy
// forbids it). Anything it does not know, and any point where its answer is not a finite real
// number, goes back to the Compute Engine, so a result can only differ where both are finite
// and the closures compute the same formula: tests compare the two over the whole suite.

type Fn = (pt: Record<string, number>) => number;

class Unsupported extends Error {}

/** Nodes and weights of the 5-point Gauss–Legendre rule on [-1, 1]. */
export const GL5: [number, number][] = [
  [0, 0.5688888888888889],
  [-0.5384693101056831, 0.47862867049936647],
  [0.5384693101056831, 0.47862867049936647],
  [-0.906179845938664, 0.2369268850561891],
  [0.906179845938664, 0.2369268850561891],
];

/**
 * A definite integral inside an expression ("x^3 \\ln(x+1) - \\int_0^x …"): its integrand, variable
 * and limits, when it has that form.
 */
function integralParts(args: unknown[]): { body: unknown; v: string; lo: unknown; hi: unknown } | null {
  const [fn, lim] = args;
  if (args.length !== 2 || !Array.isArray(fn) || fn[0] !== 'Function' || fn.length !== 3 || typeof fn[2] !== 'string') return null;
  if (!Array.isArray(lim) || lim[0] !== 'Limits' || lim.length !== 4 || lim[1] !== fn[2] || lim[2] === 'Nothing' || lim[3] === 'Nothing') return null;
  const body = Array.isArray(fn[1]) && fn[1][0] === 'Block' ? (fn[1].length === 2 ? fn[1][1] : null) : fn[1];
  return body === null ? null : { body, v: fn[2], lo: lim[2], hi: lim[3] };
}

/**
 * ∫_a^b f by Gauss–Legendre with 24 and 48 pieces: the value when the two agree, else NaN (a pole,
 * a kink, a root at an end: the Compute Engine's to work out).
 */
function integrate(f: (x: number) => number, a: number, b: number): number {
  if (!Number.isFinite(a) || !Number.isFinite(b)) return NaN;
  let most = 0;
  let total = 0;
  const rule = (n: number) => {
    const h = (b - a) / n;
    let sum = 0;
    most = total = 0;
    for (let k = 0; k < n; k++)
      for (const [t, w] of GL5) {
        const y = f(a + (k + 0.5) * h + (t * h) / 2);
        sum += (w * h * y) / 2;
        most = Math.max(most, Math.abs(y));
        total += Math.abs(y);
      }
    return sum;
  };
  const coarse = rule(24);
  const fine = Number.isFinite(coarse) ? rule(48) : NaN;
  // next to a pole between two pieces the two sides cancel, and both rules agree on a value there is not
  const steep = most > 20 * (total / 240);
  if (!steep && Math.abs(coarse - fine) < 1e-10 * (1 + Math.abs(fine))) return fine;
  if (poleInside(f, a, b)) throw new NoValue();
  return steep && Math.abs(coarse - fine) < 1e-10 * (1 + Math.abs(fine)) ? fine : NaN;
}

/** The expression has no value at the point, for certain: an integral over a pole. */
export class NoValue extends Error {}

/** Does f grow like 1/x or faster at a point inside (a, b)? Then its integral has no value. */
function poleInside(f: (x: number) => number, a: number, b: number): boolean {
  const n = 64;
  const h = (b - a) / n;
  const size = (k: number) => Math.abs(f(a + (k + 0.5) * h));
  let top = 0;
  for (let k = 1; k < n; k++) if (size(k) > size(top)) top = k;
  if (top === 0 || top === n - 1 || !Number.isFinite(size(top))) return false;
  let [lo, hi] = [a + (top - 0.5) * h, a + (top + 1.5) * h];
  for (let k = 0; k < 90; k++) {
    const [p, q] = [lo + (hi - lo) / 3, hi - (hi - lo) / 3];
    if (Math.abs(f(p)) < Math.abs(f(q))) lo = p;
    else hi = q;
  }
  // 1/x has reached 10^{15} here, 1/\\sqrt{x} only 10^8
  const v = Math.abs(f((lo + hi) / 2));
  return v === Infinity || v > 1e12 * (1 + size(0) + size(n - 1));
}

/** Near a pole of tan, cot, sec, csc the last digits depend on rounding: the Compute Engine decides there. */
const nearPole = (v: number) => (Math.abs(v) > 1e4 ? NaN : v);

const UNARY: Record<string, (x: number) => number> = {
  Sqrt: Math.sqrt,
  Exp: Math.exp,
  Ln: Math.log,
  Lb: Math.log2,
  Lg: Math.log10,
  Sin: Math.sin,
  Cos: Math.cos,
  Tan: (x) => nearPole(Math.tan(x)),
  Cot: (x) => nearPole(1 / Math.tan(x)),
  Sec: (x) => nearPole(1 / Math.cos(x)),
  Csc: (x) => nearPole(1 / Math.sin(x)),
  Arcsin: Math.asin,
  Arccos: Math.acos,
  Arctan: Math.atan,
  Sinh: Math.sinh,
  Cosh: Math.cosh,
  Tanh: Math.tanh,
  Abs: Math.abs,
  Negate: (x) => -x,
  Square: (x) => x * x,
};

const SYMBOLS: Record<string, number> = { Pi: Math.PI, ExponentialE: Math.E, Half: 0.5 };

function build(j: unknown, consts: Record<string, number>): Fn {
  if (typeof j === 'number') return () => j;
  if (typeof j === 'string') {
    if (j in SYMBOLS) {
      const v = SYMBOLS[j];
      return () => v;
    }
    if (!/^[A-Za-z_][\w]*$/.test(j) || j === 'ImaginaryUnit' || j === 'NaN' || j.endsWith('Infinity')) throw new Unsupported();
    const fixed = consts[j];
    return (pt) => pt[j] ?? fixed ?? NaN;
  }
  if (j && typeof j === 'object' && !Array.isArray(j)) {
    const n = Number((j as { num?: unknown }).num);
    if (!Number.isFinite(n)) throw new Unsupported();
    return () => n;
  }
  if (!Array.isArray(j) || typeof j[0] !== 'string') throw new Unsupported();
  const [op, ...args] = j as [string, ...unknown[]];
  if (op === 'Integrate') {
    const I = integralParts(args);
    if (!I) throw new Unsupported();
    const [g, lo, hi] = [I.body, I.lo, I.hi].map((x) => build(x, consts));
    return (pt) => {
      const at = { ...pt };
      return integrate((x) => ((at[I.v] = x), g(at)), lo(pt), hi(pt));
    };
  }
  const f = args.map((a) => build(a, consts));
  const un = UNARY[op];
  if (un && f.length === 1) {
    const [a] = f;
    return (pt) => un(a(pt));
  }
  switch (op) {
    case 'Add':
      if (f.length === 2) return (pt) => f[0](pt) + f[1](pt);
      return (pt) => f.reduce((s, g) => s + g(pt), 0);
    case 'Subtract':
      if (f.length !== 2) break;
      return (pt) => f[0](pt) - f[1](pt);
    case 'Multiply':
      if (f.length === 2) return (pt) => f[0](pt) * f[1](pt);
      return (pt) => f.reduce((s, g) => s * g(pt), 1);
    case 'Divide':
    case 'Rational':
      if (f.length !== 2) break;
      return (pt) => f[0](pt) / f[1](pt);
    case 'Power':
      if (f.length !== 2) break;
      // a negative base with a fractional power: the Compute Engine decides (real roots)
      return (pt) => {
        const b = f[0](pt);
        const e = f[1](pt);
        return b < 0 && !Number.isInteger(e) ? NaN : b ** e;
      };
    case 'Root':
      if (f.length !== 2) break;
      return (pt) => {
        const x = f[0](pt);
        return x < 0 ? NaN : x ** (1 / f[1](pt));
      };
    case 'Log':
      if (f.length === 1) return (pt) => Math.log10(f[0](pt));
      if (f.length === 2) return (pt) => Math.log(f[0](pt)) / Math.log(f[1](pt));
      break;
  }
  throw new Unsupported();
}

/** A JavaScript function for the expression's MathJSON, or null if it uses something unknown. */
export function fastFunction(json: unknown, consts: Record<string, number>): Fn | null {
  try {
    return build(json, consts);
  } catch (e) {
    if (e instanceof Unsupported) return null;
    throw e;
  }
}

// Complex numbers, for the numerical check of definite integrals (engine.ts, `quad`): an integrand
// written with e^{ix} has complex values along the way, and the Compute Engine took about a
// millisecond a point, hundreds of points an integral. Same rule as above: anything unknown is
// left to the Compute Engine, and so is any point where the answer is not finite.

type C = [number, number];
type CFn = (pt: Record<string, number>) => C;

const cmul = (a: C, b: C): C => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]];
const cdiv = (a: C, b: C): C => {
  const d = b[0] * b[0] + b[1] * b[1];
  return [(a[0] * b[0] + a[1] * b[1]) / d, (a[1] * b[0] - a[0] * b[1]) / d];
};
const cexp = ([a, b]: C): C => {
  const r = Math.exp(a);
  return b === 0 ? [r, 0] : [r * Math.cos(b), r * Math.sin(b)];
};
const NAN: C = [NaN, NaN];
/** The square root with a real part that is not negative, as the Compute Engine takes it. */
const csqrt = ([a, b]: C): C => {
  if (b === 0) return a >= 0 ? [Math.sqrt(a), 0] : [0, Math.sqrt(-a)];
  const r = Math.hypot(a, b);
  return [Math.sqrt((r + a) / 2), Math.sign(b) * Math.sqrt((r - a) / 2)];
};
const cln = ([a, b]: C): C => [Math.log(Math.hypot(a, b)), Math.atan2(b, a)];

/** z^n for a whole number n (at most 64 either way), by repeated squaring. */
function cpowInt(z: C, n: number): C {
  if (Math.abs(n) > 64) return NAN;
  let out: C = [1, 0];
  let base = z;
  for (let k = Math.abs(n); k > 0; k >>= 1) {
    if (k & 1) out = cmul(out, base);
    base = cmul(base, base);
  }
  return n < 0 ? cdiv([1, 0], out) : out;
}

const CUNARY: Record<string, (z: C) => C> = {
  Negate: ([a, b]) => [-a, -b],
  Square: (z) => cmul(z, z),
  Exp: cexp,
  Sin: ([a, b]) => [Math.sin(a) * Math.cosh(b), Math.cos(a) * Math.sinh(b)],
  Cos: ([a, b]) => [Math.cos(a) * Math.cosh(b), -Math.sin(a) * Math.sinh(b)],
  Sinh: ([a, b]) => [Math.sinh(a) * Math.cos(b), Math.cosh(a) * Math.sin(b)],
  Cosh: ([a, b]) => [Math.cosh(a) * Math.cos(b), Math.sinh(a) * Math.sin(b)],
  Abs: ([a, b]) => [Math.hypot(a, b), 0],
  Ln: cln,
};

function cbuild(j: unknown, consts: Record<string, number>): CFn {
  if (j === 'ImaginaryUnit') return () => [0, 1];
  if (Array.isArray(j) && j[0] === 'Complex' && j.length === 3) {
    const v: C = [build(j[1], consts)({}), build(j[2], consts)({})]; // numbers, or fractions such as 1/2
    if (!v.every(Number.isFinite)) throw new Unsupported();
    return () => v;
  }
  if (!Array.isArray(j)) {
    const f = build(j, consts); // numbers, constants and letters are real
    return (pt) => [f(pt), 0];
  }
  if (typeof j[0] !== 'string') throw new Unsupported();
  const [op, ...args] = j as [string, ...unknown[]];
  if (op === 'Integrate') {
    const I = integralParts(args);
    if (!I) throw new Unsupported();
    const g = cbuild(I.body, consts);
    const [lo, hi] = [build(I.lo, consts), build(I.hi, consts)];
    return (pt) => {
      const at = { ...pt };
      const part = (i: 0 | 1) => integrate((x) => ((at[I.v] = x), g(at)[i]), lo(pt), hi(pt));
      return [part(0), part(1)];
    };
  }
  if (op === 'Power' && args.length === 2 && args[0] === 'ExponentialE') {
    const e = cbuild(args[1], consts);
    return (pt) => cexp(e(pt));
  }
  const f = args.map((a) => cbuild(a, consts));
  const cu = CUNARY[op];
  if (cu && f.length === 1) {
    const [a] = f;
    return (pt) => cu(a(pt));
  }
  // the real functions, on real values only; anything else goes to the Compute Engine
  if (op === 'Sqrt' && f.length === 1) return (pt) => csqrt(f[0](pt));
  const un = UNARY[op];
  if (un && f.length === 1) {
    const [a] = f;
    return (pt) => {
      const z = a(pt);
      return z[1] === 0 ? [un(z[0]), 0] : NAN;
    };
  }
  switch (op) {
    case 'Add':
      return (pt) => f.reduce<C>((s, g) => {
        const z = g(pt);
        return [s[0] + z[0], s[1] + z[1]];
      }, [0, 0]);
    case 'Subtract':
      if (f.length !== 2) break;
      return (pt) => {
        const a = f[0](pt);
        const b = f[1](pt);
        return [a[0] - b[0], a[1] - b[1]];
      };
    case 'Multiply':
      return (pt) => f.reduce<C>((s, g) => cmul(s, g(pt)), [1, 0]);
    case 'Divide':
    case 'Rational':
      if (f.length !== 2) break;
      return (pt) => cdiv(f[0](pt), f[1](pt));
    case 'Power':
      if (f.length !== 2) break;
      return (pt) => {
        const b = f[0](pt);
        const e = f[1](pt);
        if (e[1] !== 0) return NAN;
        if (Number.isInteger(e[0])) return cpowInt(b, e[0]);
        // a real power of a positive real number; the rest is the Compute Engine's
        return b[1] === 0 && b[0] >= 0 ? [b[0] ** e[0], 0] : NAN;
      };
  }
  throw new Unsupported();
}

/** Like `fastFunction`, with complex values: [re, im]. Null if the expression uses something unknown. */
export function fastComplexFunction(json: unknown, consts: Record<string, number>): CFn | null {
  try {
    return cbuild(json, consts);
  } catch (e) {
    if (e instanceof Unsupported) return null;
    throw e;
  }
}

// How exact is a value? The identity test must tell "different" from "rounded differently", and the
// size of the result alone does not say it: 10^9 + x - 10^9 is small but known to few digits, and
// 1.6·10^{-19} is small and known to all of them. So a value can be worked out together with a
// bound on its rounding error, in units of the machine's precision (a running error bound).

/** A value and the size its rounding error is relative to: the error is at most a few ε · size. */
export type Sized = [value: number, size: number];
type SFn = (pt: Record<string, number>) => Sized;

/** |f'(x)|, for how an error in x grows through f. Missing: not used with sizes. */
const SLOPE: Record<string, (x: number) => number> = {
  Sqrt: (x) => (x > 0 ? 0.5 / Math.sqrt(x) : 0),
  Exp: Math.exp,
  Ln: (x) => 1 / x,
  Lb: (x) => 1 / (x * Math.LN2),
  Lg: (x) => 1 / (x * Math.LN10),
  Sin: Math.cos,
  Cos: Math.sin,
  Tan: (x) => 1 / Math.cos(x) ** 2,
  Cot: (x) => 1 / Math.sin(x) ** 2,
  Sec: (x) => Math.sin(x) / Math.cos(x) ** 2,
  Csc: (x) => Math.cos(x) / Math.sin(x) ** 2,
  Arcsin: (x) => 1 / Math.sqrt(Math.max(1e-16, 1 - x * x)),
  Arccos: (x) => 1 / Math.sqrt(Math.max(1e-16, 1 - x * x)),
  Arctan: (x) => 1 / (1 + x * x),
  Sinh: Math.cosh,
  Cosh: Math.sinh,
  Tanh: (x) => 1 / Math.cosh(x) ** 2,
  Abs: () => 1,
  Negate: () => 1,
  Square: (x) => 2 * x,
};

function sbuild(j: unknown, consts: Record<string, number>): SFn {
  if (!Array.isArray(j)) {
    const f = build(j, consts);
    return (pt) => {
      const v = f(pt);
      return [v, Math.abs(v)];
    };
  }
  if (typeof j[0] !== 'string') throw new Unsupported();
  const [op, ...args] = j as [string, ...unknown[]];
  if (op === 'Integrate') {
    // the size of the integrand over the interval; the engine compares integrals more loosely
    const g = build(j, consts);
    const I = integralParts(args);
    if (!I) throw new Unsupported();
    const size = build(I.body, consts);
    const lo = build(I.lo, consts);
    const hi = build(I.hi, consts);
    return (pt) => {
      const v = g(pt);
      const [a, b] = [lo(pt), hi(pt)];
      let most = 0;
      for (let k = 1; k < 16; k++) most = Math.max(most, Math.abs(size({ ...pt, [I.v]: a + ((b - a) * k) / 16 })));
      return [v, Math.abs(v) + most * Math.abs(b - a)];
    };
  }
  const f = args.map((a) => sbuild(a, consts));
  const un = UNARY[op];
  if (un && f.length === 1) {
    const slope = SLOPE[op];
    const [a] = f;
    return (pt) => {
      const [x, m] = a(pt);
      const v = un(x);
      return [v, Math.abs(v) + Math.abs(slope(x)) * m];
    };
  }
  const power = (b: Sized, e: Sized): Sized => {
    if (b[0] < 0 && !Number.isInteger(e[0])) return [NaN, NaN];
    const v = b[0] ** e[0];
    if (b[0] === 0) return [v, Math.abs(v)];
    const own = Math.abs(v) * (1 + Math.abs(e[0] / b[0]) * b[1]);
    // a whole exponent written as a number is exact
    return [v, Number.isInteger(e[0]) && e[1] === Math.abs(e[0]) ? own : own + Math.abs(v * Math.log(Math.abs(b[0]))) * e[1]];
  };
  const div = (a: Sized, b: Sized): Sized => {
    const v = a[0] / b[0];
    return [v, Math.abs(v) + a[1] / Math.abs(b[0]) + Math.abs(v / b[0]) * b[1]];
  };
  switch (op) {
    case 'Add':
      return (pt) => {
        let v = 0;
        let m = 0;
        for (const g of f) {
          const s = g(pt);
          v += s[0];
          m += s[1];
        }
        return [v, m];
      };
    case 'Subtract':
      if (f.length !== 2) break;
      return (pt) => {
        const a = f[0](pt);
        const b = f[1](pt);
        return [a[0] - b[0], a[1] + b[1]];
      };
    case 'Multiply':
      return (pt) => {
        let v = 1;
        let m = 0;
        for (const g of f) {
          const s = g(pt);
          m = m * Math.abs(s[0]) + Math.abs(v) * s[1];
          v *= s[0];
        }
        return [v, m];
      };
    case 'Divide':
    case 'Rational':
      if (f.length !== 2) break;
      return (pt) => div(f[0](pt), f[1](pt));
    case 'Power':
      if (f.length !== 2) break;
      return (pt) => power(f[0](pt), f[1](pt));
    case 'Root':
      if (f.length !== 2) break;
      return (pt) => {
        const x = f[0](pt);
        return x[0] < 0 ? [NaN, NaN] : power(x, div([1, 1], f[1](pt)));
      };
    case 'Log': {
      const ln = ([x, m]: Sized): Sized => [Math.log(x), Math.abs(Math.log(x)) + m / Math.abs(x)];
      if (f.length === 1) return (pt) => div(ln(f[0](pt)), [Math.LN10, Math.LN10]);
      if (f.length === 2) return (pt) => div(ln(f[0](pt)), ln(f[1](pt)));
      break;
    }
  }
  throw new Unsupported();
}

/** Like `fastFunction`, with the size each value's rounding error is relative to. */
export function sizedFunction(json: unknown, consts: Record<string, number>): SFn | null {
  try {
    return sbuild(json, consts);
  } catch (e) {
    if (e instanceof Unsupported) return null;
    throw e;
  }
}
