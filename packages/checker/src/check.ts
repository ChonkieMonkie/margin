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

// The step checker. Every "=" link and every line-to-line step is checked by the CAS;
// a failed check is turned into a diagnosis by fixed rules. When the checker cannot
// decide, it says so ("unknown"). It never guesses that a step is correct.

import { divergesInside } from './numberline';
import { findCall, hasCalculus, hasIndefiniteIntegral, hasIntegral as jsonHasIntegral, heads as usesHead, mentions, onlyIntegral, unblock } from './mathjson';
import { holdsFrom, holdsInPart,
  allVars,
  ce,
  existsWhereOtherDoesNot,
  fmt,
  identical,
  isImproper,
  nonRealIntegral,
  numAt,
  exactly,
  lettersOf,
  hasUnworkableIntegral,
  scopeTag,
  num,
  sym,
  symbolOf,
  tex,
  type Expr,
  type SubstitutionMap,
  hasPM,
  branches,
  wrongSideLimit,
} from './engine';
import { restartPlaceholders, noteItems, parseLine, plainFunctions, type BoxItem, type BracketEval, type ParsedLine, type Segment } from './parse';
import { antiderivativeDiagnosis, bracketVariable, diagnose, equationRelation, solutions, substitutionDiagnosis } from './diagnose';
import { describe } from './describe';
import { improperDiagnosis } from './improper';
import { followsFromForm, formProblem, freshNames, namesTex, solveAnsatz } from './ansatz';
import { hint } from './hints';
import { checkGeneral, paramSet } from './periodic';
import { dimsOf, dimsText, hasUnits, SI_ONES } from './units';
import { compareInequalities, equation, equivalentParts, followsFromSystem, isInequality, truthAt, turned, type Equation } from './relations';
import { splitTopLevel } from './parse';
import { stepFix, termSpans, type Fix, type FixContext } from './stepfix';
import { byPartsChoice, recogniseStep } from './steps';
import { differentiate, expandCalls, type Funcs } from './functions';
import type { Diagnosis, Issue, LineResult, Note, Status } from './types';

