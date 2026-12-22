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

// A correct step in the user's own form: the smallest change to the line as written (one sign,
// one term left out, one term replaced) that makes the step right. Every candidate is checked by
// the caller before it is used, so a correction is never shown unless it is right. A replaced
// term never does the step's work for the user: terms with an integral, a derivative, a limit or
// a sum are only flipped, and a line that is one term is never replaced as a whole.

import { findCall, hasI, heads, mentions } from './mathjson';
import { ce, exactly, num, symbolsOf, sym, tex, type Expr } from './engine';
import type { Diagnosis } from './types';

export interface Span {
  start: number;
  end: number;
  /** The first term of its group (no separator before it). */
  first: boolean;
  /** The group has more than one term. */
  many: boolean;
  text: string;
}

const SPACING = new Set(['\\,', '\\;', '\\:', '\\!', '\\ ', '\\quad', '\\qquad']);
// After these, a + or − is a sign, not a separator between terms.
const UNARY_AFTER = new Set(['^', '_', '=', '+', '-', ',', '\\cdot', '\\times', '\\pm', '\\mp', '\\div', '/']);

/** Where a delimiter after \left or \right ends: "(", "\{", "\langle". */
function delimiterEnd(s: string, j: number): number {
  while (s[j] === ' ') j++;
  if (s[j] !== '\\') return j + 1;
  if (/[a-zA-Z]/.test(s[j + 1] ?? '')) {
    j++;
    while (/[a-zA-Z]/.test(s[j] ?? '')) j++;
    return j;
  }
  return j + 2;
}

/** The terms of every group of a LaTeX string (the whole line, brackets, numerators, exponents …). */
export function termSpans(s: string): Span[] {
  const out: Span[] = [];
  type Group = { start: number; seps: number[] };
  const stack: Group[] = [{ start: 0, seps: [] }];
  let prev = '';
  const close = (end: number) => {
    const g = stack.pop();
    if (!g) return;
    const cuts = [g.start, ...g.seps, end];
    for (let k = 0; k + 1 < cuts.length; k++) {
      const text = s.slice(cuts[k], cuts[k + 1]);
      if (/[0-9a-zA-Z]/.test(text)) out.push({ start: cuts[k], end: cuts[k + 1], first: k === 0, many: cuts.length > 2, text });
    }
  };
  const open = (start: number) => {
    stack.push({ start, seps: [] });
    prev = '';
  };
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (/^\\left(?![a-zA-Z])/.test(s.slice(i, i + 6))) {
      i = delimiterEnd(s, i + 5);
      open(i);
      continue;
    }
    if (/^\\right(?![a-zA-Z])/.test(s.slice(i, i + 7))) {
      if (stack.length > 1) close(i);
      i = delimiterEnd(s, i + 6);
      prev = ')';
      continue;
    }
    if (c === '\\') {
      let j = i + 1;
      if (/[a-zA-Z]/.test(s[j] ?? '')) while (/[a-zA-Z]/.test(s[j] ?? '')) j++;
      else j++;
      const cmd = s.slice(i, j);
      if (!SPACING.has(cmd)) prev = cmd;
      i = j;
      continue;
    }
    if (c === '{' || c === '(' || c === '[') {
      open(i + 1);
      i++;
      continue;
    }
    if (c === '}' || c === ')' || c === ']') {
      if (stack.length > 1) close(i);
      prev = c;
      i++;
      continue;
    }
    if (c === '+' || c === '-') {
      if (prev && !UNARY_AFTER.has(prev)) stack[stack.length - 1].seps.push(i);
      prev = c;
      i++;
      continue;
    }
    if (c !== ' ') prev = c;
    i++;
  }
  while (stack.length) close(s.length);
  return out.sort((a, b) => a.start - b.start || b.end - a.end);
}

