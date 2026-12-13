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

import type { LineResult } from './types';

/** Notes that mark a line as standing on its own (a given value, a definition, a substitution), not as a step. */
const STANDALONE = /^(Given:|Definition|Substitution)/;

/**
 * For every line: the index of the earlier line with an error that this correct line builds on, or null.
 * A correct step after an error is only correct relative to the wrong line, so the UI says
 * "follows from line N, which has an error". The chain runs through correct steps; it stops at
 * a line that stands on its own, at a warning or unknown line, and is restarted by a new error.
 * Empty lines are skipped.
 */
export function buildsOnError(results: LineResult[]): (number | null)[] {
  const out: (number | null)[] = [];
  let source: number | null = null;
  results.forEach((r, i) => {
    if (r.line.trim() === '') {
      out.push(null);
      return;
    }
    if (r.status === 'error') {
      source = i;
      out.push(null);
      return;
    }
    if (r.status !== 'ok' || r.start || r.notes.some((n) => STANDALONE.test(n.message))) source = null;
    out.push(r.status === 'ok' ? source : null);
  });
  return out;
}