/** A derivative somewhere in the chain: d/dx, a prime, \partial. */
const DERIVATIVE = /\\frac\{d|\\frac\{\\partial|\\differentialD|'|\\prime|\\mathrm\{d\}/;
const CALC = /\\(int|frac\{d|frac\{\\partial|lim|det|sum|prod)|\\mathrm\{d\}|'/;
/** A plain name: x, v_0, E_{k}, \omega. */
const NAME = /^([a-zA-Z]|\\[a-zA-Z]+)(_\{?[\w\\]+\}?|_[\w])?$/;
/** f(x) */
const FUNC = /^([a-zA-Z](?:_\{?\w+\}?)?)\s*\\?(?:left)?\(\s*([a-zA-Z])\s*\\?(?:right)?\)$/;
/** f'(x), f''(x) */
const DERIV = /^([a-zA-Z](?:_\{?\w+\}?)?)\s*('+|\^\{\\prime\}|\^\{\\prime\\prime\})\s*\\?(?:left)?\(\s*([a-zA-Z])\s*\\?(?:right)?\)$/;

function issue(severity: Issue['severity'], diagnosis: Diagnosis, link?: number): Issue {
  return { severity, diagnosis, message: describe(diagnosis), link };
}

function worst(issues: Issue[]): Status {
  if (issues.some((i) => i.severity === 'error')) return 'error';
  if (issues.some((i) => i.severity === 'warning')) return 'warning';
  if (issues.some((i) => i.severity === 'unknown')) return 'unknown';
  return 'ok';
}

function hasIndefinite(seg: Segment): boolean {
  return hasIndefiniteIntegral(seg.value.json);
}

function hasIntegral(seg: Segment): boolean {
  return jsonHasIntegral(seg.value.json);
}

/** A sum or product whose limits contain a variable (\sum_{k=1}^{n}): putting in numbers for n does not check it. */
function symbolicSum(seg: Segment): boolean {
  const walk = (j: unknown): boolean => {
    if (!Array.isArray(j)) return false;
    if ((j[0] === 'Sum' || j[0] === 'Product') && j.slice(2).some((lim) => /"[a-zA-Z]/.test(JSON.stringify(Array.isArray(lim) ? lim.slice(2) : lim)))) return true;
    return j.some(walk);
  };
  return walk(seg.expr.json);
}

/** Derivatives of names the checker knows nothing about (y' or dy/dx with y undefined): cannot decide. */
function undecidable(seg: Segment): boolean {
  const j = seg.value.json;
  // a transpose of a symbol (not of a written-out matrix) is read as a power
  if (/\^\{?\s*(?:\\mathrm\{T\}|\\top|T)\s*\}?/.test(seg.latex) && !usesHead(j, 'Matrix')) return true;
  return findCall(j, (c) => c[0] === 'Derivative' || c[0] === 'Prime' || (c[0] === 'D' && typeof c[1] === 'string')) !== null;
}

function isConstant(e: Expr): boolean {
  return lettersOf(e).length === 0;
}

/** Does the segment end in a constant of integration ("+ C", or a new symbol such as "+ c", "+ \\pi T")? */
function endsInConstant(seg: Segment): boolean {
  return seg.hadC || seg.newConstant === true;
}

/** Fixed values for symbols taken as constants: the same at every sample point. */
const CONSTANT_VALUES = [1.3719, 2.1846, 0.8273, 1.6531, 2.4109];

/**
 * In an antiderivative, symbols that appear on one side only ("+ c", "+ K", "+ \pi T") are a
 * constant of integration: any constant is fine. They get a fixed value, so the comparison up to
 * a constant sees them as one. A new symbol multiplying x ("+ Tx") still fails, as it should.
 * After a substitution (t = x^2) the other side counts with it put in, so writing the answer in x
 * straight away ("\int \frac{1}{2}e^t\,dt = \frac{1}{2}e^{x^2} + C") does not make x a constant.
 */
function withNewConstants(seg: Segment, other: Segment, antiderivative: boolean, subs: SubstitutionMap): Segment {
  if (!antiderivative) return seg;
  const variable = other.integral?.variable ?? seg.integral?.variable;
  const mine = lettersOf(seg.value);
  const theirs = new Set([...lettersOf(other.value), ...lettersOf(other.value, subs)]);
  // A substitution variable (the t of t = x^2) is never a constant of integration.
  const extra = mine.filter((v) => !theirs.has(v) && v !== variable && !subs[v]);
  if (!extra.length || hasIntegral(seg)) return seg;
  const values: Record<string, Expr> = {};
  extra.forEach((v, i) => (values[v] = ce.box(CONSTANT_VALUES[i % CONSTANT_VALUES.length])));
  try {
    return { ...seg, value: seg.value.subs(values), newConstant: true };
  } catch {
    return seg;
  }
}

/** Work out every bracket evaluation [F]_a^b as F(b) - F(a). */
function resolveBrackets(lines: ParsedLine[]): void {
  let lastIntegralVar: string | undefined;
  for (const L of lines) {
    if (L.kind !== 'chain') continue;
    for (const seg of L.segments) {
      if (seg.integral) lastIntegralVar = seg.integral.variable;
      if (!seg.brackets.length) continue;
      const map: Record<string, Expr> = {};
      for (const b of seg.brackets) {
        const v = bracketVariable(b.F, lastIntegralVar);
        map[b.placeholder] = v
          ? ce.box(['Subtract', b.F.subs({ [v]: b.upper }).json, b.F.subs({ [v]: b.lower }).json])
          : ce.box(0);
      }
      try {
        seg.value = seg.expr.subs(map);
      } catch {
        seg.readable = false;
      }
    }
  }
}

/** Pairs "name = number" if the whole line is made of them (given values such as m = 2, g = 9.82). */
function givenPairs(L: ParsedLine): [string, Expr][] | null {
  let pairs: [string, Expr, string][];
  if (L.kind === 'disjunction') {
    pairs = L.alts.map(([l, r]) => [symbolOf(l) ?? '', r, '']);
  } else if (L.kind === 'chain' && !L.continues && L.segments.length === 2 && !L.box.length) {
    const [a, b] = L.segments;
    pairs = [[NAME.test(a.latex) ? (symbolOf(a.expr) ?? '') : '', b.value, '']];
  } else return null;
  if (!pairs.length || pairs.some(([s, v]) => !s || !v.isValid || !isConstant(v))) return null;
  return pairs.map(([s, v]) => [s, v]);
}

/** "A \equiv B": a claim that holds for every value, never an equation to solve. */
const IDENTITY = /\\equiv(?![a-zA-Z])/;

function eqLike(L: ParsedLine): boolean {
  if (L.kind === 'disjunction') return true;
  if (L.kind !== 'chain' || IDENTITY.test(L.raw)) return false;
  if (L.continues || L.segments.length !== 2 || L.box.length || CALC.test(L.raw)) return false;
  const [a, b] = L.segments;
  if (L.segments.some((s) => !s.readable || s.brackets.length)) return false;
  // "x \approx 0.74" is a rounded solution; any other "\approx" is a claim about a value
  if (b.approx && !(symbolOf(a.value) && isConstant(b.value))) return false;
  if (!allVars(sym(a.value), sym(b.value)).length) return false;
  return identical(a.value, b.value) === false;
}

/** A chain "A = B" with exactly one unknown. */
function oneUnknown(L: ParsedLine): boolean {
  return L.kind === 'chain' && L.segments.length === 2 && allVars(sym(L.segments[0].value), sym(L.segments[1].value)).length === 1;
}

/**
 * Check the statements in a substitution box against the substitution itself. `decided` counts
 * the differentials and limits that could be compared (right or wrong).
 */
function checkBox(box: BoxItem[], subs: SubstitutionMap, issues: Issue[], notes: Note[], decided = { n: 0 }): void {
  for (const item of box) {
    if (item.kind === 'substitution') {
      subs[item.variable] = item.value;
      notes.push({ message: `Substitution $${item.variable} = ${tex(item.value)}$ noted.`, standalone: true });
    }
  }
  for (const item of box) {
    if (item.kind === 'unread') {
      issues.push(issue('unknown', { kind: 'undecided', reason: 'note-unread' }));
      notes.push({ message: `Could not read $${item.raw}$ in the note, so it was not checked.` });
    }
    if (item.kind === 'differential') {
      const g = subs[item.variable];
      // "dt = 8x" without dx: the old variable is the one the substitution is written in
      let wrt = item.wrt;
      if (item.noDx) {
        const old = g ? allVars(g) : Object.entries(subs).filter(([, e]) => allVars(e).includes(item.variable)).map(([v]) => v);
        if (old.length !== 1) {
          issues.push(issue('unknown', { kind: 'undecided', reason: 'note-unread' }));
          notes.push({ message: `Could not read $${item.raw}$ in the note, so it was not checked.` });
          continue;
        }
        wrt = old[0];
      }
      const h = subs[wrt];
      let expected: Expr | undefined;
      let cmpSubs: SubstitutionMap = {};
      if (g && allVars(g).includes(wrt)) {
        expected = ce.box(['D', g.json, wrt]).evaluate();
      } else if (h && allVars(h).includes(item.variable)) {
        expected = ce.box(['Divide', 1, ce.box(['D', h.json, item.variable]).evaluate().json]);
        cmpSubs = { [wrt]: h };
      }
      if (!expected) continue;
      const same = identical(item.factor, expected, { subs: cmpSubs });
      if (same !== null) decided.n++;
      if (same === false) {
        issues.push(
          issue('error', {
            kind: 'substitution-note-wrong',
            text: item.raw,
            expected: `d${item.variable} = ${tex(expected.simplify())}\\,d${wrt}`,
          }),
        );
      } else if (same === true && item.noDx) {
        // right, but without its dx it says dt equals a number: write the differential
        issues.push(issue('warning', { kind: 'differential-missing', expected: `d${item.variable} = ${tex(item.factor)}\\,d${wrt}` }));
      }
    }
    if (item.kind === 'limit') {
      const g = subs[item.toVar];
      const h = subs[item.fromVar];
      if (g && allVars(g).includes(item.fromVar)) {
        const expected = g.subs({ [item.fromVar]: item.fromValue }).evaluate();
        const same = identical(expected, item.toValue);
        if (same !== null) decided.n++;
        if (same === false) {
          issues.push(
            issue('error', { kind: 'substitution-note-wrong', text: item.raw, expected: `${item.toVar} = ${tex(expected.simplify())}` }),
          );
        }
      } else if (h && allVars(h).includes(item.toVar)) {
        const back = h.subs({ [item.toVar]: item.toValue }).evaluate();
        const same = identical(back, item.fromValue);
        if (same !== null) decided.n++;
        if (same === false) {
          issues.push(
            issue('error', { kind: 'substitution-note-wrong', text: item.raw, expected: `${item.fromVar} = ${tex(back.simplify())}` }),
          );
        }
      }
    }
  }
}

/** An answer after a substitution written in the old variable (no t, but the x of t = x^2). */
function writtenInOldVariable(variable: string, B: Segment, subs: SubstitutionMap): boolean {
  const g = subs[variable];
  if (!g) return false;
  const vars = allVars(sym(B.value));
  return !vars.includes(variable) && allVars(g).some((v) => vars.includes(v));
}

/** What to say about a step that holds in part: a condition that makes it true, and a point where it fails. */
function conditionHelp(A: Expr, B: Expr, part: { at: Record<string, number>; negative: boolean }, subs: SubstitutionMap): { suggest?: string; at?: string } {
  const vars = allVars(sym(A, subs), sym(B, subs));
  const [v] = vars;
  const name = (x: string) => tex(ce.box(x));
  if (part.negative) {
    if (vars.length !== 1) return {};
    const at0 = [num(sym(A, subs), { [v]: 0 }), num(sym(B, subs), { [v]: 0 })];
    return { suggest: `${name(v)} ${at0.every(Number.isFinite) ? '\\ge' : '>'} 0` };
  }
  const at = vars.map((x) => `${name(x)} = ${fmt(part.at[x])}`).join(',\\ ');
  const half = holdsFrom(A, B, subs);
  if (!half) return { at };
  const there = [num(sym(A, subs), { [v]: half.end }), num(sym(B, subs), { [v]: half.end })];
  const sign = there.every(Number.isFinite) ? (half.side === 'above' ? '\\ge' : '\\le') : half.side === 'above' ? '>' : '<';
  return { at, suggest: `${name(v)} ${sign} ${fmt(half.end)}` };
}

/** What a correct right side looks like: the left side, worked out and simplified. Null when that is not readable. */
function correctSide(A: Segment, subs: SubstitutionMap, plusC: boolean): string | null {
  try {
    if (hasPM(A.value)) return null;
    let v = exactly(() => sym(A.value, subs)).simplify();
    // A call of a defined function ("f(2x)") already has its body put in: that is the step.
    const call = /^[a-zA-Z](\\left)?\(/.test(A.latex.trim()) && tex(v) !== A.latex.replace(/\s/g, '');
    // No progress ("(a+bi)^2" stays as it is): try expanding it instead.
    if (!call && tex(v) === tex(A.value)) v = ce.box(['Expand', v.json]).evaluate();
    if (!call && tex(v) === tex(A.value)) return null;
    if (!v.isValid || hasCalculus(v.json) || usesHead(v.json, 'Error')) return null;
    const t = tex(v);
    if (t.length > 90) return null;
    return plusC ? `${t} + C` : t;
  } catch {
    return null;
  }
}

/**
 * The smallest change to the line as written that makes the step from A right (see stepfix.ts).
 * Every candidate is read and compared like a real line, with the same definitions and options.
 */
function fixContext(A: Segment, subs: SubstitutionMap, defs: SubstitutionMap, upToConstant: boolean, varHint?: string): FixContext {
  const target = Object.keys(defs).length ? A.value.subs(defs) : A.value;
  const value = (latex: string): Expr | null => {
    try {
      const L = parseLine(`= ${latex}`, true, !A.hadC && allVars(A.value).includes('C'));
      if (L.kind !== 'chain' || L.segments.length !== 1 || L.box.length) return null;
      const seg = L.segments[0];
      if (!seg.readable) return null;
      let v = seg.expr;
      if (seg.brackets.length) {
        const map: Record<string, Expr> = {};
        for (const b of seg.brackets) {
          const x = bracketVariable(b.F, varHint);
          map[b.placeholder] = x ? ce.box(['Subtract', b.F.subs({ [x]: b.upper }).json, b.F.subs({ [x]: b.lower }).json]) : ce.box(0);
        }
        v = v.subs(map);
      }
      return Object.keys(defs).length ? v.subs(defs) : v;
    } catch {
      return null;
    }
  };
  // the line before as one real number, when it is one
  let realTarget: boolean | null = null;
  const isRealTarget = (): boolean => {
    if (realTarget === null) {
      const z = numAt(sym(target, subs), {}, true);
      realTarget = z.length === 2 && z.every(Number.isFinite) && Math.abs(z[1]) <= 1e-12 * (1 + Math.abs(z[0]));
    }
    return realTarget;
  };
  // A changed version of the line with an integral that has no value, or is not real inside its
  // interval, is no correction of a line that is a plain number: dropped before the Compute
  // Engine spends a quarter of a second on it.
  let plainTarget: boolean | null = null;
  const hopeless = (v: Expr): boolean => {
    plainTarget ??= isRealTarget() && !hasUnworkableIntegral(target);
    return plainTarget && (nonRealIntegral(v) || hasUnworkableIntegral(v));
  };
  const same = (v: Expr): boolean => !hopeless(v) && identical(target, v, { upToConstant, subs }) === true;
  const linear = (withZ: Expr): boolean | null => {
    try {
      const versions = [0, 1, 2].map((c) => withZ.subs({ zfix: c }));
      if (versions.some(hopeless)) return false;
      const vars = allVars(target, ...versions);
      const pt = Object.fromEntries(vars.map((v, k) => [v, 0.83 + 0.41 * k]));
      const at = versions.map((v) => numAt(sym(v, subs), pt, true));
      if (!at.every((z) => z.length === 2 && z.every(Number.isFinite))) return null;
      const [f0, f1, f2] = at;
      const scale = 1 + Math.hypot(...f0) + Math.hypot(...f1) + Math.hypot(...f2);
      return Math.abs(f2[0] - 2 * f1[0] + f0[0]) + Math.abs(f2[1] - 2 * f1[1] + f0[1]) <= 1e-6 * scale;
    } catch {
      return null;
    }
  };
  return { value, target, same, linear };
}

/** A candidate correct step, used only if it is right. */
function checked(ctx: FixContext, latex: string, shown: string, term: string, diagnosis?: Diagnosis): Fix | null {
  const v = ctx.value(latex);
  return v && ctx.same(v) ? { latex, shown, kind: 'replace', term, diagnosis } : null;
}

/**
 * The correct step in the user's own form: the smallest change to the line as written
 * (stepfix.ts), or for some steps the step done right with the user's own choices (by parts
 * with their u and v, an antiderivative with the wrong term fixed). Every candidate is checked.
 */
function fixFor(A: Segment, B: Segment, subs: SubstitutionMap, defs: SubstitutionMap, upToConstant: boolean, d: Diagnosis | undefined, varHint?: string): Fix | null {
  const f = anyFix(A, B, subs, defs, upToConstant, d, varHint);
  if (!f || !plausible(f.latex, B.latex)) return null;
  // the integrand changed: a fix must give the right integrand, not only the right number
  // (∫_0^π of something else can have the same value)
  if (d?.kind === 'integrand-changed' && !f.diagnosis) {
    try {
      const v = fixContext(A, subs, defs, upToConstant, varHint).value(f.latex);
      const g = v && oneIntegrand(v.json);
      if (!g || identical(g, ce.parse(d.expected)) !== true) return null;
    } catch {
      return null;
    }
  }
  return f;
}

/**
 * Is a correct step worth showing? Not with a long decimal the user did not write (the Compute
 * Engine's number for something it could not do exactly), not with functions the line never had
 * (floor brackets), and not with a minus sign put into a limit of an integral.
 */
export function plausible(correct: string, written: string): boolean {
  if (/\d\.\d{5,}|\d\.\d{3}\\,\d/.test(correct) && !/\d\.\d/.test(written)) return false;
  if (/\\(lbrack|rbrack|lfloor|rfloor|lceil|rceil|operatorname)|zfix|Error/.test(correct)) return false;
  // a whole number of six digits or more the line never had (\ln(500\,000\,000)): a term worked
  // out to make the sum right, never a step a person takes
  const whole = (t: string) => (t.replace(/(\d)\\,(?=\d)/g, '$1').match(/(?<![\d.])\d{6,}/g) ?? []);
  const had = new Set(whole(written));
  if (whole(correct).some((n) => !had.has(n))) return false;
  const limits = (t: string) => (t.match(/\\int_[^\\]*?\^(\{[^}]*\}|\\?[a-zA-Z0-9]+)/g) ?? []).map((m) => m.replace(/[\s{}]/g, ''));
  // a sign put into a limit (∫_0^{-π}): right in value, never the step the user meant
  const b = limits(written);
  return !limits(correct).some((a, i) => b[i] !== undefined && a !== b[i] && a.replace(/([_^])-/g, '$1') === b[i]);
}

/**
 * Where the one bracket evaluation "[F]_a^b" (or "\left[F\right]_a^b") is in a line: from its
 * opening bracket to the end of its limits, or null when there is not exactly one.
 */
export function bracketSpan(latex: string): [number, number] | null {
  const bound = String.raw`(?:\{(?:[^{}]|\{[^{}]*\})*\}|\\[a-zA-Z]+|[^\s{}\\])`;
  const limits = new RegExp(String.raw`^\s*(?:_\s*${bound}\s*\^\s*${bound}|\^\s*${bound}\s*_\s*${bound})`);
  const spans: [number, number][] = [];
  for (let i = 0; i < latex.length; i++) {
    const open = /^\\left\s*\[/.exec(latex.slice(i)) ?? (latex[i] === '[' ? ['['] : null);
    if (!open) continue;
    if (/\\sqrt\s*$/.test(latex.slice(0, i))) continue;
    let depth = 0;
    let close = -1;
    for (let j = i; j < latex.length; j++) {
      if (latex[j] === '[') depth++;
      if (latex[j] === ']') {
        depth--;
        if (depth === 0) {
          close = j;
          break;
        }
      }
    }
    if (close < 0) return null;
    const lim = limits.exec(latex.slice(close + 1));
    if (lim) spans.push([i, close + 1 + lim[0].length]);
    i = close;
  }
  return spans.length === 1 ? spans[0] : null;
}

/** The integrand of the one integral in an expression (MathJSON), or null. */
function oneIntegrand(json: unknown): Expr | null {
  const found: unknown[][] = [];
  const walk = (j: unknown) => {
    if (!Array.isArray(j)) return;
    if (j[0] === 'Integrate') found.push(j);
    else j.slice(1).forEach(walk);
  };
  walk(json);
  const f = found.length === 1 ? found[0][1] : null;
  if (!Array.isArray(f) || f[0] !== 'Function') return null;
  const body = unblock(f[1]);
  return ce.box(body as Parameters<typeof ce.box>[0]);
}

/**
 * [F]_a^b worked out into terms: find the terms that stand for the rest of the line, then check
 * the others against F(b) and −F(a). One right and one wrong: that one is replaced; both wrong:
 * both. Everything is compared by numbers first and the corrected line is checked as usual.
 */
function bracketFix(A: Segment, B: Segment, ctx: FixContext, subs: SubstitutionMap, varHint?: string): Fix | null {
  if (A.brackets.length !== 1 || B.brackets.length || hasIntegral(B)) return null;
  const br = A.brackets[0];
  const x = bracketVariable(br.F, varHint);
  if (!x) return null;
  const others = allVars(sym(A.value, subs), sym(B.value, subs));
  const pt = Object.fromEntries(others.map((v) => [v, 1.37]));
  const val = (e: Expr | null): number => {
    if (!e) return NaN;
    const z = numAt(sym(e, subs), pt, true);
    return z.length === 2 && Math.abs(z[1]) <= 1e-12 * (1 + Math.abs(z[0])) ? z[0] : NaN;
  };
  const near = (a: number, b: number) => Math.abs(a - b) <= 1e-9 * (1 + Math.abs(a) + Math.abs(b));
  const Fb = br.F.subs({ [x]: br.upper });
  const Fa = br.F.subs({ [x]: br.lower });
  const fb = val(Fb);
  const fa = val(Fa);
  const rest = val(A.expr.subs({ [br.placeholder]: 0 }));
  if (![fb, fa, rest].every(Number.isFinite)) return null;
  // the terms of the line itself, not those inside brackets or fractions
  const all = termSpans(B.latex);
  const spans = all.filter((sp) => !all.some((o) => o !== sp && o.start <= sp.start && o.end >= sp.end));
  if (spans.length < 2 || spans.length > 10) return null;
  const vals = spans.map((sp) => val(ctx.value(sp.text.replace(/^\s*\+/, ''))));
  if (!vals.every(Number.isFinite)) return null;
  // the terms that are the rest of the line (the empty set when the line was only the bracket)
  const masks: number[] = [];
  for (let mask = 0; mask < 1 << spans.length; mask++) {
    const sum = vals.reduce((s, v, i) => (mask & (1 << i) ? s + v : s), 0);
    if (near(sum, rest) && mask !== (1 << spans.length) - 1) masks.push(mask);
  }
  const mask = masks.length === 1 ? masks[0] : masks.includes(0) ? 0 : -1;
  if (mask < 0) return null;
  const mine = spans.map((sp, i) => ({ sp, v: vals[i] })).filter((_, i) => !(mask & (1 << i)));
  if (mine.length !== 2) return null;
  const tidy = (e: Expr) => tex(e.simplify());
  const atUpper = tidy(Fb);
  const atLower = tidy(Fa);
  const minusLower = tidy(ce.box(['Negate', Fa.json]));
  const put = (t: string, first: boolean) => (first || /^\s*-/.test(t) ? t : `+${t}`);
  const bare = (t: string) => t.trim().replace(/^\+\s*/, '');
  const replace = (pairs: { sp: (typeof mine)[number]['sp']; to: string }[], hl: boolean) => {
    let out = B.latex;
    for (const { sp, to } of [...pairs].sort((p, q) => q.sp.start - p.sp.start)) {
      const t = put(to, sp.first);
      out = out.slice(0, sp.start) + (hl ? `\\mnhl{${t}}` : t) + out.slice(sp.end);
    }
    return out;
  };
  const base = { kind: 'bracket-limits' as const, variable: x, upper: tex(br.upper), lower: tex(br.lower), atUpper, atLower };
  const upperOk = mine.findIndex((t) => near(t.v, fb));
  const lowerOk = mine.findIndex((t) => near(t.v, -fa));
  let pairs: { sp: (typeof mine)[number]['sp']; to: string }[];
  let diagnosis: Diagnosis;
  // a term with only its sign wrong, or the limits the other way round: the sign rule says it better
  const flipped = (t: (typeof mine)[number], want: number) => near(t.v, -want) && !near(want, 0);
  if (upperOk >= 0 && lowerOk < 0 && flipped(mine[1 - upperOk], -fa)) return null;
  if (lowerOk >= 0 && upperOk < 0 && flipped(mine[1 - lowerOk], fb)) return null;
  if (upperOk < 0 && lowerOk < 0 && mine.some((t) => near(t.v, -fb)) && mine.some((t) => near(t.v, fa))) return null;
  if (upperOk >= 0 && lowerOk < 0) {
    const wrong = mine[1 - upperOk].sp;
    pairs = [{ sp: wrong, to: minusLower }];
    diagnosis = { ...base, which: 'lower', got: bare(wrong.text), expected: minusLower };
  } else if (lowerOk >= 0 && upperOk < 0) {
    const wrong = mine[1 - lowerOk].sp;
    pairs = [{ sp: wrong, to: atUpper }];
    diagnosis = { ...base, which: 'upper', got: bare(wrong.text), expected: atUpper };
  } else if (upperOk < 0 && lowerOk < 0) {
    pairs = [
      { sp: mine[0].sp, to: atUpper },
      { sp: mine[1].sp, to: minusLower },
    ];
    diagnosis = { ...base, which: 'both' };
  } else return null;
  const latex = replace(pairs, false);
  const v = ctx.value(latex);
  if (!v || !ctx.same(v)) return null;
  return { latex, shown: replace(pairs, true), kind: 'replace', term: bare(pairs[0].sp.text), diagnosis };
}

function anyFix(A: Segment, B: Segment, subs: SubstitutionMap, defs: SubstitutionMap, upToConstant: boolean, d: Diagnosis | undefined, varHint?: string): Fix | null {
  if (!B.readable || B.approx || hasPM(A.value)) return null;
  try {
    const ctx = fixContext(A, subs, defs, upToConstant, varHint);
    const limits = bracketFix(A, B, ctx, subs, varHint);
    if (limits) return limits;
    if (d?.kind === 'limits-changed' && (B.latex.match(/\\int/g) ?? []).length === 1) {
      const bound = String.raw`(?:\{(?:[^{}]|\{[^{}]*\})*\}|\\[a-zA-Z]+|[^\s{}\\])`;
      const at = B.latex.match(new RegExp(String.raw`\\int\s*_\s*${bound}\s*\^\s*${bound}`));
      if (at && at.index !== undefined) {
        const right = `\\int_{${d.expected[0]}}^{${d.expected[1]}}`;
        const before = B.latex.slice(0, at.index);
        const after = B.latex.slice(at.index + at[0].length);
        const f = checked(ctx, before + right + ' ' + after, `${before}\\mnhl{${right}} ${after}`, at[0], d);
        if (f) return f;
      }
    }
    const small = stepFix(B.latex, ctx);
    if (small) return small;
    // by parts with the user's u and v: uv - \int u'v
    const parts = byPartsChoice(A, B);
    const I = A.integral;
    if (parts && I) {
      const integrand = ce.box(['Multiply', ce.box(['D', parts.u.json, parts.x]).evaluate().json, parts.v.json]).simplify();
      const lim = I.lower && I.upper ? `_{${tex(I.lower)}}^{${tex(I.upper)}}` : '';
      const integral = `\\int${lim} ${tex(integrand)}\\,d${parts.x}`;
      const uv = parts.uvText.trim();
      // a limit is a group in braces (one level of braces inside), a command, or one character
      const bound = String.raw`(?:\{(?:[^{}]|\{[^{}]*\})*\}|\\[a-zA-Z]+|[^\s{}\\])`;
      const theirs = B.latex.match(
        new RegExp(String.raw`\\int(?:\s*_\s*${bound}\s*\^\s*${bound})?\s*(.*?)\s*(?:\\[,;!]\s*)?(?:\\mathrm\{d\}|d)[a-z]\s*$`),
      )?.[1];
      const f = checked(ctx, `${uv} - ${integral}`, `${uv} \\mnhl{- ${integral}}`, B.latex, {
        kind: 'integrand-changed',
        expected: tex(integrand),
        got: theirs ?? tex(B.value),
      });
      if (f) return f;
    }
    // an antiderivative with the wrong term fixed
    if (d?.kind === 'antiderivative' && d.term && d.expected) {
      const term = ce.parse(d.term);
      const right = ce.parse(d.expected);
      const br = B.onlyBracket && B.brackets.length === 1 ? B.brackets[0] : null;
      const F = br ? br.F : B.value;
      const fixed = ce.box(['Add', ['Subtract', F.json, term.json], right.json]).simplify();
      if (fixed.isValid) {
        const t = tex(fixed);
        if (br) {
          const lim = `_{${tex(br.lower)}}^{${tex(br.upper)}}`;
          const f = checked(ctx, `\\left[${t}\\right]${lim}`, `\\left[\\mnhl{${t}}\\right]${lim}`, d.term);
          if (f) return f;
        } else if (B.brackets.length === 1 && !/\\int/.test(B.latex)) {
          // a bracket with something around it ("−[F]_a^b"): its inside replaced where it is written
          const one = B.brackets[0];
          const fixedIn = ce.box(['Add', ['Subtract', one.F.json, term.json], right.json]).simplify();
          const at = bracketSpan(B.latex);
          if (fixedIn.isValid && at) {
            const lim = `_{${tex(one.lower)}}^{${tex(one.upper)}}`;
            const ti = tex(fixedIn);
            const before = B.latex.slice(0, at[0]);
            const after = B.latex.slice(at[1]);
            const f = checked(ctx, `${before}\\left[${ti}\\right]${lim}${after}`, `${before}\\left[\\mnhl{${ti}}\\right]${lim}${after}`, d.term);
            if (f) return f;
          }
        } else if (!/\\int/.test(B.latex)) {
          const c = B.hadC ? ' + C' : '';
          const f = checked(ctx, `${t}${c}`, `\\mnhl{${t}}${c}`, d.term);
          if (f) return f;
        }
      }
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * The value of the line before as the correct step: only when the user's line no longer has an
 * integral, a derivative, a limit or a bracket, so the value does not skip work the line still shows.
 */
function valueStepAllowed(A: Segment, B: Segment): boolean {
  // the user's line has finished the step's work (no integral, derivative, limit or bracket left)
  const calc = (seg: Segment) => CALC.test(seg.latex) || seg.brackets.length > 0;
  return !calc(B) || !calc(A);
}

/** Diagnoses that only say "not equal": a step-shaped fix says more. */
const GENERIC = new Set(['arithmetic', 'not-equal', 'off-by-constant', 'whole-sign', 'wrong-factor']);

/** The equations of a line: a system or list on one line, or a single "A = B" line. */
function equationsOf(L: ParsedLine): Equation[] | null {
  if (L.kind === 'disjunction') return L.readable && L.joiner !== 'or' ? L.alts.map(([a, b]) => equation(a, b)) : null;
  if (L.kind !== 'chain' || L.continues || L.trailingEquals || L.box.length || L.segments.length !== 2) return null;
  if (L.segments.some((s) => !s.readable || s.approx) || CALC.test(L.raw)) return null;
  return [equation(L.segments[0].value, L.segments[1].value)];
}

/**
 * "x = r_1(n), x = r_2(n), …" with one extra letter n (the parameter) after an equation in x alone.
 * The branches have any "±" split in two. Null when the line is not of this form.
 */
function generalSolution(L: ParsedLine, prev: Expr | Expr[] | null): { v: string; param: string; branches: Expr[] } | null {
  if (!prev || Array.isArray(prev)) return null;
  const pairs: [Expr, Expr][] =
    L.kind === 'disjunction' && L.readable
      ? L.alts
      : L.kind === 'chain' && !L.continues && L.segments.length === 2 && L.segments.every((x) => x.readable)
        ? [[L.segments[0].value, L.segments[1].value]]
        : [];
  if (!pairs.length) return null;
  const v = symbolOf(pairs[0][0]);
  if (!v || pairs.some(([a]) => symbolOf(a) !== v)) return null;
  const before = allVars(prev);
  if (before.length !== 1 || before[0] !== v) return null;
  const extra = allVars(...pairs.map(([, b]) => b)).filter((u) => u !== v);
  if (extra.length !== 1) return null;
  return { v, param: extra[0], branches: pairs.flatMap(([, b]) => branches(b)) };
}

/**
 * One side has units and the other is a plain number ("20 \cdot 3" between "vt" and "60\,m"): units
 * are often left out while calculating. Compare the number with the quantity in SI. Null when
 * this does not apply.
 */
function unitsLeftOut(A: Segment, B: Segment, subs: SubstitutionMap): boolean | null {
  // units come from the line: no value has any that its expression lacks
  if (!hasUnits(A.value) && !hasUnits(B.value) && !Object.keys(subs).length) return null;
  const a = sym(A.value, subs);
  const b = sym(B.value, subs);
  if (hasUnits(a) === hasUnits(b)) return null;
  const [u, p] = hasUnits(a) ? [a, b] : [b, a];
  if (!isConstant(u) || !isConstant(p) || hasUnits(p)) return null;
  const x = num(u, SI_ONES);
  const y = num(p);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  return Math.abs(x - y) <= Math.max(1e-9, roundingOf(B.latex) ?? 0) * Math.max(Math.abs(x), Math.abs(y));
}

/**
 * "\int_a^b f" (on this link, or where the chain started) followed by "[F]_a^b": F must be an
 * antiderivative of f, even when the two numbers happen to agree (\int_0^\pi \cos 2x is 0, and so is
 * [\frac14 \cos 2x]_0^\pi). Null when F is right or this does not apply.
 */
function wrongPrimitive(
  A: Segment,
  B: Segment,
  subs: SubstitutionMap,
  start: { integrand: Expr; variable: string; lower: Expr; upper: Expr } | null,
): Diagnosis | null {
  if (!B.onlyBracket || B.brackets.length !== 1) return null;
  const I = A.integral?.lower && A.integral.upper ? { integrand: A.integral.integrand, variable: A.integral.variable, lower: A.integral.lower, upper: A.integral.upper } : A.onlyBracket ? start : null;
  if (!I) return null;
  const br = B.brackets[0];
  if (bracketVariable(br.F, I.variable) !== I.variable) return null;
  if (identical(I.lower, br.lower) !== true || identical(I.upper, br.upper) !== true) return null;
  return antiderivativeDiagnosis(I.integrand, br.F, I.variable, subs, br.Fwritten);
}

/**
 * "c - \int_0^1 f" to "c - \int_0^1 g": everything but the integrand is the same, so say that the
 * integrand changed rather than give two numbers. One integral on each side, same variable and limits.
 */
function integrandDiagnosis(A: Segment, B: Segment, subs: SubstitutionMap): Diagnosis | null {
  // the values as written (sym() would work the integrals out)
  const a = Object.keys(subs).length ? A.value.subs(subs) : A.value;
  const b = Object.keys(subs).length ? B.value.subs(subs) : B.value;
  // .json makes a new object each time: keep one, so the integral can be found in it by identity
  const ja = a.json;
  const jb = b.json;
  const ia = onlyIntegral(ja);
  const ib = onlyIntegral(jb);
  if (!ia || !ib || JSON.stringify(ia[2]) !== JSON.stringify(ib[2])) return null;
  const fa = ia[1] as unknown[];
  const fb = ib[1] as unknown[];
  if (fa?.[0] !== 'Function' || fb?.[0] !== 'Function' || fa[2] !== fb[2]) return null;
  // the same outside: put one new symbol in place of both integrals
  const hole = 'integralhole';
  const put = (j: unknown, target: unknown): unknown => (j === target ? hole : Array.isArray(j) ? j.map((x) => put(x, target)) : j);
  const box = (j: unknown) => ce.box(j as Parameters<typeof ce.box>[0]);
  if (identical(box(put(ja, ia)), box(put(jb, ib))) !== true) return null;
  const unwrap = (f: unknown[]) => box(unblock(f[1]));
  const ga = unwrap(fa);
  const gb = unwrap(fb);
  if (identical(ga, gb) !== false) return null;
  return { kind: 'integrand-changed', expected: tex(ga.simplify()), got: tex(gb) };
}

/**
 * "\int_1^3 f" to "\frac{1}{3}\int_0^3 3f": one integral on each side in the same variable, and
 * the line is right with the limits it had before. Then say which limit changed, not two numbers.
 */
function limitsDiagnosis(A: Segment, B: Segment, subs: SubstitutionMap): Diagnosis | null {
  const ja = A.value.json;
  const jb = B.value.json;
  const ia = onlyIntegral(ja);
  const ib = onlyIntegral(jb);
  if (!ia || !ib) return null;
  const la = ia[2] as unknown[];
  const lb = ib[2] as unknown[];
  const fa = ia[1] as unknown[];
  const fb = ib[1] as unknown[];
  if (!Array.isArray(la) || !Array.isArray(lb) || la[0] !== 'Limits' || lb[0] !== 'Limits' || la.length !== 4 || lb.length !== 4) return null;
  if (fa?.[0] !== 'Function' || fb?.[0] !== 'Function' || fa[2] !== fb[2] || la[1] !== lb[1]) return null;
  if (JSON.stringify(la) === JSON.stringify(lb)) return null;
  const box = (j: unknown) => ce.box(j as Parameters<typeof ce.box>[0]);
  const put = (j: unknown): unknown => (j === ib ? [ib[0], ib[1], la, ...ib.slice(3)] : Array.isArray(j) ? j.map(put) : j);
  // an integral of 0 (an odd function on a symmetric interval) is right with any factor: the
  // limits are then not the only thing that could be wrong
  if (identical(box(ia), ce.box(0), { subs }) !== false) return null;
  if (identical(A.value, box(put(jb)), { subs }) !== true) return null;
  return { kind: 'limits-changed', expected: [tex(box(la[2])), tex(box(la[3]))], got: [tex(box(lb[2])), tex(box(lb[3]))] };
}

type LimitStep = { ok: true; note: string } | { ok: false; diagnosis: Diagnosis } | null;

/** Every subexpression with this operator (MathJSON), outermost first; not inside one found. */
function heads(json: unknown, op: string): unknown[][] {
  const found: unknown[][] = [];
  const walk = (j: unknown) => {
    if (!Array.isArray(j)) return;
    if (j[0] === op) found.push(j);
    else j.slice(1).forEach(walk);
  };
  walk(json);
  return found;
}

const boxJ = (j: unknown) => ce.box(j as Parameters<typeof ce.box>[0]);
/** Two points or bounds the same: written alike (∞ has no value to compare), or equal in value. */
const samePoint = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b) || identical(boxJ(a), boxJ(b)) === true;

/** The parts of "\lim_{t \to p} body" (MathJSON): its variable, point, side (1 from above, -1 from below, 0 both) and body. */
function limitParts(L: unknown[]): { t: string; p: unknown; dir: number; body: unknown } | null {
  const fn = L[1];
  if (!Array.isArray(fn) || fn[0] !== 'Function' || typeof fn[2] !== 'string' || fn.length !== 3) return null;
  const dir = typeof L[3] === 'number' ? Math.sign(L[3]) : 0;
  return { t: fn[2], p: L[2], dir, body: unblock(fn[1]) };
}

/** The same outside: one new symbol put in place of a part on each side. */
function sameAround(ja: unknown, a: unknown, jb: unknown, b: unknown, subs: SubstitutionMap): boolean {
  const hole = 'limithole';
  const put = (j: unknown, target: unknown): unknown => (j === target ? hole : Array.isArray(j) ? j.map((x) => put(x, target)) : j);
  if (ja === a && jb === b) return true;
  return identical(boxJ(put(ja, a)), boxJ(put(jb, b)), { subs }) === true;
}

/**
 * The definition of an improper integral: "\int_a^\infty f\,dx" to "\lim_{b\to\infty}\int_a^b f\,dx"
 * (or a bound where f has no value, "\lim_{\varepsilon\to 0^+}\int_\varepsilon^1"), everything around
 * them the same. Right when the integrand and the other bound are kept; otherwise names which
 * changed. Null when the line is not such a step (it is then compared as usual).
 */
function improperStep(A: Segment, B: Segment, subs: SubstitutionMap): LimitStep {
  try {
    const ja = A.value.json;
    const jb = B.value.json;
    const ints = heads(ja, 'Integrate');
    const lims = heads(jb, 'Limit');
    if (ints.length !== 1 || lims.length !== 1 || heads(jb, 'Integrate').length !== 1) return null;
    const I = ints[0];
    const lim = limitParts(lims[0]);
    if (!lim || !Array.isArray(lim.body) || lim.body[0] !== 'Integrate') return null;
    const J = lim.body;
    const [fa, la] = [I[1] as unknown[], I[2] as unknown[]];
    const [fb, lb] = [J[1] as unknown[], J[2] as unknown[]];
    const ok = (f: unknown[], l: unknown[]) =>
      Array.isArray(f) && f[0] === 'Function' && typeof f[2] === 'string' && Array.isArray(l) && l[0] === 'Limits' && l.length === 4 && l[1] === f[2];
    if (!ok(fa, la) || !ok(fb, lb)) return null;
    const { t, p, dir } = lim;
    if (allVars(A.value).includes(t)) return null;
    const which = lb[3] === t && lb[2] !== t ? 1 : lb[2] === t && lb[3] !== t ? 0 : -1;
    if (which < 0) return null;
    // the limit goes to the bound it replaces, from inside the interval
    const replaced = la[2 + which];
    if (!samePoint(replaced, p)) return null;
    const infinite = typeof p === 'string' && /Infinity$/.test(p);
    if (!infinite && dir !== 0 && dir !== (which === 1 ? -1 : 1)) return null;
    if (!sameAround(ja, I, jb, lims[0], subs)) return null;
    // the other bound is kept
    const other = 1 - which;
    if (!samePoint(la[2 + other], lb[2 + other]) && identical(boxJ(la[2 + other]), boxJ(lb[2 + other]), { subs }) === false) {
      const got: [string, string] = which === 1 ? [tex(boxJ(lb[2])), tex(boxJ(la[3]))] : [tex(boxJ(la[2])), tex(boxJ(lb[3]))];
      return { ok: false, diagnosis: { kind: 'limits-changed', expected: [tex(boxJ(la[2])), tex(boxJ(la[3]))], got } };
    }
    // the integrand is kept (in either variable)
    const ga = boxJ(unblock(fa[1]));
    const gb0 = boxJ(unblock(fb[1]));
    const gb = fb[2] === fa[2] ? gb0 : gb0.subs({ [fb[2] as string]: ce.box(fa[2] as string) });
    const same = identical(ga, gb, { subs });
    if (same === false) return { ok: false, diagnosis: { kind: 'integrand-changed', expected: tex(ga.simplify()), got: tex(gb0) } };
    if (same !== true || !samePoint(la[2 + other], lb[2 + other])) return null;
    return { ok: true, note: 'The improper integral written as a limit.' };
  } catch {
    return null;
  }
}

/**
 * Work done under the same limit ("\lim_{b\to\infty}\int_0^b f" to "\lim_{b\to\infty}[F]_0^b"):
 * when the two expressions under it are equal for every value of the limit's variable near its
 * point, the limits are equal too, whether or not they exist. Null otherwise (compared as usual).
 */
function underLimit(A: Segment, B: Segment, subs: SubstitutionMap): LimitStep {
  try {
    const ja = A.value.json;
    const jb = B.value.json;
    const la = heads(ja, 'Limit');
    const lb = heads(jb, 'Limit');
    if (la.length !== 1 || lb.length !== 1) return null;
    const a = limitParts(la[0]);
    const b = limitParts(lb[0]);
    if (!a || !b || a.t !== b.t || a.dir !== b.dir || !samePoint(a.p, b.p)) return null;
    if (!sameAround(ja, la[0], jb, lb[0], subs)) return null;
    const { t, p, dir } = a;
    // the side the limit comes from: only the values there count
    const at = typeof p === 'number' ? p : p === 'PositiveInfinity' ? Infinity : p === 'NegativeInfinity' ? -Infinity : NaN;
    if (Number.isNaN(at)) return null;
    const where =
      at === Infinity ? (pt: Record<string, number>) => pt[t] > 0
      : at === -Infinity ? (pt: Record<string, number>) => pt[t] < 0
      : dir > 0 ? (pt: Record<string, number>) => pt[t] > at
      : dir < 0 ? (pt: Record<string, number>) => pt[t] < at
      : (pt: Record<string, number>) => pt[t] !== at;
    // positive values are sampled anyway; elsewhere the extra points of a condition are needed
    const same = identical(boxJ(a.body), boxJ(b.body), at === Infinity ? { subs } : { subs, where });
    // equal where the limit is decided too: near its point (|x − 20| and 20 − x agree up to 12)
    const near =
      at === Infinity ? [40, 200, 1000, 5000]
      : at === -Infinity ? [-40, -200, -1000, -5000]
      : [0.1, 0.01, 0.001].flatMap((h) => (dir > 0 ? [at + h] : dir < 0 ? [at - h] : [at + h, at - h]));
    const agreeNear = near.every((v) => {
      const u = realAt(sym(boxJ(a.body), subs), { [t]: v });
      const w = realAt(sym(boxJ(b.body), subs), { [t]: v });
      return (Number.isNaN(u) && Number.isNaN(w)) || Math.abs(u - w) <= 1e-6 * (1 + Math.abs(u));
    });
    if (same === true && agreeNear) return { ok: true, note: 'The same under the limit.' };
    if (same === true) return null;
    // an integral under the limit put into a bracket with a wrong antiderivative: say which term
    const I = a.body;
    const br = B.brackets.length === 1 ? B.brackets[0] : null;
    if (same === false && br && Array.isArray(I) && I[0] === 'Integrate') {
      const f = I[1] as unknown[];
      const lim = I[2] as unknown[];
      if (!Array.isArray(f) || f[0] !== 'Function' || typeof f[2] !== 'string' || !Array.isArray(lim) || lim[0] !== 'Limits' || lim.length !== 4) return null;
      const x = f[2];
      if (bracketVariable(br.F, x) !== x || !samePoint(lim[2], br.lower.json) || !samePoint(lim[3], br.upper.json)) return null;
      const d = antiderivativeDiagnosis(boxJ(unblock(f[1])), br.F, x, subs, br.Fwritten);
      if (d?.kind === 'antiderivative' && d.term) return { ok: false, diagnosis: d };
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * A value given to an integral that has none: the integrand goes to infinity inside the interval,
 * as in \\int_{-1}^1 dx/x^2 = -2, where the antiderivative was used straight across x = 0.
 */
function divergentStep(A: Segment, B: Segment, subs: SubstitutionMap): Diagnosis | null {
  if (hasIntegral(B) || mentions(B.value.json, 'PositiveInfinity') || mentions(B.value.json, 'NegativeInfinity')) return null;
  const J = A.integral;
  if (!J?.lower || !J.upper) return null;
  try {
    const [lo, hi] = [num(sym(J.lower, subs)), num(sym(J.upper, subs))];
    const f = sym(J.integrand, subs);
    if (!Number.isFinite(lo) || !Number.isFinite(hi) || allVars(f).some((v) => v !== J.variable)) return null;
    const c = divergesInside(f, J.variable, Math.min(lo, hi), Math.max(lo, hi));
    return c === null ? null : { kind: 'divergent-integral', variable: J.variable, point: fmt(c), integrand: tex(J.integrand) };
  } catch {
    return null;
  }
}

/**
 * A value given to a limit at ±∞ that does not exist: the expression under it keeps moving between
 * the same lowest and highest values in windows ever further out (x = 100, 1000, 10⁴, 10⁵), as
 * ln(4 − 3 cos b) does between 0 and ln 7. Only when the spread neither shrinks nor drifts, so a
 * slowly settling limit (sin b / ln ln b) or one going to ∞ (b + sin b) is never called missing.
 */
function limitMissing(A: Segment, B: Segment, subs: SubstitutionMap): LimitStep {
  try {
    const ja = A.value.json;
    if (!Array.isArray(ja) || ja[0] !== 'Limit') return null;
    const lim = limitParts(ja);
    if (!lim || (lim.p !== 'PositiveInfinity' && lim.p !== 'NegativeInfinity')) return null;
    const jb = B.value.json;
    if (heads(jb, 'Limit').length || allVars(B.value).includes(lim.t)) return null;
    const body = sym(boxJ(lim.body), subs);
    if (allVars(body).some((v) => v !== lim.t)) return null;
    const sign = lim.p === 'PositiveInfinity' ? 1 : -1;
    const windows = [100, 1000, 1e4, 1e5].map((T) => {
      const vals: number[] = [];
      for (let k = 0; k < 400; k++) {
        const v = realAt(body, { [lim.t]: sign * (T + (k * 60) / 400) });
        if (Number.isFinite(v)) vals.push(v);
      }
      return vals.length >= 360 ? [Math.min(...vals), Math.max(...vals)] : null;
    });
    if (windows.some((w) => !w)) return null;
    const ws = windows as number[][];
    const spreads = ws.map(([lo, hi]) => hi - lo);
    const scale = 1 + Math.max(...ws.flat().map(Math.abs));
    if (Math.min(...spreads) < 1e-3 * scale || Math.min(...spreads) < 0.9 * Math.max(...spreads)) return null;
    const steady = (i: number) => ws.every((w) => Math.abs(w[i] - ws[0][i]) <= 0.02 * scale);
    if (!steady(0) || !steady(1)) return null;
    // the lowest and highest values themselves: the best sample in the first window, refined
    const at = (x: number) => realAt(body, { [lim.t]: x });
    const extreme = (dirn: 1 | -1): number => {
      const step = 60 / 400;
      let best = sign * 100;
      for (let k = 0; k < 400; k++) {
        const x = sign * (100 + k * step);
        if (dirn * at(x) > dirn * at(best) || !Number.isFinite(at(best))) best = x;
      }
      let [lo, hi] = [best - step, best + step];
      for (let i = 0; i < 80; i++) {
        const m1 = lo + (hi - lo) / 3;
        const m2 = hi - (hi - lo) / 3;
        if (dirn * at(m1) < dirn * at(m2)) lo = m1;
        else hi = m2;
      }
      return at((lo + hi) / 2);
    };
    const named = (v: number): string => {
      if (Math.abs(v - Math.round(v)) < 1e-7) return String(Math.round(v));
      for (let k = 2; k <= 10; k++) for (const sgn of [1, -1]) if (Math.abs(v - sgn * Math.log(k)) < 1e-7) return `${sgn < 0 ? '-' : ''}\\ln ${k}`;
      for (const [num, den] of [[1, 2], [1, 4], [1, 3], [3, 4], [1, 1]]) for (const sgn of [1, -1]) if (Math.abs(v - (sgn * num * Math.PI) / den) < 1e-7) return `${sgn < 0 ? '-' : ''}${den === 1 ? '\\pi' : `\\frac{${num === 1 ? '' : num}\\pi}{${den}}`}`;
      return `${Number(v.toPrecision(4))}\\ldots`;
    };
    const lowV = extreme(-1);
    const highV = extreme(1);
    if (!Number.isFinite(lowV) || !Number.isFinite(highV)) return null;
    return {
      ok: false,
      diagnosis: { kind: 'limit-does-not-exist', variable: lim.t, point: sign > 0 ? '\\infty' : '-\\infty', expression: tex(boxJ(lim.body)), low: named(lowV), high: named(highV) },
    };
  } catch {
    return null;
  }
}

/** The arguments of the logarithms in an expression (MathJSON). */
function logArgs(json: unknown): unknown[] {
  const out: unknown[] = [];
  const walk = (j: unknown) => {
    if (!Array.isArray(j)) return;
    if ((j[0] === 'Ln' || j[0] === 'Log') && j.length >= 2) out.push(j[1]);
    j.slice(1).forEach(walk);
  };
  walk(json);
  return out;
}

/** A real number (re, im) or NaN. */
function realAt(e: Expr, pt: Record<string, number>): number {
  try {
    const z = numAt(e, pt, true);
    return z.length === 2 && z.every(Number.isFinite) && Math.abs(z[1]) <= 1e-12 * (1 + Math.abs(z[0])) ? z[0] : NaN;
  } catch {
    return NaN;
  }
}

/**
 * The logarithm of a negative number, while the line before is a real number: an antiderivative
 * [… ln(1 − q) …]_{√2}^{2} whose argument is negative on the whole interval (its value can still
 * be right: the iπ of both ends cancel), or ln(1 − √2) put in. Never for a line before that is not
 * real itself (the same mistake carried on, or a calculation with complex numbers).
 */
function negativeLog(A: Segment, B: Segment, subs: SubstitutionMap, varHint?: string): Extract<Diagnosis, { kind: 'log-negative' }> | null {
  if (!isConstant(A.value) || !Number.isFinite(realAt(sym(A.value, subs), {}))) return null;
  const box = (j: unknown) => ce.box(j as Parameters<typeof ce.box>[0]);
  if (B.brackets.length === 1) {
    const br = B.brackets[0];
    const x = bracketVariable(br.F, varHint);
    const a = realAt(sym(br.lower, subs), {});
    const b = realAt(sym(br.upper, subs), {});
    if (!x || !Number.isFinite(a) || !Number.isFinite(b) || a === b) return null;
    for (const arg of logArgs(br.F.json)) {
      const u = box(arg);
      const inside = [1, 2, 3, 4, 5, 6, 7].map((n) => realAt(sym(u, subs), { [x]: a + ((b - a) * n) / 8 }));
      if (inside.every((v) => v < 0)) return { kind: 'log-negative', arg: tex(u), variable: x, lower: tex(br.lower), upper: tex(br.upper) };
    }
    return null;
  }
  if (B.brackets.length || !isConstant(B.value)) return null;
  for (const arg of logArgs(B.expr.json)) {
    const u = box(arg);
    if (realAt(sym(u, subs), {}) < 0) return { kind: 'log-negative', arg: tex(u), ...(A.brackets.length ? { fromBracket: true } : {}) };
  }
  return null;
}

/** The arguments of the square roots (and other even roots) in an expression (MathJSON). */
function rootArgs(json: unknown): unknown[] {
  const out: unknown[] = [];
  const walk = (j: unknown) => {
    if (!Array.isArray(j)) return;
    if (j[0] === 'Sqrt' && j.length === 2) out.push(j[1]);
    if (j[0] === 'Root' && j.length === 3 && typeof j[2] === 'number' && j[2] % 2 === 0) out.push(j[1]);
    j.slice(1).forEach(walk);
  };
  walk(json);
  return out;
}

/**
 * A square root of a negative expression, while the line before is a real number: in the
 * integrand of a definite integral, negative at every one of seven points inside the interval
 * (the integral is then not real), or of a number. Same limits as negativeLog.
 */
function negativeRoot(A: Segment, B: Segment, subs: SubstitutionMap): Extract<Diagnosis, { kind: 'root-negative' }> | null {
  if (!isConstant(A.value) || !Number.isFinite(realAt(sym(A.value, subs), {}))) return null;
  const box = (j: unknown) => ce.box(j as Parameters<typeof ce.box>[0]);
  const integrals: unknown[][] = [];
  const walk = (j: unknown) => {
    if (!Array.isArray(j)) return;
    if (j[0] === 'Integrate') integrals.push(j);
    else j.slice(1).forEach(walk);
  };
  walk(B.expr.json);
  for (const k of integrals) {
    const f = k[1] as unknown[];
    const lim = k[2] as unknown[];
    if (!Array.isArray(f) || f[0] !== 'Function' || typeof f[2] !== 'string') continue;
    if (!Array.isArray(lim) || lim[0] !== 'Limits' || lim.length !== 4 || lim[1] !== f[2]) continue;
    const x = f[2];
    const a = realAt(sym(box(lim[2]), subs), {});
    const b = realAt(sym(box(lim[3]), subs), {});
    if (!Number.isFinite(a) || !Number.isFinite(b) || a === b) continue;
    for (const arg of rootArgs(f[1])) {
      const u = box(arg);
      const inside = [1, 2, 3, 4, 5, 6, 7].map((n) => realAt(sym(u, subs), { [x]: a + ((b - a) * n) / 8 }));
      if (inside.every((v) => v < 0)) return { kind: 'root-negative', arg: tex(u), variable: x, lower: tex(box(lim[2])), upper: tex(box(lim[3])) };
    }
  }
  if (integrals.length || B.brackets.length || !isConstant(B.value)) return null;
  for (const arg of rootArgs(B.expr.json)) {
    const u = box(arg);
    if (realAt(sym(u, subs), {}) < 0) return { kind: 'root-negative', arg: tex(u) };
  }
  return null;
}

/**
 * The line with the sign under the one root of `arg` turned ((x−1)² − 3 to 3 − (x−1)²), when
 * that line is right: its terms with their signs changed, the positive ones first.
 */
function turnedRoot(A: Segment, B: Segment, arg: string, subs: SubstitutionMap, defs: SubstitutionMap, varHint?: string): { latex: string; shown: string; inner: string } | null {
  const want = JSON.stringify(ce.parse(arg).json);
  const s = B.latex;
  const found: [number, number, string][] = [];
  for (const m of s.matchAll(/\\sqrt\s*\{/g)) {
    const open = (m.index ?? 0) + m[0].length;
    let depth = 1;
    let j = open;
    for (; j < s.length && depth > 0; j++) {
      if (s[j] === '{') depth++;
      if (s[j] === '}') depth--;
    }
    if (depth !== 0) continue;
    const inner = s.slice(open, j - 1);
    try {
      if (JSON.stringify(ce.parse(inner).json) === want) found.push([open, j - 1, inner]);
    } catch {
      /* not read */
    }
  }
  if (found.length !== 1) return null;
  const [from, to, inner] = found[0];
  const all = termSpans(inner);
  const spans = all.filter((sp) => !all.some((o) => o !== sp && o.start <= sp.start && o.end >= sp.end));
  if (spans.length < 2) return null;
  const terms = spans.map((sp) => {
    const t = sp.text.trim();
    return t.startsWith('-') ? { pos: true, body: t.slice(1).trim() } : { pos: false, body: t.replace(/^\+\s*/, '') };
  });
  const ordered = [...terms.filter((t) => t.pos), ...terms.filter((t) => !t.pos)];
  if (!ordered[0].pos) return null;
  const turned = ordered.map((t, i) => (t.pos ? (i ? `+${t.body}` : t.body) : `-${t.body}`)).join('');
  const latex = `${s.slice(0, from)}${turned}${s.slice(to)}`;
  const ctx = fixContext(A, subs, defs, false, varHint);
  const v = ctx.value(latex);
  if (!v || !ctx.same(v)) return null;
  return { latex, shown: `${s.slice(0, from)}\\mnhl{${turned}}${s.slice(to)}`, inner: turned };
}

const ORDER: Record<string, [string, (c: number) => boolean]> = {
  Less: ['<', (c) => c < 0],
  LessEqual: ['\\le', (c) => c <= 0],
  Greater: ['>', (c) => c > 0],
  GreaterEqual: ['\\ge', (c) => c >= 0],
};

/**
 * An estimate such as ∑_{k=2}^{n} f(k) ≤ ∫_1^n f(x) dx ≤ ∑_{k=1}^{n−1} f(k): an inequality chain
 * with a sum or an integral whose limits depend on n in at least two of its parts, and n the only
 * letter left. That is a claim about every whole n (never an inequality to solve), so it is tried
 * at twelve whole numbers from the first n that leaves no sum empty. null: not such a line, or
 * too few values could be worked out.
 */
function estimateCheck(e: Expr, latex: string, subs: SubstitutionMap): { fails: Extract<Diagnosis, { kind: 'estimate-fails' }> } | { holds: string } | null {
  const j = e.json;
  if (!Array.isArray(j) || !ORDER[j[0] as string] || j.length < 3) return null;
  const args = (j as unknown[]).slice(1);
  const bound = new Set<string>();
  const ranges: unknown[][] = [];
  const walk = (x: unknown) => {
    if (!Array.isArray(x)) return;
    if (x[0] === 'Limits' && typeof x[1] === 'string') {
      bound.add(x[1]);
      ranges.push(x);
    }
    x.slice(1).forEach(walk);
  };
  args.forEach(walk);
  const box = (x: unknown) => ce.box(x as Parameters<typeof ce.box>[0]);
  const free = allVars(e).filter((v) => !bound.has(v));
  if (free.length !== 1) return null;
  const n = free[0];
  const calc = (x: unknown) => usesHead(x, 'Sum', 'Integrate') && allVars(box(x)).includes(n);
  if (args.filter(calc).length < 2) return null;
  const parts = splitTopLevel(latex, /\\le(?:q|qslant)?(?![a-zA-Z])|\\ge(?:q|qslant)?(?![a-zA-Z])|<|>/).map((p) => p.trim());
  const shown = (i: number) => (parts.length === args.length ? parts[i] : tex(box(args[i])));
  const [rel, ok] = ORDER[j[0] as string];
  const tried: number[] = [];
  for (let k = 1; k <= 40 && tried.length < 12; k++) {
    // every range non-empty: lower ≤ upper
    const fine = ranges.every((r) => {
      const lo = realAt(sym(box(r[2]).subs({ [n]: k }), subs), {});
      const hi = realAt(sym(box(r[3]).subs({ [n]: k }), subs), {});
      return Number.isFinite(lo) && Number.isFinite(hi) && hi >= lo;
    });
    if (!fine) continue;
    const vals = args.map((a) => realAt(sym(box(a).subs({ [n]: k }), subs), {}));
    if (!vals.every(Number.isFinite)) continue;
    tried.push(k);
    for (let i = 0; i + 1 < vals.length; i++) {
      const d = vals[i] - vals[i + 1];
      const c = Math.abs(d) <= 1e-9 * (1 + Math.abs(vals[i]) + Math.abs(vals[i + 1])) ? 0 : Math.sign(d);
      if (!ok(c)) {
        const v = (x: number) => fmt(Number(x.toPrecision(4)));
        return { fails: { kind: 'estimate-fails', variable: n, at: String(k), left: shown(i), right: shown(i + 1), leftValue: v(vals[i]), rightValue: v(vals[i + 1]), relation: rel } };
      }
    }
  }
  if (tried.length < 3) return null;
  return { holds: `Checked for $${n} = ${tried[0]}, \\dots, ${tried[tried.length - 1]}$.` };
}

/** The line with ln(u) written ln|u| for the one logarithm of `arg`, when that line is right. */
function withAbs(A: Segment, B: Segment, arg: string, subs: SubstitutionMap, defs: SubstitutionMap, varHint?: string): string | null {
  const want = JSON.stringify(ce.parse(arg).json);
  const s = B.latex;
  const found: [number, number, string][] = [];
  for (const m of s.matchAll(/\\ln\s*(\\left\s*)?\(/g)) {
    const open = (m.index ?? 0) + m[0].length;
    let depth = 1;
    let j = open;
    for (; j < s.length && depth > 0; j++) {
      if (s[j] === '(') depth++;
      if (s[j] === ')') depth--;
    }
    if (depth !== 0) continue;
    const inner = s.slice(open, j - 1).replace(/\\right\s*$/, '');
    try {
      if (JSON.stringify(ce.parse(inner).json) === want) found.push([m.index ?? 0, j, inner]);
    } catch {
      /* not read */
    }
  }
  if (found.length !== 1) return null;
  const [from, to, inner] = found[0];
  const latex = `${s.slice(0, from)}\\ln\\left|${inner}\\right|${s.slice(to)}`;
  const ctx = fixContext(A, subs, defs, false, varHint);
  const v = ctx.value(latex);
  return v && ctx.same(v) ? latex : null;
}

/**
 * A partial fraction form written on the left ("\frac{A}{x} + \frac{Bx+C}{3x^2+1} = \frac{1}{x(3x^2+1)}"):
 * new constants on the left only, and the form must be one: linear in them, with values that
 * fit, or a fraction form with a part missing. Stricter than on the right, so that a law
 * (F = ma, T = PV/(nR), PV = nRT) stays an equation.
 */
function formOnLeft(left: Expr, right: Expr, known: Set<string>): boolean {
  const names = freshNames(right, left, known);
  if (!names.length) return false;
  const a = solveAnsatz(right, left, known);
  return a?.kind === 'fits' || formProblem(right, left, names) !== null;
}

/**
 * A line before with one definite integral and this line with one bracket evaluation in its place,
 * everything around them the same ("−∫_a^b f dx" and "−[F]_a^b"): the integral's parts and the
 * bracket, or null.
 */
function wrappedBracket(A: Segment, B: Segment, subs: SubstitutionMap): { integrand: Expr; variable: string; lower: Expr; upper: Expr; br: BracketEval } | null {
  if (B.brackets.length !== 1 || hasIntegral(B)) return null;
  const found: unknown[][] = [];
  const walk = (j: unknown) => {
    if (!Array.isArray(j)) return;
    if (j[0] === 'Integrate') found.push(j);
    else j.slice(1).forEach(walk);
  };
  const ja = A.value.json;
  walk(ja);
  if (found.length !== 1) return null;
  const k = found[0];
  const f = k[1] as unknown[];
  const lim = k[2] as unknown[];
  if (!Array.isArray(f) || f[0] !== 'Function' || typeof f[2] !== 'string') return null;
  if (!Array.isArray(lim) || lim[0] !== 'Limits' || lim.length !== 4 || lim[1] !== f[2]) return null;
  const br = B.brackets[0];
  const variable = f[2];
  if (bracketVariable(br.F, variable) !== variable) return null;
  const box = (j: unknown) => ce.box(j as Parameters<typeof ce.box>[0]);
  const hole = 'integralhole';
  const put = (j: unknown): unknown => (j === k ? hole : Array.isArray(j) ? j.map(put) : j);
  const outsideA = box(put(ja));
  const outsideB = B.expr.subs({ [br.placeholder]: ce.box(hole) });
  if (!allVars(outsideA).includes(hole) || identical(outsideA, outsideB, { subs }) !== true) return null;
  const body = unblock(f[1]);
  return { integrand: box(body), variable, lower: box(lim[2]), upper: box(lim[3]), br };
}

/** Quantities with units: a different unit, or the same unit with a wrong number (a conversion). */
function unitDiagnosis(A: Segment, B: Segment, subs: SubstitutionMap): Diagnosis | null {
  const a = sym(A.value, subs);
  const b = sym(B.value, subs);
  if (!hasUnits(a) && !hasUnits(b)) return null;
  const others = allVars(a, b);
  const pt = others.length ? Object.fromEntries(others.map((v) => [v, 1.37])) : {};
  const dA = dimsOf((u) => num(a, { ...u, ...pt }));
  const dB = dimsOf((u) => num(b, { ...u, ...pt }));
  if (!dA || !dB) return null;
  if (dA.some((e, k) => e !== dB[k])) return { kind: 'unit-mismatch', expected: dimsText(dA), got: dimsText(dB) };
  if (others.length) return null;
  const si = num(a, SI_ONES);
  return Number.isFinite(si) ? { kind: 'unit-conversion', expected: `${fmt(si)}\\,${dimsText(dA)}` } : null;
}

/** Reasons why A = B fails, most specific first. */
function linkDiagnoses(A: Segment, B: Segment, subs: SubstitutionMap): Diagnosis[] {
  const u = unitDiagnosis(A, B, subs);
  if (u) return [u];
  const ig = integrandDiagnosis(A, B, subs);
  if (ig) return [ig];
  const sub = substitutionDiagnosis(A, B, subs);
  if (sub.length) return sub;
  const lim = limitsDiagnosis(A, B, subs);
  if (lim) return [lim];
  const I = A.integral;
  // "−∫_a^b f dx" to "−[F]_a^b", "\frac{1}{2}∫ …" to "\frac{1}{2}[…]": the same outside, so the
  // bracket is checked against the integral as when it stands alone
  const wrapped = I && B.onlyBracket ? null : wrappedBracket(A, B, subs);
  if (wrapped) {
    const out: Diagnosis[] = [];
    const { integrand, variable, lower, upper, br } = wrapped;
    if (identical(lower, br.lower) !== true || identical(upper, br.upper) !== true)
      out.push({ kind: 'limits-changed', expected: [tex(lower), tex(upper)], got: [tex(br.lower), tex(br.upper)] });
    const ad = antiderivativeDiagnosis(integrand, br.F, variable, subs, br.Fwritten);
    if (ad) out.push(ad);
    if (out.length) return out;
  }
  if (I && B.onlyBracket && bracketVariable(B.brackets[0].F, I.variable) === I.variable) {
    const br = B.brackets[0];
    const out: Diagnosis[] = [];
    if (I.lower && I.upper) {
      const same = identical(I.lower, br.lower) === true && identical(I.upper, br.upper) === true;
      if (!same) out.push({ kind: 'limits-changed', expected: [tex(I.lower), tex(I.upper)], got: [tex(br.lower), tex(br.upper)] });
    }
    const ad = antiderivativeDiagnosis(I.integrand, br.F, I.variable, subs, br.Fwritten);
    if (ad) out.push(ad);
    if (out.length) return out;
  } else if (I && !I.lower && !hasIntegral(B) && !writtenInOldVariable(I.variable, B, subs)) {
    const ad = antiderivativeDiagnosis(I.integrand, B.value, I.variable, subs, B.written);
    if (ad) return [ad];
  }
  if (I && !I.lower && writtenInOldVariable(I.variable, B, subs)) {
    // Say what the answer is with the substitution put back, not a "you get 0" in t.
    return [{ kind: 'not-equal', expected: tex(exactly(() => sym(A.value, subs)).simplify()) }];
  }
  return [diagnose(A, B, A.value, B.value, subs)];
}

/** Decimal places of a number literal such as 9.81 (null if the segment is not a plain number). */
function decimals(seg: Segment): number | null {
  const m = seg.latex.replace(/\s/g, '').match(/^-?\d+(?:[.,](\d+))?$/);
  return m ? (m[1]?.length ?? 0) : null;
}

/**
 * How far off a rounded number may be, as a part of its value: half a unit in its last decimal.
 * Read from what is written: "0.67", "5.33 \cdot 10^{-20}", "2.4\,\mathrm{nm}". null when no
 * decimals are written ("= 3" is exact).
 */
function roundingOf(latex: string): number | null {
  const m = latex
    .replace(/\\left\((?:(?!\\right).)*\\mathrm\{unit(?:(?!\\right).)*\\right\)/g, '') // units, as units.ts writes them
    .replace(/\\[,;:! ]|\s|\{,\}/g, '')
   .match(/^[-+]?(\d+)[.,](\d+)(?![\d.,])(.*)$/);
  if (!m) return null;
  // after the number only a power of ten and a unit: no other number that could be rounded
  if (/\d/.test(m[3].replace(/^\\(?:cdot|times)10\^(?:\{[-+]?\d+\}|\d)/, '').replace(/\^(?:\{-?\d+\}|\d)/g, ''))) return null;
  const mantissa = Number(`${m[1]}.${m[2]}`);
  return mantissa === 0 ? null : (0.5 * 10 ** -m[2].length) / mantissa;
}

/** Equal after rounding? Used when the right side is a rounded number (or written with \approx). */
function roundedEqual(A: Segment, B: Segment, subs: SubstitutionMap): boolean | null {
  const part = roundingOf(B.latex);
  const d = part === null ? decimals(B) : null;
  if (!B.approx && part === null && !d) return null; // "= 3" is exact; "= 9.9" or "\approx 10" may be rounded
  const a = num(sym(A.value, subs));
  const b = num(sym(B.value, subs));
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  const tol = part !== null ? part * Math.abs(b) : d !== null ? 0.5 * 10 ** -d : 0.005 * Math.max(Math.abs(a), Math.abs(b));
  return Math.abs(a - b) <= tol * (1 + 1e-9);
}

/** "f(2)" or "f(a+1)" after "f(x) = ...": put the argument into the definition. */
/** The segment with every call of a defined function put in (functions.ts). */
function callFunction(seg: Segment, funcs: Funcs): Segment {
  try {
    const v = expandCalls(seg.value, funcs);
    return v === seg.value ? seg : { ...seg, value: v };
  } catch {
    return seg;
  }
}

export interface CheckOptions {
  /**
   * The first this many lines are context only: definitions made in an earlier part of the
   * exercise. They define functions and values, but the line after them starts afresh: it is
   * never read as a step from them (and their results are left out by the caller).
   */
  context?: number;
}

/**
 * The substitution notes in a side calculation (M7), each on a line of its own: "t = x^2 + 1",
 * then "dt = 2x\,dx" and "x = 0 \Rightarrow t = 1, x = 1 \Rightarrow t = 2", checked against
 * the substitutions written on the lines above, as the statements in a substitution box are.
 * null for a line that is not such a note, and for a note with nothing to check: a substitution
 * only says what a letter stands for, and a differential or limit of a letter with no
 * substitution above cannot be decided.
 */
export function checkNotes(lines: string[]): (LineResult | null)[] {
  ce.pushScope();
  restartPlaceholders();
  try {
    const subs: SubstitutionMap = {};
    return lines.map((raw) => {
      const t0 = performance.now();
      const items = noteItems(raw);
      if (!items) return null;
      const issues: Issue[] = [];
      const decided = { n: 0 };
      checkBox(items, subs, issues, [], decided);
      const checks = items.filter((i) => i.kind === 'differential' || i.kind === 'limit').length;
      if (!checks || (!decided.n && !issues.length)) return null;
      for (const i of issues) {
        const h = hint(i.diagnosis, {});
        if (h) i.hint = h;
      }
      // some of the statements could not be compared: never "right" on what was not checked
      if (!issues.length && decided.n < checks) issues.push(issue('unknown', { kind: 'undecided', reason: 'cannot-read' }));
      return { line: raw, status: worst(issues), issues, notes: [], ms: performance.now() - t0 };
    });
  } finally {
    ce.popScope();
  }
}

export function check(lines: string[], opts: CheckOptions = {}): LineResult[] {
  // Parsing can declare symbols (f in f(x) becomes a function). A scope per check keeps
  // one solution from changing how the next is read.
  ce.pushScope();
  restartPlaceholders();
  try {
    return checkInScope(lines, Math.max(0, Math.min(opts.context ?? 0, lines.length)));
  } finally {
    ce.popScope();
  }
}

/**
 * The lines that work on a form with unknown constants (partial fractions): the equation for the
 * constants ("1 = A(x+2) + B(x-1)"), equations from comparing coefficients, and their values
 * ("A = 1/3, B = -1/3"), checked against the values that make the form right. null for every
 * other line. For a side calculation, whose chains are otherwise checked one at a time.
 */
export function checkAnsatz(lines: string[]): (LineResult | null)[] {
  ce.pushScope();
  restartPlaceholders();
  try {
    const touched = new Set<number>();
    const report = checkInScope(lines, 0, touched);
    return report.map((r, i) => (touched.has(i) ? r : null));
  } finally {
    ce.popScope();
  }
}

/** "x = 1: 2 = 5A" → the equations after the colon with x = 1 put in; null when the line is not like that. */
function atPoint(raw: string, v: string): [Expr, Expr][] | null {
  const m = new RegExp(`^\\s*${v}\\s*=\\s*(.+?)\\s*(?::|\\\\colon|\\\\Rightarrow|\\\\implies|\\\\Longrightarrow|\\\\rightarrow)\\s*(.+)$`).exec(raw);
  if (!m) return null;
  try {
    const point = ce.parse(m[1]);
    const rest = parseLine(m[2], false);
    if (!point.isValid || !isConstant(point) || rest.kind !== 'chain' || rest.continues || rest.segments.length < 2 || rest.segments.some((x) => !x.readable)) return null;
    const put = (e: Expr) => e.subs({ [v]: point });
    return rest.segments.slice(1).map((seg, k): [Expr, Expr] => [put(rest.segments[k].value), put(seg.value)]);
  } catch {
    return null;
  }
}

/** The symbols written on a line. */
function lineSymbols(L: ParsedLine): string[] {
  try {
    if (L.kind === 'chain') return allVars(...L.segments.map((s) => s.expr));
    if (L.kind === 'disjunction') return allVars(...L.alts.flat());
  } catch {
    /* not read */
  }
  return [];
}

/**
 * "A(4x^2+1) + B(x-1)": the constants of partial fractions times a bracket, which the Compute
 * Engine reads as calls of functions A and B (and then cannot read "A4x^2" at all). A, B, C or E
 * written before a bracket is declared a number in this check's scope, unless the lines use it
 * as a function of a letter ("A(x)", "A(r) = \\pi r^2"). D is left alone: it is the derivative.
 */
function declareConstants(lines: string[]): void {
  scopeTag.value = '';
  const before = new Set<string>();
  for (const raw of lines) for (const m of raw.matchAll(/(?<![\\a-zA-Z_^])([A-CE])\s*(?:\\left\s*)?\(/g)) before.add(m[1]);
  for (const X of before) {
    const asFunction = new RegExp(`(?<![\\\\a-zA-Z_^])${X}\\s*(?:\\\\left\\s*)?\\(\\s*[a-z]\\s*(?:\\\\right\\s*)?\\)`);
    if (lines.some((l) => asFunction.test(l))) continue;
    try {
      ce.declare(X, 'real');
      scopeTag.value += X;
    } catch {
      /* already known here: leave it */
    }
  }
}

function checkInScope(lines: string[], context: number, touched?: Set<number>): LineResult[] {
  declareConstants(lines);
  const parsed: ParsedLine[] = [];
  // "+ C" at the end of a line is a constant of integration only where something is integrated or
  // differentiated, or a function is given (F(x) = x^2 + C); in 2C + C = 3C it is a letter like the others
  const plainC = !lines.some((l) => /\\int|\\mathrm\{d\}|\\differentialD|\\frac\{d|'|\\prime|\\dot|[a-zA-Z]\s*(?:\\left)?\(\s*[a-z]\s*(?:\\right)?\)\s*=/.test(l));
  let trailing = false;
  for (const [i, raw] of lines.entries()) {
    if (i === context) trailing = false; // the context does not continue into the first line
    const p = parseLine(raw, trailing, plainC);
    parsed.push(p);
    if (p.kind !== 'empty') trailing = p.kind === 'chain' && p.trailingEquals;
  }
  resolveBrackets(parsed);

  // Given values ("m = 2, v = 3") and equations. A line "A = B" that is not an identity counts
  // as an equation only when a neighbouring line is also an equation (we are solving). Alone,
  // it is a claim that A equals B, or a definition when A is a plain name.
  const like = parsed.map(eqLike);
  // a partial fraction form ("\\frac{2}{(x-1)(4x^2+1)} = \\frac{A}{x-1} + \\frac{Bx+C}{4x^2+1}") is a
  // claim to check for every x, not an equation to solve with the lines next to it
  parsed.forEach((p, i) => {
    if (p.kind !== 'chain' || p.continues || p.segments.length !== 2 || p.segments.some((x) => !x.readable)) return;
    const [l, r] = p.segments;
    const names = freshNames(l.value, r.value, new Set());
    // a form is linear in its constants: PV = nRT is not one (P and V are new to the right side,
    // but the line is a law to solve), so a form the values cannot even be tried on stays an equation
    const tried = names.length ? solveAnsatz(l.value, r.value, new Set()) : null;
    const right = names.length > 0 && ((tried !== null && tried.kind !== 'unknown') || formProblem(l.value, r.value, names) !== null);
    if (right || (!names.length && formOnLeft(l.value, r.value, new Set()))) like[i] = false;
  });
  const given = parsed.map(() => false);
  // the context and the lines after it are neighbours of nothing in the other
  const allNonEmpty = parsed.map((p, i) => (p.kind === 'empty' ? -1 : i)).filter((i) => i >= 0);
  const groups = [allNonEmpty.filter((i) => i < context), allNonEmpty.filter((i) => i >= context)];
  for (const nonEmpty of groups) nonEmpty.forEach((i, k) => {
    const pairs = givenPairs(parsed[i]);
    if (!pairs) return;
    const distinct = new Set(pairs.map(([s]) => s)).size === pairs.length;
    const prevLike = k > 0 && like[nonEmpty[k - 1]];
    if ((pairs.length > 1 && distinct) || (pairs.length === 1 && !prevLike)) {
      given[i] = true;
      like[i] = false;
    }
  });
  const isEq = parsed.map(() => false);
  const task = parsed.map(() => false);
  for (const nonEmpty of groups) nonEmpty.forEach((i, k) => {
    const before = k > 0 ? like[nonEmpty[k - 1]] : false;
    const after = k + 1 < nonEmpty.length ? like[nonEmpty[k + 1]] : false;
    // A line on its own with one unknown, not true for every value, is the task: "x^3 = 2x".
    const alone = nonEmpty.length === 1 && oneUnknown(parsed[i]);
    isEq[i] = like[i] && (before || after || alone);
    if (like[i] && alone) task[i] = true;
  });

  const subs: SubstitutionMap = {}; // substitutions from boxes, applied after evaluation
  const defs: SubstitutionMap = {}; // given values and definitions, applied before evaluation
  const funcs: Funcs = {};
  let lastSeg: Segment | null = null;
  /** The definite integral the current chain started from, for checking later [F]_a^b against it. */
  let definite: { integrand: Expr; variable: string; lower: Expr; upper: Expr } | null = null;
  /** The line before was an expression (a chain of "="), not an equation or a given value. */
  let lastExpr = false;
  let lastEq: Expr | Expr[] | null = null;
  // True when lastEq is an earlier equation with given values put in ("a/b = 3", then "a = 2"
  // gives "2/b = 3"), so a later "b = ..." is checked against what the values make of it.
  let withGivens = false;
  const report: LineResult[] = [];
  // Antiderivatives written without "+ C": warned about at the end, unless a later step adds it.
  const missingC: { line: number; segment: number; link: number }[] = [];
  const constantAdded: { line: number; link: number }[] = [];
  let sawIndefinite = false; // after an indefinite integral, a new symbol can be its constant
  let lastRel: Expr | null = null; // the last inequality, for the next inequality step
  let chainRaw = ''; // the lines of the current chain, to tell derivatives and integrals apart for hints
  let system: Equation[] | null = null; // a system of equations the next lines are solving
  let prevStep: Equation[] | null = null; // the step before, in that system
  // Forms with unknown constants that some values make right (partial fractions), with those values.
  /** Partial fraction forms that are not complete, by line: shown in a side calculation even on a chain's first line. */
  const formIssues = new Map<number, Issue[]>();
  /** Lines with a whole form on them ("\frac{2}{…} = \frac{A}{x-1} + …"): marked in a side calculation too. */
  const formLines = new Set<number>();
  const ansatzFound: { line: number; names: string[]; values: Record<string, Expr>; form: [Expr, Expr]; vars: string[] }[] = [];
  /** The lines after a form that still work on its constants: up to the first line without them. */
  const ansatzLines = (a: { line: number; names: string[] }): number[] => {
    const out: number[] = [];
    for (let i = a.line + 1; i < parsed.length; i++) {
      if (parsed[i].kind === 'empty') continue;
      if (!lineSymbols(parsed[i]).some((v) => a.names.includes(v))) break;
      out.push(i);
    }
    return out;
  };

  const withDefs = (seg: Segment): Segment => {
    if (!Object.keys(defs).length) return seg;
    try {
      return { ...seg, value: seg.value.subs(defs) };
    } catch {
      return seg;
    }
  };

  parsed.forEach((L, idx) => {
    if (idx === context && context > 0) {
      // after the context: a fresh start, with its definitions kept
      lastSeg = null;
      lastExpr = false;
      lastEq = null;
      withGivens = false;
      lastRel = null;
      system = null;
      prevStep = null;
      definite = null;
      sawIndefinite = false;
      chainRaw = '';
    }
    const t0 = performance.now();
    const issues: Issue[] = [];
    const notes: Note[] = [];
    let start = false;
    let defines: string | undefined; // "f(x) = …" made on this line, for the "Defined here" strip
    chainRaw = (L.kind === 'chain' && L.continues ? chainRaw : '') + L.raw;
    const done = () => {
      const ctx = { derivative: DERIVATIVE.test(chainRaw), integral: chainRaw.includes('\\int') };
      for (const i of issues) {
        const h = hint(i.diagnosis, { ...ctx, step: i.step?.kind });
        if (h) i.hint = h;
      }
      // "sinx" is read as sin x, but say how to write it, so the math field shows a function
      const plain = plainFunctions(L.raw);
      if (plain.length) {
        const as = plain.map((n) => (n === 'sqrt' ? '$\\sqrt{\\ }$' : `$\\${n}$`)).join(', ');
        const typed = plain.map((n) => `\\${n}`).join(', ');
        const many = plain.length > 1;
        notes.push({ message: `Read as ${many ? 'the functions' : 'the function'} ${as}. Type ${typed} with a backslash, so ${many ? 'they are' : 'it is'} not taken for letters.` });
      }
      return report.push({ line: L.raw, status: worst(issues), issues, notes, ms: performance.now() - t0, ...(start ? { start } : {}), ...(task[idx] ? { task: true } : {}), ...(defines ? { defines } : {}) });
    };

    if (L.kind === 'empty') return done();
    const prevExpr = lastExpr;
    lastExpr = false;
    const prevRel = lastRel;
    lastRel = null;

    // Systems of equations: every step must follow from the system.
    const eqs = equationsOf(L);
    const sysVars = system ? allVars(...system.map((e) => e.f)) : [];
    if (system && eqs && eqs.length) {
      const vars = allVars(...eqs.map((e) => e.f));
      if (vars.length && vars.every((v) => sysVars.includes(v))) {
        let v = followsFromSystem(system, eqs);
        // After a wrong step, a step that follows from it is right in itself (the UI says it
        // builds on the wrong line); only the first wrong step is an error.
        if (v.ok !== true && prevStep && followsFromSystem(prevStep, eqs).ok === true) v = { ok: true };
        // Only a decided step can carry the next one: a step after "cannot decide" is not a guess.
        prevStep = v.ok === null ? null : eqs;
        if (v.ok === true) {
          if (v.solves) notes.push({ message: 'Solves the system.' });
        } else if (v.ok === false) {
          issues.push({ ...issue('error', { kind: 'system-step', got: eqs.map((e) => e.latex).join(',\\ '), failing: v.failing, solution: v.solution }), ...(v.solution && eqs.every((e) => /^[a-z] = /.test(e.latex)) ? { correct: v.solution } : {}) });
        } else {
          issues.push(issue('unknown', { kind: 'undecided', reason: 'several-unknowns' }));
        }
        lastEq = null;
        withGivens = false;
        lastSeg = null;
        return done();
      }
    }
    system = null;
    prevStep = null;
    // "x = \frac{\pi}{3} + 2\pi n, x = -\frac{\pi}{3} + 2\pi n, n \in \mathbb{Z}": a general solution of the equation before
    const general = generalSolution(L, lastEq);
    if (general && lastEq && !Array.isArray(lastEq)) {
      const r = checkGeneral(lastEq, general.v, general.branches, general.param, paramSet(L.raw, general.param));
      for (const d of r.diagnoses) issues.push(issue(d.severity, d.diagnosis));
      if (r.undecided) issues.push(issue('unknown', { kind: 'undecided', reason: 'cannot-evaluate' }));
      else if (!r.diagnoses.length) notes.push({ message: `Every solution, one for each integer $${general.param}$.` });
      // lastEq stays: a general solution written again on the next line is checked against the same equation
      withGivens = false;
      lastSeg = null;
      return done();
    }
    // "x = 1, x = 2" lists solutions; it is not a system
    const sameUnknown = L.kind === 'disjunction' && L.alts.length >= 2 && symbolOf(L.alts[0][0]) !== undefined && L.alts.every(([a]) => symbolOf(a) === symbolOf(L.alts[0][0]));
    if (L.kind === 'disjunction' && L.readable && L.joiner !== 'or' && !given[idx] && !sameUnknown && eqs && eqs.length >= 2 && allVars(...eqs.map((e) => e.f)).length >= 2) {
      system = eqs;
      start = true;
      notes.push({ message: `A system of ${eqs.length} equations.` });
      lastEq = null;
      withGivens = false;
      lastSeg = null;
      return done();
    }

    if (given[idx]) {
      for (const [s, v] of givenPairs(L) ?? []) {
        defs[s] = v;
        notes.push({ message: `Given: $${s} = ${tex(v)}$.`, standalone: true });
      }
      lastEq = null;
      withGivens = false;
      // "x = 1 + \sqrt{4}" followed by a line "= 3": the line continues the right side
      lastSeg = L.kind === 'chain' && L.segments.length === 2 ? L.segments[1] : null;
      return done();
    }

    if (L.kind === 'disjunction') {
      if (!L.readable) {
        issues.push(issue('unknown', { kind: 'undecided', reason: 'cannot-read' }));
        lastEq = null;
      withGivens = false;
        lastSeg = null;
        return done();
      }
      const fs = L.alts.map(([l, r]) => ce.box(['Subtract', l.json, r.json]));
      if (lastEq) addRelation(equationRelation(lastEq, fs), issues, notes);
      lastEq = fs;
      withGivens = false;
      lastSeg = null;
      return done();
    }

    if (L.segments.some((s) => !s.readable)) {
      issues.push(issue('unknown', { kind: 'undecided', reason: 'cannot-read' }));
      lastEq = null;
      withGivens = false;
      lastSeg = null;
      return done();
    }

    checkBox(L.box, subs, issues, notes);
    if (L.kind === 'chain') {
      const missing = [...new Set(L.segments.map((x) => x.missingDx).filter(Boolean))];
      for (const v of missing) notes.push({ message: `The $d${v}$ at the end of the integral is missing; it was read as $d${v}$.` });
      const twice = [...new Set(L.segments.map((x) => x.doubleDx).filter(Boolean))];
      for (const v of twice) notes.push({ message: `$d${v}$ is written twice; the one in the fraction was read as $1$.` });
    }

    // Inequalities: a step must keep the solutions. "A \iff B" on one line is a step too.
    if (L.segments.length === 1 && !L.continues && !L.box.length) {
      const parts = equivalentParts(L.segments[0].value);
      // an estimate with sums or integrals in n: a claim, tried at whole numbers
      const estimate = (() => {
        if (parts.length !== 1) return null;
        try {
          return estimateCheck(callFunction(withDefs(L.segments[0]), funcs).value, L.segments[0].latex, subs);
        } catch {
          return null;
        }
      })();
      if (estimate) {
        if ('fails' in estimate) issues.push(issue('error', estimate.fails));
        else notes.push({ message: estimate.holds });
        lastRel = parts[0];
        lastEq = null;
        withGivens = false;
        lastSeg = null;
        return done();
      }
      if (parts.every(isInequality)) {
        const written = splitTopLevel(L.segments[0].latex, /\\iff|\\Leftrightarrow|\\Longleftrightarrow/);
        const latexOf = (k: number) => (written.length === parts.length ? written[k].trim() : tex(parts[k]));
        const step = (a: Expr, b: Expr, bLatex: string) => {
          const v = compareInequalities(a, b);
          if (v.same === null) issues.push(issue('unknown', { kind: 'undecided', reason: 'cannot-evaluate' }));
          if (v.same !== false) return;
          const t = turned(bLatex);
          const tp = t ? ce.parse(t) : null;
          if (t && tp?.isValid && compareInequalities(a, tp).same === true) issues.push({ ...issue('error', { kind: 'inequality-turn', expected: t }), correct: t });
          else issues.push(issue('error', { kind: 'inequality-changed', point: v.point, holdsBefore: v.holdsBefore }));
        };
        if (prevRel) step(prevRel, parts[0], latexOf(0));
        else start = true;
        for (let k = 0; k + 1 < parts.length; k++) step(parts[k], parts[k + 1], latexOf(k + 1));
        lastRel = parts[parts.length - 1];
        lastEq = null;
        withGivens = false;
        lastSeg = null;
        return done();
      }
    }

    if (task[idx]) notes.push({ message: 'An equation to solve: it is not true for every value. To check that it holds for every value, write $\\equiv$ instead of $=$.' });
    if (isEq[idx]) {
      const [a, b] = L.segments;
      const eq = ce.box(['Subtract', a.value.json, b.value.json]);
      const v = symbolOf(a.value);
      if (lastEq && !Array.isArray(lastEq) && v && isConstant(b.value) && allVars(lastEq).includes(v)) {
        const prev: Expr = lastEq;
        // (a number that makes the equation hold whatever the others are is its solution: "xy = x", "y = 1")
        if (allVars(prev).some((u) => u !== v) && identical(prev.subs({ [v]: b.value }), ce.box(0)) !== true) {
          // "v = number" while the equation has other unknowns: a given value. Keep the
          // equation, with the value put in, for the lines that follow.
          notes.push({ message: `Given: $${v} = ${tex(b.value)}$.`, standalone: true });
          lastEq = prev.subs({ [v]: b.value });
          withGivens = true;
          lastSeg = null;
          return done();
        }
        if (withGivens && allVars(prev).length === 1) {
          // v is the only unknown left once the given values are in: the value must solve it.
          const sols = solutions(prev, v);
          const value = num(b.value);
          if (sols && sols.length && Number.isFinite(value)) {
            const tol = Math.max(1e-9, roundingOf(b.latex) ?? 0) * Math.abs(value);
            if (sols.some((x) => Math.abs(x - value) <= tol * (1 + 1e-9))) {
              notes.push({ message: `$${v} = ${tex(b.value)}$ solves the equation with the given values.` });
            } else {
              const distinct = sols.filter((x, i) => i === 0 || Math.abs(x - sols[i - 1]) > 1e-9);
              const expected = distinct.map(fmt).join(String.raw` \text{ or } `);
              issues.push(issue('error', { kind: 'wrong-solve', variable: v, expected, got: tex(b.value) }));
            }
            lastEq = eq;
            withGivens = false;
            lastSeg = null;
            return done();
          }
        }
      }
      if (lastEq) addRelation(equationRelation(lastEq, eq, a.value, b.value), issues, notes);
      lastEq = eq;
      withGivens = false;
      // "x = A" followed by a line "= B": B continues A
      lastSeg = v ? b : null;
      return done();
    }

    const S = L.segments.map(withDefs).map((seg) => callFunction(seg, funcs));
    // An expression on its own right after an expression, without "=" in front, is read as the next
    // step. It may also be something new, so what is wrong with it is only a warning.
    const implicit = !L.continues && prevExpr && lastSeg !== null && L.segments.length === 1 && !L.box.length && !given[idx] && L.segments[0].readable;
    const fromPrevious = (L.continues || implicit) && lastSeg !== null;
    const issuesBefore = issues.length;
    // A line that does not continue the one before starts something new: it does not build on an earlier error.
    if (!fromPrevious && !isEq[idx]) start = true;
    let firstLink = 0;
    if (fromPrevious && lastSeg) {
      S.unshift(lastSeg);
    } else if (S.length >= 2) {
      // The first link may be a definition: "E_k = \frac12 mv^2 = ...", "f(x) = x^2 e^x".
      const head = L.segments[0].latex.replace(/\s/g, '');
      const name = NAME.test(head) ? symbolOf(L.segments[0].expr) : undefined;
      const fm = head.match(FUNC);
      const dm = head.match(DERIV);
      if (name && !allVars(S[1].value).includes(name)) {
        defs[name] = S[1].value;
        notes.push({ message: `Definition: $${tex(L.segments[0].expr)} = ${tex(S[1].value)}$.`, standalone: true });
        firstLink = 1;
      } else if (fm) {
        const [, written, x] = fm;
        // F_{1} and F_1 are the same name to the Compute Engine
        const fname = written.replace(/[{}]/g, '');
        // the body to keep: the last worked-out form, not an integral still to be done
        const li = S.length > 2 && !hasIntegral(S[S.length - 1]) ? S.length - 1 : 1;
        const last = S[li];
        // the same name with its letter in the other case: f and F, g_1 and G_1
        const small = fname[0].toLowerCase() + fname.slice(1);
        const big = fname[0].toUpperCase() + fname.slice(1);
        // a line that says it follows from the lines before ("⟹ f(x) = …") is a claim: what is
        // wrong with it is an error. Without that, F after f may be meant as something else.
        const implied = /^\s*(\\Rightarrow|\\implies|\\Longrightarrow|\\therefore)/.test(L.raw ?? '');
        const usable = !funcs[fname] && !hasIntegral(last);
        const anti = fname !== small && funcs[small] && usable;
        // "⟹ f(x) = …" after F(x) = …: f follows from F, so it is F′ (F is an antiderivative of f)
        const derived = implied && fname !== big && funcs[big] && usable;
        // F(x) written with no x in it but one other letter (F(x) = ln(n/4)): that letter is meant
        const letterOf = (...es: Expr[]): string => {
          const vars = allVars(...es.map((e) => sym(e, subs)));
          return vars.includes(x) || vars.length !== 1 ? x : vars[0];
        };
        if (derived) {
          const F = funcs[big];
          const body = F.body.subs({ [F.variable]: ce.parse(x) });
          const wrt = letterOf(body);
          if (wrt !== x) notes.push({ message: `$${big}(${x})$ has no $${x}$ in it: differentiated with respect to $${wrt}$.` });
          const want = differentiate(body, wrt);
          // in a chain one part being F′ is enough: the links between the parts are checked as usual
          const tries = S.slice(1).filter((seg) => !hasIntegral(seg)).map((seg) => identical(seg.value, want, { subs }));
          const ok = tries.includes(true) ? true : tries.includes(null) ? null : tries.length ? false : null;
          if (ok === true) notes.push({ message: `Checked as the derivative of $${big}$: $${fname} = ${big}'$.` });
          else if (ok === false) {
            const expected = tex(want.simplify());
            const i = issue('error', { kind: 'derivative-wrong', name: `${fname}(${x})`, of: big, variable: wrt, expected }, 0);
            i.correct = `${written}(${x}) = ${expected}`;
            issues.push(i);
          } else issues.push(issue('unknown', { kind: 'undecided', reason: 'cannot-evaluate' }, 0));
        } else if (anti) {
          // F after f: an antiderivative of f, checked by differentiating (F' = f)
          const f = funcs[small].body.subs({ [funcs[small].variable]: ce.parse(x) });
          const wrt = letterOf(last.value, f);
          if (wrt !== x) notes.push({ message: `$${fname}(${x})$ has no $${x}$ in it: differentiated with respect to $${wrt}$.` });
          const ok = identical(differentiate(last.value, wrt), f, { subs });
          if (ok === true) notes.push({ message: `Checked as an antiderivative of $${small}$: $${fname}' = ${small}$.` });
          else if (ok === false) {
            const d = antiderivativeDiagnosis(f, last.value, wrt, subs, last.written);
            if (d) issues.push(issue(implied ? 'error' : 'warning', d, 0));
          } else issues.push(issue('unknown', { kind: 'undecided', reason: 'cannot-evaluate' }, 0));
        } else if (funcs[fname]) {
          // f is already defined: the line may write the same function in another form, but it
          // cannot change it. The earlier definition stays.
          const old = funcs[fname];
          const before = old.body.subs({ [old.variable]: ce.parse(x) });
          const same = identical(last.value, before, { subs });
          if (same === true) notes.push({ message: `The same function as the definition of $${fname}(${x})$ before.` });
          else if (same === false) issues.push(issue('error', { kind: 'redefined', call: `${fname}(${x})`, before: old.latex ?? tex(before) }, 0));
          else issues.push(issue('unknown', { kind: 'undecided', reason: 'cannot-evaluate' }, 0));
          lastSeg = null;
          return done();
        } else notes.push({ message: `Definition of $${fname}(${x})$.`, standalone: true });
        funcs[fname] = { variable: x, body: last.value, latex: L.segments[li].latex };
        defines = `${fname}(${x}) = ${L.segments[li].latex}${L.segments[li].hadC ? ' + C' : ''}`;
        firstLink = 1;
      } else if (dm) {
        // f'(x), f''(x): the calls were put in with the definition (functions.ts)
        const f = funcs[dm[1].replace(/[{}]/g, '')];
        if (!f || f.variable !== dm[3]) {
          issues.push(issue('unknown', { kind: 'undecided', reason: 'cannot-evaluate' }, 0));
          firstLink = 1;
        }
      }
    }

    if (!fromPrevious) {
      sawIndefinite = false; // a new chain starts
      definite = null;
    }
    // Conditions written on the line: every link of the line is compared only where they hold.
    const conds = L.conditions ?? [];
    const where = conds.length ? (pt: Record<string, number>) => conds.every((c) => truthAt(c.expr.json, pt) === true) : undefined;
    const condText = conds.map((c) => c.latex).join(',\\ ');
    if (conds.length) notes.push({ message: `Checked where $${condText}$.` });
    // the constants of a form found above, when this line still works on them or goes on from them ("= …")
    let form = ansatzFound.find((a) => {
      const on = ansatzLines(a);
      if (on.includes(idx)) return true;
      const last = on.length ? on[on.length - 1] : a.line;
      const next = parsed.findIndex((p, i) => i > last && p.kind !== 'empty');
      return next === idx && L.continues;
    });
    const putIn = (seg: Segment): Segment => {
      if (!form) return seg;
      try {
        return { ...seg, value: seg.value.subs(form.values) };
      } catch {
        return seg;
      }
    };
    for (let k = firstLink; k + 1 < S.length; k++) {
      let primitive: Diagnosis | null;
      if (hasIndefinite(S[k]) || hasIndefinite(S[k + 1])) sawIndefinite = true;
      const A = putIn(withNewConstants(S[k], S[k + 1], sawIndefinite, subs));
      const B = putIn(withNewConstants(S[k + 1], S[k], sawIndefinite, subs));
      // partial fractions: a form with new unknown constants is right when some values of them fit
      const known = new Set([...Object.keys(subs), ...Object.keys(defs)]);
      // the form may be written on either side ("\frac{A}{x} + … = \frac{1}{x(…)}" too): P is the
      // side without the constants, Q the side with them
      const plainLink = !A.newConstant && !B.newConstant;
      const swap = plainLink && !freshNames(A.value, B.value, known).length && formOnLeft(A.value, B.value, known);
      const [P, Q] = swap ? [B, A] : [A, B];
      const ansatz = plainLink ? solveAnsatz(P.value, Q.value, known) : null;
      // is the form itself complete (Bx + C over 4x^2 + 1, a term for each power of a repeated factor)?
      const fresh = plainLink ? freshNames(P.value, Q.value, known) : [];
      const incomplete = fresh.length ? formProblem(P.value, Q.value, fresh) : null;
      if (incomplete) {
        const d: Diagnosis = { kind: 'ansatz-form', ...incomplete };
        // values may fit this time; the form is still not the one that always works
        issues.push(issue(ansatz?.kind === 'fits' || ansatz?.kind === 'unknown' ? 'warning' : 'error', d, k));
        formIssues.set(idx, [...(formIssues.get(idx) ?? []), issues[issues.length - 1]]);
        if (ansatz?.kind === 'fits' && ansatz.values) {
          form = { line: idx, names: ansatz.names, values: ansatz.values, form: [P.value, Q.value], vars: allVars(P.value) };
          ansatzFound.push(form);
        }
        continue;
      }
      if (ansatz) {
        if (!L.continues && k === 0) formLines.add(idx);
        const names = namesTex(ansatz.names);
        if (ansatz.kind === 'fits') {
          notes.push({ message: `There are values of $${names}$ that make this hold for every $${ansatz.variable}$.` });
          if (ansatz.values) {
            form = { line: idx, names: ansatz.names, values: ansatz.values, form: [P.value, Q.value], vars: allVars(P.value) };
            ansatzFound.push(form);
          }
        } else if (ansatz.kind === 'impossible') {
          issues.push(issue('error', { kind: 'ansatz-impossible', names, variable: ansatz.variable, fraction: ansatz.fraction }, k));
        } else issues.push(issue('unknown', { kind: 'undecided', reason: 'cannot-evaluate' }, k));
        continue;
      }
      if (endsInConstant(B)) constantAdded.push({ line: idx, link: k });
      // an improper integral written as a limit ("\int_0^\infty f = \lim_{b\to\infty}\int_0^b f"),
      // and work done under the same limit: decided by their parts, so also when the limit does not exist
      const improper = improperStep(A, B, subs) ?? underLimit(A, B, subs) ?? limitMissing(A, B, subs);
      if (improper) {
        if (improper.ok) notes.push({ message: improper.note });
        else issues.push(issue('error', improper.diagnosis, k));
        continue;
      }
      const diverging = divergentStep(A, B, subs);
      if (diverging) {
        issues.push(issue('error', diverging, k));
        continue;
      }
      // a one-sided limit from the side where its expression has no value: the values may still agree
      const side = wrongSideLimit(S[k + 1].value);
      if (side) {
        issues.push(issue('error', { kind: 'limit-side', ...side }, k));
        continue;
      }
      const plain = unitsLeftOut(A, B, subs);
      if (plain === true) continue;
      if (plain === false) {
        const [withU] = hasUnits(sym(A.value, subs)) ? [A] : [B];
        issues.push(issue('error', { kind: 'arithmetic', expected: fmt(num(sym(withU.value, subs), SI_ONES)), got: tex(withU === A ? B.value : A.value) }, k));
        continue;
      }
      if (symbolicSum(A) || symbolicSum(B)) {
        issues.push(issue('unknown', { kind: 'undecided', reason: 'symbolic-sum' }, k));
        continue;
      }
      if (undecidable(A) || undecidable(B)) {
        issues.push(issue('unknown', { kind: 'undecided', reason: 'cannot-evaluate' }, k));
        continue;
      }
      if (A.integral?.lower && A.integral.upper) {
        definite = { integrand: A.integral.integrand, variable: A.integral.variable, lower: A.integral.lower, upper: A.integral.upper };
      }
      const upToConstant = hasIndefinite(A) || hasIndefinite(B) || (A.hadC && B.hadC) || !!A.newConstant || !!B.newConstant;
      // ln of a negative number, while the line before is real: an error whatever the value
      const negLog = (() => {
        try {
          return negativeLog(A, B, subs, A.integral?.variable ?? definite?.variable);
        } catch {
          return null;
        }
      })();
      if (negLog) {
        const i = issue('error', negLog, k);
        const right = withAbs(A, S[k + 1], negLog.arg, subs, defs, A.integral?.variable ?? definite?.variable);
        if (right) {
          i.correct = right;
          i.correctShown = right.replace(/\\ln\\left\|([^]*?)\\right\|/, '\\mnhl{\\ln\\left|$1\\right|}');
        }
        issues.push(i);
        continue;
      }
      // a square root of a negative expression in an integrand, or of a number put in
      const negRoot = (() => {
        try {
          return negativeRoot(A, B, subs);
        } catch {
          return null;
        }
      })();
      if (negRoot) {
        const turned = (() => {
          try {
            return turnedRoot(A, S[k + 1], negRoot.arg, subs, defs, A.integral?.variable ?? definite?.variable);
          } catch {
            return null;
          }
        })();
        const i = issue('error', turned ? { ...negRoot, expected: turned.inner } : negRoot, k);
        if (turned) {
          i.correct = turned.latex;
          i.correctShown = turned.shown;
        }
        issues.push(i);
        continue;
      }
      const constA = isConstant(A.value);
      const constB = isConstant(B.value);
      const rounded = constA && constB ? roundedEqual(A, B, subs) : null;
      if (rounded === true) {
        if (identical(A.value, B.value, { subs }) !== true) notes.push({ message: 'Rounded value.' });
        continue;
      }
      let id = rounded === false ? false : identical(A.value, B.value, { upToConstant, subs, where });
      // A condition such as x < 0 leaves no positive points: compare at negative ones.
      const negativeOnly = id === null && !!where && rounded !== false;
      if (negativeOnly) id = identical(A.value, B.value, { upToConstant, subs, where, sign: -1 });
      // true on part of the number line only (\sqrt{x^2} = x, |x - 3| = x - 3): the step needs a condition
      const part = id === null || negativeOnly || constA ? null : holdsInPart(A.value, B.value, { upToConstant, subs, where });
      if (id === false && part) {
        issues.push(issue('warning', { kind: 'condition-negative', ...conditionHelp(A.value, B.value, part, subs), ...(condText ? { given: condText } : {}) }, k));
      } else if (id === false && !constA && constB && !hasCalculus(A.value.json)) {
        // "R = U/I = 12/0.5": values were put in that the checker does not know
        issues.push(issue('unknown', { kind: 'undecided', reason: 'values-substituted' }, k));
      } else if (id === false && negativeOnly) {
        // Compared only at negative values (the condition): the usual diagnoses look at positive ones.
        issues.push(issue('error', { kind: 'not-equal' }, k));
      } else if (id === false) {
        // Explain with what was written, not with the fixed values given to new constants.
        const [dA, dB] = A.newConstant || B.newConstant ? [S[k], S[k + 1]] : [A, B];
        const before = issues.length;
        const improper = improperDiagnosis(dA.value, dB.value);
        (improper ? [improper] : linkDiagnoses(dA, dB, subs)).forEach((d) => {
          // Next to an indefinite integral the expected answer includes its constant.
          const shown = upToConstant && d.kind === 'not-equal' && d.expected ? { ...d, expected: `${d.expected} + C` } : d;
          issues.push(issue('error', shown, k));
        });
        const conv = issues[before]?.diagnosis;
        const plusC = upToConstant && (hasIndefinite(dA) || hasIndefinite(dB));
        // no changed versions of a line with limits or improper integrals: each costs the Compute
        // Engine a long time to work out (1–3 s for a line), and none is a step a person meant
        const heavy = isImproper(dA.value) || isImproper(S[k + 1].value);
        const fix = conv?.kind === 'unit-conversion' || heavy ? null : fixFor(dA, S[k + 1], subs, defs, upToConstant, conv, A.integral?.variable ?? definite?.variable);
        const step = (() => {
          try {
            return recogniseStep(dA, S[k + 1], subs);
          } catch {
            return null;
          }
        })();
        if (step && issues[before]) issues[before].step = { kind: step.kind, label: step.label };
        if (fix && issues[before]) {
          // the user's own line with the smallest change; a vaguer diagnosis gets the term that changed
          // the term as the user wrote it reads better than the engine's form of it
          const same = (conv?.kind === 'sign' && fix.kind === 'sign') || (conv?.kind === 'wrong-term' && fix.kind === 'replace');
          if (GENERIC.has(conv?.kind ?? '') || same || fix.diagnosis?.kind === 'bracket-limits') {
            const d: Diagnosis = fix.diagnosis ? fix.diagnosis :
              fix.kind === 'sign' ? { kind: 'sign', term: fix.term, expected: fix.expected ?? '' } : fix.kind === 'drop' ? { kind: 'extra-term', term: fix.term } : { kind: 'wrong-term', term: fix.term, expected: fix.expected ?? '' };
            issues[before] = issue('error', d, k);
          }
          issues[before].correct = fix.latex;
          issues[before].correctShown = fix.shown;
          if (step) issues[before].step = { kind: step.kind, label: step.label };
        } else if (issues[before]) {
          // No step-shaped correction: give the value only where it does not skip the step's work.
          const right = conv?.kind === 'unit-conversion' ? conv.expected : valueStepAllowed(dA, dB) ? correctSide(dA, subs, plusC) : null;
          if (right && plausible(right, dB.latex)) issues[before].correct = right;
        }
      } else if (id === null) {
        // The integrals cannot be worked out (one may diverge), but a substitution can still be
        // checked on its own: the new integrand, limits and differential must follow from t = g(x).
        const sub = substitutionDiagnosis(A, B, subs);
        if (sub.length) {
          sub.forEach((d) => issues.push(issue('error', d, k)));
          notes.push({ message: 'The integrals could not be worked out, but the substitution does not give this integral.' });
        } else issues.push(issue('unknown', { kind: 'undecided', reason: 'cannot-evaluate' }, k));
      } else if ((primitive = wrongPrimitive(A, B, subs, definite))) {
        // the numbers agree by chance: [F]_a^b with F not an antiderivative of the integrand
        issues.push(issue('error', primitive, k));
        notes.push({ message: 'The value happens to be right, but the antiderivative is not.' });
      } else if (part) {
        issues.push(issue('warning', { kind: 'condition-negative', ...conditionHelp(A.value, B.value, part, subs), ...(condText ? { given: condText } : {}) }, k));
      } else if (hasIndefinite(A) !== hasIndefinite(B)) {
        // An antiderivative: it must cover the integrand's whole domain, and needs "+ C".
        const [I, F] = hasIndefinite(A) ? [A, B] : [B, A];
        if (existsWhereOtherDoesNot(I.value, F.value, subs, where)) {
          const variable = I.integral?.variable ?? allVars(sym(F.value))[0] ?? 'x';
          const ln = findCall(F.value.json, (c) => c[0] === 'Ln' && !mentions(c, 'Nothing'));
          const inside = ln ? tex(ce.box(ln[1] as Parameters<typeof ce.box>[0])) : variable;
          issues.push(issue('warning', { kind: 'antiderivative-domain', variable, ...(inside !== variable ? { argument: inside } : {}), useAbs: usesHead(F.value.json, 'Ln') && !usesHead(F.value.json, 'Abs') }, k));
        }
        if (!endsInConstant(F)) missingC.push({ line: idx, segment: k + 1 - (fromPrevious ? 1 : 0), link: k });
      }
    }
    if (implicit && issues.length > issuesBefore) {
      for (let k = issuesBefore; k < issues.length; k++) if (issues[k].severity === 'error') issues[k] = { ...issues[k], severity: 'warning' };
      notes.push({ message: 'This line does not start with $=$, so it was read as the next step. If it starts something new, ignore this.' });
    }
    lastSeg = S.length ? S[S.length - 1] : lastSeg;
    lastEq = null;
    withGivens = false;
    // an equation-like line ("x^2 = 4" read as a claim) is not an expression to go on from
    lastExpr = L.kind === 'chain' && !L.trailingEquals && !eqLike(L);
    return done();
  });

  // The equations and values for the constants of a form, checked with the values that make it right.
  for (const a of ansatzFound) {
    const names = namesTex(a.names);
    for (const i of ansatzLines(a)) {
      const L = parsed[i];
      const issues: Issue[] = [];
      const pairs = givenPairs(L);
      let eqs: [Expr, Expr][] = [];
      // "x = 1: 2 = 5A" (or "x = 1 \\Rightarrow 2 = 5A"): the equation for the constants at one value of x
      const at = a.vars.length === 1 ? atPoint(L.raw, a.vars[0]) : null;
      if (at) {
        eqs = at;
      } else if (pairs && pairs.every(([n]) => a.names.includes(n))) {
        for (const [n, v] of pairs) {
          const want = a.values[n];
          if (Math.abs(num(v) - num(want)) > 1e-9 * Math.max(Math.abs(num(v)), Math.abs(num(want)))) issues.push(issue('error', { kind: 'ansatz-value', name: n, expected: tex(want), got: tex(v) }));
        }
      } else if (L.kind === 'chain' && !L.continues && L.segments.length >= 2) {
        eqs = L.segments.slice(1).map((seg, k) => [L.segments[k].value, seg.value]);
      } else if (L.kind === 'disjunction') {
        eqs = L.alts;
      } else continue;
      eqs.forEach(([l, r], k) => {
        // with the variable in it ("1 = A(x+2) + B(x-1)"): the form with both sides multiplied by
        // the same factor; without ("A + B = 0", "x = 1 gives B = 1/3"): true for the values that fit
        const withVar = allVars(l, r).some((v) => a.vars.includes(v));
        let same: boolean | null;
        try {
          same = withVar ? followsFromForm(a.form, [l, r], a.names, a.vars) : identical(l.subs(a.values), r.subs(a.values), { subs });
        } catch {
          same = null;
        }
        if (same === false) issues.push(issue('error', { kind: 'ansatz-equation', names, how: withVar ? 'factor' : 'values' }, k));
        else if (same === null) issues.push(issue('unknown', { kind: 'undecided', reason: 'cannot-evaluate' }, k));
      });
      for (const x of issues) {
        const h = hint(x.diagnosis, {});
        if (h) x.hint = h;
      }
      report[i] = { ...report[i], status: worst(issues), issues, notes: [] };
      touched?.add(i);
    }
  }
  for (const i of formLines) if (!formIssues.has(i)) touched?.add(i);
  // a line that only starts a form ("2 = \frac{A}{x-1} + \frac{B}{4x^2+1}"): its form problem alone
  for (const [i, list] of formIssues) {
    if (touched?.has(i) || !touched) continue;
    for (const x of list) {
      const h = hint(x.diagnosis, {});
      if (h) x.hint = h;
    }
    report[i] = { ...report[i], status: worst(list), issues: list, notes: [] };
    touched.add(i);
  }

  // A missing "+ C" is only a warning when no later step adds it.
  for (const m of missingC) {
    const later = parsed.slice(m.line).flatMap((L, n) => {
      if (L.kind !== 'chain') return [];
      return n === 0 ? L.segments.slice(Math.max(0, m.segment)) : L.segments;
    });
    if (later.some(endsInConstant)) continue;
    if (constantAdded.some((c) => c.line > m.line || (c.line === m.line && c.link > m.link))) continue;
    const r = report[m.line];
    r.issues.push(issue('warning', { kind: 'missing-constant' }, m.link));
    r.status = worst(r.issues);
  }
  return report;
}

function addRelation(rel: ReturnType<typeof equationRelation>, issues: Issue[], notes: Note[]): void {
  if (rel.ok === true) {
    if (rel.note) notes.push({ message: rel.note, ...(rel.standalone ? { standalone: true } : {}) });
    return;
  }
  const severity = rel.ok === false ? 'error' : rel.ok === 'warn' ? 'warning' : 'unknown';
  if (rel.diagnosis) issues.push(issue(severity, rel.diagnosis));
}

