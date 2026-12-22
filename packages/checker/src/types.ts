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

import type { StepKind } from './steps';

/** The verdict for one line. `unknown` means the checker could not decide: it never guesses "ok". */
export type Status = 'ok' | 'error' | 'warning' | 'unknown';

/**
 * A machine-readable reason for an issue. The UI, the error profile and the AI hints read this;
 * `describe()` turns it into English text. All math is LaTeX.
 */
export type Diagnosis =
  | { kind: 'arithmetic'; expected: string; got: string }
  | { kind: 'integrand-changed'; expected: string; got: string }
  | { kind: 'matrix-entry'; row: number; column: number; expected: string; got: string }
  | { kind: 'matrix-shape'; expected: string; got: string }
  | { kind: 'sign'; term: string; expected: string }
  | { kind: 'dropped-term'; term: string }
  /** A term that should not be there. */
  | { kind: 'extra-term'; term: string }
  | { kind: 'wrong-term'; term: string; expected: string }
  | { kind: 'off-by-constant'; amount: string; direction: 'too-small' | 'too-large' }
  | { kind: 'whole-sign' }
  /** "f(x) = …" again, with another function than the earlier definition. */
  | { kind: 'redefined'; call: string; before: string }
  | { kind: 'wrong-factor'; factor: string }
  | { kind: 'missing-factor'; factor: string; expected: string }
  | { kind: 'not-equal'; expected?: string }
  | { kind: 'antiderivative'; derivative: string; integrand: string; term?: string; expected?: string }
  | { kind: 'limits-changed'; expected: [string, string]; got: [string, string] }
  | { kind: 'substitution-differential'; variable: string; oldVariable: string }
  | { kind: 'substitution-limits'; variable: string; expected: [string, string]; got: [string, string] }
  | { kind: 'substitution-integrand'; variable: string; backSubstituted: string; expected: string }
  | { kind: 'substitution-note-wrong'; text: string; expected: string }
  /**
   * A step that holds on part of the number line only. suggest: a condition that would make it true
   * ("x \\ge 0"); given: the conditions already written, if any; at: a point where it fails
   * ("x = 1"), when "for negative values" does not say it.
   */
  | { kind: 'condition-negative'; suggest?: string; given?: string; at?: string }
  | { kind: 'missing-constant' }
  /** argument: what is inside the logarithm ("x-5"), when it is not the variable itself. */
  | { kind: 'antiderivative-domain'; variable: string; useAbs: boolean; argument?: string }
  | { kind: 'lost-solutions'; before: string[]; after: string[] }
  | { kind: 'extra-solutions'; extra: string[] }
  | { kind: 'parameter-set'; param: string; set: string }
  | { kind: 'general-solution-wrong'; variable: string; branch: string; param: string; n: number; point: string }
  | { kind: 'general-solution-missing'; variable: string; missing: string[] }
  | { kind: 'not-equivalent'; variable: string; before: string[]; after: string[] }
  | { kind: 'does-not-follow' }
  /** A definite integral given a value though its integrand goes to infinity at `point`, inside the interval. */
  | { kind: 'divergent-integral'; variable: string; point: string; integrand: string }
  /** "dt = 8x" in a substitution note: right, but the old differential is missing ("dt = 8x\,dx"). */
  | { kind: 'differential-missing'; expected: string }
  /** A one-sided limit from the side where the expression is not defined: "c \to 1^-" where it must be "c \to 1^+". */
  | { kind: 'limit-side'; variable: string; point: string; written: 'below' | 'above' }
  /** ∫_a^b split into pieces that do not cover a to b exactly once (overlap or gap from `from` to `to`, or a wrong first or last bound). */
  | { kind: 'split-integral'; whole: [string, string]; problem: 'overlap' | 'gap' | 'start' | 'end'; from: string; to: string }
  /** A form with unknown constants (partial fractions) that no values of them make right. */
  | { kind: 'ansatz-impossible'; names: string; variable: string; fraction: boolean }
  /** A partial fraction form that is not complete: a numerator with too few constants, or a power of a repeated factor left out. */
  | { kind: 'ansatz-form'; problem: 'numerator' | 'power'; factor: string; expected: string; got?: string; degree?: number }
  /** A wrong value for a constant of such a form. */
  | { kind: 'ansatz-value'; name: string; expected: string; got: string }
  /** An equation for the constants that does not hold with the values that make the form right. */
  | { kind: 'ansatz-equation'; names: string; how: 'factor' | 'values' }
  /** A limit that goes to another point than the bound of the integral it replaces. */
  | { kind: 'limit-point'; variable: string; bound: string; expected: string; got: string }
  /**
   * [F]_a^b worked out wrongly: F at the upper limit (`atUpper`), at the lower (`atLower`), and
   * which part the line has wrong. For one wrong term, `got` is it and `expected` what it should be.
   */
  /**
   * A logarithm of a negative number: in an antiderivative on the whole interval from `lower` to
   * `upper` (with `variable`), or of a number put in. `abs` is the line with ln|…| when that is right.
   */
  | { kind: 'log-negative'; arg: string; variable?: string; lower?: string; upper?: string; fromBracket?: boolean }
  /**
   * A square root of a negative expression in an integrand, on the whole interval from `lower` to
   * `upper`, or of a negative number. `expected` is the expression with its sign turned, when that
   * makes the line right.
   */
  | { kind: 'root-negative'; arg: string; variable?: string; lower?: string; upper?: string; expected?: string }
  /** "⟹ f(x) = …" after F(x) = …: f is F′, and it is not. */
  | { kind: 'derivative-wrong'; name: string; of: string; variable: string; expected: string }
  /**
   * An estimate with sums or integrals in n (∑ f(k) ≤ ∫ f(x) dx ≤ ∑ f(k)) that fails for a whole
   * number n: the two parts `left` and `right` (as written) and their values there.
   */
  | { kind: 'estimate-fails'; variable: string; at: string; left: string; right: string; leftValue: string; rightValue: string; relation: string }
  /**
   * A value after a limit at infinity that does not exist: the expression keeps moving between
   * `low` and `high` (rounded) however far out its variable goes (\lim_{b\to\infty}\ln(4-3\cos b)).
   */
  | { kind: 'limit-does-not-exist'; variable: string; point: string; expression: string; low: string; high: string }
  /** Limits put into a bracket wrongly: F(b) − F(a) with the value at one or both limits not right. */
  | { kind: 'bracket-limits'; variable: string; upper: string; lower: string; atUpper: string; atLower: string; which: 'upper' | 'lower' | 'both'; got?: string; expected?: string }
  | { kind: 'wrong-solve'; variable: string; expected?: string; got: string; detail?: Diagnosis }
  | { kind: 'inequality-turn'; expected: string }
  | { kind: 'inequality-changed'; point: string; holdsBefore: boolean }
  | { kind: 'system-step'; got: string; failing?: string; solution?: string }
  | { kind: 'unit-mismatch'; expected: string; got: string }
  | { kind: 'unit-conversion'; expected: string }
  | { kind: 'undecided'; reason: UndecidedReason };

