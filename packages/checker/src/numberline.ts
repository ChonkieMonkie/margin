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

// One letter along the whole number line: where an expression is zero, changes sign or stops being
// a real number, and where it goes to infinity. By numbers only, with the fast evaluator and its
// error bounds (fastnum.ts).

import { hasFastNumbers, sizedAt, type Expr } from './engine';
import { mentions } from './mathjson';

/** Steps outwards from 0 on both sides: fine where most answers are, then by a factor up to 10^{12} and down to 10^{-12}. */
const LINE = (() => {
  const half: number[] = [];
  for (let k = -12; k < -1; k++) for (const m of [1.07, 3.3]) half.push(m * 10 ** k);
  for (let x = 0.13; x < 25; x += 0.35) half.push(x);
  for (let x = 25.3; x < 1e12; x *= 1.6) half.push(x);
  return [...half.map((x) => -x).reverse(), 0, ...half];
})();

/**
 * Where a difference changes sign, is zero or stops being a real number, on the whole number line:
 * an inequality can only change between true and false there.
 */
export function turningPoints(f: Expr, v: string, rest: Record<string, number>): number[] {
  const at = (x: number): number => {
    const s = sizedAt(f, { ...rest, [v]: x });
    return !s ? NaN : Math.abs(s[0]) <= 1e-13 * s[1] ? 0 : s[0];
  };
  const kind = (y: number) => (Number.isNaN(y) ? 2 : Math.sign(y));
  const out: number[] = [];
  const ys = LINE.map(at);
  for (let i = 0; i < LINE.length; i++) {
    if (ys[i] === 0) out.push(LINE[i]);
    if (i === 0 || kind(ys[i]) === kind(ys[i - 1])) {
      // a zero without a change of sign: x^2 \le 0, (x - 2)^2 > 0
      if (i > 0 && i + 1 < LINE.length && !Number.isNaN(ys[i + 1]) && Math.abs(ys[i]) <= Math.abs(ys[i - 1]) && Math.abs(ys[i]) <= Math.abs(ys[i + 1])) {
        let [lo, hi] = [LINE[i - 1], LINE[i + 1]];
        for (let k = 0; k < 80; k++) {
          const a = lo + (hi - lo) * 0.382;
          const b = lo + (hi - lo) * 0.618;
          if (Math.abs(at(a)) < Math.abs(at(b))) hi = b;
          else lo = a;
        }
        const x = tidy((lo + hi) / 2, 1e-6);
        if (at(x) === 0) out.push(x);
      }
      continue;
    }
    if (ys[i] === 0 || ys[i - 1] === 0) continue;
    let [lo, hi] = [LINE[i - 1], LINE[i]];
    const left = kind(ys[i - 1]);
    for (let k = 0; k < 100; k++) {
      const mid = (lo + hi) / 2;
      if (kind(at(mid)) === left) lo = mid;
      else hi = mid;
    }
    out.push(tidy((lo + hi) / 2, 1e-12));
  }
  return out;
}

/** 2.9999999999 as 3, 0.3333333333 as 1/3. */
function tidy(x: number, tol: number): number {
  for (const d of [1, 2, 3, 4, 5, 6, 8, 10]) {
    const n = Math.round(x * d) / d;
    if (n !== 0 && Math.abs(n - x) <= tol * Math.abs(n)) return n;
  }
  return Math.abs(x) < 1e-13 ? 0 : x;
}

/**
 * The real solutions of f = 0 by scanning the number line, for equations the solver gives up on
 * (cos x = x). null when they cannot all be told apart: a function the fast evaluator does not
 * know, or so many that there may be infinitely many.
 */
export function scannedRoots(f: Expr, v: string): number[] | null {
  if (!hasFastNumbers(f)) return null;
  const found = turningPoints(f, v, {}).filter((x) => {
    const s = sizedAt(f, { [v]: x });
    return s !== null && Math.abs(s[0]) <= 1e-9 * s[1];
  });
  const roots = found.sort((p, q) => p - q).filter((x, i) => i === 0 || Math.abs(x - found[i - 1]) > 1e-9 * Math.max(1, Math.abs(x)));
  return roots.length && roots.length <= 6 ? roots : null;
}

/**
 * A point strictly inside (a, b) where the integral of f from a to b diverges: |f| grows there at
 * least as fast as 1/|x - c|. Weaker growth (1/√|x|, ln|x|) has a finite integral. null: none found.
 */
export function divergesInside(f: Expr, v: string, a: number, b: number): number | null {
  if (!hasFastNumbers(f) || !mentions(f.json, v) || !(a < b)) return null;
  const at = (x: number) => {
    const s = sizedAt(f, { [v]: x });
    return s ? Math.abs(s[0]) : Infinity;
  };
  const N = 400;
  const xs = Array.from({ length: N + 1 }, (_, i) => a + ((b - a) * i) / N);
  const ys = xs.map(at);
  for (let i = 1; i < N; i++) {
    if (ys[i] < ys[i - 1] || ys[i] < ys[i + 1]) continue;
    let [lo, hi] = [xs[i - 1], xs[i + 1]];
    for (let k = 0; k < 200 && hi - lo > 1e-15 * Math.max(1, Math.abs(lo)); k++) {
      const p = lo + (hi - lo) * 0.382;
      const q = lo + (hi - lo) * 0.618;
      if (at(p) > at(q)) hi = q;
      else lo = p;
    }
    const c = ys[i] === Infinity ? xs[i] : tidy((lo + hi) / 2, 1e-9);
    const width = Math.min(c - a, b - c);
    if (width <= 1e-6 * (b - a)) continue;
    // from both sides (one can be outside the domain): a hundred times closer, at least about a hundred times larger
    const grows = (sign: 1 | -1) => {
      const near = [1e-3, 1e-5, 1e-7].map((h) => at(c + sign * h * width));
      return near.every(Number.isFinite) && near[1] > 90 * near[0] && near[2] > 90 * near[1];
    };
    if (grows(1) || grows(-1)) return c;
  }
  return null;
}
