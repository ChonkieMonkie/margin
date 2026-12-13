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
import { applyCompletion, braceEdit, latexCompletions, nextSlot, splitPasted } from '../src/index';

describe('splitPasted()', () => {
  it('gives one solution line per text line and skips empty lines', () => {
    expect(splitPasted('x^2-1\n\n= (x-1)(x+1)\r\n')).toEqual(['x^2-1', '= (x-1)(x+1)']);
  });

  it('drops row breaks and alignment marks from an align block', () => {
    const text = '\\begin{align*}\n(x+1)^2 &= x^2+2x+1 \\\\\n&= x(x+2)+1\n\\end{align*}';
    expect(splitPasted(text)).toEqual(['(x+1)^2 = x^2+2x+1', '= x(x+2)+1']);
  });

  it('keeps the rows of a matrix inside one line', () => {
    const line = '\\begin{pmatrix}1 & 2 \\\\ 3 & 4\\end{pmatrix}';
    expect(splitPasted(line)).toEqual([line]);
  });
});

describe('braceEdit()', () => {
  it('adds the closing brace and puts the caret between', () => {
    expect(braceEdit('\\frac', 5, 5, '{')).toEqual({ value: '\\frac{}', selectionStart: 6, selectionEnd: 6 });
  });

  it('wraps a selection in braces', () => {
    expect(braceEdit('x^12', 2, 4, '{')).toEqual({ value: 'x^{12}', selectionStart: 3, selectionEnd: 5 });
  });

  it('steps over a closing brace that is already there', () => {
    expect(braceEdit('\\frac{1}', 7, 7, '}')).toEqual({ value: '\\frac{1}', selectionStart: 8, selectionEnd: 8 });
  });

  it('types a closing brace when one is missing', () => {
    expect(braceEdit('\\frac{{1}', 8, 8, '}')).toBeNull();
  });

  it('removes an empty pair with Backspace', () => {
    expect(braceEdit('x^{}', 3, 3, 'Backspace')).toEqual({ value: 'x^', selectionStart: 2, selectionEnd: 2 });
  });

  it('leaves a literal brace alone', () => {
    expect(braceEdit('\\', 1, 1, '{')).toBeNull();
    expect(braceEdit('a', 1, 1, 'x')).toBeNull();
  });
});

describe('brackets', () => {
  it('closes ( and [ as well', () => {
    expect(braceEdit('2', 1, 1, '(')).toEqual({ value: '2()', selectionStart: 2, selectionEnd: 2 });
    expect(braceEdit('\\sqrt', 5, 5, '[')).toEqual({ value: '\\sqrt[]', selectionStart: 6, selectionEnd: 6 });
  });

  it('does not close ( right before a letter, so "(x" stays easy', () => {
    expect(braceEdit('x+1)', 0, 0, '(')).toBeNull();
  });

  it('closes \\left( with \\right)', () => {
    expect(braceEdit('\\left', 5, 5, '(')).toEqual({ value: '\\left(\\right)', selectionStart: 6, selectionEnd: 6 });
    expect(braceEdit('\\left(x\\right)', 7, 7, ')')).toEqual({ value: '\\left(x\\right)', selectionStart: 14, selectionEnd: 14 });
    expect(braceEdit('\\left(\\right)', 6, 6, 'Backspace')).toEqual({ value: '', selectionStart: 0, selectionEnd: 0 });
  });

  it('steps over ) and ], and removes an empty pair', () => {
    expect(braceEdit('(x)', 2, 2, ')')).toEqual({ value: '(x)', selectionStart: 3, selectionEnd: 3 });
    expect(braceEdit('f()', 2, 2, 'Backspace')).toEqual({ value: 'f', selectionStart: 1, selectionEnd: 1 });
  });

  it('leaves \\[ and \\{ alone', () => {
    expect(braceEdit('\\', 1, 1, '[')).toBeNull();
    expect(braceEdit('\\left\\', 6, 6, '{')).toBeNull();
  });
});

describe('LaTeX completions', () => {
  it('offers \\cases for a system of equations', () => {
    const r = latexCompletions('\\cas', 4);
    expect(r?.items[0].label).toBe('\\cases');
    const e = applyCompletion('\\cas', r!.start, 4, r!.items[0]);
    expect(e.value).toBe('\\begin{cases}  \\\\  \\end{cases}');
    expect(e.selectionStart).toBe('\\begin{cases} '.length);
  });

  it('suggests \\frac{}{} for \\fr and puts the caret in the first box', () => {
    const c = latexCompletions('= \\fr', 5)!;
    expect(c.start).toBe(2);
    expect(c.items[0].insert).toBe('\\frac{}{}');
    expect(applyCompletion('= \\fr', c.start, 5, c.items[0])).toEqual({ value: '= \\frac{}{}', selectionStart: 8, selectionEnd: 8 });
  });

  it('puts an exact name first', () => {
    expect(latexCompletions('\\in', 3)!.items[0].insert).toBe('\\in');
  });

  it('offers nothing outside a command, or when the command is complete', () => {
    expect(latexCompletions('x+1', 3)).toBeNull();
    expect(latexCompletions('\\', 1)).toBeNull();
    expect(latexCompletions('\\theta', 6)).toBeNull();
    expect(latexCompletions('\\fr', 2)).toBeNull();
  });

  it('places the caret inside \\left( \\right) and limits', () => {
    const c = latexCompletions('\\lim', 4)!;
    const r = applyCompletion('\\lim', c.start, 4, c.items[0]);
    expect(r.value).toBe('\\lim_{x \\to }');
    expect(r.selectionStart).toBe(r.value.length - 1);
  });

  it('jumps to the next empty box with Tab', () => {
    expect(nextSlot('\\frac{1}{}', 7)).toBe(9);
    expect(nextSlot('x^{2}', 4)).toBe(5);
    expect(nextSlot('x', 1)).toBeNull();
  });
});
