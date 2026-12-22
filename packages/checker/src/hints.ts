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

// The "Why?" text: one fixed sentence per kind of error, naming the rule behind it. No AI and no
// guessing: the sentence only depends on the diagnosis and on whether the step is a derivative
// or an integral.

import type { StepKind } from './steps';
import type { Diagnosis } from './types';

export interface HintContext {
  derivative?: boolean;
  integral?: boolean;
  /** The kind of step the checker recognised (steps.ts), for a hint about that step. */
  step?: StepKind;
}

/** Diagnoses that say only where the line is wrong: the rule of the step says why. */
const PLAIN = new Set<Diagnosis['kind']>(['integrand-changed', 'sign', 'wrong-term', 'extra-term', 'dropped-term', 'not-equal', 'arithmetic', 'whole-sign', 'off-by-constant', 'wrong-factor', 'missing-factor']);

/** undefined: the step has no rule of its own to name. */
const STEP_HINTS: Record<StepKind, string | undefined> = {
  'by-parts': 'By parts: ∫u v′ dx = uv − ∫u′v dx. The integral is subtracted, and its integrand is u′ times v.',
  bracket: 'A minus in front of a bracket changes the sign of every term inside it.',
  'common-denominator': 'Over a common denominator, multiply each term by what its own denominator lacks, and keep every sign.',
  limits: 'Put in the upper limit, then subtract the value at the lower limit: F(b) − F(a).',
  'product-rule': 'Product rule: (uv)′ = u′v + uv′.',
  'quotient-rule': 'Quotient rule: (u/v)′ = (u′v − uv′)/v².',
  'chain-rule': 'Chain rule: when a function has an inner function, multiply by the derivative of the inner function.',
  expand: 'Multiply every term in one bracket by every term in the other: (a + b)² = a² + 2ab + b².',
  substitution: 'After a substitution, replace every x, the dx and the limits.',
  antiderivative: 'Differentiate your answer: the derivative must be the integrand.',
  derivative: undefined,
  numbers: undefined,
};

