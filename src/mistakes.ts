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

// The error profile ("Mistakes", M6): which mistakes you make most, by kind and step. It is built
// from the versions the library kept at each check, checked again with today's checker, so it
// works from the first day and nothing new is stored in the library. Pure: no UI, no storage.

import type { Diagnosis, LineResult, StepKind } from '@margin/checker';
import { findSpot } from './termSpot';

/** One wrong line in one saved version. */
export interface Found {
  exercise: string;
  /** The version it was found in, to open it in the history. */
  version: number;
  at: number;
  /** The line as written (LaTeX). */
  line: string;
  /** Which line of the version, counted from 0. */
  index: number;
  kind: Diagnosis['kind'];
  /** The kind of step the checker recognised, if any (by-parts, chain-rule …). */
  step?: string;
  /** The rule behind the mistake, one sentence. */
  hint?: string;
  /** A correct version of what follows the "=", if the checker had one. */
  correct?: string;
  /** The same with the part that differs marked \mnhl{…}, for showing. */
  correctShown?: string;
  /** The line with the wrong term marked \mnbad{…}, when the checker named one and it was found. */
  lineShown?: string;
}

/**
 * The line with the wrong term marked \mnbad{…} (where: `findSpot` in termSpot.ts). With `sign`
 * (a sign error) only the sign is marked. Undefined when it is not there once and plainly.
 */
