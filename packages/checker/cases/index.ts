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

// The test suite, shared by the unit tests and the app's debug page.

import { check } from '../src/index';
import type { LineResult } from '../src/index';
import type { TestCase } from './types';
import { prestudy } from './prestudy';
import { handwritten } from './handwritten';
import { algebra } from './algebra';
import { equations } from './equations';
import { calculus } from './calculus';
import { linearAlgebra, physics, trigLog } from './other';
import { tricky } from './tricky';

export type { TestCase } from './types';

export const allCases: TestCase[] = [
  ...prestudy,
  ...handwritten,
  ...algebra,
  ...equations,
  ...calculus,
  ...trigLog,
  ...linearAlgebra,
  ...physics,
  ...tricky,
];

export interface CaseResult {
  testCase: TestCase;
  report: LineResult[];
  flagged: number[];
  pass: boolean;
  /** Lines the checker could not decide. */
  undecided: number[];
  ms: number;
}

export function runCase(testCase: TestCase): CaseResult {
  const t0 = performance.now();
  const report = check(testCase.lines);
  const flagged = report.map((r, i) => (r.status === 'error' || r.status === 'warning' ? i : -1)).filter((i) => i >= 0);
  const undecided = report.map((r, i) => (r.status === 'unknown' ? i : -1)).filter((i) => i >= 0);
  const want = [...testCase.flag].sort((a, b) => a - b);
  const pass = flagged.length === want.length && flagged.every((x, i) => x === want[i]);
  return { testCase, report, flagged, pass, undecided, ms: performance.now() - t0 };
}

export interface SuiteSummary {
  total: number;
  passed: number;
  /** Correct lines that were flagged: must stay 0. */
  falseAlarms: number;
  /** Planted errors that were not flagged. */
  missed: number;
  undecidedLines: number;
}

export function summarize(results: CaseResult[]): SuiteSummary {
  let falseAlarms = 0;
  let missed = 0;
  for (const r of results) {
    falseAlarms += r.flagged.filter((i) => !r.testCase.flag.includes(i)).length;
    missed += r.testCase.flag.filter((i) => !r.flagged.includes(i)).length;
  }
  return {
    total: results.length,
    passed: results.filter((r) => r.pass).length,
    falseAlarms,
    missed,
    undecidedLines: results.reduce((n, r) => n + r.undecided.length, 0),
  };
}
