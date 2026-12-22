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

// Turns one line of LaTeX into the pieces the checker compares: a chain of expressions
// joined by "=", a disjunction of equations ("x = 1 \lor x = 2"), plus notes such as
// substitution boxes "[t = x^2 + 1, dt = 2x dx]". Bracket evaluation "[F]_a^b" becomes
// F(b) - F(a) once the variable is known.

import { ce, opsOf, pmAsSign, symbolOf, type Expr } from './engine';
import { convertUnits } from './units';

/** A bracket evaluation [F]_a^b (or F|_a^b), replaced by a placeholder symbol until its variable is known. */
export interface BracketEval {
  placeholder: string;
  F: Expr;
  /** F as written, for naming the wrong term. */
  Fwritten: Expr | null;
  lower: Expr;
  upper: Expr;
}

export interface IntegralInfo {
  integrand: Expr;
  variable: string;
  lower?: Expr;
  upper?: Expr;
}

export interface Segment {
  /** LaTeX as written (after clean-up). */
  latex: string;
  /** Canonical expression, with bracket evaluations still as placeholders. */
  expr: Expr;
  /** The expression to compare: `expr` with every bracket evaluation worked out (set by the checker). */
  value: Expr;
  /** Non-canonical parse, which keeps the terms as the user wrote them (null if it has brackets). */
  written: Expr | null;
  brackets: BracketEval[];
  /** The segment is exactly one bracket evaluation. */
  onlyBracket: boolean;
  /** The segment ended in "+ C". */
  hadC: boolean;
  /** A definite integral had no differential; it was read with this variable ("dx"). */
  missingDx?: string;
  /** "\int \frac{dx}{f} dx": the differential was written twice; the one in the fraction was read as 1. */
  doubleDx?: string;
  /** Symbols new to this link were taken as a constant of integration (set by the checker). */
  newConstant?: boolean;
  /** The link into this segment was written "\\approx" (rounded), not "=". */
  approx?: boolean;
  integral?: IntegralInfo;
  readable: boolean;
}

/** One statement inside a substitution box. */
export type BoxItem =
  | { kind: 'substitution'; raw: string; variable: string; value: Expr }
  /** `noDx`: written without the old differential ("dt = 8x"); `wrt` is then empty and worked out from the substitution. */
  | { kind: 'differential'; raw: string; variable: string; wrt: string; factor: Expr; noDx?: boolean }
  | { kind: 'limit'; raw: string; fromVar: string; fromValue: Expr; toVar: string; toValue: Expr }
  /** A statement that could not be read: it is not checked, so the line cannot be marked correct. */
  | { kind: 'unread'; raw: string };

export type ParsedLine =
  | { kind: 'empty'; raw: string }
  /**
   * Several equations on one line. joiner "or": alternatives (x = 0 \lor x = 3); "and": a system
   * (the cases brace); "comma": either, decided by the checker from the context.
   */
  | { kind: 'disjunction'; raw: string; alts: [Expr, Expr][]; readable: boolean; joiner: 'or' | 'and' | 'comma' }
  | {
      kind: 'chain';
      raw: string;
      /** Starts with "=": the first link goes from the previous line's last expression. */
      continues: boolean;
      /** Ends with "=": the next line continues this one. */
      trailingEquals: boolean;
      segments: Segment[];
      box: BoxItem[];
      /** Conditions written after a comma at the end ("= x, \quad x \ge 0"): the line is checked only where they hold. */
      conditions?: { expr: Expr; latex: string }[];
    };

const RELATIONS = /^\s*(\\Rightarrow|\\implies|\\iff|\\Leftrightarrow|\\Longrightarrow|\\therefore)\s*/;

/** Split at a separator that is not inside braces, parentheses or brackets; also return the separators. */
export function splitWithSeparators(s: string, sep: RegExp): { parts: string[]; seps: string[] } {
  const parts: string[] = [];
  const seps: string[] = [];
  const sticky = new RegExp(sep.source, sep.flags.replace(/[gy]/g, '') + 'y'); // keeps lookbehind working
  let depth = 0;
  let cur = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '{' || c === '(' || c === '[') depth++;
    if (c === '}' || c === ')' || c === ']') depth--;
    if (depth === 0) {
      sticky.lastIndex = i;
      const m = sticky.exec(s);
      if (m && m[0].length) {
        parts.push(cur.trim());
        seps.push(m[0]);
        cur = '';
        i += m[0].length - 1;
        continue;
      }
    }
    cur += c;
  }
  parts.push(cur.trim());
  return { parts, seps };
}

