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

import type { LineResult } from '@margin/checker';
import { MathLine, MathText } from './Math';

/** Alignment marks and line breaks are for the source, not for showing one line. */
function forDisplay(line: string): string {
  const s = line.replace(/\\\\\s*$/, '');
  return s.includes('matrix}') ? s : s.replace(/&/g, '');
}

/** One line's verdict, issues and notes. */
export function LineReport({ index, result, expectFlag }: { index: number; result: LineResult; expectFlag?: boolean }) {
  return (
    <li className={`line ${result.status}`}>
      <div className="line-head">
        <span className="badge">{result.status}</span>
        <span className="num">{index + 1}</span>
        <MathLine latex={forDisplay(result.line)} />
        {expectFlag !== undefined && <span className="expect">{expectFlag ? 'planted error' : ''}</span>}
        <span className="ms">{result.ms.toFixed(0)} ms</span>
      </div>
      {result.issues.map((i, k) => (
        <div key={k} className={`issue ${i.severity}`}>
          <MathText text={i.message} />
        </div>
      ))}
      {result.notes.map((n, k) => (
        <div key={k} className="note">
          <MathText text={n.message} />
        </div>
      ))}
    </li>
  );
}