/** Every kind is listed, also those with nothing to add: a new one without a hint does not compile. */
export function hint(d: Diagnosis, ctx: HintContext = {}): string | undefined {
  if (ctx.step && PLAIN.has(d.kind) && STEP_HINTS[ctx.step]) return STEP_HINTS[ctx.step];
  switch (d.kind) {
    case 'arithmetic':
      return 'Work the numbers out again, one operation at a time.';
    case 'matrix-entry':
      return 'Recompute that entry on its own: for a product, row i of the first matrix times column j of the second, summed.';
    case 'matrix-shape':
      return 'An m×n matrix times an n×p matrix gives an m×p matrix.';
    case 'sign':
      return 'Check the signs: a minus in front of a bracket changes the sign of every term inside it.';
    case 'dropped-term':
      return 'Every term must be carried to the next line, or cancel against another term.';
    case 'extra-term':
      return 'Every term must come from the line before: check where this one came from.';
    case 'wrong-term':
      return 'The rest of the line matches the line before: compare this term on its own.';
    case 'off-by-constant':
      return 'The parts with variables already match: check the constant terms.';
    case 'whole-sign':
      return 'The whole line has the opposite sign: look for a minus that was lost or added.';
    case 'wrong-factor':
      return ctx.derivative
        ? 'Check the factors: the power rule brings the exponent down (n·xⁿ⁻¹), and the chain rule multiplies by the inner derivative.'
        : 'The line is off by a constant factor: look for a factor that was lost or doubled.';
    case 'missing-factor':
      if (ctx.derivative) return 'Chain rule: when a function has an inner function, multiply by the derivative of the inner function.';
      if (ctx.integral) return 'Differentiate your answer: you should get the integrand back, factors included.';
      return 'A factor was lost: check what you multiplied or divided by.';
    case 'not-equal':
      if (ctx.derivative) return 'Differentiate term by term, and use the product, quotient and chain rules where they apply.';
      if (ctx.integral) return 'Differentiate your answer: you should get the integrand back.';
      return 'Expand or simplify both lines and compare them term by term.';
    case 'antiderivative':
      return 'Differentiate your answer: the derivative must be the integrand.';
    case 'limits-changed':
      return 'The limits of a definite integral stay the same unless you substitute.';
    case 'substitution-differential':
      return 'After a substitution u = g(x), dx must be replaced too: du = g′(x) dx.';
    case 'substitution-limits':
      return 'In a definite integral the limits change with the substitution: put the old limits into u = g(x).';
    case 'substitution-integrand':
      return 'Every x in the integrand must be written in the new variable.';
    case 'substitution-note-wrong':
      // a limit ("x = 1 ⇒ t = 2") or a differential ("dt = 2x dx")
      if (/\\(?:Rightarrow|implies|Longrightarrow|to|rightarrow|mapsto)(?![a-zA-Z])/.test(d.text)) return 'Put the old limit into the substitution: if u = g(x), then x = a gives u = g(a).';
      return 'Differentiate the substitution: if u = g(x), then du = g′(x) dx.';
    case 'condition-negative':
      if (d.at) return 'Some rules hold on part of the number line only: √(a²) is |a|, which is a only where a ≥ 0, and arcsin(sin x) is x only from −π/2 to π/2. Say where the step holds.';
      return 'Rules such as √(x²) = x or ln(ab) = ln a + ln b only hold for positive values: say when the step holds.';
    case 'missing-constant':
      return 'An indefinite integral is only known up to a constant: add + C.';
    case 'antiderivative-domain':
      return 'ln u exists only for u > 0, but 1/u also exists for u < 0: ln|u| covers both.';
    case 'integrand-changed':
      return 'Only the integrand changed in this step: simplify it on its own and compare factor by factor.';
    case 'lost-solutions':
      return 'Dividing by an expression that can be 0 loses the solutions where it is 0: factor it out instead.';
    case 'parameter-set':
      return 'The parameter counts whole periods, so it must be an integer: n ∈ ℤ.';
    case 'general-solution-wrong':
      return 'cos and sin repeat every 2π, tan every π. Each branch of the solution keeps the period of the function: put n = 1 into it and check.';
    case 'general-solution-missing':
      return 'cos x = a has two branches, x = ±v + 2πn; sin x = a has x = v + 2πn and x = π − v + 2πn. Draw the unit circle to find both.';
    case 'extra-solutions':
      return 'Squaring both sides can add solutions: put each one back into the original equation.';
    case 'not-equivalent':
      return 'Both equations must have the same solutions: do the same thing to both sides, and put your answer back in to check it.';
    case 'differential-missing':
      return 'dt and dx go together: from t = g(x), dt = g′(x) dx. Without dx the line says dt is a number.';
    case 'does-not-follow':
      return 'Do the same thing to both sides of the equation.';
    case 'divergent-integral':
      return 'F(b) − F(a) only works when f is finite on the whole interval. Split at the point where it is not, and write each part as a limit.';
    case 'split-integral':
      return 'Split at a point c inside the interval: ∫ from a to b = ∫ from a to c + ∫ from c to b. The pieces meet at c and cover a to b exactly once.';
    case 'ansatz-form':
      return 'Each factor (x − a)ⁿ of the denominator needs the terms A₁/(x − a) + … + Aₙ/(x − a)ⁿ, and a factor x² + px + q with no real roots needs (Bx + C)/(x² + px + q).';
    case 'ansatz-impossible':
      if (!d.fraction) return undefined;
      return 'Each factor (x − a)ⁿ of the denominator needs the terms A₁/(x − a) + … + Aₙ/(x − a)ⁿ, and a factor x² + px + q with no real roots needs (Bx + C)/(x² + px + q). If the numerator has the higher degree, divide first.';
    case 'ansatz-value':
    case 'ansatz-equation':
      return 'Multiply both sides by the whole denominator. Then put in the roots of the denominator for x, or compare the coefficients of each power of x.';
    case 'log-negative':
      return 'An antiderivative of 1/u is ln|u|: keep the absolute value where u can be negative (or write ln(q − 1) when q > 1).';
    case 'root-negative':
      return 'Check the sign when you complete the square: a + bx − x² = c − (x − d)², not (x − d)² − c.';
    case 'derivative-wrong':
      return 'Differentiate F term by term; inside a logarithm use the chain rule: (ln g)′ = g′/g.';
    case 'limit-does-not-exist':
      return 'A limit exists only when the values settle near one number. A periodic part such as cos b keeps them moving, so there is no limit, and an improper integral that leads to it diverges.';
    case 'estimate-fails':
      return 'Draw the rectangles of width 1 under and over the curve. For a decreasing f: the sum from k = 2 to n lies under the integral from 1 to n, the sum from k = 1 to n − 1 over it.';
    case 'bracket-limits':
      return 'Put each limit into the whole bracket, every factor included, then subtract: [F] from a to b = F(b) − F(a).';
    case 'limit-point':
      return 'Put a letter in place of the bound where the integral is improper, and let it go to that bound from inside the interval: ∫ from a to b = lim (c → a⁺) ∫ from c to b.';
    case 'limit-side':
      return 'The variable comes from inside the interval, where the integrand is defined: c → a⁺ at a lower bound, b → b⁻ at an upper bound.';
    case 'wrong-solve':
      return 'Put your value back into the equation to check it.';
    case 'inequality-turn':
      return 'Multiplying or dividing an inequality by a negative number reverses the sign: < becomes >.';
    case 'inequality-changed':
      return 'Each step must keep exactly the same solutions: try the example value in both lines.';
    case 'system-step':
      return 'Each new equation must follow from the system: add or subtract the equations, or put one into another.';
    case 'unit-mismatch':
      return 'Units follow the same rules as numbers: work them out along with the numbers (m divided by m/s is s).';
    case 'unit-conversion':
      return 'Convert one unit at a time: 1 km = 1000 m and 1 h = 3600 s, so 1 km/h = 1/3.6 m/s.';
    case 'redefined':
      return 'One letter, one function: give the new function another name (g, h), or the lines after it can mean either.';
    case 'undecided':
      return undefined;
    default:
      d satisfies never;
      return undefined;
  }
}