export function splitTopLevel(s: string, sep: RegExp): string[] {
  return splitWithSeparators(s, sep).parts;
}

/** Remove layout that carries no math: alignment, line breaks, trailing remarks. */
function clean(raw: string): string {
  // drop alignment "&" except inside matrices, where it separates entries
  let s = raw
    .split(/(\\begin\{[pbvBV]?matrix\}[\s\S]*?\\end\{[pbvBV]?matrix\})/)
    .map((part, i) => (i % 2 ? part : part.replace(/&/g, '')))
    .join('')
    .replace(/\\displaystyle|\\textstyle/g, '')
    .replace(/\\\\\s*$/, '')
    .trim();
  // \lbrack and \rbrack (MathLive writes them) are plain brackets
  s = s.replace(/\\lbrack(?![a-zA-Z])/g, '[').replace(/\\rbrack(?![a-zA-Z])/g, ']');
  // a remark at the end: "\quad \text{(by parts)}" or "\qquad (1)"
  s = s.replace(/\\q?quad\s*(\\text\{[^{}]*\}|\([^()]*\))\s*$/, '').trim();
  s = s.replace(/\\q?quad\s*$/, '').trim();
  // Function names typed without a backslash ("ln|x|", "sin(x)", "sinx"), as a math field may
  // leave them, mean the function, not a product of letters. Words in \text{} and the like stay.
  s = withPlainFunctions(s, (name) => `\\${name} `);
  // The differential "d" as a math field writes it.
  s = s.replace(/\\differentialD\s*/g, 'd').replace(/\\operatorname\{d\}\s*/g, 'd');
  // Primes as a math field writes them: "^{\prime}" is "'".
  s = s.replace(/\^\{\\prime\\prime\}/g, "''").replace(/\^\{\\prime\}|\^\\prime(?![a-zA-Z])/g, "'");
  // Characters that look like a prime: the acute accent from the ´ key (Swedish and other
  // keyboards), ′ and ″, a typographic apostrophe, an empty \acute{}, and \prime on the line.
  s = s
    .replace(/\u2033/g, "''")
    .replace(/\u2034/g, "'''")
    .replace(/[\u00b4\u2032\u2019\u02b9]/g, "'")
    .replace(/\\acute\{\s*\}/g, "'")
    .replace(/\\prime(?![a-zA-Z])/g, "'");
  return primes(s);
}

/**
 * "(x^3)'" and "(x^3)''": the derivative of a bracket, when the bracket has one variable.
 * Becomes "\frac{d}{dx}\left(x^3\right)". "f'(x)" is left to the definitions.
 */
function primes(s: string): string {
  for (let guard = 0; guard < 20; guard++) {
    const m = /(\\right\)|\))('{1,2})/.exec(s);
    if (!m) return s;
    const close = m.index;
    const open = matchingOpen(s, close);
    if (open === null) return s;
    const inner = s.slice(open.end, close);
    const greek = inner.match(GREEK) ?? [];
    const letters = new Set([...greek, ...(inner.replace(/\\[a-zA-Z]+/g, ' ').match(/[a-zA-Z]/g) ?? [])]);
    if (letters.size !== 1) return s;
    const v = [...letters][0];
    const order = m[2].length;
    const d = order === 2 ? `\\frac{d^2}{d${v}^2}` : `\\frac{d}{d${v}}`;
    s = s.slice(0, open.start) + `${d}\\left(${inner}\\right)` + s.slice(close + m[1].length + order);
  }
  return s;
}

/** The "(" (or "\left(") that matches the ")" (or "\right)") at `close`. */
function matchingOpen(s: string, close: number): { start: number; end: number } | null {
  let depth = 0;
  for (let i = close - 1; i >= 0; i--) {
    if (s[i] === ')') depth++;
    else if (s[i] === '(') {
      if (depth === 0) {
        const left = s.slice(Math.max(0, i - 5), i) === '\\left';
        return { start: left ? i - 5 : i, end: i + 1 };
      }
      depth--;
    }
  }
  return null;
}

