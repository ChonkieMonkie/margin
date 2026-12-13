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
