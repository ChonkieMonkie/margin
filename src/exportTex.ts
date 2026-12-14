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

// Export to LaTeX (M6): one .tex file with an align* block per exercise (and per part), the
// marks as check and cross (pifont) and the checker's notes as text. Pure: no UI, no files.

import type { LineResult } from '@margin/checker';
import { isSideEnd, partLabel, sideStart } from '@margin/library';

export interface ExportOptions {
  /** The marks and the checker's notes. */
  marks: boolean;
  /** The correct step under each wrong line, when the checker has one. */
  correct: boolean;
  /** Each exercise starts on a new page. */
  perPage: boolean;
}

export interface ExportExercise {
  title: string;
  /** Where it is: "Calculus I / Chapter 4"; "" for Unsorted. */
  place: string;
  lines: readonly string[];
  /** One result per line (none for part headings), when the marks are wanted. */
  results?: readonly (LineResult | undefined)[];
}

/** Text for LaTeX's text mode: its special characters escaped. */
export function texText(s: string): string {
  return s.replace(/[\\{}$&#^_%~]/g, (c) =>
    c === '\\' ? '\\textbackslash{}' : c === '^' ? '\\textasciicircum{}' : c === '~' ? '\\textasciitilde{}' : `\\${c}`,
  );
}

/** A checker note ("the term $-x$ should be $x$") as LaTeX text, with its math kept as math. */
export function noteText(s: string): string {
  return s
    .split(/(\$[^$]+\$)/g)
    .map((p) => (p.startsWith('$') && p.endsWith('$') && p.length > 1 ? p : texText(p)))
    .join('');
}

const MARK: Record<string, string> = { ok: '\\ding{51}', error: '\\ding{55}', warning: '!', unknown: '?' };

/** MathLive's names for d, e and i, which LaTeX does not know. */
export const plainMath = (latex: string) =>
  latex.replace(/\\differentialD(?![a-zA-Z])/g, '\\mathrm{d}').replace(/\\exponentialE(?![a-zA-Z])/g, '\\mathrm{e}').replace(/\\imaginaryI(?![a-zA-Z])/g, '\\mathrm{i}');

/** One line of an align*: "= …" lines line up on their "=". */
function row(latex: string): string {
  const t = plainMath(latex).trim();
  return t.startsWith('=') ? `&= ${t.slice(1).trim()}` : `& ${t}`;
}

function block(rows: string[]): string[] {
  return rows.length ? ['\\begin{align*}', rows.join(' \\\\\n'), '\\end{align*}'] : [];
}

/** The whole document. */
export function toTex(exercises: readonly ExportExercise[], opts: ExportOptions, title: string): string {
  const out: string[] = [
    '% Exported from Margin (https://github.com/ChonkieMonkie/margin)',
    '\\documentclass{article}',
    '\\usepackage[utf8]{inputenc}',
    '\\usepackage{amsmath,amssymb}',
    ...(opts.marks ? ['\\usepackage{pifont}'] : []),
    `\\title{${texText(title)}}`,
    '\\date{}',
    '\\begin{document}',
    '\\maketitle',
  ];
  exercises.forEach((x, n) => {
    if (n > 0 && opts.perPage) out.push('\\newpage');
    out.push('', `\\section*{${texText(x.title)}}`);
    if (x.place) out.push(`\\emph{${texText(x.place)}}`, '');
    let rows: string[] = [];
    // a side calculation (M7): its own align*, under a small heading, after the line it belongs to
    let side = false;
    x.lines.forEach((latex, i) => {
      if (sideStart(latex) !== null) {
        out.push(...block(rows), '\\begin{quote}\\small\\emph{Side calculation}');
        rows = [];
        side = true;
        return;
      }
      if (isSideEnd(latex)) {
        if (side) out.push(...block(rows), '\\end{quote}');
        rows = [];
        side = false;
        return;
      }
      const label = partLabel(latex);
      if (label !== null) {
        out.push(...block(rows), ...(side ? ['\\end{quote}'] : []), `\\subsection*{Part ${texText(label)}}`);
        side = false;
        rows = [];
        return;
      }
      if (!latex.trim()) return;
      const r = x.results?.[i];
      let line = row(latex);
      if (opts.marks && r && !r.task) {
        const issue = r.issues.find((k) => k.severity === r.status) ?? r.issues[0];
        const note = r.status !== 'ok' && issue ? ` ${noteText(issue.message)}` : '';
        line += ` && \\text{${MARK[r.status] ?? ''}${note}}`;
      }
      rows.push(line);
      const fix = r?.status === 'error' ? r.issues.find((k) => k.correct)?.correct : undefined;
      if (opts.correct && fix) rows.push(`&= ${plainMath(fix)} && \\text{correct step}`);
    });
    out.push(...block(rows), ...(side ? ['\\end{quote}'] : []));
  });
  out.push('', '\\end{document}', '');
  return out.join('\n');
}