export function markTerm(line: string, term: string, link = 0, sign = false): string | undefined {
  const spot = findSpot(line, term, link, sign);
  if (!spot) return undefined;
  const { start, end } = spot;
  const text = line.slice(start, end);
  if (sign && /^[+-]$/.test(text)) {
    // between terms it keeps the spacing of a + or −; first after "=" or a bracket it is the term's own sign
    const first = /(^|[=([{])\s*$/.test(line.slice(0, start));
    const mark = first ? `\\mnbad{${text}}` : `\\mathbin{\\mnbad{${text}}}`;
    return `${line.slice(0, start)}${mark}${line.slice(end)}`;
  }
  return `${line.slice(0, start)}\\mnbad{${text}}${line.slice(end)}`;
}

/** The wrong term the checker named, for the kinds the editor underlines too. */
function termOf(d: Diagnosis): string | undefined {
  return d.kind === 'sign' || d.kind === 'wrong-term' || d.kind === 'extra-term' ? d.term : undefined;
}

/** The wrong lines of a checked version: errors only, never "cannot decide" or warnings. */
export function findMistakes(v: { exercise: string; id: number; at: number; lines: readonly string[] }, results: readonly (LineResult | undefined)[]): Found[] {
  const out: Found[] = [];
  results.forEach((r, index) => {
    if (!r || r.status !== 'error' || !v.lines[index]?.trim()) return;
    const issue = r.issues.find((i) => i.severity === 'error');
    if (!issue || issue.diagnosis.kind === 'undecided') return;
    out.push({
      exercise: v.exercise,
      version: v.id,
      at: v.at,
      line: v.lines[index],
      index,
      kind: issue.diagnosis.kind,
      step: issue.step?.kind,
      hint: issue.hint,
      correct: issue.correct,
      correctShown: issue.correctShown,
      lineShown: termOf(issue.diagnosis) ? markTerm(v.lines[index], termOf(issue.diagnosis)!, issue.link, issue.diagnosis.kind === 'sign') : undefined,
    });
  });
  return out;
}

/** A short name for each kind of mistake, as a row title. */
const NAMES: Record<Exclude<Diagnosis['kind'], 'undecided'>, string> = {
  arithmetic: 'An arithmetic slip',
  'integrand-changed': 'The integrand changed',
  'matrix-entry': 'A wrong entry in a matrix',
  'matrix-shape': 'A matrix of the wrong size',
  sign: 'A wrong sign',
  'dropped-term': 'A term dropped',
  'extra-term': 'A term that should not be there',
  'wrong-term': 'A wrong term',
  'off-by-constant': 'Off by a constant',
  'whole-sign': 'The sign of everything flipped',
  redefined: 'A function defined again',
  'wrong-factor': 'A wrong factor',
  'missing-factor': 'A factor missing',
  'not-equal': 'Not equal to the line before',
  antiderivative: 'A wrong antiderivative',
  'limits-changed': 'The limits changed',
  'substitution-differential': 'The differential not substituted',
  'substitution-limits': 'Limits not changed in a substitution',
  'substitution-integrand': 'A wrong integrand after substituting',
  'substitution-note-wrong': 'A wrong substitution note',
  'condition-negative': 'Only true under a condition',
  'missing-constant': 'Missing + C',
  'antiderivative-domain': 'Missing absolute value in ln',
  'lost-solutions': 'Solutions lost',
  'extra-solutions': 'Solutions that are not solutions',
  'parameter-set': 'A wrong set for the parameter',
  'general-solution-wrong': 'A wrong general solution',
  'general-solution-missing': 'Part of the general solution missing',
  'not-equivalent': 'Not an equivalent equation',
  'divergent-integral': 'A value for an integral that diverges',
  'does-not-follow': 'Does not follow from the line before',
  'differential-missing': 'A differential left out',
  'limit-side': 'A limit from the wrong side',
  'split-integral': 'A wrongly split integral',
  'limit-point': 'A limit to the wrong point',
  'bracket-limits': 'Limits put in wrongly',
  'estimate-fails': 'An estimate of a sum that does not hold',
  'limit-does-not-exist': 'A value for a limit that does not exist',
  'derivative-wrong': 'A wrong derivative of F',
  'log-negative': 'The logarithm of a negative number',
  'root-negative': 'The square root of a negative number',
  'ansatz-impossible': 'A partial fraction form that does not fit',
  'ansatz-form': 'A partial fraction form missing a term',
  'ansatz-value': 'A wrong constant in partial fractions',
  'ansatz-equation': 'A wrong equation for the constants',
  'wrong-solve': 'Solved for the wrong value',
  'inequality-turn': 'The inequality sign not turned',
  'inequality-changed': 'The inequality changed',
  'system-step': 'A wrong step in a system',
  'unit-mismatch': 'Units that do not match',
  'unit-conversion': 'A wrong unit conversion',
};
export const mistakeName = (kind: string): string => (NAMES as Record<string, string | undefined>)[kind] ?? 'A wrong step';

const STEPS: Record<StepKind, string> = {
  substitution: 'Substitution',
  'by-parts': 'Integration by parts',
  antiderivative: 'Finding an antiderivative',
  limits: 'Putting in the limits',
  'product-rule': 'Product rule',
  'quotient-rule': 'Quotient rule',
  'chain-rule': 'Chain rule',
  derivative: 'Differentiating',
  bracket: 'Removing a bracket',
  'common-denominator': 'Common denominator',
  expand: 'Expanding',
  numbers: 'Working out the numbers',
};
/** The step a mistake was made in, for the row's second line; "" when the step was not recognised. */
export const stepName = (kind: string | undefined): string => (kind ? ((STEPS as Record<string, string | undefined>)[kind] ?? '') : '');

/** A mistake as it is counted: once per line and exercise, however many times it was checked. */
export interface Mistake {
  key: string;
  kind: string;
  /** The step it was made in most often (recognised steps only), and its name; "" when none. */
  step?: string;
  name: string;
  stepName: string;
  /** Every step it was made in, most often first; a step that was not recognised has no `step`. */
  steps: { step?: string; name: string; count: number }[];
  /** How many times: distinct wrong lines. */
  count: number;
  /** In how many exercises. */
  exercises: number;
  /** Counts per week, oldest first; the last is the week up to now. */
  weeks: number[];
  /** The rule behind it, from the most recent example that has one. */
  hint?: string;
  /** The user's own wrong lines, newest first. */
  examples: Found[];
}

export const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
export const WEEKS = 8;

/** Spacing, sizes and braces do not make a line another line. */
const same = (latex: string) => latex.replace(/\\(?:left|right)\b|\\[,;:! ]|\s|[{}]/g, '');

/**
 * The profile: mistakes grouped by kind and step, most common first. A wrong line counts once
 * per exercise, at the first check it was wrong in; `since` leaves out older ones.
 */
export function profile(found: readonly Found[], opts: { now: number; since?: number; exercises?: ReadonlySet<string> }): Mistake[] {
  const first = new Map<string, Found>();
  for (const f of [...found].sort((a, b) => a.at - b.at || a.version - b.version)) {
    if (opts.exercises && !opts.exercises.has(f.exercise)) continue;
    const k = `${f.exercise}\u0000${same(f.line)}\u0000${f.kind}`;
    const had = first.get(k);
    // the newest version keeps the link and the correct step; the first time counts for the date
    first.set(k, had ? { ...f, at: had.at } : f);
  }
  const groups = new Map<string, Found[]>();
  for (const f of first.values()) {
    if (opts.since !== undefined && f.at < opts.since) continue;
    // one row per kind of mistake; the steps it was made in are listed in the row
    const key = f.kind;
    groups.set(key, [...(groups.get(key) ?? []), f]);
  }
  const out: Mistake[] = [];
  for (const [key, fs] of groups) {
    const { kind } = fs[0];
    const bySteps = new Map<string, number>();
    for (const f of fs) bySteps.set(f.step ?? '', (bySteps.get(f.step ?? '') ?? 0) + 1);
    const steps = [...bySteps]
      .map(([k, count]) => ({ step: k || undefined, name: stepName(k), count }))
      // recognised steps first (most often first), the rest last
      .sort((a, b) => Number(!a.step) - Number(!b.step) || b.count - a.count);
    const step = steps[0]?.step;
    const weeks = Array.from({ length: WEEKS }, () => 0);
    for (const f of fs) {
      const w = WEEKS - 1 - Math.floor((opts.now - f.at) / WEEK_MS);
      if (w >= 0 && w < WEEKS) weeks[w]++;
    }
    const examples = [...fs].sort((a, b) => b.at - a.at);
    out.push({
      key,
      kind,
      step,
      name: mistakeName(kind),
      stepName: stepName(step),
      steps,
      count: fs.length,
      exercises: new Set(fs.map((f) => f.exercise)).size,
      weeks,
      hint: examples.find((f) => f.hint)?.hint,
      examples,
    });
  }
  return out.sort((a, b) => b.count - a.count || b.examples[0].at - a.examples[0].at);
}
