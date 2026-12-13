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

// General solutions with an integer parameter: "x = \frac{\pi}{3} + 2\pi n, n \in \mathbb{Z}".
// Checked by numbers in a window: every branch must solve the equation for every integer n,
// and every solution in the window must come from some branch.

import { fmt, num, tex, type Expr } from './engine';
import type { Diagnosis } from './types';

/** The number set written for the parameter ("n \in \mathbb{Z}"), or null if none is written. */
export type ParamSet = 'Z' | 'N' | 'R' | 'Q' | 'C' | null;

const SETS: Record<string, Exclude<ParamSet, null>> = { Z: 'Z', N: 'N', R: 'R', Q: 'Q', C: 'C', 'ℤ': 'Z', 'ℕ': 'N', 'ℝ': 'R', 'ℚ': 'Q', 'ℂ': 'C' };

/** Reads "n \in \mathbb{Z}" (or ℤ) for the parameter from the line. */
export function paramSet(raw: string, param: string): ParamSet {
  const re = new RegExp(`(?<![a-zA-Z\\\\])${param}\\s*(?:\\\\in|∈)\\s*(?:\\\\mathbb\\s*\\{?\\s*([ZNRQC])|([ℤℕℝℚℂ]))`);
  const m = raw.match(re);
  return m ? SETS[m[1] ?? m[2]] : null;
}

/** A number as a multiple of π when it is one: "\frac{2\pi}{3}", otherwise a decimal. */
export function piFmt(x: number): string {
  if (Math.abs(x) < 1e-9) return '0';
  const r = x / Math.PI;
  for (let d = 1; d <= 12; d++) {
    const k = Math.round(r * d);
    if (k !== 0 && Math.abs(r * d - k) < 1e-7) {
      const sign = k < 0 ? '-' : '';
      const a = Math.abs(k);
      const top = a === 1 ? '\\pi' : `${a}\\pi`;
      return d === 1 ? `${sign}${top}` : `${sign}\\frac{${top}}{${d}}`;
    }
  }
  return fmt(x);
}

const LOW = -9.7;
const HIGH = 11.3;
const TOL = 1e-7;

/** Roots of f in the window: sign changes, and touching zeros (local minima of |f| at 0). */
function roots(f: (x: number) => number): number[] | null {
  const n = 1400;
  const step = (HIGH - LOW) / n;
  const xs = Array.from({ length: n + 1 }, (_, k) => LOW + k * step);
  const ys = xs.map(f);
  if (ys.filter(Number.isFinite).length < n / 2) return null;
  const found: number[] = [];
  const add = (x: number) => {
    if (Math.abs(f(x)) < TOL && !found.some((y) => Math.abs(x - y) < 1e-6)) found.push(x);
  };
  for (let k = 0; k < n; k++) {
    const [a, b] = [ys[k], ys[k + 1]];
    if (!Number.isFinite(a) || !Number.isFinite(b)) continue;
    if (a === 0) add(xs[k]);
    if (a * b < 0) {
      let [lo, hi, flo] = [xs[k], xs[k + 1], a];
      for (let it = 0; it < 50; it++) {
        const mid = (lo + hi) / 2;
        const fm = f(mid);
        if (!Number.isFinite(fm)) break;
        if (fm * flo <= 0) hi = mid;
        else [lo, flo] = [mid, fm];
      }
      add((lo + hi) / 2); // a pole (tan) is a sign change too, but |f| is large there and it is dropped
    }
    // a touching zero: |f| has a small local minimum
    if (k > 0 && Math.abs(a) < 1e-2 && Math.abs(a) <= Math.abs(ys[k - 1]) && Math.abs(a) <= Math.abs(b)) {
      let [lo, hi] = [xs[k - 1], xs[k + 1]];
      for (let it = 0; it < 80; it++) {
        const m1 = lo + (hi - lo) / 3;
        const m2 = hi - (hi - lo) / 3;
        if (Math.abs(f(m1)) < Math.abs(f(m2))) hi = m2;
        else lo = m1;
      }
      add((lo + hi) / 2);
    }
  }
  return found.sort((p, q) => p - q);
}

export interface GeneralResult {
  /** Empty when the general solution is right. */
  diagnoses: { severity: 'error' | 'warning'; diagnosis: Diagnosis }[];
  /** True when the check could not be made. */
  undecided?: boolean;
}

/**
 * Checks "v = r_k(param)" for every k against the equation f(v) = 0.
 * @param branches the right sides, one per branch (a "±" already split in two)
 */
export function checkGeneral(f: Expr, v: string, branches: Expr[], param: string, set: ParamSet): GeneralResult {
  const out: GeneralResult = { diagnoses: [] };
  if (set === 'R' || set === 'Q' || set === 'C') {
    out.diagnoses.push({ severity: 'error', diagnosis: { kind: 'parameter-set', param, set: `\\mathbb{${set}}` } });
  }
  const ns = Array.from({ length: 161 }, (_, k) => k - 80).filter((n) => set !== 'N' || n >= 0);
  const fv = (x: number) => num(f, { [v]: x });
  // the points each branch gives, nearest n first
  const points: { x: number; k: number; n: number }[] = [];
  branches.forEach((r, k) => {
    for (const n of [...ns].sort((p, q) => Math.abs(p) - Math.abs(q) || q - p)) {
      const x = num(r, { [param]: n });
      if (Number.isFinite(x) && x > LOW - 1 && x < HIGH + 1) points.push({ x, k, n });
    }
  });
  if (!points.length) return { diagnoses: out.diagnoses, undecided: true };
  const bad = points.find((p) => p.x >= LOW && p.x <= HIGH && !(Math.abs(fv(p.x)) < TOL));
  if (bad) {
    out.diagnoses.push({
      severity: 'error',
      diagnosis: { kind: 'general-solution-wrong', variable: v, branch: tex(branches[bad.k]), param, n: bad.n, point: piFmt(bad.x) },
    });
    return out;
  }
  const rs = roots(fv);
  if (!rs) return { diagnoses: out.diagnoses, undecided: true };
  const missing = rs.filter((x) => !points.some((p) => Math.abs(p.x - x) < 1e-6));
  if (missing.length) {
    // the missing solution nearest 0 first
    const shown = [...missing].sort((p, q) => Math.abs(p) - Math.abs(q)).slice(0, 3).map(piFmt);
    out.diagnoses.push({ severity: 'warning', diagnosis: { kind: 'general-solution-missing', variable: v, missing: shown } });
  }
  return out;
}
