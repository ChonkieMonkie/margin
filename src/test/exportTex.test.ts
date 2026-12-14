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
import { checkExercise } from '../checking';
import { noteText, texText, toTex } from '../exportTex';

const OPTS = { marks: true, correct: false, perPage: true };
const EX = ['(x-3)^2-(x+1)(x-2)', '= x^2-6x+9-(x^2-x-2)', '= x^2-6x+9-x^2-x+2', '= -7x+11'];

describe('texText and noteText', () => {
  it('escapes what LaTeX would read as commands', () => {
    expect(texText('50% & #1_a {b} ~ ^ \\')).toBe('50\\% \\& \\#1\\_a \\{b\\} \\textasciitilde{} \\textasciicircum{} \\textbackslash{}');
  });
  it('keeps the math in a note as math', () => {
    expect(noteText('Sign error: the term $-x$ should be $x$ (50%).')).toBe('Sign error: the term $-x$ should be $x$ (50\\%).');
  });
});

describe('toTex', () => {
  it('writes each exercise as an align block that lines up on "="', () => {
    const tex = toTex([{ title: 'Exercise 4.12', place: 'Calculus I', lines: ['x+x', '= 2x'] }], { ...OPTS, marks: false }, 'Calculus I');
    expect(tex).toContain('\\section*{Exercise 4.12}');
    expect(tex).toContain('\\begin{align*}\n& x+x \\\\\n&= 2x\n\\end{align*}');
    expect(tex).not.toContain('pifont');
    expect(tex.trim().endsWith('\\end{document}')).toBe(true);
  });

  it('adds the marks, the note and, if asked, the correct step', () => {
    const results = checkExercise(EX).results;
    const tex = toTex([{ title: 'Example', place: '', lines: EX, results }], { ...OPTS, correct: true }, 'Example');
    expect(tex).toContain('\\usepackage{pifont}');
    expect(tex).toContain('&= x^2-6x+9-(x^2-x-2) && \\text{\\ding{51}}');
    expect(tex).toMatch(/&= x\^2-6x\+9-x\^2-x\+2 && \\text\{\\ding\{55\} [^}]*Sign error/);
    expect(tex).toContain('&& \\text{correct step}');
  });

  it('puts a side calculation in its own block, without its markers', () => {
    const tex = toTex([{ title: 'A', place: '', lines: ['x + 2 \\cdot 3', '%side 2 \\cdot 3', '2 \\cdot 3', '= 6', '%endside', '= x + 6'] }], { ...OPTS, marks: false }, 'A');
    expect(tex).not.toContain('%side');
    expect(tex).not.toContain('endside');
    expect(tex.indexOf('\\emph{Side calculation}')).toBeGreaterThan(tex.indexOf('x + 2'));
    expect(tex.match(/\\begin\{quote\}/g)).toHaveLength(1);
    expect(tex.match(/\\end\{quote\}/g)).toHaveLength(1);
    expect(tex.indexOf('&= x + 6')).toBeGreaterThan(tex.indexOf('\\end{quote}'));
  });

  it('starts each part with a heading and each exercise on a new page', () => {
    const tex = toTex(
      [
        { title: 'A', place: '', lines: ['%part a', 'x', '= x', '%part b', 'y'] },
        { title: 'B', place: '', lines: ['z'] },
      ],
      { ...OPTS, marks: false },
      'Two',
    );
    expect(tex).toContain('\\subsection*{Part a}');
    expect(tex).toContain('\\subsection*{Part b}');
    expect(tex.match(/\\newpage/g)).toHaveLength(1);
    expect(tex).not.toContain('%part');
  });

  it("writes MathLive's d, e and i so LaTeX knows them", () => {
    const t = toTex([{ title: 'Exercise 4.12', place: '', lines: ['\\int_0^1 \\exponentialE^{x}\\differentialD x'] }], { marks: false, correct: false, perPage: false }, 'Calculus I');
    expect(t).toContain('\\int_0^1 \\mathrm{e}^{x}\\mathrm{d} x');
    expect(t).not.toMatch(/differentialD|exponentialE/);
  });
});

