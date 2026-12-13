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

// Prints every case with the checker's verdicts and messages: `pnpm report` (not part of `pnpm test`).

import { it } from 'vitest';
import { allCases, runCase, summarize } from '../cases/index';

it('report', () => {
  const results = allCases.map(runCase);
  for (const r of results) {
    console.log(`\n${r.pass ? 'PASS' : 'FAIL'} [${r.testCase.area}] ${r.testCase.name} (${r.ms.toFixed(0)} ms)`);
    r.report.forEach((l, i) => {
      console.log(`  ${i} [${l.status}] ${l.line}`);
      l.issues.forEach((x) => console.log(`       ! ${x.message}`));
      l.notes.forEach((x) => console.log(`       · ${x.message}`));
    });
  }
  console.log('\nSUMMARY', JSON.stringify(summarize(results)));
});