const FUNCTION_NAME = /(arcsin|arccos|arctan|sinh|cosh|tanh|sin|cos|tan|ln|log|exp|sqrt)/g;

/** Replace every function name typed as plain letters; commands and \text{}-like groups stay. */
function withPlainFunctions(s: string, put: (name: string) => string): string {
  return s
    .split(/(\\(?:text|mathrm|operatorname|mbox)\{[^{}]*\})/)
    .map((part, i) => (i % 2 ? part : part.replace(/\\[a-zA-Z]+|[a-zA-Z]+/g, (w) => (w.startsWith('\\') ? w : w.replace(FUNCTION_NAME, (_, name: string) => put(name))))))
    .join('');
}

/** The function names a line has as plain letters ("sinx"), each once, in order. */
export function plainFunctions(raw: string): string[] {
  const found: string[] = [];
  withPlainFunctions(raw, (name) => {
    if (!found.includes(name)) found.push(name);
    return name;
  });
  return found;
}

const OPEN = /^(\\left\s*\[|\\[bB]igg?l?\s*\[|\[)/;
const CLOSE = /(\\right\s*\]|\\[bB]igg?r?\s*\]|\])$/;

/** Read a sub- or superscript argument starting at s[i] (after "_" or "^"). */
function readArg(s: string, i: number): { arg: string; end: number } | null {
  while (s[i] === ' ') i++;
  if (i >= s.length) return null;
  if (s[i] === '{') {
    let depth = 0;
    for (let j = i; j < s.length; j++) {
      if (s[j] === '{') depth++;
      if (s[j] === '}') depth--;
      if (depth === 0) return { arg: s.slice(i + 1, j), end: j + 1 };
    }
    return null;
  }
  if (s[i] === '\\') {
    const m = s.slice(i).match(/^\\[a-zA-Z]+/);
    if (m) return { arg: m[0], end: i + m[0].length };
    return null;
  }
  return { arg: s[i], end: i + 1 };
}

/** Read "_a^b" or "^b_a" at position i. */
function readLimits(s: string, i: number): { lower: string; upper: string; end: number } | null {
  let j = i;
  while (s[j] === ' ') j++;
  let lower: string | undefined;
  let upper: string | undefined;
  for (let k = 0; k < 2; k++) {
    while (s[j] === ' ') j++;
    const c = s[j];
    if (c !== '_' && c !== '^') break;
    const a = readArg(s, j + 1);
    if (!a) return null;
    if (c === '_') lower = a.arg;
    else upper = a.arg;
    j = a.end;
  }
  if (lower === undefined || upper === undefined) return null;
  return { lower, upper, end: j };
}

let placeholderCount = 0;
/** At the start of a check: the same lines get the same names, so results kept by text (engine.ts) are found again. */
export const restartPlaceholders = (): void => {
  placeholderCount = 0;
};

function bracket(placeholder: string, inner: string, lower: string, upper: string): BracketEval {
  let Fwritten: Expr | null;
  try {
    Fwritten = ce.parse(inner, { form: 'raw' });
  } catch {
    Fwritten = null;
  }
  return { placeholder, F: ce.parse(inner), Fwritten, lower: ce.parse(lower), upper: ce.parse(upper) };
}