const CALC = /\\int|\\lim|\\sum|\\prod|\\frac\{d|\\mathrm\{d\}|'|\[|\]/;

export interface Fix {
  /** The corrected line, as LaTeX the user can use. */
  latex: string;
  /** The same with the change wrapped in \mnhl{…}, for showing. */
  shown: string;
  kind: 'sign' | 'drop' | 'replace';
  /** The term as written, and what it should be (LaTeX). */
  term: string;
  expected?: string;
  /** A better diagnosis than "not equal", when the fix knows what was wrong. */
  diagnosis?: Diagnosis;
}

export interface FixContext {
  /** The value of a candidate line, or null when it cannot be read. */
  value: (latex: string) => Expr | null;
  /** Is this value the same as the line before (the step's target)? */
  same: (v: Expr) => boolean;
  /** The value of the line before. */
  target: Expr;
  /**
   * Is the line, with `zfix` in place of one term, a straight line in zfix (worked out by numbers
   * at three values)? false when clearly not, null when the numbers cannot tell. Optional.
   */
  linear?: (withZ: Expr) => boolean | null;
}

const join = (s: string, sp: Span, put: string) => s.slice(0, sp.start) + put + s.slice(sp.end);
const lead = /^(\s*)([+-])\s*/;
/** The term with its sign changed. */
function flipped(sp: Span): string {
  const m = lead.exec(sp.text);
  if (!m) return `-${sp.text}`;
  const rest = sp.text.slice(m[0].length);
  if (m[2] === '-') return sp.first ? rest : `+${rest}`;
  return `-${rest}`;
}
const bare = (t: string) => t.trim().replace(/^\+\s*/, '');

/**
 * A term with its sign changed, for showing: only the sign is marked, since only the sign is
 * wrong (\mathbin keeps the spacing of a + or − between terms). A first term that lost its minus
 * has no sign left to mark: the term is marked.
 */
export function signShown(put: string, first: boolean): string {
  const m = /^(\s*)([+-])/.exec(put);
  if (!m) return `\\mnhl{${put}}`;
  const sign = first ? `\\mnhl{${m[2]}}` : `\\mathbin{\\mnhl{${m[2]}}}`;
  return `${m[1]}${sign}${put.slice(m[0].length)}`;
}

/** What a replacement may not contain: something still to be worked out. */
const UNSOLVED_HEADS = new Set(['Integrate', 'D', 'Limit', 'Sum']);

/** The integrals, derivatives, limits and sums left in an expression, as sorted MathJSON. */
function unsolvedParts(e: Expr): string[] {
  const out: string[] = [];
  const walk = (j: unknown) => {
    if (!Array.isArray(j)) return;
    if (UNSOLVED_HEADS.has(j[0] as string)) out.push(JSON.stringify(j));
    else j.slice(1).forEach(walk);
  };
  walk(e.json);
  return out.sort();
}

/** The smallest change to the line that makes the step right, or null when there is none. */
export function stepFix(latex: string, ctx: FixContext): Fix | null {
  const spans = termSpans(latex).filter((sp) => !(sp.start === 0 && sp.end === latex.length && !sp.many));
  const tryIt = (candidate: string): boolean => {
    const v = ctx.value(candidate);
    return !!v && ctx.same(v);
  };
  // 1) one sign
  for (const sp of spans) {
    const put = flipped(sp);
    const candidate = join(latex, sp, put);
    if (tryIt(candidate)) {
      return { latex: candidate, shown: join(latex, sp, signShown(put, sp.first)), kind: 'sign', term: bare(sp.text), expected: bare(put) };
    }
  }
  // 2) one term too many
  for (const sp of spans) {
    if (!sp.many || CALC.test(sp.text)) continue;
    const next = spans.find((o) => o.start === sp.end && o.many);
    // the last term of an integrand carries the "dx": keep it
    const dx = /\\int/.test(latex) ? (/(?:\\[,;!]|\s)*(?:\\mathrm\{d\}|\\differentialD|d)\s*[a-zA-Z]\s*$/.exec(sp.text)?.[0] ?? '') : '';
    let candidate = join(latex, sp, dx);
    if (sp.first && next) candidate = latex.slice(0, sp.start) + next.text.replace(/^(\s*)\+\s*/, '$1') + latex.slice(next.end);
    if (tryIt(candidate)) return { latex: candidate, shown: candidate, kind: 'drop', term: bare(sp.text) };
  }
  // 3) one term replaced, worked out from the line before (only plain terms, in a group of several).
  // A replacement with an integral, derivative or limit in it is never used. When the line before
  // and the rest of this line keep integrals the Compute Engine cannot work out, and they are not
  // the same integrals (which would cancel), the replacement would keep them: skip it rather than
  // make the Compute Engine work on them for nothing.
  const unsolved = (e: Expr) => findCall(e.json, (c) => UNSOLVED_HEADS.has(c[0])) !== null;
  const replacement = (withZ: Expr): Expr | null => {
    const z0 = withZ.subs({ zfix: 0 });
    const before = unsolvedParts(sym(ctx.target));
    const here = unsolvedParts(sym(z0));
    if ((before.length || here.length) && before.join('\n') !== here.join('\n')) return null;
    const slope = sym(ce.box(['Subtract', withZ.subs({ zfix: 1 }).json, z0.json])).simplify();
    return sym(ce.box(['Divide', ['Subtract', ctx.target.json, z0.json], slope.json])).simplify();
  };
  for (const sp of spans) {
    if (!sp.many || CALC.test(sp.text)) continue;
    const withZ = ctx.value(join(latex, sp, sp.first ? '\\mathrm{zfix}' : '+\\mathrm{zfix}'));
    if (!withZ) continue;
    // z is worked out as if the line were a straight line in it: a term inside a root or a
    // logarithm gives a guess no check passes, after the Compute Engine has worked on it
    if (ctx.linear?.(withZ) === false) continue;
    try {
      // by numbers first: the exact form is only worked out for a term that can be used
      const rough = replacement(withZ);
      if (!rough || !rough.isValid || rough.operator === 'Add' || rough.operator === 'Subtract' || unsolved(rough)) continue;
      const plain = simpleNumber(rough);
      const z = plain === null ? exactly(() => replacement(withZ)) : rough;
      if (!z) continue;
      const zt = plain ?? simpleNumber(z) ?? tex(z);
      // one term for one term: a sum in its place would rewrite the line, not fix it
      if (!z.isValid || zt.length > 40 || z.operator === 'Add' || z.operator === 'Subtract' || unsolved(z) || (heads(z.json, 'Error') || mentions(z.json, 'zfix'))) continue;
      const put = zt.startsWith('-') || sp.first ? zt : `+${zt}`;
      const candidate = join(latex, sp, put);
      if (put.replace(/\s/g, '') === sp.text.replace(/\s/g, '')) continue;
      // the "+" joining the term stays outside the mark: only the term changed (a sign fix marks its sign)
      const shown = put.startsWith('+') ? `+\\mnhl{${put.slice(1)}}` : `\\mnhl{${put}}`;
      if (tryIt(candidate)) return { latex: candidate, shown: join(latex, sp, shown), kind: 'replace', term: bare(sp.text), expected: bare(put) };
    } catch {
      continue;
    }
  }
  return null;
}

/**
 * A number with no letters in it, as a whole number or a fraction with a small denominator, when
 * it is one: the Compute Engine may give 64/9 as 7.111… (next to an integral it worked out by
 * numbers) or 1 as -ln(1/2)/ln 2.
 */
export function simpleNumber(z: Expr): string | null {
  if (symbolsOf(z).length || hasI(z.json)) return null;
  const v = num(z);
  if (!Number.isFinite(v) || Math.abs(v) > 1e6) return null;
  for (let q = 1; q <= 12; q++) {
    const p = Math.round(v * q);
    if (Math.abs(v * q - p) > 1e-9 * Math.max(1, Math.abs(v * q))) continue;
    if (q === 1) return String(p);
    return p < 0 ? `-\\frac{${-p}}{${q}}` : `\\frac{${p}}{${q}}`;
  }
  return null;
}

/** The fix without its highlight macro. */
export const unhighlight = (s: string) => s.replace(/\\mnhl\{/g, '{');
