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

import { describe, expect, it } from 'vitest';
import type { LineResult, StepKind } from '@margin/checker';
import { checkExercise } from '../checking';
import { findMistakes, mistakeName, profile, WEEK_MS, type Found, markTerm } from '../mistakes';

const res = (status: LineResult['status'], kind?: string, step?: string): LineResult => ({
  line: '',
  status,
  notes: [],
  ms: 0,
  issues: kind ? [{ severity: status === 'ok' ? 'error' : (status as 'error'), diagnosis: { kind } as never, message: '', step: step ? { kind: step as StepKind, label: '' } : undefined }] : [],
});

const NOW = 100 * WEEK_MS;
const f = (over: Partial<Found>): Found => ({ exercise: 'e1', version: 1, at: NOW - 1000, line: '= x', index: 1, kind: 'sign', ...over });

describe('findMistakes', () => {
  it('keeps errors only, never "cannot decide", warnings or empty lines', () => {
    const v = { exercise: 'e1', id: 7, at: 5, lines: ['x', '= a', '= b', '= c', ''] };
    const got = findMistakes(v, [undefined, res('error', 'sign', 'bracket'), res('unknown', 'undecided'), res('warning', 'condition-negative'), res('error', 'sign')]);
    expect(got).toEqual([{ exercise: 'e1', version: 7, at: 5, line: '= a', index: 1, kind: 'sign', step: 'bracket', hint: undefined, correct: undefined }]);
  });

  it('finds the mistake in a real check', () => {
    const lines = ['(x-3)^2-(x+1)(x-2)', '= x^2-6x+9-x^2-x+2'];
    const got = findMistakes({ exercise: 'e1', id: 1, at: 0, lines }, checkExercise(lines).results);
    expect(got).toHaveLength(1);
    expect(got[0].kind).toBe('sign');
    expect(got[0].index).toBe(1);
  });

  it('finds nothing in a correct solution', () => {
    const lines = ['(x-3)^2-(x+1)(x-2)', '= x^2-6x+9-(x^2-x-2)', '= -5x+11'];
    expect(findMistakes({ exercise: 'e1', id: 1, at: 0, lines }, checkExercise(lines).results)).toEqual([]);
  });
});

describe('profile', () => {
  it('counts a wrong line once per exercise, however often it was checked', () => {
    const p = profile([f({ version: 1, at: NOW - 3000 }), f({ version: 2, at: NOW - 2000 }), f({ version: 3, line: '= x ', at: NOW - 1000 })], { now: NOW });
    expect(p).toHaveLength(1);
    expect(p[0].count).toBe(1);
    // the newest version is linked, the first time is its date
    expect(p[0].examples[0].version).toBe(3);
    expect(p[0].examples[0].at).toBe(NOW - 3000);
  });

  it('counts the same line in two exercises twice', () => {
    const p = profile([f({ exercise: 'e1' }), f({ exercise: 'e2' })], { now: NOW });
    expect(p[0].count).toBe(2);
    expect(p[0].exercises).toBe(2);
  });

  it('groups by kind, most common first, with the steps it was made in', () => {
    const p = profile(
      [f({ line: '= a', kind: 'missing-constant' }), f({ line: '= b', kind: 'sign', step: 'by-parts' }), f({ line: '= c', kind: 'sign', step: 'by-parts' }), f({ line: '= d', kind: 'sign' }), f({ line: '= e', kind: 'sign', step: 'chain-rule' })],
      { now: NOW },
    );
    expect(p.map((m) => [m.kind, m.step, m.count])).toEqual([
      ['sign', 'by-parts', 4],
      ['missing-constant', undefined, 1],
    ]);
    expect(p[0].stepName).toBe('Integration by parts');
    expect(p[0].steps.map((x) => [x.step, x.count])).toEqual([
      ['by-parts', 2],
      ['chain-rule', 1],
      [undefined, 1],
    ]);
    expect(p[1].name).toBe('Missing + C');
    expect(p[1].steps).toEqual([{ step: undefined, name: '', count: 1 }]);
  });

  it('puts each mistake in its week and leaves out older ones and other exercises', () => {
    const p = profile([f({ line: '= a', at: NOW - 1 }), f({ line: '= b', at: NOW - 2 * WEEK_MS - 1 }), f({ line: '= c', at: NOW - 20 * WEEK_MS }), f({ exercise: 'e2', line: '= d' })], {
      now: NOW,
      since: NOW - 10 * WEEK_MS,
      exercises: new Set(['e1']),
    });
    expect(p[0].count).toBe(2);
    expect(p[0].weeks).toEqual([0, 0, 0, 0, 0, 1, 0, 1]);
  });

  it('has a name for every kind it can meet', () => {
    expect(mistakeName('sign')).toBe('A wrong sign');
    expect(mistakeName('something-new')).toBe('A wrong step');
  });
});

describe('markTerm', () => {
  it('marks the wrong term after the right "="', () => {
    expect(markTerm('=2\\ln(\\sqrt{2}+1)-2\\ln(1+\\sqrt2)', '-2\\ln(1+\\sqrt2)')).toBe('=2\\ln(\\sqrt{2}+1)\\mnbad{-2\\ln(1+\\sqrt2)}');
    expect(markTerm('=\\frac{81}{9}-\\frac{8}{3}+\\int_2^4 f dx', '\\frac{81}{9}')).toBe('=\\mnbad{\\frac{81}{9}}-\\frac{8}{3}+\\int_2^4 f dx');
    expect(markTerm('x^2+3x = x^2+4x = 5', '4x', 0)).toBe('x^2+3x = x^2+\\mnbad{4x} = 5');
  });

  it('takes a term with or without its "+"', () => {
    expect(markTerm('=8+\\ln3+1', '+1')).toBe('=8+\\ln3+\\mnbad{1}');
  });

  it('marks nothing when the term is part of another or not there once', () => {
    expect(markTerm('=-x^2+1', '-x')).toBeUndefined();
    expect(markTerm('=2x+3', 'x')).toBeUndefined();
    expect(markTerm('=a+b+a', 'a')).toBeUndefined();
    expect(markTerm('=a+b', 'c')).toBeUndefined();
    expect(markTerm('=a+b', '}a{')).toBeUndefined();
  });

  it('marks only the sign of a sign error', () => {
    expect(markTerm('=a-b-c-d', '-d', 0, true)).toBe('=a-b-c\\mathbin{\\mnbad{-}}d');
    expect(markTerm('=\\frac{\\ln4-2\\ln3-2\\ln2}{2}', '-2\\ln2', 0, true)).toBe('=\\frac{\\ln4-2\\ln3\\mathbin{\\mnbad{-}}2\\ln2}{2}');
    // a term without its own sign: the + in front of it
    expect(markTerm('=[F]_2^4 +\\int_{2}^{4}f dx', '\\int_{2}^{4}', 0, true)).toBe('=[F]_2^4 \\mathbin{\\mnbad{+}}\\int_{2}^{4}f dx');
    // the first term's own minus
    expect(markTerm('=-x+1', '-x', 0, true)).toBe('=\\mnbad{-}x+1');
  });
});

