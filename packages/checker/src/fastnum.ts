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
};

function cbuild(j: unknown, consts: Record<string, number>): CFn {
  if (j === 'ImaginaryUnit') return () => [0, 1];
  if (Array.isArray(j) && j[0] === 'Complex' && j.length === 3 && typeof j[1] === 'number' && typeof j[2] === 'number') {
    const v: C = [j[1], j[2]];
    return () => v;
  }
  if (!Array.isArray(j)) {
    const f = build(j, consts); // numbers, constants and letters are real
    return (pt) => [f(pt), 0];
  }
  if (typeof j[0] !== 'string') throw new Unsupported();
  const [op, ...args] = j as [string, ...unknown[]];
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
