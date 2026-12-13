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

import katex from 'katex';
import 'katex/dist/katex.min.css';

// \mnhl{…} marks the part of a correct step that differs from the user's line (the checker writes it).
const MACROS = {
  '\\mnhl': '\\htmlClass{mnhl}{#1}',
  // \mnbad{…} marks the wrong term of a line (the Mistakes page)
  '\\mnbad': '\\htmlClass{mnbad}{#1}',
  // MathLive's names for d, e and i, which KaTeX does not know
  '\\differentialD': '\\mathrm{d}',
  '\\exponentialE': '\\mathrm{e}',
  '\\imaginaryI': '\\mathrm{i}',
};

function render(latex: string, display: boolean): string {
  return katex.renderToString(latex, {
    throwOnError: false,
    displayMode: display,
    strict: 'ignore',
    macros: { ...MACROS },
    // only the classes used by \mnhl and \mnbad; no links, ids or styles from LaTeX
    trust: (ctx) => ctx.command === '\\htmlClass' && (ctx.class === 'mnhl' || ctx.class === 'mnbad'),
  });
}

/** A whole line of LaTeX. Falls back to the source when KaTeX cannot render it. */
export function MathLine({ latex }: { latex: string }) {
  return <span className="math-line" title={latex} dangerouslySetInnerHTML={{ __html: render(latex, false) }} />;
}

/** Text with $...$ math inside, as the checker writes its messages. */
export function MathText({ text }: { text: string }) {
  const parts = text.split(/(\$[^$]+\$)/g);
  return (
    <>
      {parts.map((p, i) =>
        p.startsWith('$') && p.endsWith('$') ? (
          <span key={i} dangerouslySetInnerHTML={{ __html: render(p.slice(1, -1), false) }} />
        ) : (
          <span key={i}>{p}</span>
        ),
      )}
    </>
  );
}
