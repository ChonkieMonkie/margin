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

// Clearer diagnoses for improper integrals (user, 2026-12-14): an integral split into pieces that
// do not cover its interval exactly once, and a limit that goes to another point than the bound it
// replaces. Only asked for a link that is already known to be wrong, so neither can flag a correct step.

import { ce, num, tex, type Expr } from './engine';
import type { Diagnosis } from './types';

type J = unknown;
const INFINITE: Record<string, number> = { PositiveInfinity: Infinity, NegativeInfinity: -Infinity };

/** A bound as a number (±Infinity for ∞), or NaN when it is not a number. */
function bound(j: J): number {
  if (typeof j === 'string' && j in INFINITE) return INFINITE[j];
  if (Array.isArray(j) && j[0] === 'Negate' && typeof j[1] === 'string' && j[1] in INFINITE) return -INFINITE[j[1]];
  try {
    return num(ce.box(j as Parameters<typeof ce.box>[0]));
  } catch {
    return NaN;
  }
}
const same = (a: number, b: number) => a === b || Math.abs(a - b) <= 1e-9 * (1 + Math.abs(a));
const texOf = (j: J) => {
  const b = bound(j);
  if (b === Infinity) return '\\infty';
  if (b === -Infinity) return '-\\infty';
  return tex(ce.box(j as Parameters<typeof ce.box>[0]));
};

interface Piece {
  /** The integrand with its variable, as MathJSON text: pieces of one integral have the same. */
  f: string;
  lo: J;
  hi: J;
}

/** ∫_lo^hi f, as written. */
function piece(j: J): Piece | null {
  if (!Array.isArray(j) || j[0] !== 'Integrate' || !Array.isArray(j[1]) || j[1][0] !== 'Function') return null;
  const lim = j[2];
  if (!Array.isArray(lim) || lim[0] !== 'Limits' || lim.length !== 4 || lim[1] !== j[1][2]) return null;
  return { f: JSON.stringify(j[1]), lo: lim[2], hi: lim[3] };
}
const terms = (j: J): J[] => (Array.isArray(j) && j[0] === 'Add' ? j.slice(1) : [j]);

/** ∫_a^b f = ∫_a^c f + ∫_c^b f written with pieces that overlap, leave a gap, or start or end elsewhere. */
function splitDiagnosis(A: J, B: J): Diagnosis | null {
  const whole = piece(A);
  if (!whole) return null;
  const parts = terms(B).map(piece);
  if (parts.length < 2 || parts.some((p) => !p || p.f !== whole.f)) return null;
  const a = bound(whole.lo);
  const b = bound(whole.hi);
  const ps = (parts as Piece[]).map((p) => ({ p, lo: bound(p.lo), hi: bound(p.hi) }));
  if ([a, b, ...ps.flatMap((p) => [p.lo, p.hi])].some(Number.isNaN) || !(a < b) || ps.some((p) => !(p.lo < p.hi))) return null;
  ps.sort((x, y) => x.lo - y.lo);
  const w: [string, string] = [texOf(whole.lo), texOf(whole.hi)];
  if (!same(ps[0].lo, a)) return { kind: 'split-integral', whole: w, problem: 'start', from: texOf(ps[0].p.lo), to: w[0] };
  for (let k = 0; k + 1 < ps.length; k++) {
    const end = ps[k].hi;
    const next = ps[k + 1].lo;
    if (same(end, next)) continue;
    const [from, to] = end > next ? [ps[k + 1].p.lo, ps[k].p.hi] : [ps[k].p.hi, ps[k + 1].p.lo];
    return { kind: 'split-integral', whole: w, problem: end > next ? 'overlap' : 'gap', from: texOf(from), to: texOf(to) };
  }
  const last = ps[ps.length - 1];
  if (!same(last.hi, b)) return { kind: 'split-integral', whole: w, problem: 'end', from: texOf(last.p.hi), to: w[1] };
  return null;
}

/** lim_{c→p} ∫_c^b f in place of ∫_a^b f with p ≠ a (or the same at the upper bound). */
function limitPointDiagnosis(A: J, B: J): Diagnosis | null {
  const before = terms(A).map(piece).filter((p): p is Piece => !!p);
  if (!before.length) return null;
  for (const t of terms(B)) {
    if (!Array.isArray(t) || t[0] !== 'Limit' || !Array.isArray(t[1]) || t[1][0] !== 'Function' || typeof t[1][2] !== 'string') continue;
    const v = t[1][2];
    const body = Array.isArray(t[1][1]) && t[1][1][0] === 'Block' ? t[1][1][1] : t[1][1];
    const p = piece(body);
    if (!p) continue;
    const lower = p.lo === v && p.hi !== v;
    const upper = p.hi === v && p.lo !== v;
    if (!lower && !upper) continue;
    // the integral of the line before that it replaces: same integrand, same other bound
    const fixed = bound(lower ? p.hi : p.lo);
    const was = before.find((q) => q.f === p.f && same(bound(lower ? q.hi : q.lo), fixed));
    if (!was) continue;
    const want = lower ? was.lo : was.hi;
    const to = bound(t[2]);
    const r = bound(want);
    if (Number.isNaN(to) || Number.isNaN(r) || same(to, r)) continue;
    const side = (x: number, dir: J) => (!Number.isFinite(x) ? '' : dir === 1 ? '^{+}' : dir === -1 ? '^{-}' : '');
    const expected = `${texOf(want)}${Number.isFinite(r) ? (lower ? '^{+}' : '^{-}') : ''}`;
    return { kind: 'limit-point', variable: v, bound: texOf(want), expected, got: `${texOf(t[2])}${side(to, t[3])}` };
  }
  return null;
}

/** The clearer diagnosis for a wrong step with improper integrals, if one fits. */
export function improperDiagnosis(A: Expr, B: Expr): Diagnosis | null {
  try {
    return limitPointDiagnosis(A.json, B.json) ?? splitDiagnosis(A.json, B.json);
  } catch {
    return null;
  }
}