/** Replace every bracket evaluation in a segment by a placeholder symbol. */
function extractBrackets(seg: string): { latex: string; brackets: BracketEval[]; onlyBracket: boolean } | null {
  const brackets: BracketEval[] = [];
  let s = seg;
  let onlyBracket = false;
  // [F]_a^b with any bracket size
  for (let guard = 0; guard < 10; guard++) {
    let found = false;
    let braceDepth = 0;
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (c === '{') braceDepth++;
      if (c === '}') braceDepth--;
      if (braceDepth !== 0) continue;
      const open = s.slice(i).match(OPEN);
      if (!open) continue;
      if (/\\sqrt\s*$/.test(s.slice(0, i))) continue; // \sqrt[3]{x}
      // find the matching ]
      let depth = 0;
      let close = -1;
      for (let j = i; j < s.length; j++) {
        if (s[j] === '[') depth++;
        if (s[j] === ']') {
          depth--;
          if (depth === 0) {
            close = j;
            break;
          }
        }
      }
      if (close < 0) return null;
      const lim = readLimits(s, close + 1);
      if (!lim) {
        i = close;
        continue;
      }
      const inner = s
        .slice(i + open[0].length, close + 1)
        .replace(CLOSE, '')
        .trim();
      const name = `mnEval${placeholderCount++}`;
      brackets.push(bracket(name, inner, lim.lower, lim.upper));
      onlyBracket = i === 0 && s.slice(lim.end).trim() === '' && brackets.length === 1;
      s = `${s.slice(0, i)}\\operatorname{${name}}${s.slice(lim.end)}`;
      found = true;
      break;
    }
    if (!found) break;
  }
  // F|_a^b: an evaluation bar after the whole segment
  const bar = s.match(/^(.*?)(\\right\s*|\\[bB]igg?r?\s*)?\|\s*(?=[_^])/);
  if (bar) {
    const before = bar[1];
    const pipes = (before.match(/\|/g) ?? []).length;
    if (pipes % 2 === 0) {
      const lim = readLimits(s, bar[0].length);
      if (lim && s.slice(lim.end).trim() === '') {
        const inner = before.replace(/^\\left\s*\./, '').trim();
        const name = `mnEval${placeholderCount++}`;
        brackets.push(bracket(name, inner, lim.lower, lim.upper));
        onlyBracket = brackets.length === 1;
        s = `\\operatorname{${name}}`;
      }
    }
  }
  return { latex: s, brackets, onlyBracket };
}

/** Unwrap ["Function", ["Block", body], v] into body and v. */
function integralInfo(e: Expr): IntegralInfo | undefined {
  const ops = opsOf(e);
  if (e.operator !== 'Integrate' || ops.length < 2) return undefined;
  const [fn, limits] = ops;
  const fops = opsOf(fn);
  if (fn.operator !== 'Function' || fops.length < 2) return undefined;
  let body = fops[0];
  if (body.operator === 'Block' && opsOf(body).length === 1) body = opsOf(body)[0];
  const variable = symbolOf(fops[1]);
  if (!variable) return undefined;
  let lower: Expr | undefined;
  let upper: Expr | undefined;
  const lops = opsOf(limits);
  if (limits.operator === 'Limits' && lops.length >= 3) {
    if (symbolOf(lops[1]) !== 'Nothing') lower = lops[1];
    if (symbolOf(lops[2]) !== 'Nothing') upper = lops[2];
  }
  return { integrand: body, variable, lower, upper };
}

/** `plainC`: a "C" at the end is a letter like the others, not a constant of integration. */
function makeSegment(text: string, plainC = false): Segment {
  let t = text.trim();
  // "\int \frac{dx}{f}\,dx": the integral template already ends in dx
  let doubleDx: string | undefined;
  const twice = t.match(/^(.*\\int.*)\\frac\{\s*(?:\\mathrm\{d\}|d)\s*([a-zA-Z])\s*\}(.*?)(?:\\,|\\ |\s)*(?:\\mathrm\{d\}|d)\s*([a-zA-Z])\s*$/);
  if (twice && twice[2] === twice[4] && !/\\int/.test(twice[3])) {
    doubleDx = twice[2];
    t = `${twice[1]}\\frac{1}${twice[3]}\\,d${twice[4]}`;
  }
  const hadC = !plainC && /\+\s*C\s*$/.test(t);
  if (hadC) t = t.replace(/\+\s*C\s*$/, '').trim();
  const ex = extractBrackets(t);
  if (!ex) {
    const expr = ce.parse(t);
    return { latex: t, expr, value: expr, written: null, brackets: [], onlyBracket: false, hadC, readable: false };
  }
  const filled = withDifferential(ce.parse(ex.latex));
  const expr = filled.expr;
  const readable = expr.isValid && ex.brackets.every((b) => b.F.isValid && b.lower.isValid && b.upper.isValid);
  let written: Expr | null = null;
  if (!ex.brackets.length) {
    try {
      written = ce.parse(ex.latex, { form: 'raw' });
    } catch {
      written = null;
    }
  }
  return {
    latex: t,
    expr,
    value: expr,
    written,
    brackets: ex.brackets,
    onlyBracket: ex.onlyBracket,
    hadC,
    integral: integralInfo(expr),
    readable,
    ...(filled.variable ? { missingDx: filled.variable } : {}),
    ...(doubleDx ? { doubleDx } : {}),
  };
}

