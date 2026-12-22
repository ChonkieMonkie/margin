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

// English text for each diagnosis. Math stays LaTeX, wrapped in $...$ for the UI to render.

import type { Diagnosis } from './types';

const m = (latex: string) => `$${latex}$`;

export function describe(d: Diagnosis): string {
  switch (d.kind) {
    case 'integrand-changed':
      return `The rest is right, but the integrand changed: it should be ${m(d.expected)}, not ${m(d.got)}.`;
    case 'arithmetic':
      return `Arithmetic slip: this should be ${m(d.expected)}, not ${m(d.got)}.`;
    case 'matrix-entry':
      return `Entry (${d.row}, ${d.column}) should be ${m(d.expected)}, not ${m(d.got)}.`;
    case 'matrix-shape':
      return `Wrong size: the result should be ${m(d.expected)}, not ${m(d.got)}.`;
    case 'sign':
      return `Sign error: the term ${m(d.term)} should be ${m(d.expected)}.`;
    case 'dropped-term':
      return `The term ${m(d.term)} disappeared.`;
    case 'redefined':
      return `${m(d.call)} is already defined as ${m(d.before)}. A new function needs a new name, such as ${m(d.call.replace(/^[a-zA-Z]/, (c) => (c === 'g' ? 'h' : 'g')))}.`;
    case 'extra-term':
      return `The term ${m(d.term)} should not be there.`;
    case 'wrong-term':
      return `The term ${m(d.term)} should be ${m(d.expected)}.`;
    case 'off-by-constant':
      return `Off by a constant: the line is ${m(d.amount)} too ${d.direction === 'too-small' ? 'small' : 'large'}.`;
    case 'whole-sign':
      return 'The whole expression has the wrong sign.';
    case 'wrong-factor':
      return `Wrong factor: the line should be ${m(d.factor)} times as large.`;
    case 'missing-factor':
      return `A factor ${m(d.factor)} is missing (correct: ${m(d.expected)}).`;
    case 'not-equal':
      return d.expected ? `Not equal to the line before; it should be ${m(d.expected)}.` : 'Not equal to the line before.';
    case 'antiderivative':
      if (d.term && d.expected === '0')
        return `Wrong antiderivative: the term ${m(d.term)} should not be there (differentiate to check: you get ${m(d.derivative)}, not ${m(d.integrand)}).`;
      return d.term && d.expected
        ? `Wrong antiderivative: the term ${m(d.term)} should be ${m(d.expected)} (differentiate to check: you get ${m(d.derivative)}, not ${m(d.integrand)}).`
        : `Wrong antiderivative: its derivative is ${m(d.derivative)}, not ${m(d.integrand)}.`;
    case 'limits-changed':
      if (d.expected[1] === d.got[1] && d.expected[0] !== d.got[0])
        return `The lower limit changed: it should still be ${m(d.expected[0])}, not ${m(d.got[0])}.`;
      if (d.expected[0] === d.got[0] && d.expected[1] !== d.got[1])
        return `The upper limit changed: it should still be ${m(d.expected[1])}, not ${m(d.got[1])}.`;
      return `The limits changed: they should still be ${m(d.expected[0])} and ${m(d.expected[1])}, not ${m(d.got[0])} and ${m(d.got[1])}.`;
    case 'substitution-differential':
      return `After the substitution the integral is in ${m(d.variable)}: write ${m(`d${d.variable}`)} instead of ${m(`d${d.oldVariable}`)}.`;
    case 'substitution-limits':
      return `Change the limits too: with the substitution, ${m(d.variable)} goes from ${m(d.expected[0])} to ${m(d.expected[1])}, not from ${m(d.got[0])} to ${m(d.got[1])}.`;
    case 'substitution-integrand':
      return `The new integrand does not match: substituted back it gives ${m(d.backSubstituted)}, but it should give ${m(d.expected)}.`;
    case 'substitution-note-wrong':
      return `Wrong substitution: ${m(d.text)} should be ${m(d.expected)}.`;
    case 'condition-negative':
      if (d.given) return `Still fails for some values with ${m(d.given)}${d.suggest ? `: try ${m(d.suggest)}` : ''}.`;
      if (d.at) return `Only true for some values: it fails for ${m(d.at)}.${d.suggest ? ` Add a condition, such as ${m(d.suggest)}.` : ' Say when it holds.'}`;
      return `Only true for some values: it fails for negative values. Add a condition, such as ${m(d.suggest ?? 'x \\ge 0')}.`;
    case 'missing-constant':
      return 'The constant of integration is missing: add $+ C$.';
    case 'antiderivative-domain': {
      const u = d.argument ?? d.variable;
      return `Only valid for ${m(`${u} > 0`)}: the integrand also exists for ${m(`${u} < 0`)}, where this antiderivative is not defined.${d.useAbs ? ` Write ${m(`\\ln|${u}|`)} to cover both.` : ''}`;
    }
    case 'lost-solutions':
      return `Solutions were lost: before ${d.before.map(m).join(', ')}, now ${d.after.length ? d.after.map(m).join(', ') : 'none'}. Did you divide by something that can be 0?`;
    case 'parameter-set':
      return `${m(d.param)} must be an integer, ${m(`${d.param} \\in \\mathbb{Z}`)}: with ${m(`${d.param} \\in ${d.set}`)} every number would be a solution.`;
    case 'general-solution-wrong':
      return `${m(`${d.variable} = ${d.branch}`)} is not a solution for every ${m(d.param)}: for ${m(`${d.param} = ${d.n}`)} it gives ${m(`${d.variable} = ${d.point}`)}, which does not solve the equation. Check the period.`;
    case 'general-solution-missing':
      return `Some solutions are missing, such as ${d.missing.map((x) => m(`${d.variable} = ${x}`)).join(', ')}.`;
    case 'extra-solutions':
      return `Extra solutions appeared: ${d.extra.map(m).join(', ')}. Did you square both sides?`;
    case 'not-equivalent':
      return `Not equivalent: before ${m(d.variable)} = ${d.before.map(m).join(', ') || 'no solution'}, now ${m(d.variable)} = ${d.after.map(m).join(', ') || 'no solution'}.`;
    case 'divergent-integral':
      return `This integral has no value: ${m(d.integrand)} goes to infinity at ${m(`${d.variable} = ${d.point}`)}, inside the interval, and the integral diverges there.`;
    case 'does-not-follow':
      return 'This equation does not follow from the one before.';
    case 'differential-missing':
      return `The differential is missing: write ${m(d.expected)}.`;
    case 'split-integral': {
      const all = `${m(d.whole[0])} to ${m(d.whole[1])}`;
      if (d.problem === 'overlap') return `Split integral: the pieces overlap from ${m(d.from)} to ${m(d.to)}. They should meet at one point and together go from ${all}.`;
      if (d.problem === 'gap') return `Split integral: the pieces leave out ${m(d.from)} to ${m(d.to)}. They should meet at one point and together go from ${all}.`;
      if (d.problem === 'start') return `Split integral: the first piece should start at ${m(d.to)}, not ${m(d.from)}.`;
      return `Split integral: the last piece should end at ${m(d.to)}, not ${m(d.from)}.`;
    }
    case 'ansatz-impossible':
      return `No values of ${m(d.names)} make this hold for every ${m(d.variable)}${d.fraction ? ': the form does not fit the denominator' : ''}.`;
    case 'ansatz-form':
      return d.problem === 'numerator'
        ? `Partial fractions: over ${m(d.factor)} the numerator should be ${m(d.expected)}, not ${m(d.got ?? '')}: a factor of degree ${d.degree} needs a numerator of degree ${(d.degree ?? 1) - 1} with ${d.degree} constants.`
        : `Partial fractions: the form also needs a term over ${m(d.expected)}: a repeated factor needs one term for each power.`;
    case 'ansatz-value':
      return `Wrong value: it should be ${m(`${d.name} = ${d.expected}`)}, not ${m(d.got)}.`;
    case 'ansatz-equation':
      return d.how === 'factor'
        ? 'This does not follow from the form above: it is not both of its sides multiplied by the same factor.'
        : `This does not follow from the form above: with the values of ${m(d.names)} that make it right, the two sides differ.`;
    case 'log-negative':
      return d.variable
        ? `${m(`\\ln(${d.arg})`)} is not defined here: ${m(`${d.arg} < 0`)} for every ${m(d.variable)} from ${m(d.lower ?? '')} to ${m(d.upper ?? '')}. Write ${m(`\\ln|${d.arg}|`)}.`
        : `${m(`${d.arg} < 0`)}, so ${m(`\\ln(${d.arg})`)} is not defined.${d.fromBracket ? ` The antiderivative needs ${m('\\ln|\\,\\cdot\\,|')} here.` : ''}`;
    case 'root-negative': {
      const where = d.variable ? ` for every ${m(d.variable)} from ${m(d.lower ?? '')} to ${m(d.upper ?? '')}` : '';
      const turn = d.expected ? ` The sign under the root is the wrong way round: it should be ${m(d.expected)}.` : '';
      return `${m(`\\sqrt{${d.arg}}`)} is not defined: ${m(`${d.arg} < 0`)}${where}.${turn}`;
    }
    case 'derivative-wrong':
      return `Not the derivative of ${m(d.of)}: ${m(`${d.of}'(${d.variable}) = ${d.expected}`)}, so ${m(d.name)} should be ${m(d.expected)}.`;
    case 'limit-does-not-exist':
      return `This limit does not exist: as ${m(`${d.variable} \\to ${d.point}`)}, ${m(d.expression)} keeps moving between ${m(d.low)} and ${m(d.high)}, however large ${m(d.variable)} gets, so it has no value to equal.`;
    case 'estimate-fails':
      return `This does not hold for ${m(`${d.variable} = ${d.at}`)}: ${m(d.left)} is ${m(d.leftValue)} and ${m(d.right)} is ${m(d.rightValue)}, so not ${m(`${d.leftValue} ${d.relation} ${d.rightValue}`)}.`;
    case 'bracket-limits': {
      const at = (v: string, b: string) => m(`${v} = ${b}`);
      if (d.which === 'upper')
        return `At the upper limit ${at(d.variable, d.upper)} the bracket gives ${m(d.atUpper)}, so the term ${m(d.got ?? '')} should be ${m(d.expected ?? '')}.`;
      if (d.which === 'lower')
        return `At the lower limit ${at(d.variable, d.lower)} the bracket gives ${m(d.atLower)}, so the term ${m(d.got ?? '')} should be ${m(d.expected ?? '')}.`;
      return `Put both limits in again: ${at(d.variable, d.upper)} gives ${m(d.atUpper)} and ${at(d.variable, d.lower)} gives ${m(d.atLower)}.`;
    }
    case 'limit-point':
      return `Wrong limit point: ${m(d.variable)} takes the place of the bound ${m(d.bound)}, so it should be ${m(`${d.variable} \\to ${d.expected}`)}, not ${m(`${d.variable} \\to ${d.got}`)}.`;
    case 'limit-side': {
      const right = d.written === 'below' ? '+' : '-';
      return `Limit from the wrong side: the expression is not defined for ${m(d.variable)} just ${d.written} ${m(d.point)}, so it should be ${m(`${d.variable} \\to ${d.point}^{${right}}`)}.`;
    }
    case 'wrong-solve':
      return d.expected
        ? `Does not follow: expected ${m(`${d.variable} = ${d.expected}`)}.${d.detail && d.detail.kind !== 'not-equal' ? ' ' + describe(d.detail) : ''}`
        : `Does not follow: ${m(`${d.variable} = ${d.got}`)} does not satisfy the previous equation.`;
    case 'inequality-turn':
      return `The sign must turn: multiplying or dividing by a negative number reverses it. It should be ${m(d.expected)}.`;
    case 'inequality-changed':
      return `The solutions changed: ${m(d.point)} satisfies ${d.holdsBefore ? 'the line before but not this line' : 'this line but not the line before'}.`;
    case 'system-step':
      return `${d.failing ? `${m(d.got)} does not satisfy ${m(d.failing)}.` : 'This does not follow from the system.'}${d.solution ? ` The solution is ${m(d.solution)}.` : ''}`;
    case 'unit-mismatch':
      return `The units do not agree: this should be in ${m(d.expected)}, not ${m(d.got)}.`;
    case 'unit-conversion':
      return `Wrong conversion: it should be ${m(d.expected)}.`;
    case 'undecided':
      return {
        'cannot-read': 'Could not read this line as math. Check the brackets and the commands.',
        'note-unread': 'Could not read a statement in the substitution note. Write it as t = x^2 + 1, dt = 2x dx or x = 0 ⇒ t = 1.',
        'cannot-evaluate': 'Could not decide this step. Splitting it into two smaller steps often helps.',
        'several-unknowns': 'Could not decide: this needs a solver for several unknowns. Take one step at a time (add or subtract the equations, or solve one for a variable).',
        'solver-failed': 'Could not decide: the equation solver gave no answer. Take one step at a time.',
        'symbolic-sum': 'Could not decide: the step uses a sum or product with a symbolic limit. Write out a few terms, or split the step.',
        'check-failed': 'The check stopped with an internal error, so nothing here was checked. Changing the last line you wrote, or splitting it, may help.',
        'too-slow': 'The check took too long and was stopped, so nothing here was checked. Splitting the exercise into parts, or the heaviest step into smaller ones, may help.',
        'values-substituted': 'Values were put in here. Write them as given values first (for example m = 2) to have this step checked.',
      }[d.reason];
  }
}
