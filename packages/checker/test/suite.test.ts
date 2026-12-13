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
import { allCases, runCase } from '../cases/index';

function explain(r: ReturnType<typeof runCase>): string {
  return r.report
    .map((l, i) => `  ${i}: [${l.status}] ${l.line}\n${l.issues.map((x) => `       - ${x.message}`).join('\n')}`)
    .join('\n');
}

describe('test suite: every planted error at the right line, no false alarms', () => {
  for (const c of allCases) {
    it(`${c.area}: ${c.name}`, () => {
      const r = runCase(c);
      expect(r.flagged, `flagged lines differ\n${explain(r)}`).toEqual([...c.flag].sort((a, b) => a - b));
    });
  }
});