/**
 * "\int_0^1 x^2" with no "dx": Compute Engine guesses the variable of the integrand but leaves the
 * limits without one, so the integral would look indefinite. Give the limits that variable.
 */
function withDifferential(e: Expr): { expr: Expr; variable?: string } {
  let variable: string | undefined;
  const fix = (j: unknown): unknown => {
    if (!Array.isArray(j)) return j;
    const k = j.map(fix);
    if (k[0] === 'Integrate' && Array.isArray(k[1]) && k[1][0] === 'Function' && typeof k[1][2] === 'string') {
      const lim = k[2];
      if (Array.isArray(lim) && lim[0] === 'Limits' && lim[1] === 'Nothing' && lim[2] !== 'Nothing' && lim[3] !== 'Nothing' && lim.length === 4) {
        variable = k[1][2];
        k[2] = ['Limits', k[1][2], lim[2], lim[3]];
      }
    }
    return k;
  };
  const j = fix(e.json);
  return variable ? { expr: ce.box(j as Parameters<typeof ce.box>[0]), variable } : { expr: e };
}

/** A segment that is a box of notes, like [t = x^2+1, dt = 2x dx]: brackets with "=" inside and no limits after. */
function boxContent(seg: string): string | null {
  const s = seg.trim();
  const open = s.match(OPEN);
  if (!open) return null;
  const close = s.match(CLOSE);
  if (!close || close.index === undefined) return null;
  let depth = 0;
  for (let j = 0; j < s.length; j++) {
    if (s[j] === '[') depth++;
    if (s[j] === ']') {
      depth--;
      if (depth === 0 && j !== s.length - 1) return null; // the box does not span the whole segment
    }
  }
  const inner = s.slice(open[0].length, close.index).trim();
  if (!inner.includes('=')) return null;
  return inner.replace(/\\begin\{(array|aligned|cases|matrix)\}(\{[^}]*\})?|\\end\{(array|aligned|cases|matrix)\}/g, '');
}

const DIFF = /(?:\\mathrm\{d\}|\\,\s*d|\bd)\s*([a-zA-Z])(?![a-zA-Z])/g;
/** "2xdx": d and one letter at the end, not part of a command. */
const TRAILING_DIFF = /(?<!\\[a-zA-Z]*)d\s*([a-zA-Z])\s*$/g;

