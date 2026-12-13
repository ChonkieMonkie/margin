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

// What kind of step leads from one line to the next (integration by parts, a substitution,
// removing a bracket …), read from the two lines as written. Used to label the help and to pick
// the hint for that step. Recognising a step never decides whether it is right.

import { allVars, ce, identical, opsOf, tex, type Expr, type SubstitutionMap } from './engine';
import type { Segment } from './parse';
import { termSpans } from './stepfix';

export type StepKind =
  | 'by-parts'
  | 'substitution'
  | 'antiderivative'
  | 'limits'
  | 'product-rule'
  | 'quotient-rule'
  | 'chain-rule'
  | 'derivative'
  | 'bracket'
  | 'common-denominator'
  | 'expand'
  | 'numbers';

export interface Step {
  kind: StepKind;
  /** Shown in the help: text with $…$ math. */
  label: string;
  /** For by parts: the user's u and v (LaTeX). */
  u?: Expr;
  v?: Expr;
}

const D = (F: Expr, x: string): Expr => ce.box(['D', F.json, x]).evaluate();

/** The terms of a line at the top level, as written. */
export function rootTerms(latex: string): string[] {
  const spans = termSpans(latex);
  const root = spans.filter((sp) => !spans.some((o) => o !== sp && o.start <= sp.start && o.end >= sp.end && (o.start < sp.start || o.end > sp.end)));
  return root.map((sp) => sp.text);
}

/** "uv - \int u'v": the user's u and v, read from the uv part and the integrand before. */
export function byPartsChoice(A: Segment, B: Segment): { u: Expr; v: Expr; uvText: string; x: string } | null {
  const I = A.integral;
  if (!I) return null;
  const terms = rootTerms(B.latex);
  if (terms.length !== 2) return null;
  const withInt = terms.filter((t) => t.includes('\\int'));
  if (withInt.length !== 1) return null;
  const uvText = terms.find((t) => !t.includes('\\int')) ?? '';
  let F: Expr | null = null;
  if (B.brackets.length === 1 && /\\left\s*\[|\[/.test(uvText)) F = B.brackets[0].F;
  else if (!B.brackets.length) {
    const p = ce.parse(uvText.replace(/^\s*\+\s*/, ''));
    if (p.isValid) F = p;
  }
  if (!F) return null;
  const x = I.variable;
  const f = I.integrand;
  const factors: Expr[] = f.operator === 'Multiply' ? [...opsOf(f), f] : [f];
  for (const u of factors) {
    try {
      const v = ce.box(['Divide', F.json, u.json]).simplify();
      if (!allVars(v).includes(x) && !allVars(u).includes(x)) continue;
      const vPrime = ce.box(['Divide', f.json, u.json]).simplify();
      if (identical(D(v, x), vPrime) === true) return { u, v, uvText, x };
    } catch {
      continue;
    }
  }
  return null;
}

const m = (latex: string) => `$${latex}$`;

/** The kind of step from A to B, or null when it is not clear. */
export function recogniseStep(A: Segment, B: Segment, subs: SubstitutionMap): Step | null {
  const a = A.latex;
  const b = B.latex;
  if (A.integral && /\\int/.test(b)) {
    const t = Object.keys(subs).find((k) => k !== A.integral!.variable && B.integral?.variable === k);
    if (t) return { kind: 'substitution', label: `Substitution ${m(`${t} = ${tex(subs[t])}`)}` };
    const parts = byPartsChoice(A, B);
    if (parts) {
      const vp = ce.box(['Divide', A.integral.integrand.json, parts.u.json]).simplify();
      return { kind: 'by-parts', label: `Integration by parts · ${m(`u = ${tex(parts.u)}`)}, ${m(`v' = ${tex(vp)}`)}`, u: parts.u, v: parts.v };
    }
    if (rootTerms(b).length === 2 && rootTerms(b).filter((x) => x.includes('\\int')).length === 1) return { kind: 'by-parts', label: 'Integration by parts' };
  }
  if (A.integral && !/\\int/.test(b)) return { kind: 'antiderivative', label: 'Finding an antiderivative' };
  if (A.brackets.length && !B.brackets.length) return { kind: 'limits', label: 'Putting in the limits' };
  const dm = JSON.stringify(A.expr.json).match(/\["D",(.*),"[a-z]"\]/);
  if (dm || /\\frac\{d\}\{d|'/.test(a)) {
    const arg = A.expr.json as unknown;
    const find = (j: unknown): unknown[] | null => {
      if (!Array.isArray(j)) return null;
      if (j[0] === 'D') return j;
      for (const k of j.slice(1)) {
        const r = find(k);
        if (r) return r;
      }
      return null;
    };
    const d = find(arg);
    const inner = Array.isArray(d?.[1]) ? (d[1] as unknown[]) : null;
    const op = inner?.[0];
    if (op === 'Multiply') return { kind: 'product-rule', label: 'Differentiating: product rule' };
    if (op === 'Divide') return { kind: 'quotient-rule', label: 'Differentiating: quotient rule' };
    if (inner && typeof op === 'string' && inner.slice(1).some((x) => Array.isArray(x))) return { kind: 'chain-rule', label: 'Differentiating: chain rule' };
    return { kind: 'derivative', label: 'Differentiating' };
  }
  if (/-\s*(\\left)?\(/.test(a) && (b.match(/\(/g)?.length ?? 0) < (a.match(/\(/g)?.length ?? 0)) return { kind: 'bracket', label: 'Removing a bracket' };
  const fracs = (s: string) => s.match(/\\frac/g)?.length ?? 0;
  if (rootTerms(b).length === 1 && /^\s*\\frac/.test(b) && fracs(a) >= 2) return { kind: 'common-denominator', label: 'Common denominator' };
  // a bracket multiplied out ("(x+1)^2", "3(x-2)"); not a function call such as f(2x)
  if (/\)\s*\^|\)\s*(\\left)?\(|[0-9]\s*(\\left)?\(/.test(a) && !/\(/.test(b)) return { kind: 'expand', label: 'Expanding' };
  if (!allVars(A.value).length && !allVars(B.value).length) return { kind: 'numbers', label: 'Working out the numbers' };
  return null;
}