export type UndecidedReason =
  | 'cannot-read'
  /** A statement in a substitution note that could not be read (the rest of the line could). */
  | 'note-unread'
  | 'cannot-evaluate'
  | 'several-unknowns'
  | 'solver-failed'
  | 'values-substituted'
  | 'symbolic-sum'
  /** The check itself stopped with an error, or took too long (the app reports these). */
  | 'check-failed'
  | 'too-slow';

export interface Issue {
  severity: 'error' | 'warning' | 'unknown';
  /** Which `=` link of the line, counted from 0. A line that continues the previous one starts with link 0 from the previous line. */
  link?: number;
  diagnosis: Diagnosis;
  message: string;
  /** "Why?": the rule behind the error, one fixed sentence. */
  hint?: string;
  /** A correct version of what follows the "=" (LaTeX), when the checker can give one. */
  correct?: string;
  /** The correct step with the changed part wrapped in \\mnhl{…}, for showing. */
  correctShown?: string;
  /** The kind of step the checker recognised (by parts, a bracket removed …), with a label for the help. */
  step?: { kind: StepKind; label: string };
}

/** Something the checker understood and used, shown as a quiet note (for example a substitution). */
export interface Note {
  message: string;
  /** The line stands on its own (a given value, a definition, a substitution): it is not a step from the line before. */
  standalone?: boolean;
}

export interface LineResult {
  line: string;
  status: Status;
  issues: Issue[];
  notes: Note[];
  /** Time spent on this line, in milliseconds. */
  ms: number;
  /** The line starts something new (a system, a first inequality): it is not a step from the line before. */
  start?: boolean;
  /** The task: an equation to solve on a line of its own. It is not marked right or wrong. */
  task?: boolean;
  /** A function defined on this line ("f(x) = x e^x"), for the "Defined here" strip. */
  defines?: string;
}