function parseBoxItem(piece: string): BoxItem | null {
  const raw = piece.replace(/^(\s|\\[ ,;:!]|\\q?quad)+/, '').trim();
  if (!raw) return null;
  // x = 0 => t = 1
  const lim = raw.match(/^(.+?)=(.+?)(\\Rightarrow|\\implies|\\to|\\rightarrow|\\Longrightarrow|\\mapsto)(.+?)=(.+)$/);
  if (lim) {
    const fromVar = lim[1].trim();
    const toVar = lim[4].trim();
    if (/^[a-zA-Z]$/.test(fromVar) && /^[a-zA-Z]$/.test(toVar)) {
      return { kind: 'limit', raw, fromVar, fromValue: ce.parse(lim[2]), toVar, toValue: ce.parse(lim[5]) };
    }
    return null;
  }
  // dt = 2x dx,  \mathrm{d}t = 2x\,\mathrm{d}x,  dx = \frac{dt}{2x}
  const dm = raw.match(/^(?:\\mathrm\{d\}|d)\s*([a-zA-Z])\s*=(.+)$/);
  if (dm) {
    const rhs = dm[2];
    let re = DIFF;
    let diffs = [...rhs.matchAll(re)];
    // "x dx" written without a space ("xdx"): a d and one letter at the very end
    if (diffs.length === 0) {
      re = TRAILING_DIFF;
      diffs = [...rhs.matchAll(re)];
    }
    // "dt = 8x": the dx left out; which variable it belongs to follows from the substitution
    if (diffs.length === 0) {
      const factor = ce.parse(rhs);
      return factor.isValid ? { kind: 'differential', raw, variable: dm[1], wrt: '', factor, noDx: true } : null;
    }
    if (diffs.length !== 1) return null;
    const wrt = diffs[0][1];
    // "2x\,dx" -> 2x, "dx" -> 1, "\frac{dt}{2x}" -> \frac{1}{2x}
    const dropped = rhs.replace(re, '').trim();
    let factor = dropped ? ce.parse(dropped) : null;
    if (!factor || !factor.isValid) factor = ce.parse(rhs.replace(re, ' 1 ').trim());
    if (!factor.isValid) return null;
    return { kind: 'differential', raw, variable: dm[1], wrt, factor };
  }
  // \frac{dt}{dx} = 2x
  const fm = raw.match(/^\\frac\{(?:\\mathrm\{d\}|d)\s*([a-zA-Z])\}\{(?:\\mathrm\{d\}|d)\s*([a-zA-Z])\}\s*=(.+)$/);
  if (fm) {
    const factor = ce.parse(fm[3]);
    if (!factor.isValid) return null;
    return { kind: 'differential', raw, variable: fm[1], wrt: fm[2], factor };
  }
  // t = x^2 + 1
  const sm = raw.match(/^([a-zA-Z])\s*=(.+)$/);
  if (sm) {
    const value = ce.parse(sm[2]);
    if (!value.isValid) return null;
    return { kind: 'substitution', raw, variable: sm[1], value };
  }
  return null;
}

/**
 * A line that is only substitution statements, as in a side calculation (M7): "t = x^2 + 1",
 * "dt = 2x\,dx", "x = 0 \Rightarrow t = 1, x = 1 \Rightarrow t = 2". null when any piece is
 * something else, so the line is read as math as usual.
 */
export function noteItems(raw: string): BoxItem[] | null {
  const s = clean(raw);
  if (!s || /^(=|\\approx)/.test(s)) return null;
  const items: BoxItem[] = [];
  for (const piece of splitTopLevel(s, /\\\\|(?<!\\),|(?<!\\);|\\q?quad/)) {
    if (!piece.trim()) continue;
    const item = parseBoxItem(piece);
    if (!item) return null;
    items.push(item);
  }
  return items.length ? items : null;
}

/** A relation sign that makes a piece a condition (not "="). */
const COND_REL = /\\(?:le|leq|leqslant|ge|geq|geqslant|ne|neq|lt|gt|in)(?![a-zA-Z])|<|>/;

/**
 * "main, cond, cond": the conditions at the end of a line, each after a comma (optionally
 * "\quad", "\text{for}", "\text{if}" or brackets). Only when the main part is not itself an
 * inequality, so "x \le -2, x \ge 4" is left alone.
 */
export function splitConditions(s: string): { main: string; conditions: { expr: Expr; latex: string }[] } | null {
  // a comma, or "\quad \text{for} …" without one
  const pieces = splitTopLevel(s, /(?<!\\),|(?:\\q?quad\s*)+(?=\\text\{\s*(?:if|for|when|where)\b)/).map((p) => p.trim());
  if (pieces.length < 2) return null;
  const tidy = (p: string) =>
    p
      .replace(/^(?:\\[;, !]|\\q?quad|~)+/, '')
      .replace(/^\\text\{\s*(?:if|for|when|where)\s*\}/, '')
      .trim()
      .replace(/^\\left\(([\s\S]*)\\right\)$/, '$1')
      .replace(/^\(([\s\S]*)\)$/, '$1')
      .trim();
  let k = pieces.length;
  while (k > 1 && COND_REL.test(tidy(pieces[k - 1])) && !/(?<![<>\\a-z])=/.test(tidy(pieces[k - 1]))) k--;
  if (k === pieces.length) return null;
  const main = pieces.slice(0, k).join(', ');
  if (COND_REL.test(main)) return null;
  const conditions = pieces.slice(k).map((p) => ({ latex: tidy(p), expr: ce.parse(tidy(p)) }));
  if (conditions.some((c) => !c.expr.isValid)) return null;
  return { main, conditions };
}

export function parseLine(raw: string, previousEndedWithEquals: boolean, plainC = false): ParsedLine {
  // "\equiv": the same as "=", but the line is always a claim that holds for every value (see check.ts)
  let s = pmAsSign(convertUnits(clean(raw)))
    .replace(RELATIONS, '')
    .replace(/\\equiv(?![a-zA-Z])/g, '=');
  if (!s) return { kind: 'empty', raw };
  let continues = previousEndedWithEquals;
  let leadingApprox = false;
  if (s.startsWith('=')) {
    continues = true;
    s = s.slice(1).trim();
  } else if (s.startsWith('\\approx')) {
    continues = true;
    leadingApprox = true;
    s = s.slice('\\approx'.length).trim();
  }
  let trailingEquals = false;
  if (/(=|\\approx)\s*$/.test(s)) {
    trailingEquals = true;
    s = s.replace(/(=|\\approx)\s*$/, '').trim();
  }
  // Conditions at the end of the line: "\sqrt{x^2} = x, \quad x \ge 0".
  const cond = splitConditions(s);
  if (cond) s = cond.main;
  // A system with the cases brace: one equation per row.
  const cases = s.match(/^(?:\\left\\\{\s*)?\\begin\{cases\}([\s\S]*)\\end\{cases\}(?:\s*\\right\s*\.)?$/);
  if (cases) {
    const rows = splitTopLevel(cases[1], /\\\\/).map((r) => r.trim()).filter(Boolean);
    const pairs = rows.map((r) => splitTopLevel(r, /=/).map((p) => ce.parse(p)));
    const readable = pairs.length > 0 && pairs.every((p) => p.length === 2 && p.every((e) => e.isValid));
    return { kind: 'disjunction', raw, alts: pairs.filter((p) => p.length === 2) as [Expr, Expr][], readable, joiner: 'and' };
  }
  // "x = 0 \lor x = 3" or "x = 0, x = 3": a disjunction of equations
  const alts = splitTopLevel(s, /\\lor|\\vee|\\q?quad\s*\\text\{\s*or\s*\}\s*\\q?quad|\\text\{\s*or\s*\}|(?<!\\),\s*(\\[;, ]|\\q?quad)?\s*/);
  if (alts.length > 1 && alts.every((a) => a.includes('=') && !OPEN.test(a))) {
    const pairs = alts.map((a) => splitTopLevel(a, /=/).map((p) => ce.parse(p)));
    const readable = pairs.every((p) => p.length === 2 && p.every((e) => e.isValid));
    const joiner = /\\lor|\\vee|\\text\{\s*or\s*\}/.test(s) ? 'or' : 'comma';
    return { kind: 'disjunction', raw, alts: pairs.filter((p) => p.length === 2) as [Expr, Expr][], readable, joiner };
  }
  const { parts, seps } = splitWithSeparators(s, /\\approx|=/);
  const segments: Segment[] = [];
  const box: BoxItem[] = [];
  let approxNext = leadingApprox;
  for (let k = 0; k < parts.length; k++) {
    const p = parts[k];
    const approxHere = approxNext || seps[k - 1] === '\\approx';
    approxNext = false;
    if (!p.length) continue;
    const content = boxContent(p);
    if (content !== null) {
      for (const piece of splitTopLevel(content, /\\\\|(?<!\\),|(?<!\\);|\\q?quad/)) {
        const item = parseBoxItem(piece);
        if (item) box.push(item);
        else if (piece.trim()) box.push({ kind: 'unread', raw: piece.trim() });
      }
      approxNext = approxHere;
      continue;
    }
    const seg = makeSegment(p, plainC);
    if (approxHere) seg.approx = true;
    segments.push(seg);
  }
  return { kind: 'chain', raw, continues, trailingEquals, segments, box, ...(cond ? { conditions: cond.conditions } : {}) };
}

/** Greek letters that are variables (not \pi, which is a number). */
const GREEK = /\\(alpha|beta|gamma|delta|varepsilon|epsilon|zeta|eta|vartheta|theta|iota|kappa|lambda|mu|nu|xi|rho|sigma|tau|upsilon|varphi|phi|chi|psi|omega)(?![a-zA-Z])/g;
